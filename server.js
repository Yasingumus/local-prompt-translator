// Local Prompt Translator: a local server with no dependencies.
// Start it with start.bat (Windows) or start.command (macOS and Linux).
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { randomBytes } = require('crypto');
const { spawn, spawnSync, execFileSync } = require('child_process');
const prompts = require('./prompts.js');
const skills = require('./skills.js');
const cloud = require('./freellmapi.js');

const PORT = Number(process.env.PORT) || 4141;
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const PROJECTS = path.join(DATA, 'projects');
const TIME_LIMIT = 30000;   // for each answer from a model. Writing the prompt gets twice as long.
const WINDOWS = process.platform === 'win32';
const URL_HOME = `http://localhost:${PORT}`;

// Second role of this file: start Claude Code inside a new terminal window.
// Passing the prompt through a file avoids all shell quoting.
if (process.argv[2] === '--run-claude') {
  const prompt = fs.readFileSync(process.argv[3], 'utf8');
  fs.unlinkSync(process.argv[3]);
  const run = spawnSync(process.argv[4], ['--', prompt], { stdio: 'inherit' });
  if (run.error) {
    console.error(`Could not start Claude Code: ${run.error.message}`);
    if (WINDOWS) spawnSync('cmd.exe', ['/c', 'pause'], { stdio: 'inherit' });
  }
  process.exit(run.status ?? 1);
}

class UserError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

// ---------- Projects and history on disk ----------

const readJson = (file, fallback) => {
  if (!fs.existsSync(file)) return fallback;
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch { throw new UserError(`${path.relative(__dirname, file)} is not valid JSON. Fix or remove that file.`, 500); }
};

const writeJson = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2));
  fs.renameSync(`${file}.tmp`, file);
};

// ---------- Settings, shared by the web page and the AI commands ----------

const CONFIG = path.join(DATA, 'config.json');
const DEFAULTS = { model: 'gemini-3.5-flash-lite', webSearch: false, strictness: 'balanced' };
function getConfig() {
  const { webSearch, strictness, model, engine } = readJson(CONFIG, {});
  return {
    model: (!engine && model) || DEFAULTS.model,   // files with "engine" are from an older version
    webSearch: webSearch ?? DEFAULTS.webSearch,
    strictness: strictness ?? DEFAULTS.strictness,
  };
}

function saveConfig(changes) {
  const next = getConfig();
  for (const key of Object.keys(DEFAULTS)) if (changes[key] !== undefined) next[key] = changes[key];
  if (!Object.hasOwn(prompts.STRICTNESS, next.strictness)) throw new UserError('Unknown Clarify Strictness.');
  next.model = String(next.model).slice(0, 200) || DEFAULTS.model;
  next.webSearch = Boolean(next.webSearch);
  writeJson(CONFIG, next);
  return next;
}

const projectFile = (id, name) => {
  if (!/^[a-z0-9][a-z0-9-]{0,59}$/.test(id)) throw new UserError('Unknown project.', 404);
  return path.join(PROJECTS, id, name);
};

const getProject = (id) => {
  const project = readJson(projectFile(id, 'project.json'), null);
  if (!project) throw new UserError('That project no longer exists on disk.', 404);
  return { ...project, id };
};

function cleanProject(body) {
  const project = { folder: String(body.folder || '').trim().replace(/^"(.*)"$/, '$1') };
  for (const [key] of prompts.PROJECT_FIELDS) project[key] = String(body[key] || '').trim();
  if (!project.name) throw new UserError('Give the project a name.');
  if (project.folder && !(path.isAbsolute(project.folder) && fs.existsSync(project.folder) && fs.statSync(project.folder).isDirectory())) {
    throw new UserError(`The folder "${project.folder}" does not exist. Paste its full path, such as C:\\Code\\my-app.`);
  }
  return project;
}

function listProjects() {
  fs.mkdirSync(PROJECTS, { recursive: true });
  const read = () => fs.readdirSync(PROJECTS).filter((id) => fs.existsSync(path.join(PROJECTS, id, 'project.json')));
  if (!read().length) createProject({ name: 'Quick ideas' });
  return read().map(getProject).sort((a, b) => a.name.localeCompare(b.name));
}

