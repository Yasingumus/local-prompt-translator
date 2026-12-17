// Installs and removes the "t" and "tp" skills. It only ever touches folders that
// carry the MARK below, and only deletes files that it wrote itself.
const fs = require('fs');
const os = require('os');
const path = require('path');

const MARK = 'managed-by: local-prompt-translator';
const COMMANDS = ['t', 'tp'];
const SOURCE = path.join(__dirname, 'skills');

const TOOLS = {
  claude: { name: 'Claude Code', folder: ['.claude', 'skills'], prefix: '/' },
  antigravity: { name: 'Antigravity', folder: ['.gemini', 'config', 'skills'], prefix: '/' },
  codex: { name: 'Codex', folder: ['.agents', 'skills'], prefix: '$' },
};

const CODEX_POLICY = '# Run only when the user types the command.\npolicy:\n  allow_implicit_invocation: false\n';
const OWN_FILES = ['SKILL.md', 'translate.mjs', path.join('agents', 'openai.yaml')];

const folderOf = (tool, command) => path.join(os.homedir(), ...TOOLS[tool].folder, command);
const slashes = (file) => file.replace(/\\/g, '/');
const read = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } };

// The template has parts for one AI or one command: <!-- only NAME --> ... <!-- end -->.
// The parts for one AI can be inside a part for one command, so those go first.
function keepParts(text, names) {
  const part = (list) => new RegExp(`<!-- only (${list.join('|')}) -->\\n((?:(?!<!-- only )[\\s\\S])*?)<!-- end -->\\n`, 'g');
  for (const list of [Object.keys(TOOLS), COMMANDS]) text = text.replace(part(list), (_, name, inner) => (names.includes(name) ? inner : ''));
  return text;
}

function filesFor(tool, command, { port = 4141 } = {}) {
  const values = {
    '<command>': command,
    '<skill-folder>': slashes(folderOf(tool, command)),
    '<target>': tool,
    '<setup-guide>': slashes(path.join(__dirname, 'SETUP.md')),
  };
  const load = (file) => fs.readFileSync(path.join(SOURCE, file), 'utf8').replace(/\r\n/g, '\n');
  let skill = keepParts(load('template.md'), [tool, command]);
  for (const [from, to] of Object.entries(values)) skill = skill.replaceAll(from, () => to);
  const files = { 'SKILL.md': skill, 'translate.mjs': load('translate.mjs').replace(/const PORT = \d+;/, `const PORT = ${port};`) };
  if (tool === 'codex') files[path.join('agents', 'openai.yaml')] = CODEX_POLICY;
  return files;
}

// free: nothing there. ours: we wrote it. taken: something else uses this name.
function owner(dir) {
  const info = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (!info) return 'free';
  if (!info.isDirectory()) return 'taken';   // includes links to other folders
  // Without any of our file names in it, we can add ours and leave the rest alone.
  if (!OWN_FILES.some((file) => fs.existsSync(path.join(dir, file)))) return 'free';
  return read(path.join(dir, 'SKILL.md'))?.includes(MARK) ? 'ours' : 'taken';
}

function isCurrent(tool, command, options) {
  const wanted = filesFor(tool, command, options);
  return OWN_FILES.every((file) => read(path.join(folderOf(tool, command), file)) === (wanted[file] ?? null));
}

function toolState(tool, options) {
  const states = COMMANDS.map((command) => {
    const who = owner(folderOf(tool, command));
    if (who !== 'ours') return who;
    return isCurrent(tool, command, options) ? 'current' : 'old';
  });
  if (states.includes('taken')) return 'taken';
  if (states.every((s) => s === 'free')) return 'not_installed';
  return states.every((s) => s === 'current') ? 'installed' : 'outdated';
}

const status = (options) => Object.entries(TOOLS).map(([id, tool]) => ({
  id, name: tool.name, commands: COMMANDS.map((c) => tool.prefix + c), state: toolState(id, options),
  folder: path.dirname(folderOf(id, 't')),
}));

function install(tool, options) {
  const taken = COMMANDS.map((c) => folderOf(tool, c)).find((dir) => owner(dir) === 'taken');
  if (taken) throw new Error(`${TOOLS[tool].name}: ${taken} belongs to another skill, so nothing was changed there.`);
  for (const command of COMMANDS) write(tool, command, options);
}

function write(tool, command, options) {
  removeOwnFiles(folderOf(tool, command));
  for (const [file, text] of Object.entries(filesFor(tool, command, options))) {
    const full = path.join(folderOf(tool, command), file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  }
}

// Refreshes commands that are already installed. Never installs a command that is not there.
function sync(options) {
  const updated = [];
  for (const tool of Object.keys(TOOLS)) {
    const old = COMMANDS.filter((c) => owner(folderOf(tool, c)) === 'ours' && !isCurrent(tool, c, options));
    try { old.forEach((c) => write(tool, c, options)); } catch (err) { console.error(`Could not update ${TOOLS[tool].name}: ${err.message}`); continue; }
    if (old.length) updated.push(TOOLS[tool].name);
  }
  return updated;
}

function removeOwnFiles(dir) {
  if (owner(dir) !== 'ours') return;
  for (const file of OWN_FILES) fs.rmSync(path.join(dir, file), { force: true });
  // rmdir only removes empty folders, so files that someone added are kept.
  for (const folder of [path.join(dir, 'agents'), dir]) { try { fs.rmdirSync(folder); } catch { /* not empty, or not there */ } }
}

const remove = (tool) => COMMANDS.forEach((command) => removeOwnFiles(folderOf(tool, command)));

module.exports = { TOOLS, status, install, remove, sync };
