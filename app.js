const $ = (id) => document.getElementById(id);
const radio = (name) => document.querySelector(`input[name="${name}"]:checked`).value;

const TARGET_NAMES = { claude: 'Claude', antigravity: 'Google Antigravity', codex: 'Codex', general: 'any AI' };
const TARGET_DESTINATIONS = {
  claude: ['claude-code', 'claude-chat', 'claude-app-code', 'copy'],
  antigravity: ['antigravity', 'copy'],
  codex: ['copy'],
  general: ['copy', 'claude-code', 'claude-chat', 'claude-app-code', 'antigravity'],
};
const HINTS = {
  'claude-code': 'Opens a terminal in the project folder and Claude Code starts on the prompt right away. The first time in a folder, it asks whether you trust that folder.',
  'claude-chat': 'Opens a new chat with the prompt filled in. Press Enter there to send it.',
  'claude-app-code': 'Opens a new Code session with the prompt filled in. Press Enter there to send it.',
  antigravity: 'Opens a new conversation with the prompt filled in. Press Enter there to send it.',
  copy: 'Copies the prompt so you can paste it anywhere.',
};

const saved = JSON.parse(localStorage.getItem('settings') || '{}');
const settings = { auto: true, mode: 'deep', target: 'claude', projectId: '', destinations: {}, ...saved };
const save = () => localStorage.setItem('settings', JSON.stringify(settings));

let server = {};        // settings that the AI commands use too, kept by the local server
let models = null;      // the model list, see loadModels()
let tools = [];
let projects = [];
let destinations = [];
let questions = [];
let current = null;    // the history entry shown on the right
let running = null;    // AbortController while the model works
let saveTimer = 0;

// ---------- Helpers ----------

