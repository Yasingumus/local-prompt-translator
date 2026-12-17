// The instructions for the model. Edit freely, then restart the app.
//
// The system message holds the fixed rules first and the project after them, so that
// services with a prompt cache can reuse it.

const PROJECT_FIELDS = [
  // [key, label, most characters sent to the model], about 600 tokens in total
  ['name', 'Name', 80],
  ['overview', 'Overview', 600],
  ['stack', 'Tech stack and tools', 450],
  ['rules', 'Rules and constraints', 900],
  ['focus', 'Current focus', 370],
];
const MAX_SHEET = 2400;

const ORIGINAL_NOTE = "These are the user's own words. If anything above contradicts them, follow the user's words.";
const ORIGINAL_HEADING = (text) => `## Original Request\n${ORIGINAL_NOTE}\n\n${text}`;

const TARGETS = {
  claude: {
    name: 'Claude',
    start: '<context>',   // anything the model writes before this is dropped
    format: `Use these XML tags, in this order, each with a closing tag.
<context> background, and why the task matters
<task> the goal, with numbered steps if order matters
<constraints> limits, rules and assumptions
<output_format> the form, length and structure of the answer`,
    original: (text) => `<original_request>\n${ORIGINAL_NOTE}\n\n${text}\n</original_request>`,
  },
  antigravity: {
    name: 'Google Antigravity',
    start: '## Goal',
    format: `Write a task brief for a coding agent, using these Markdown headings.
## Goal
One or two sentences on the end result.
## Context
The relevant stack and current state.
## Scope
What to change and what to leave alone. List every file involved as a bullet
starting with @. Use @path if the user named the file. Otherwise use a
placeholder in square brackets that describes it, such as @[login component].
## Requirements
Testable bullets, including any assumptions.
## Verification
Commands or browser checks that prove it works, and the expected result.`,
    original: ORIGINAL_HEADING,
  },
  codex: {
    name: 'OpenAI Codex',
    start: '## Objective',
    format: `Write a terse engineering spec in the imperative ("Add", "Return", "Reject").
No background story and no politeness. Use these Markdown headings.
## Objective
One sentence.
## Target Files/Scope
Files the user named, or a short description of where to look. Say what must
not change.
## Acceptance Criteria
Bullets that can each be checked as true or false.
## Verification Commands
Shell or test commands to run. If the project's commands are unknown, say to
find and run the project's own test command. Never invent script names.
## Constraints
Limits, rules and assumptions.`,
    original: ORIGINAL_HEADING,
  },
  general: {
    name: 'an AI assistant',
    format: `Write concise Markdown. Put the goal first, then context, requirements and the
desired output. Use only the headings the content needs.`,
    original: ORIGINAL_HEADING,
  },
};

const shorten = (text, max) => {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 2);
  const at = Math.max(cut.lastIndexOf('\n'), cut.lastIndexOf(' '));
  return `${cut.slice(0, at > max / 2 ? at : undefined).trimEnd()} …`;
};

// Returns the short project description that is sent to the model.
function projectSheet(project) {
  let trimmed = false;
  const lines = [];
  for (const [key, label, max] of PROJECT_FIELDS) {
    const text = String(project[key] || '').trim();
    if (!text) continue;
    if (text.length > max) trimmed = true;
    lines.push(`${label}: ${shorten(text, max)}`);
  }
  return { text: lines.length > 1 ? lines.join('\n') : '', trimmed };
}

const fileSheet = (fileName, text) => ({
  text: shorten(`From the project's ${fileName}:\n${text.trim()}`, MAX_SHEET),
  trimmed: text.length > MAX_SHEET,
});

const systemPrompt = (sheet) => `You turn a user's rough request into a finished prompt for another AI.
You never carry out the request yourself. Each message gives you one job: either
judge whether the request is clear, or write the prompt.

Rules for writing a prompt:
- Keep every requirement, name, number and path the user gave.
- Keep the exact meaning of every limit, including what it applies to. "20 per
  day" is a running total for the day, not a limit on one order. If a limit is
  a running total, say that the total has to be tracked.
- Include only the project details that matter for this task.
- The user's answers override the request, and the request overrides the project.
- Never invent facts, file names or requirements. If a gap matters, list it as
  an assumption inside the prompt.
- Ask for the finished result itself. "Make an app" means build it, not write a plan
  for it. Ask for a plan, outline or roadmap only if the user did.
- Use direct, specific instructions. Leave out filler and role-play openers.

Rules for asking questions:
- Each question settles one decision that changes the result. Skip what the request or
  the project already says.
- Offer choices that are concrete and really different, made for this exact subject.
  Never ask an open question such as "What content should be included?".

Always write in the language of the user's request. Use plain words.

<project>
${sheet || '(No project details.)'}
</project>`;