// Finds the saved project that contains this folder. The deepest match wins.
function matchProject(cwd) {
  const normal = (dir) => {
    let full = path.resolve(dir);
    try { full = fs.realpathSync.native(full); } catch { /* use it as given */ }
    return process.platform === 'linux' ? full : full.toLowerCase();
  };
  const here = normal(cwd);
  const contains = (dir) => here === dir || here.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep);
  return listProjects()
    .filter((p) => p.folder && contains(normal(p.folder)))
    .sort((a, b) => normal(b.folder).length - normal(a.folder).length)[0] || null;
}

// Saved project first, then CLAUDE.md or AGENTS.md (up to the repository root), then nothing.
function findContext(cwd, target) {
  if (!cwd || !path.isAbsolute(cwd)) return { label: 'General', sheet: { text: '', trimmed: false } };
  const project = matchProject(cwd);
  if (project) return { project, label: project.name, sheet: prompts.projectSheet(project) };
  const names = target === 'claude' ? ['CLAUDE.md', 'AGENTS.md'] : ['AGENTS.md', 'CLAUDE.md'];
  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    for (const name of names) {
      try {
        const text = fs.readFileSync(path.join(dir, name), 'utf8');
        if (text.trim()) return { label: name, sheet: prompts.fileSheet(name, text) };
      } catch { /* not there */ }
    }
    if (fs.existsSync(path.join(dir, '.git')) || dir === path.dirname(dir)) break;
    if (!insideRepository(dir)) break;
  }
  return { label: 'General', sheet: { text: '', trimmed: false } };
}

function insideRepository(dir) {
  for (let up = dir; ; up = path.dirname(up)) {
    if (fs.existsSync(path.join(up, '.git'))) return true;
    if (up === path.dirname(up)) return false;
  }
}

function addHistory(projectId, entry) {
  const file = projectFile(projectId, 'history.json');
  const full = { id: `${Date.now()}`, date: new Date().toISOString(), ...entry };
  writeJson(file, [full, ...readJson(file, [])]);
  return full;
}

function createProject(body) {
  const project = cleanProject(body);
  const base = project.name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'project';
  let id = base;
  for (let n = 2; fs.existsSync(path.join(PROJECTS, id)); n++) id = `${base}-${n}`;
  writeJson(projectFile(id, 'project.json'), project);
  return { ...project, id };
}

// ---------- The model ----------

// Runs one job on FreeLLMAPI. If the chosen model fails or hangs, FreeLLMAPI picks another
// one. All tries together stay within the time limit.
async function chat({ sheet, task, json, maxTokens, signal, timeoutMs = TIME_LIMIT, onToken, onRestart = () => {}, onNotice = () => {} }) {
  const { model, webSearch } = getConfig();
  const end = Date.now() + timeoutMs;
  const queue = [model];
  for (let i = 0; ; i++) {
    const search = webSearch && cloud.isGemini(queue[i]) && !json;
    const left = end - Date.now();
    try {
      const result = await cloud.chat({
        model: queue[i], system: prompts.systemPrompt(sheet.text), task: search ? prompts.withSearch(task) : task,
        json, search, maxTokens, signal, onToken, timeoutMs: i && !queue[i + 1] ? left : left * 0.6,
      });
      if (i) onNotice(`${model} was not available, so ${result.model} was used.`);
      return result;
    } catch (err) {
      if (signal?.aborted || !(err instanceof cloud.CloudError)) throw err;
      if (i === 0 && err.canSwitch) queue.push(...(await cloud.backups()).filter((id) => id !== model));
      if (!err.canSwitch || !queue[i + 1] || end - Date.now() < 3000) throw new UserError(err.message, err.status);
      onRestart();
    }
  }
}