async function api(route, { method = 'GET', body, signal } = {}) {
  let res;
  try {
    res = await fetch(`/api/${route}`, { method, signal, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new Error('The app is not running. Open start.bat again, then reload this page.');
  }
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Something went wrong in the local server.');
  return res;
}
const getJson = async (...args) => (await api(...args)).json();

let messageTimer = 0;
function show(text, isError = false) {
  clearTimeout(messageTimer);
  $('message').querySelector('span').textContent = text;
  $('message').classList.toggle('error', isError);
  $('message').hidden = false;
  if (!isError) messageTimer = setTimeout(() => { $('message').hidden = true; }, 9000);
}
$('message').querySelector('button').onclick = () => { $('message').hidden = true; };

const guard = (fn) => async (...args) => {
  try { await fn(...args); } catch (err) { if (err.name !== 'AbortError') show(err.message, true); }
};

const project = () => projects.find((p) => p.id === $('project').value);

const fill = (select, options, value) => {
  select.replaceChildren(...options.map(([v, label, disabled]) => Object.assign(new Option(label, v), { disabled: Boolean(disabled) })));
  if (options.some(([v, , disabled]) => v === value && !disabled)) select.value = value;
};

// ---------- What the screen shows ----------

function render() {
  const target = radio('target');
  const deep = radio('mode') === 'deep';
  const busy = Boolean(running);
  const finish = $('auto').checked && $('destination').value !== 'copy' ? 'Compile & Send' : 'Compile Prompt';

  $('doneTitle').textContent = `Prompt for ${TARGET_NAMES[target]}`;
  $('start').textContent = deep ? (questions.length ? 'Ask again' : 'Ask me questions') : finish;
  $('start').classList.toggle('quiet', deep && questions.length > 0);
  $('start').classList.toggle('go', !(deep && questions.length > 0));
  $('skip').hidden = !deep;
  $('answer').textContent = finish;
  $('questions').hidden = !deep || !questions.length;
  $('destinationHint').textContent = HINTS[$('destination').value] || '';
  $('send').textContent = $('destination').value === 'copy' ? 'Copy' : 'Send';
  $('copy').hidden = $('destination').value === 'copy';
  $('working').hidden = $('stop').hidden = !busy;
  $('output').readOnly = busy;
  for (const id of ['start', 'skip', 'answer', 'project', 'editProject', 'newProject', 'model', 'openHistory', 'send', 'copy']) $(id).disabled = busy;
  for (const input of document.querySelectorAll('input[name="target"], input[name="mode"]')) input.disabled = busy;
}

function renderDestinations() {
  const target = radio('target');
  const options = TARGET_DESTINATIONS[target].map((id) => {
    if (id === 'copy') return ['copy', 'Clipboard'];
    const d = destinations.find((x) => x.id === id);
    return [id, d?.available ? d.name : `${d?.name || id} (not installed)`, !d?.available];
  });
  const firstUsable = options.find(([, , disabled]) => !disabled)[0];
  fill($('destination'), options, firstUsable);
  fill($('destination'), options, settings.destinations[target] || firstUsable);
  if (!$('destination').value) $('destination').value = firstUsable;
  render();
}

function renderQuestions(answers = []) {
  $('questions').querySelector('ol').replaceChildren(...questions.map((item, i) => {
    const set = document.createElement('fieldset');
    set.append(Object.assign(document.createElement('legend'), { textContent: item.question }));
    const given = [answers[i] || ''].flat();
    const labels = (item.options || []).map((o) => o.label);
    for (const option of item.options || []) {
      const label = Object.assign(document.createElement('label'), { className: 'option' });
      const input = Object.assign(document.createElement('input'), {
        type: item.multiSelect ? 'checkbox' : 'radio', name: `question${i}`, value: option.label, checked: given.includes(option.label),
      });
      const text = document.createElement('span');
      text.append(option.label, Object.assign(document.createElement('small'), { textContent: option.description }));
      label.append(input, text);
      set.append(label);
    }
    const own = Object.assign(document.createElement('textarea'), {
      id: `own${i}`, className: 'field', rows: 1, value: given.filter((a) => !labels.includes(a)).join(', '),
      placeholder: item.expectsVisualUpload ? 'Links to examples. Add screenshots in the AI chat, next to the prompt.' : 'Or in your own words',
    });
    own.setAttribute('aria-label', `Your own answer to: ${item.question}`);
    set.append(own);
    const li = document.createElement('li');
    li.append(set);
    return li;
  }));
  render();
}

const answerTo = (i) => [...document.querySelectorAll(`input[name="question${i}"]:checked`)].map((el) => el.value)
  .concat($(`own${i}`).value.trim()).filter(Boolean).join(', ');

const INVITED = '- Screenshots or clips that the user adds to this chat';

// What to say about visual examples in the prompt, if the user picked the first choice or gave links.
function visualReferences() {
  const i = questions.findIndex((q) => q.expectsVisualUpload);
  if (i < 0) return '';
  const invited = document.querySelector(`input[name="question${i}"]`)?.checked;
  const links = $(`own${i}`).value.trim();
  return [invited && INVITED, links && `- ${links}`].filter(Boolean).join('\n');
}

function clearWork() {
  questions = [];
  current = null;
  $('output').value = '';
  showWriter();
  renderQuestions();
}

// ---------- Clarify and compile ----------

const request = () => {
  if (!$('idea').value.trim()) { $('idea').focus(); throw new Error('Write your idea first.'); }
  if (!models?.connected) { openConnect(); throw new Error('Connect FreeLLMAPI first.'); }
  return { projectId: $('project').value, idea: $('idea').value, target: radio('target') };
};

async function work(fn) {
  if (running) return;
  running = new AbortController();
  render();
  try { await fn(running.signal); }
  finally { running = null; render(); }
}

const ask = guard(async () => {
  const body = request();
  await work(async (signal) => {
    const result = await getJson('clarify', { method: 'POST', body, signal });
    questions = result.questions;
    renderQuestions();
    if (result.notices.length) show(result.notices.join('\n'));
  });
  $('questions').querySelector('input')?.focus();
  $('questions').scrollIntoView({ block: 'start' });
  if (!questions.length) show('Your request is already clear. You can compile it now.');
});

const compile = guard(async (useAnswers) => {
  const answers = useAnswers ? questions.map((item, i) => ({ ...item, answer: answerTo(i) })) : [];
  const body = { ...request(), answers, visual_references: useAnswers ? visualReferences() : '' };
  await flushEdit();
  let finished = null;
  const notices = [];
  await work(async (signal) => {
    current = null;
    $('output').value = '';
    $('writtenBy').hidden = true;
    const res = await api('compile', { method: 'POST', body, signal });
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        const event = JSON.parse(line);
        if (event.type === 'token') {
          const out = $('output');
          const atEnd = out.scrollHeight - out.scrollTop - out.clientHeight < 40;
          out.value += event.text;
          if (atEnd) out.scrollTop = out.scrollHeight;
        } else if (event.type === 'restart') $('output').value = '';
        else if (event.type === 'notice') notices.push(event.text);
        else if (event.type === 'error') throw new Error(event.text);
        else if (event.type === 'done') finished = event;
      }
    }
    if (!finished) throw new Error('The connection to the local server stopped before the prompt was finished.');
    current = finished.entry;
    $('output').value = current.prompt;
    showWriter();
  });
  if (notices.length) show(notices.join('\n'));
  const addsPictures = body.visual_references.startsWith(INVITED);
  if (addsPictures) notices.unshift('Add your screenshots in the chat before you press Enter.');
  if (!$('auto').checked || finished.cutOff || $('destination').value === 'copy') return;
  if (addsPictures && $('destination').value === 'claude-code') {
    show('Not sent yet, because Claude Code starts right away and you want to add screenshots. Choose another app under Send to, or press Send to go without them.');
  } else await send(notices);
});