const RECOMMENDED = '(Recommended) ';

// How many questions to ask for each size of request: [fewest, most].
const STRICTNESS = {
  often: { small: [1, 3], medium: [4, 5], big: [6, 8] },
  balanced: { small: [0, 3], medium: [3, 5], big: [5, 8] },
  minimal: { small: [0, 1], medium: [0, 3], big: [3, 5] },
};

const wrap = (idea) => `<request>\n${idea}\n</request>`;

// Claude Code, Antigravity and Codex write files themselves, so a site builder or a plan is no use.
const agentNote = (target) => (target === 'general' ? '' : `
${TARGETS[target].name} is a coding agent: it creates and edits the files of the project itself.`);

const QUESTION_RULES = `Every question has:
- "header": a label of at most 12 characters.
- "question": one clear sentence.
- "options": always 3 or 4 choices, never 2. Each has a "label" (the choice itself, at most 8 words) and
  a "description" (what it means or why, at most 18 words). Put the best choice first,
  start its label with "(Recommended) ", and let its description say why. Do not add
  "Other", "Not sure" or "You decide": the user can always type an own answer.
- "multiSelect": true if several choices can be combined, such as pages or features.
- "expectsVisualUpload": true only for the question about visual examples. That question
  also has an "invite": the choice to paste screenshots, links or clips next. Its "options"
  are 2 or 3 real looks that fit the subject, without "(Recommended)".`;

const interviewTask = (idea, target, strictness, visuals, earlier = null) => {
  const { small, medium, big } = STRICTNESS[strictness];
  return `Job: interview the user, so that ${TARGETS[target].name} can build exactly what they have in mind.${agentNote(target)}

First pick the "scope" of the request:
- "question": it only asks for an answer, an explanation or a translation.
- "small": a fix, a tweak or a change of wording in something that exists, or a short
  simple text.
- "medium": one new part, such as a form, a page, a search, dark mode, a script or a
  document, also when it is added to something that exists.
- "big": something new and whole, such as a website, app, game, shop or brand.

Then write the questions:
- question: none.
- small: ${small.join(' to ')}, sharp and technical, and only if the work could go wrong without
  the answer. Ask nothing if the request is definite.
- medium: ${medium.join(' to ')}, on behaviour, edge cases, data and state, and limits.
- big: ${big.join(' to ')}. Go through these topics in this order, with one question for each topic
  that the request leaves open, the most important ones first if there is no room for all:
  1. Goal: what it must achieve, and for which people or what kind of brand
  2. Visual examples and style, including motion
  3. Pages and main features
  4. Content: where the texts, pictures, prices and logo come from
  5. Technology and hosting${target === 'general' ? '' : ', only with choices that are written as code, never a site builder'}
  6. Limits: what it must not be, do or cost
A short request such as "make a website" leaves every topic open. Only a request that
already settles topics gets fewer questions than the lowest number above.

${QUESTION_RULES}

Set "visual" to true if the request is about a website, app, screen, design, branding,
video or animation.${visuals ? '\nThe user already gave visual examples, so do not ask for them.' : ` If so, and the scope is medium or big, include exactly one question
that asks for visual examples, with the "invite".`}

Answer with JSON only. This example is about another subject:
{"scope":"big","visual":true,"questions":[
{"header":"Look","question":"Do you have screenshots, websites or animations that show the look you want for the pottery studio?","multiSelect":false,"expectsVisualUpload":true,"invite":{"label":"Yes, I will paste them next","description":"The surest way to match the layout, colours and feel in your head"},"options":[
{"label":"Earthy and handmade","description":"Clay tones, rough paper texture and large photos of hands at work"},
{"label":"Quiet gallery","description":"White space, small type, and one piece shown at a time"}]},
{"header":"Main goal","question":"What should a visitor do first on the site?","multiSelect":false,"expectsVisualUpload":false,"options":[
{"label":"(Recommended) Book a class","description":"Classes fill the studio every week, so the date picker goes on top"},
{"label":"Buy finished pieces","description":"Opens on a shop with prices and shipping"},
{"label":"Visit the studio","description":"Opens on the address, hours and a map"}]}]}

${visuals ? `<visual_examples>\n${visuals}\n</visual_examples>\n\n` : ''}${wrap(idea)}${earlier ? `

These questions are already there: ${earlier.map((q) => q.header).join(', ') || 'none'}.
Write only questions on the topics that are still missing.` : ''}`;
};