// Models sometimes wrap JSON in a code fence or a sentence. One more try if it is broken.
async function askJson(job) {
  for (let attempt = 1; ; attempt++) {
    const { text } = await chat({ ...job, json: true });
    try { return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); }
    catch { if (attempt === 2) throw new UserError('The model did not return usable questions. Try again, or pick another model.', 502); }
  }
}

// The first round of questions. An empty list means that the request is clear.
async function interview({ idea, target, visuals }, job) {
  const { strictness } = getConfig();
  const ask = (earlier) => askJson({ ...job, maxTokens: 4000, task: prompts.interviewTask(idea, target, strictness, visuals, earlier) });
  const result = await ask();
  const first = prompts.readInterview(result, idea, strictness, visuals);
  // One more try for topics that were skipped or got fewer than three choices.
  const good = first.questions.filter((q) => q.options.length > 2);
  if (good.length === first.questions.length && !prompts.isThin(first, idea, strictness)) return first;
  const more = await ask(good).catch((err) => {
    if (job.signal.aborted) throw err;
    return {};
  });
  const known = new Set();
  const isNew = ({ header, expectsVisualUpload }) => {
    const key = expectsVisualUpload ? 'visual' : String(header).toLowerCase();
    return !known.has(key) && known.add(key);
  };
  const added = (Array.isArray(more.questions) ? more.questions : []).filter((q) => q?.options?.length > 2);
  const weak = first.questions.filter((q) => q.options.length < 3);
  const questions = [...good, ...added, ...weak].filter(isNew);
  return prompts.readInterview({ ...result, questions }, idea, strictness, visuals);
}

const cleanPrompt = (text, target) => {
  let prompt = text.trim().replace(/^```[a-z]*\n([\s\S]*)\n```$/, '$1').trim();
  const { start } = prompts.TARGETS[target];
  if (start && prompt.includes(start)) prompt = prompt.slice(prompt.indexOf(start));
  if (!prompt) throw new UserError('The model returned an empty prompt. Try again or pick another model.', 502);
  return prompt;
};

const TRIMMED = 'The project details were shortened to about 600 tokens. Keep the most important rules first.';

// ---------- Web page: clarify and compile ----------

function readRequest(body) {
  const idea = String(body.idea || '').trim();
  if (!idea) throw new UserError('Write your idea first.');
  if (!Object.hasOwn(prompts.TARGETS, body.target)) throw new UserError('Pick a target AI.');
  const answers = (Array.isArray(body.answers) ? body.answers : []).slice(0, 12).map((a) => ({
    header: String(a.header || ''), question: String(a.question || ''), answer: String(a.answer || '').trim(),
    multiSelect: a.multiSelect === true, expectsVisualUpload: a.expectsVisualUpload === true,
    options: (Array.isArray(a.options) ? a.options : []).map((o) => ({ label: String(o?.label || ''), description: String(o?.description || '') })),
  }));
  const project = getProject(String(body.projectId));
  return { idea, target: body.target, visuals: String(body.visual_references || '').trim(), answers, project, sheet: prompts.projectSheet(project) };
}

async function clarify(body, signal) {
  const r = readRequest(body);
  const notices = [];
  const { questions } = await interview(r, { sheet: r.sheet, signal, onNotice: (n) => notices.push(n) });
  return { questions, notices };
}

async function compile(body, signal, emit) {
  const r = readRequest(body);
  const notice = (text) => emit({ type: 'notice', text });
  const rounds = r.answers.length ? [{ questions: r.answers, reply: prompts.answersText(r.answers) }] : [];
  const result = await chat({
    sheet: r.sheet, task: prompts.compileTask(r.idea, r.target, rounds, r.visuals), signal, maxTokens: 4096, timeoutMs: 2 * TIME_LIMIT,
    onRestart: () => emit({ type: 'restart' }),
    onToken: (text) => emit({ type: 'token', text }), onNotice: notice,
  });
  const prompt = prompts.withOriginal(cleanPrompt(result.text, r.target), r.idea, r.target, rounds, r.visuals);
  if (r.sheet.trimmed) notice(TRIMMED);
  if (result.cutOff) notice('The prompt was cut off because it got too long. It was not sent.');
  const entry = addHistory(r.project.id, { target: r.target, model: result.model, idea: r.idea, answers: r.answers, prompt });
  emit({ type: 'done', entry, cutOff: result.cutOff });
}

