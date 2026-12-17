// Sends a request to the Local Prompt Translator and prints the result.
//   node translate.mjs --target claude            request on standard input
//   node translate.mjs --target claude --draft ID  answers on standard input
// Visual examples go below a line "VISUAL REFERENCES:" in the same text.
// The first line of the output is always "STATUS: ...". No dependencies.

const PORT = 4141;
const BASE = `http://127.0.0.1:${PORT}/api`;

const option = (name) => {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? process.argv[at + 1] : undefined;
};
const print = (...lines) => process.stdout.write(`${lines.join('\n')}\n`);

function offline(reason) {
  print('STATUS: offline', '[Translator offline or rate-limited — using your original prompt]',
    `HINT: ${reason} Check that FreeLLMAPI is running, or add a free backup key in it, such as Groq or OpenRouter.`);
}

async function call(route, seconds, body) {
  const res = await fetch(`${BASE}/${route}`, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(seconds * 1000),
  });
  return res.json();
}

async function main() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString('utf8').replace(/^﻿/, '').trim();
  const at = text.search(/^VISUAL REFERENCES:/m);
  const words = (at < 0 ? text : text.slice(0, at)).trim();
  const visual_references = at < 0 ? '' : text.slice(at).replace(/^VISUAL REFERENCES:/, '').trim();
  if (!text) return print('STATUS: empty', 'No text was received on standard input.');

  const health = await call('health', 2);
  if (!health.ok) return offline(health.error);

  const draft = option('draft');
  const result = await call('translate', health.max_wait_seconds, draft
    ? { draft_id: draft, answers: words, visual_references }
    : { raw_prompt: words, visual_references, cwd: option('cwd') || process.cwd(), target: option('target') });

  if (result.status === 'needs_clarification') {
    return print('STATUS: needs_clarification', `DRAFT: ${result.draft_id}`, `ROUND: ${result.round}`, '', JSON.stringify(result.questions, null, 2));
  }
  if (result.status === 'ready') {
    return print('STATUS: ready', `PROJECT: ${result.project}`, '', result.compiled_prompt);
  }
  return offline(result.error || 'The answer was not usable.');
}

main().catch((err) => {
  const code = err.cause?.code || err.cause?.errors?.[0]?.code || '';
  // A sandbox that forbids network access is not the same as a stopped app.
  if (['EPERM', 'EACCES', 'ENETUNREACH'].includes(code)) {
    return print('STATUS: blocked', `This shell may not connect to 127.0.0.1:${PORT} (${code}).`);
  }
  return offline(err.name === 'TimeoutError' ? 'It took too long.' : 'The translator app is not running. Start it with start.bat or start.command.');
});