const answersText = (answers) => answers
  .map((a) => `${a.header || a.question}: ${[a.answer].flat().filter(Boolean).join(', ') || `(not answered, use "${a.options?.[0]?.label || 'a sensible choice'}")`}`)
  .join('\n').replaceAll(RECOMMENDED, '');

// Names only the default of each question. Models put choices in the prompt that the user
// saw but did not pick.
const roundsText = (rounds) => rounds.map(({ questions, reply }) => {
  const asked = questions.map((q) => `- ${q.header}: ${q.question}${q.options?.length && !q.expectsVisualUpload ? ` (only if not answered: ${q.options[0].label.replace(RECOMMENDED, '')})` : ''}`);
  return `<questions>\n${asked.join('\n')}\n</questions>\n<answers>\n${reply}\n</answers>`;
}).join('\n\n');

const followUpTask = (idea, target, rounds) => `Job: decide if the user's answers need a second, short round of questions.

Ask 2 to 4 more questions only if an answer added a large new part, such as online
orders, payments, user accounts, bookings, an admin area or a database, and choices that
decide how ${TARGETS[target].name} must build that part are still open. Ask only about that
part. Never repeat a question. In every other case return an empty list.

${QUESTION_RULES}

Answer with JSON only: {"questions":[{"header":"...","question":"...","multiSelect":false,"expectsVisualUpload":false,"options":[{"label":"(Recommended) ...","description":"..."}]}]}

${wrap(idea)}

${roundsText(rounds)}`;

// rounds is a list of { questions, reply }.
// Small models skip what is not in the format, so a large build gets its parts spelled out.
const MAIN_PART = { claude: '<task>', antigravity: '## Requirements', codex: '## Acceptance Criteria', general: 'the main section' };
const bigParts = (target, visuals) => `This is a large build, so the prompt needs 500 to 800 words. Inside ${MAIN_PART[target]}, write all of
these parts, each with its name in bold and its own bullets:
**Pages**: for every page or screen, its sections from top to bottom, what each shows, with
example texts or items that fit the subject, and its main button.
**Features**: for every feature, what the user does step by step, what the screen shows
after each step, and what happens when something is empty or wrong.
**Look**: ${visuals ? 'what to take over from the visual examples: layout, colours, type, spacing and motion.'
    : 'the mood, 3 to 5 colours with hex codes and where each is used, two named fonts, the style of the pictures, and the motion.'}
**Phones and accessibility**: what changes on a small screen, contrast, keyboard use.
**Checks**: 5 things to try in the finished result, each with what must happen.
Leave out a part only if the result has nothing of the kind, like the look of a script.`;

function compileTask(idea, target, rounds = [], visuals = '') {
  const big = rounds[0]?.questions.length >= 5;   // only a new website, app or other large build gets that many
  const extra = [
    rounds.length && `${roundsText(rounds)}

Turn every answer into concrete requirements. Where a question was not answered, use its
default and list that as an assumption.`,
    visuals && `<visual_examples>\n${visuals}\n</visual_examples>\nThe AI can see these examples. Tell it to follow them for everything visual.`,
  ].filter(Boolean).map((part) => `\n\n${part}`).join('');
  return `Job: write the prompt for ${TARGETS[target].name}.
Output only the prompt: no introduction, commentary or surrounding code fence.${agentNote(target)}${target === 'general' ? '' : `
So ask for the finished, working result in files. Never ask for a plan, a guide or code in
the chat, unless the user asked for that.`}
Every sentence must be specific to this request. Words like "modern", "seamless" or "fully
functional" say nothing, so write what they would mean here. Add no extra features or pages.
If two answers cannot work together, such as a shopping cart in HTML and CSS alone, choose
the smallest addition that works, and list it as an assumption.

Format to follow. Never copy these instructions into the prompt:
${TARGETS[target].format}

${wrap(idea)}${extra}${big ? `

${bigParts(target, visuals)}` : '\n\nKeep the prompt as short as this request allows.'}`;
}

const withSearch = (task) => `${task}

You can use Google Search. Look up facts that the prompt needs, such as current
versions or prices, and put them in with their source.`;

const VISUAL_NOTE = `The user gave these as examples of the result. Treat them as the main design
specification: match their layout, colours, typography, spacing and motion. Look at every
attached file and link before you start.`;

