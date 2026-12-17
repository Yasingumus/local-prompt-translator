// FreeLLMAPI: stores the key, finds the running app and sends requests to it.
// The key lives only in config.local.json. It is never logged or sent to the page.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const FILE = process.env.CONFIG_LOCAL || path.join(__dirname, 'config.local.json');
// Desktop app first (it takes the next port if 31415 is busy), then self-hosted.
const ADDRESSES = process.env.FREELLMAPI_URL ? [process.env.FREELLMAPI_URL] : [
  'http://127.0.0.1:31415/v1', 'http://localhost:3001/v1', 'http://127.0.0.1:31416/v1', 'http://127.0.0.1:31417/v1',
];
const PRESETS = [
  ['auto:fast', 'Fast'], ['auto:balanced', 'Balanced'], ['auto:smart', 'Smart'],
  ['auto:reliable', 'Reliable'], ['auto', 'Your own FreeLLMAPI order'],
];
const SEARCH_TOOL = { type: 'function', function: { name: 'google_search', parameters: {} } };
const isGemini = (model) => /gemini/i.test(model);

class CloudError extends Error {
  constructor(message, { status = 502, detail = '', canSwitch = false } = {}) { super(message); Object.assign(this, { status, detail, canSwitch }); }
}

// ---------- The key ----------

function read() {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')).freellmapi || {}; } catch { return {}; }
}

function write(key, url) {
  const temp = `${FILE}.tmp`;
  fs.rmSync(temp, { force: true });
  fs.writeFileSync(temp, '', { mode: 0o600 });
  // Windows ignores the mode, so give only this user access, before the key is written.
  if (process.platform === 'win32') {
    const icacls = (...args) => execFileSync('icacls', [temp, ...args], { stdio: 'ignore', windowsHide: true });
    try { icacls('/reset'); icacls('/inheritance:r', '/grant:r', `${os.userInfo().username}:F`); }
    catch { console.log('Could not limit who can read config.local.json.'); }
  }
  fs.writeFileSync(temp, JSON.stringify({ freellmapi: { key, url } }, null, 2));
  fs.renameSync(temp, FILE);
}

const mask = (key) => `freellmapi-••••${key.slice(-4)}`;
const redact = (text) => String(text).replace(/freellmapi-[\w-]{8,}/g, 'freellmapi-••••').slice(0, 300);