function showWriter() {
  $('writtenBy').hidden = !current?.model;
  $('writtenBy').textContent = current?.model ? `Written by ${current.model}` : '';
}

// ---------- Send, copy, edit ----------

async function copyPrompt() {
  if (!$('output').value.trim()) throw new Error('There is no prompt to copy yet.');
  await navigator.clipboard.writeText($('output').value);
  show('Prompt copied.');
}

async function send(notices = []) {
  const destination = $('destination').value;
  if (destination === 'copy') return copyPrompt();
  await flushEdit();
  await api('send', { method: 'POST', body: { projectId: $('project').value, destination, prompt: $('output').value } });
  const name = $('destination').selectedOptions[0].textContent;
  const next = destination === 'claude-code' ? 'It is starting in a new window.' : 'Press Enter there to send it.';
  show([`Opened in ${name}. ${next}`, ...notices].join('\n'));
}

async function flushEdit() {
  clearTimeout(saveTimer);
  if (!current || current.prompt === $('output').value) return;
  const entry = current;
  entry.prompt = $('output').value;
  await api(`projects/${entry.projectId || $('project').value}/history/${entry.id}`, { method: 'PUT', body: { prompt: entry.prompt } });
}

$('output').oninput = () => { clearTimeout(saveTimer); saveTimer = setTimeout(guard(flushEdit), 700); };

// ---------- Projects ----------

async function loadProjects(selectId) {
  projects = await getJson('projects');
  fill($('project'), projects.map((p) => [p.id, p.name]), selectId);
  settings.projectId = $('project').value;
  save();
}

function editProject(project) {
  const dialog = $('projectDialog');
  const form = dialog.querySelector('form');
  $('projectTitle').textContent = project ? 'Edit project' : 'New project';
  for (const field of form.querySelectorAll('.field')) field.value = project?.[field.name] || '';
  form.onsubmit = guard(async (event) => {
    if (event.submitter?.value === 'cancel') return;
    event.preventDefault();
    const body = Object.fromEntries(new FormData(form));
    let result;
    try {
      result = await getJson(project ? `projects/${project.id}` : 'projects', { method: project ? 'PUT' : 'POST', body });
    } catch (err) { alert(err.message); return; }
    dialog.close();
    if (!project) { await flushEdit(); clearWork(); }
    await loadProjects(result.id);
    show('Project saved.');
  });
  dialog.showModal();
}

$('editProject').onclick = () => editProject(project());
$('newProject').onclick = () => editProject(null);
$('project').onchange = guard(async () => {
  const next = $('project').value;
  $('project').value = settings.projectId;   // save edits to the project they belong to
  await flushEdit();
  $('project').value = settings.projectId = next;
  save();
  clearWork();
});

// ---------- History ----------