async function allModels() {
  const presets = cloud.PRESETS.map(([id, name]) => ({ id, name }));
  const connected = cloud.isConnected();
  try {
    await cloud.locate();
    return { connected, presets, models: await cloud.listModels() };
  } catch (err) { return { connected, presets, models: [], error: err.message }; }
}

// ---------- AI commands: /t and /tp ----------

const skillOptions = () => ({ port: PORT });
const COMMAND_TARGETS = ['claude', 'antigravity', 'codex'];
const drafts = new Map();   // requests that wait for the user's answers

async function health() {
  const base = { app: 'prompt-compiler', ok: false, model: getConfig().model };
  if (!cloud.isConnected()) return { ...base, error: `FreeLLMAPI is not connected yet. Open ${URL_HOME} and paste your key.` };
  if (!await cloud.locate()) return { ...base, error: 'FreeLLMAPI is not running.' };
  return { ...base, ok: true, max_wait_seconds: (3 * TIME_LIMIT) / 1000 + 5 };
}

// "answers" can be text, a list of { header, answer }, or { "Header": "answer" }.
function readReply(answers) {
  const text = Array.isArray(answers) ? prompts.answersText(answers)
    : answers && typeof answers === 'object' ? Object.entries(answers).map(([k, v]) => `${k}: ${[v].flat().join(', ')}`).join('\n')
      : String(answers || '');
  return text.replaceAll(prompts.RECOMMENDED, '').trim();
}

async function translate(body, signal) {
  const end = Date.now() + 3 * TIME_LIMIT;
  const notices = [];
  const visuals = String(body.visual_references || '').trim();
  let request;
  if (body.draft_id) {
    const draft = drafts.get(String(body.draft_id));
    if (!draft) throw new UserError('That draft has expired. Send the full request again.', 404);
    const reply = readReply(body.answers);
    if (!reply && !visuals) throw new UserError('"answers" is empty.');
    request = {
      ...draft, rounds: [...draft.rounds, { questions: draft.questions, reply }],
      visuals: [draft.visuals, visuals].filter(Boolean).join('\n'),
    };
  } else {
    request = { idea: String(body.raw_prompt || '').trim(), cwd: String(body.cwd || ''), target: body.target, visuals, rounds: [] };
    if (!request.idea) throw new UserError('"raw_prompt" is empty.');
    if (!COMMAND_TARGETS.includes(request.target)) throw new UserError(`"target" must be one of: ${COMMAND_TARGETS.join(', ')}.`);
  }
  const { idea, target, rounds } = request;
  const { project, label, sheet } = findContext(request.cwd, target);
  if (sheet.trimmed) notices.push(TRIMMED);
  const job = { sheet, signal, onNotice: (n) => notices.includes(n) || notices.push(n) };

  let next = { questions: [], scope: request.scope };
  if (!rounds.length) next = await interview(request, job);
  else if (rounds.length === 1 && request.scope !== 'small') {
    // Round 2, only when an answer added something big. The prompt can be written without it.
    const result = await askJson({ ...job, maxTokens: 2000, task: prompts.followUpTask(idea, target, rounds) }).catch((err) => {
      if (signal.aborted) throw err;
      return {};
    });
    next.questions = prompts.readFollowUp(result);
  }
  if (next.questions.length) {
    const id = randomBytes(6).toString('hex');
    drafts.set(id, { ...request, ...next });
    if (drafts.size > 100) drafts.delete(drafts.keys().next().value);
    return { status: 'needs_clarification', draft_id: id, round: rounds.length + 1, scope: next.scope, questions: next.questions, project: label, notices };
  }

  const result = await chat({ ...job, task: prompts.compileTask(idea, target, rounds, request.visuals), maxTokens: 4096, timeoutMs: Math.min(2 * TIME_LIMIT, end - Date.now()) });
  if (result.cutOff) throw new UserError('The rewritten prompt got too long and was cut off.', 502);
  const prompt = prompts.withOriginal(cleanPrompt(result.text, target), idea, target, rounds, request.visuals);
  const saveTo = project?.id || (fs.existsSync(projectFile('quick-ideas', 'project.json')) && 'quick-ideas');
  const answers = rounds.map((round) => ({ question: round.questions.map((q) => q.question).join('\n'), answer: round.reply }));
  if (saveTo) addHistory(saveTo, { target, model: result.model, idea, answers, prompt });
  return { status: 'ready', compiled_prompt: prompt, project: label, model: result.model, notices };
}