function checkKey(value) {
  const key = String(value || '').trim().replace(/^["'`]+|["'`]+$/g, '');
  if (!key) throw new CloudError('Paste your FreeLLMAPI key first.', { status: 400 });
  if (/^AIza/.test(key)) {
    throw new CloudError('That is a Google key. It belongs inside FreeLLMAPI itself. Click the FreeLLMAPI tray icon, choose Copy Key, and paste the key that starts with freellmapi- here.', { status: 400 });
  }
  if (!/^freellmapi-[\x21-\x7e]{8,200}$/.test(key)) {
    throw new CloudError('That does not look like a FreeLLMAPI key. It starts with freellmapi-. Click the FreeLLMAPI tray icon and choose Copy Key.', { status: 400 });
  }
  return key;
}

// ---------- Finding the app ----------

// Asks for its name, so the key never goes to another program on the same port.
async function isFreeLlmApi(url) {
  try {
    const res = await fetch(`${url}/openapi.json`, { signal: AbortSignal.timeout(1500), redirect: 'error' });
    return res.ok && /freellmapi/i.test((await res.json()).info?.title);
  } catch { return false; }
}

async function detect() {
  const found = await Promise.all(ADDRESSES.map(isFreeLlmApi));
  return ADDRESSES[found.indexOf(true)] || null;
}

// The saved address, or the new one if the app has moved to another port.
async function locate() {
  const { key, url } = read();
  if (url && await isFreeLlmApi(url)) return url;
  const found = await detect();
  if (key && found) write(key, found);
  return found;
}

const status = async () => {
  const { key } = read();
  const url = await locate();
  return { connected: Boolean(key), preview: key ? mask(key) : null, running: Boolean(url), url };
};

// ---------- Requests ----------

async function request(url, key, route, { body, headers, signal } = {}) {
  let res;
  try {
    res = await fetch(url + route, {
      method: body ? 'POST' : 'GET', signal, redirect: 'error',
      headers: { Authorization: `Bearer ${key}`, ...(body && { 'Content-Type': 'application/json' }), ...headers },
      body: body && JSON.stringify(body),
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new CloudError('FreeLLMAPI is not running.', { status: 503 });
  }
  if (res.ok) return res;
  const text = await res.text();
  let detail = text;
  try { detail = JSON.parse(text).error.message || text; } catch { /* plain text */ }
  throw explain(res.status, detail);
}

function explain(status, message) {
  const detail = redact(message);
  const canSwitch = status === 404 || status === 429 || status >= 500;   // another model may still work
  if (status === 401) return new CloudError('FreeLLMAPI does not accept this key. Copy it again from the tray icon.', { status, detail });
  if (/enabled key|no enabled models|no models|add a provider/i.test(detail)) {
    return new CloudError('FreeLLMAPI has no AI service set up for this model yet. Open its dashboard and add a key on the Keys page.', { status, detail, canSwitch });
  }
  if (status === 429) return new CloudError('FreeLLMAPI has used up its free requests for now.', { status, detail, canSwitch });
  return new CloudError(`FreeLLMAPI: ${detail}`, { status, detail, canSwitch });
}

async function listModels() {
  const { key } = read();
  if (!key) return [];
  const { url } = read();
  const signal = AbortSignal.timeout(5000);
  const { data } = await (await request(url, key, '/models?available=true', { signal })).json();
  return data
    // FreeLLMAPI also lists Claude names that really lead to other models.
    .filter((m) => m.available !== false && !(m.owned_by === 'freellmapi' && /^claude/i.test(m.id)) && !PRESETS.some(([id]) => id === m.id))
    .map((m) => ({ id: m.id, name: m.name || m.id }));
}

// Other models to try, best first. A model without free requests refuses at once, so a
// long list costs no time.
async function backups() {
  const ids = (await listModels().catch(() => [])).map((m) => m.id);
  const like = (pattern) => ids.filter((id) => pattern.test(id));
  return [...new Set([
    ...like(/gemini.*flash-lite/i), ...like(/^(gpt-oss-120b|llama-3\.3-70b)/i), 'auto:fast',
    ...like(/^gemini[\d.-]*flash/i), 'auto:reliable',
  ])];
}

async function chat({ model, system, task, json, maxTokens, search, timeoutMs, signal, onToken, connection = read() }) {
  const { key, url } = connection;
  if (!key) throw new CloudError('FreeLLMAPI is not connected yet.', { status: 503 });
  const begin = Date.now();
  const limit = AbortSignal.timeout(Math.max(1, Math.round(timeoutMs)));
  const both = AbortSignal.any([signal, limit].filter(Boolean));
  const body = {
    model, temperature: 0.2, stream: Boolean(onToken),
    max_tokens: maxTokens + 2000,   // room for models that think first
    messages: [...(system ? [{ role: 'system', content: system }] : []), { role: 'user', content: task }],
    ...(json && { response_format: { type: 'json_object' } }),
    ...(search && isGemini(model) && !json && { tools: [SEARCH_TOOL] }),
  };
  try {
    const res = await request(url, key, '/chat/completions', { body, signal: both });
    const answer = onToken && /event-stream/.test(res.headers.get('content-type')) ? await readStream(res, onToken) : await readAnswer(res);
    const text = answer.text.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    return { text, model: res.headers.get('x-routed-via') || answer.model || model, cutOff: answer.finish === 'length', ms: Date.now() - begin };
  } catch (err) {
    if (signal?.aborted) throw err;
    if (limit.aborted) throw new CloudError('FreeLLMAPI took too long to answer.', { status: 504, canSwitch: true });
    if (err instanceof CloudError) throw err;
    throw new CloudError('The connection to FreeLLMAPI broke off.', { detail: redact(err.message), canSwitch: true });
  }
}

async function readAnswer(res) {
  const data = await res.json();
  const choice = data.choices?.[0];
  return { text: choice?.message?.content || '', finish: choice?.finish_reason, model: data.model };
}

async function readStream(res, onToken) {
  const answer = { text: '', finish: null, model: null };
  const decoder = new TextDecoder();
  let buffer = '';
  const take = (line) => {
    const data = line.replace(/^data:\s*/, '').trim();
    if (!line.startsWith('data:') || !data || data === '[DONE]') return;
    const part = JSON.parse(data);
    if (part.error) throw explain(part.error.status || 502, part.error.message || 'the answer stopped.');
    const choice = part.choices?.[0];
    answer.model ||= part.model;
    if (choice?.finish_reason) answer.finish = choice.finish_reason;
    if (choice?.delta?.content) { answer.text += choice.delta.content; onToken(choice.delta.content); }
  };
  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop();
    lines.forEach(take);
  }
  take(buffer);
  return answer;
}

// ---------- Save & Connect ----------

// Checks the key before saving it, so a wrong key never replaces a working one.
async function connect(value) {
  const key = checkKey(value);
  const url = await detect();
  if (!url) throw new CloudError('FreeLLMAPI is not running. Open it from your apps, wait for its tray icon, then press Save & Connect again.', { status: 503 });
  await request(url, key, '/models', { signal: AbortSignal.timeout(10000) }).catch((err) => {
    throw err instanceof CloudError ? err : new CloudError('FreeLLMAPI did not answer in time. Try again.', { status: 504 });
  });
  write(key, url);
  const saved = { connected: true, preview: mask(key), running: true, url };
  try {
    const { model } = await chat({ model: 'auto:fast', task: 'Reply with the word OK.', maxTokens: 20, timeoutMs: 30000, connection: { key, url } });
    return { ...saved, works: true, via: model };
  } catch (err) {
    return { ...saved, works: false, problem: err.message, detail: err.detail };
  }
}

const isConnected = () => Boolean(read().key);

module.exports = { PRESETS, CloudError, isGemini, isConnected, locate, status, connect, listModels, backups, chat };