$('openHistory').onclick = guard(async () => {
  await flushEdit();
  const history = await getJson(`projects/${$('project').value}/history`);
  $('historyTitle').textContent = `History for ${$('project').selectedOptions[0].textContent}`;
  $('historyList').replaceChildren(...history.map((entry) => {
    const button = document.createElement('button');
    const title = Object.assign(document.createElement('strong'), { textContent: entry.idea });
    const when = new Date(entry.date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
    button.append(title, `For ${TARGET_NAMES[entry.target]}, ${when}`);
    button.onclick = () => {
      $('historyDialog').close();
      current = entry;
      questions = entry.answers;
      $('idea').value = entry.idea;
      $('output').value = entry.prompt;
      showWriter();
      document.querySelector(`input[name="target"][value="${entry.target}"]`).checked = true;
      renderQuestions(entry.answers.map((a) => a.answer));
      renderDestinations();
    };
    return button;
  }));
  if (!history.length) $('historyList').textContent = 'Nothing yet. Prompts you compile for this project are kept here.';
  $('historyDialog').showModal();
});

// ---------- Controls ----------

const start = () => (radio('mode') === 'deep' ? ask() : compile(false));
$('start').onclick = start;
$('skip').onclick = () => compile(false);
$('answer').onclick = () => compile(true);
$('send').onclick = guard(() => send());
$('copy').onclick = guard(copyPrompt);
$('stop').onclick = () => running?.abort();

$('idea').onkeydown = (e) => { if (e.ctrlKey && e.key === 'Enter') start(); };
$('questions').onkeydown = (e) => { if (e.ctrlKey && e.key === 'Enter') compile(true); };

for (const name of ['target', 'mode']) {
  for (const input of document.querySelectorAll(`input[name="${name}"]`)) {
    input.checked = input.value === settings[name];
    input.onchange = () => { settings[name] = input.value; save(); renderDestinations(); };
  }
}
$('destination').onchange = () => { settings.destinations[radio('target')] = $('destination').value; save(); render(); };
$('auto').checked = settings.auto;
$('auto').onchange = () => { settings.auto = $('auto').checked; save(); render(); };
const saveServer = async (changes) => { server = await getJson('settings', { method: 'PUT', body: changes }); };

// ---------- Models and settings ----------

function renderModels() {
  const { connected, presets, models: list } = models;
  const known = [...presets, ...list].some((m) => m.id === server.model);
  const groups = [
    ['FreeLLMAPI picks the model', presets],
    ['Models', [...(known ? [] : [{ id: server.model, name: server.model }]), ...list]],
  ];
  $('model').replaceChildren(...groups.filter(([, options]) => options.length).map(([label, options]) => {
    const group = Object.assign(document.createElement('optgroup'), { label });
    group.append(...options.map((m) => new Option(m.name, m.id)));
    return group;
  }));
  if (!connected) $('model').replaceChildren(new Option('Not connected', ''));
  else $('model').value = server.model;
  render();
}

async function loadModels() { models = await getJson('models'); renderModels(); }

$('model').onchange = guard(() => saveServer({ model: $('model').value }));

$('openSettings').onclick = guard(async () => {
  $('webSearch').checked = server.webSearch;
  const { connected, preview, running } = await getJson('freellmapi');
  $('keyStatus').textContent = connected ? `FreeLLMAPI key: ${preview}${running ? '' : ' (FreeLLMAPI is not running)'}` : 'FreeLLMAPI is not connected.';
  $('changeKey').textContent = connected ? 'Change Key' : 'Connect';
  $('settingsDialog').showModal();
});
$('settingsDialog').querySelector('form').onsubmit = guard(async () => {
  await saveServer({ webSearch: $('webSearch').checked });
  const geminiPicked = /gemini/i.test(server.model);
  show(server.webSearch && !geminiPicked ? 'Settings saved. Web Search starts working when you pick a Gemini model.' : 'Settings saved.');
});
$('changeKey').onclick = () => { $('settingsDialog').close(); openConnect(); };

// ---------- Connect FreeLLMAPI ----------

let connecting = false;

function connectStatus(text, kind = '') {
  $('connectStatus').textContent = text;
  $('connectStatus').className = kind;
}

function showKey(visible) {
  $('key').type = visible ? 'text' : 'password';
  $('showKey').textContent = visible ? 'Hide' : 'Show';
}

async function openConnect() {
  if ($('connectDialog').open) return;
  $('key').value = '';
  showKey(false);
  connectStatus('');
  $('connectDialog').showModal();
  $('key').focus();
  const { running } = await getJson('freellmapi').catch(() => ({ running: true }));
  if (!running && !$('connectStatus').textContent) connectStatus('FreeLLMAPI is not running yet. Open it first.');
}

$('connectDialog').onclose = () => { $('key').value = ''; };
$('showKey').onclick = () => { showKey($('key').type === 'password'); $('key').focus(); };
$('notNow').onclick = () => $('connectDialog').close();
$('connectDialog').querySelector('form').onsubmit = async (event) => {
  event.preventDefault();
  if (connecting) return;
  connecting = $('connect').disabled = true;
  connectStatus('Finding FreeLLMAPI and testing the key...');
  try {
    const result = await getJson('freellmapi', { method: 'POST', body: { key: $('key').value } });
    $('key').value = '';
    showKey(false);
    await loadModels();
    if (result.works) {
      connectStatus(`Connected! ${result.via} answered.`, 'good');
      setTimeout(() => $('connectDialog').close(), 2500);
    } else {
      connectStatus(`The key works and is saved, but the test message failed. ${result.problem}`, 'bad');
    }
  } catch (err) { connectStatus(err.message, 'bad'); }
  connecting = $('connect').disabled = false;
};

// ---------- AI commands ----------

const STATES = { installed: 'Installed', not_installed: 'Not Installed', outdated: 'Update available', taken: 'Name already in use' };

function renderTools() {
  $('tools').replaceChildren(...tools.map((tool) => {
    const on = tool.state === 'installed' || tool.state === 'outdated';
    const li = Object.assign(document.createElement('li'), { className: on ? 'on' : '', title: tool.folder });
    const toggle = Object.assign(document.createElement('button'), { className: 'toggle', disabled: tool.state === 'taken' });
    toggle.setAttribute('role', 'switch');
    toggle.setAttribute('aria-checked', on);
    toggle.setAttribute('aria-label', `${tool.commands.join(' and ')} in ${tool.name}`);
    toggle.onclick = guard(() => changeTools(on ? 'remove' : 'install', tool.id));
    const text = document.createElement('p');
    text.append(`${tool.name} `, Object.assign(document.createElement('small'), { textContent: `${STATES[tool.state]}: ${tool.commands.join(' ')}` }));
    li.append(toggle, text);
    return li;
  }));
  const usable = tools.filter((tool) => tool.state !== 'taken');
  const all = usable.length > 0 && usable.every((tool) => tool.state === 'installed');
  $('installAll').textContent = all ? 'Remove All' : usable.some((tool) => tool.state === 'outdated') ? 'Update All' : 'Install All';
  $('installAll').disabled = !usable.length;
}

const loadTools = async () => { tools = await getJson('skills'); renderTools(); };

async function changeTools(action, tool) {
  $('installAll').disabled = true;
  const result = await getJson('skills', { method: 'POST', body: { action, tool } });
  tools = result.tools;
  renderTools();
  if (result.problems.length) show(result.problems.join('\n'), true);
  else if (action === 'install') show('Installed. Start a new chat in that AI, then type /t or /tp and your idea. In Codex, type $t or $tp.');
  else show('Removed.');
}

$('installAll').onclick = guard(() => changeTools($('installAll').textContent === 'Remove All' ? 'remove' : 'install', 'all'));
window.addEventListener('focus', () => loadTools().catch(() => {}));
for (const input of document.querySelectorAll('input[name="strictness"]')) input.onchange = guard(() => saveServer({ strictness: input.value }));

render();
guard(async () => {
  ({ destinations } = await getJson('status'));
  renderDestinations();
  server = await getJson('settings');
  document.querySelector(`input[name="strictness"][value="${server.strictness}"]`).checked = true;
  await loadTools();
  await loadProjects(settings.projectId);
  await loadModels();
  if (!models.connected) openConnect();
  else if (models.error) show(models.error, true);
})();