// ---------- Sending to Claude and Antigravity ----------

// Finds the command that opens links such as claude://
function linkCommand(scheme) {
  try {
    if (process.platform === 'darwin') {
      execFileSync('open', ['-Ra', { claude: 'Claude', antigravity: 'Antigravity' }[scheme]], { stdio: 'ignore' });
      return ['open', '%1'];
    }
    if (!WINDOWS) {
      const app = execFileSync('xdg-mime', ['query', 'default', `x-scheme-handler/${scheme}`], { encoding: 'utf8' });
      return app.trim() ? ['xdg-open', '%1'] : null;
    }
    const out = execFileSync('reg', ['query', `HKCR\\${scheme}\\shell\\open\\command`, '/ve'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const command = out.match(/REG_(?:EXPAND_)?SZ\s+(.+)/)[1].trim();
    return command.match(/"[^"]*"|\S+/g).map((part) => part.replace(/^"|"$/g, ''));
  } catch { return null; }
}

function findClaudeCode() {
  if (process.env.CLAUDE_BIN) return process.env.CLAUDE_BIN;
  try {
    if (process.platform === 'linux') execFileSync('which', ['x-terminal-emulator'], { stdio: 'ignore' });
    return execFileSync(...(WINDOWS ? ['where', ['claude.exe']] : ['which', ['claude']]), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split(/\r?\n/)[0].trim() || null;
  } catch { return null; }
}

// False only when Claude Code clearly says that nobody is signed in.
function claudeCodeSignedIn(exe) {
  const run = spawnSync(exe, ['auth', 'status'], { encoding: 'utf8', timeout: 10000, windowsHide: true, env: childEnv() });
  try { return JSON.parse(run.stdout).loggedIn !== false; } catch { return true; }
}

const q = encodeURIComponent;
const DESTINATIONS = {
  'claude-code': { name: 'Claude Code', find: findClaudeCode, max: 30000 },
  'claude-chat': { name: 'Claude app, new chat', find: () => linkCommand('claude'), max: 14000, link: (p) => `claude://claude.ai/new?surface=chat&q=${q(p)}` },
  'claude-app-code': { name: 'Claude app, Code tab', find: () => linkCommand('claude'), max: 14000, link: (p, dir) => `claude://code/new?folder=${q(dir)}&q=${q(p)}` },
  antigravity: { name: 'Antigravity', find: () => linkCommand('antigravity'), max: 14000, link: (p) => `antigravity://open?prompt=${q(p)}` },
};

function childEnv() {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.CLAUDECODE;
  return env;
}

const launch = (exe, args, options = {}) => new Promise((resolve, reject) => {
  const child = spawn(exe, args, { detached: true, stdio: 'ignore', env: childEnv(), ...options });
  child.once('error', (err) => reject(new UserError(`Could not open it: ${err.message}`, 500)));
  child.once('spawn', () => { child.unref(); resolve(); });
});

async function send(body) {
  const dest = Object.hasOwn(DESTINATIONS, body.destination) && DESTINATIONS[body.destination];
  if (!dest) throw new UserError('Pick where to send the prompt.');
  const prompt = String(body.prompt || '').trim();
  if (!prompt) throw new UserError('There is no prompt to send yet.');
  const found = dest.find();
  if (!found) throw new UserError(`${dest.name} was not found on this computer.`);
  const tooLong = new UserError(`This prompt is too long to send to ${dest.name} directly. Copy and paste it instead.`);
  if (prompt.length > dest.max) throw tooLong;

  const project = getProject(String(body.projectId));
  let dir = project.folder;
  if (dir && !fs.existsSync(dir)) throw new UserError(`The project folder "${dir}" no longer exists. Update it in the project.`);
  if (!dir) {
    dir = projectFile(project.id, 'workspace');
    fs.mkdirSync(dir, { recursive: true });
  }

  if (dest.link) {
    const url = dest.link(prompt, dir);
    if (url.length > 31000) throw tooLong;
    const [exe, ...args] = found;
    await launch(exe, args.map((arg) => arg.replace('%1', () => url)));
  } else {
    if (!claudeCodeSignedIn(found)) throw new UserError('Claude Code is not signed in yet. Open a terminal, run "claude auth login" once, then send again. Your prompt is still here.');
    const file = path.join(os.tmpdir(), `prompt-compiler-${Date.now()}.txt`);
    fs.writeFileSync(file, prompt);
    const start = [process.execPath, __filename, '--run-claude', file, found];
    if (!WINDOWS) {
      if (process.platform === 'linux') await launch('x-terminal-emulator', ['-e', ...start], { cwd: dir });
      else {
        const quote = (text) => `'${text.replace(/'/g, "'\\''")}'`;
        const script = file.replace(/txt$/, 'command');
        fs.writeFileSync(script, `#!/bin/sh\nrm -- "$0"\ncd ${quote(dir)} && exec ${start.map(quote).join(' ')}\n`, { mode: 0o755 });
        await launch('open', [script]);
      }
      return { ok: true };
    }
    const command = `start "Claude Code" "${process.execPath}" "${__filename}" --run-claude "${file}" "${found}"`;
    await launch('cmd.exe', ['/d', '/s', '/c', `"${command}"`], { cwd: dir, windowsVerbatimArguments: true, windowsHide: true, detached: false });
  }
  return { ok: true };
}

// ---------- HTTP ----------

const STATIC = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'] };
// The page may only load and contact this server, and no other site may frame it.
const PAGE_RULES = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src data:; frame-ancestors 'none'; base-uri 'none'";
const ALLOWED_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 2_000_000) throw new UserError('That is too much text.', 413);
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
  catch { throw new UserError('Invalid request.'); }
}

async function route(req, res, signal) {
  const { pathname } = new URL(req.url, URL_HOME);
  const json = (data, status = 200) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  };

  // Other websites must not be able to reach this server through the browser.
  if (!ALLOWED_HOSTS.has(req.headers.host)) throw new UserError('Forbidden.', 403);
  if (req.method !== 'GET') {
    const { origin } = req.headers;
    if (origin && !ALLOWED_HOSTS.has(origin.replace(/^http:\/\//, ''))) throw new UserError('Forbidden.', 403);
    if (!/^application\/json/.test(req.headers['content-type'] || '')) throw new UserError('Expected JSON.', 415);
  }

  if (req.method === 'GET' && STATIC[pathname]) {
    const [file, type] = STATIC[pathname];
    res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store', 'Content-Security-Policy': PAGE_RULES });
    return res.end(fs.readFileSync(path.join(__dirname, file)));
  }

  const [, api, resource, id, sub, entryId] = pathname.split('/');
  if (api !== 'api') throw new UserError('Not found.', 404);
  const call = `${req.method} ${resource}${id ? '/:id' : ''}${sub ? `/${sub}` : ''}${entryId ? '/:entry' : ''}`;

  switch (call) {
    case 'GET status':
      return json({ destinations: Object.entries(DESTINATIONS).map(([key, d]) => ({ id: key, name: d.name, available: Boolean(d.find()) })) });
    case 'GET models': return json(await allModels());
    case 'GET freellmapi': return json(await cloud.status());
    case 'POST freellmapi': {
      const { key } = await readBody(req);
      try {
        return json(await cloud.connect(key));
      } catch (err) { throw err instanceof cloud.CloudError ? new UserError(err.message, 400) : err; }
    }
    case 'GET health': return json(await health());
    case 'POST translate': {
      const body = await readBody(req);
      try { return json(await translate(body, signal)); }
      catch (err) {
        if (signal.aborted) throw err;
        if (!(err instanceof UserError)) console.error(err);
        return json({ status: 'error', error: err.message }, err.status || 500);
      }
    }
    case 'GET settings': return json(getConfig());
    case 'PUT settings': return json(saveConfig(await readBody(req)));
    case 'GET skills': return json(skills.status(skillOptions()));
    case 'POST skills': {
      const { action, tool } = await readBody(req);
      if (!['install', 'remove'].includes(action)) throw new UserError('Unknown action.');
      const tools = tool === 'all' ? Object.keys(skills.TOOLS) : [tool];
      if (!tools.every((t) => Object.hasOwn(skills.TOOLS, t))) throw new UserError('Unknown AI.');
      const problems = [];
      for (const t of tools) {
        try { skills[action](t, skillOptions()); }
        catch (err) { problems.push(err.message); }
      }
      return json({ tools: skills.status(skillOptions()), problems });
    }
    case 'GET projects': return json(listProjects());
    case 'POST projects': return json(createProject(await readBody(req)));
    case 'PUT projects/:id': {
      getProject(id);
      const project = cleanProject(await readBody(req));
      writeJson(projectFile(id, 'project.json'), project);
      return json({ ...project, id });
    }
    case 'GET projects/:id/history': return json(readJson(projectFile(id, 'history.json'), []));
    case 'PUT projects/:id/history/:entry': {
      const { prompt } = await readBody(req);
      const history = readJson(projectFile(id, 'history.json'), []);
      const entry = history.find((h) => h.id === entryId);
      if (!entry) throw new UserError('That history item no longer exists.', 404);
      entry.prompt = String(prompt || '');
      writeJson(projectFile(id, 'history.json'), history);
      return json(entry);
    }
    case 'POST clarify': return json(await clarify(await readBody(req), signal));
    case 'POST send': return json(await send(await readBody(req)));
    case 'POST compile': {
      const body = await readBody(req);
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' });
      const emit = (event) => res.write(`${JSON.stringify(event)}\n`);
      try { await compile(body, signal, emit); }
      catch (err) { if (!signal.aborted) emit({ type: 'error', text: err.message }); }
      return res.end();
    }
    default: throw new UserError('Not found.', 404);
  }
}

const server = http.createServer((req, res) => {
  const abort = new AbortController();
  res.on('close', () => { if (!res.writableFinished) abort.abort(); });
  route(req, res, abort.signal).catch((err) => {
    if (abort.signal.aborted) return;
    if (!(err instanceof UserError)) console.error(err);
    if (res.headersSent) return res.end();
    res.writeHead(err.status || 500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: err.message }));
  });
});

const openBrowser = () => {
  if (!process.argv.includes('--open')) return;
  const [exe, args] = WINDOWS ? ['cmd.exe', ['/c', 'start', '', URL_HOME]]
    : [process.platform === 'darwin' ? 'open' : 'xdg-open', [URL_HOME]];
  spawn(exe, args, { stdio: 'ignore', windowsHide: true }).on('error', () => console.log(`Open ${URL_HOME} in your browser.`));
};

server.on('error', async (err) => {
  if (err.code !== 'EADDRINUSE') throw err;
  const other = await fetch(`${URL_HOME}/api/health`).then((r) => r.json()).catch(() => ({}));
  if (other.app === 'prompt-compiler') {
    console.log('The translator is already running. Opening it.');
    openBrowser();
  } else {
    console.error(`Port ${PORT} is in use by another program. Close it, or set PORT to another number.`);
    process.exitCode = 1;
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Local Prompt Translator is running at ${URL_HOME}\nClose this window to stop it.`);
  openBrowser();
  saveConfig({});   // drops settings from older versions
  const updated = skills.sync(skillOptions());
  if (updated.length) console.log(`Updated the installed commands for ${updated.join(', ')}.`);
});