// Added by the app, not by the model, so the user's words are always exact.
function withOriginal(prompt, idea, target, rounds = [], visuals = '') {
  const reply = rounds.map((round) => round.reply).filter(Boolean).join('\n');
  const words = reply ? `${idea}\n\nMy answers to your questions:\n${reply}` : idea;
  const look = !visuals ? '' : target === 'claude'
    ? `<visual_references>\n${VISUAL_NOTE}\n\n${visuals}\n</visual_references>\n\n`
    : `## Visual References\n${VISUAL_NOTE}\n\n${visuals}\n\n`;
  return `${prompt}\n\n${look}${TARGETS[target].original(words)}`;
}

// ---------- Checking what the model returned ----------

const LOOKS_VISUAL = /\b(web ?sites?|web ?app|app|landing ?page|web ?shop|ui|ux|design|logo|branding|animations?|animatie|dashboard|portfolio)\b/i;

const shortHeader = (text) => {
  const header = String(text || 'Question').trim();
  if (header.length <= 12) return header;
  const words = header.slice(0, 13).split(' ').slice(0, -1).join(' ');
  return words ? words.replace(/[\s&,/-]+$/, '') : `${header.slice(0, 11)}…`;
};

const INVITE = { label: 'Yes, I will paste them next', description: 'The surest way to match the layout, colours and feel you have in mind' };

// Always 12-character headers, and the recommended choice first and marked only once.
const cleaned = new WeakSet();   // questions that went through here already
function cleanQuestion(q) {
  if (cleaned.has(q)) return q;
  const bare = (text) => String(text || '').replace(/\s*\(recommended\)[\s:–-]*/i, ' ').trim();
  const invite = q.expectsVisualUpload === true
    ? [{ ...INVITE, ...(q.invite?.label && q.invite), label: `${RECOMMENDED}${q.invite?.label || INVITE.label}` }] : [];
  const looks = (Array.isArray(q.options) ? q.options : []).map((o) => (invite.length ? { ...o, label: bare(o?.label ?? o) } : o));
  const options = [...invite, ...looks.filter((o) => !invite.length || o.label !== bare(invite[0].label))]
    .map((o) => ({ label: bare(o?.label ?? o), description: String(o?.description || '').trim(), best: /\(recommended\)/i.test(o?.label ?? o) }))
    .filter((o) => o.label && !/^(other|something else|not sure|you decide)\b/i.test(o.label))
    .sort((a, b) => b.best - a.best).slice(0, 4)
    .map(({ label, description }, i) => ({ label: (i ? '' : RECOMMENDED) + label, description }));
  const result = {
    header: shortHeader(q.header), question: String(q.question || '').trim(),
    multiSelect: q.multiSelect === true, expectsVisualUpload: q.expectsVisualUpload === true, options,
  };
  cleaned.add(result);
  return result;
}

const cleanQuestions = (list) => (Array.isArray(list) ? list : []).filter(Boolean).map((q) => cleanQuestion(q))
  .filter((q) => q.question && q.options.length >= 2);

const VISUAL_QUESTION = cleanQuestion({
  header: 'Visual style', expectsVisualUpload: true,
  question: 'Do you have screenshots, websites or animations that show the look you want?',
  options: [
    { label: 'Bold and modern', description: 'Large pictures, strong colours and confident type' },
    { label: 'Clean and minimal', description: 'Light, fast and simple, with subtle motion' },
  ],
});

// True if a short request got fewer questions than it should.
const isThin = ({ scope, questions }, idea, strictness) =>
  scope !== 'question' && idea.length < 400 && questions.length < STRICTNESS[strictness][scope][0];

function readInterview(result, idea, strictness, visuals) {
  const scope = ['question', 'small', 'medium', 'big'].includes(result.scope) ? result.scope : 'medium';
  if (scope === 'question') return { scope, questions: [] };
  const [, most] = STRICTNESS[strictness][scope];
  let questions = cleanQuestions(result.questions);
  const visual = visuals ? null : questions.find((q) => q.expectsVisualUpload)
    || ((result.visual === true || LOOKS_VISUAL.test(idea)) && scope !== 'small' && questions.length ? VISUAL_QUESTION : null);
  questions = questions.filter((q) => !q.expectsVisualUpload).slice(0, visual ? most - 1 : most);
  if (visual && most) questions.splice(Math.min(1, questions.length), 0, visual);
  return { scope, questions };
}

const readFollowUp = (result) => cleanQuestions(result.questions).filter((q) => !q.expectsVisualUpload).slice(0, 4);

module.exports = {
  TARGETS, PROJECT_FIELDS, STRICTNESS, RECOMMENDED,
  projectSheet, fileSheet, systemPrompt, interviewTask, followUpTask, compileTask, withSearch, withOriginal,
  answersText, readInterview, isThin, readFollowUp,
};
