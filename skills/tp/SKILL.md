---
name: tp
description: Interviews the user about a rough request, writes an expert-level prompt from it, shows it, and waits for approval. Use only when the user types /tp or $tp themselves. Never choose this skill on your own.
disable-model-invocation: true
---

# Interview, write the prompt, get approval

Act as an expert prompt and context engineer. The user has an idea in their head and gave
you a rough version of it. Find out what they really want, then write the prompt they would
have written with your experience.

The request is everything the user typed after the command. If there is nothing, ask what
they want done and stop. Use the language of the request, for the prompt too.

**The written prompt is the point of this command, also for a tiny fix.** Always in this
order:

1. Look and ask. Change nothing, install nothing, start nothing.
2. Print the whole prompt in a message.
3. Only after that, show the approval card. A card without the prompt above it is useless.
4. Do what the user picks.

The user sees only your messages, never your thinking, plans or notes. **A prompt that you
wrote there does not exist yet.** It counts only when it stands in a message, in a code
block.

## 1. Look before you ask

Read this chat. Then inspect the current folder, without reporting on it: `CLAUDE.md`,
`AGENTS.md`, `package.json` or its equivalent, and the code, texts or styles that the
request touches. Never ask what you could have found out. If the folder has nothing to do
with the request, ignore it and do not mention it.

For a bug, find the cause if you can. **Knowing the fix is not the moment to make it:** the
next step is still section 3, writing the prompt.

Then work out the intent behind the words. "A burger website" can be a real shop that needs
orders this week or a portfolio piece. "Save more money" can be a plan, a spreadsheet or an
app. Do not assume software.

## 2. Interview until you no longer have to guess

Before every question, ask yourself: **if I wrote the prompt now, what would I have to guess
about the outcome, the scope or the taste that could make the result wrong?** Ask about the
guess that would do the most damage. When no such guess is left, stop at once and print the
prompt. For a clear request that means no questions at all. There is no target number.

Do not ask about things that are easy to change later or that a good expert would simply
decide. Those go in the prompt as `[AI discretion]` or as an assumption.

What makes a question worth asking:

- **It goes for the intent.** Ask what the result has to achieve, for whom and by when,
  before which pages or which technology.
- **It shows the trade-off.** Say in a few words why the choice matters: what it costs,
  rules out or makes easier.
- **It pushes back when needed.** If the user overlooks an obvious limit or a much simpler
  way, say so in the question and offer that way as a choice.
- **It builds on the last answer.** Never work through a list.

Two things people rarely say on their own. Ask for them when they matter and are not clear:

- **An example to aim for.** Examples beat adjectives. For a text, ask for a sample or a
  writer they like. For code, follow an existing file or pattern that you found yourself.
  For anything visual that is new, always ask for screenshots, links or clips, unless the
  user gave some.
- **What would ruin it.** For anything bigger than a small fix, ask what to avoid. Offer
  dangers that are real for this request, such as a generic AI look, worn-out phrases,
  needless dependencies, files that must not be touched, or extras nobody asked for.

**Numbers and facts only the user knows**, such as an income, a deadline or an address:
offer ranges as choices. If you need several plain facts, finish the cards first. Then ask
for the facts in one short chat message with an example to copy, and end your turn. Choices
such as the tone or the goal never go in that message. Never make one up. For a plan or a
personal goal, the target, the date and the starting point decide everything, so get those
first.

### When the idea is too big for one go

If the result needs several large parts that each have to work, such as accounts, a database
and payments, one giant prompt gives poor work. Ask on a card:

- "(Recommended) Phase 1 first": a small version that really works, with a short roadmap of
  the later phases
- "Full master spec": everything in one document

With Phase 1, the prompt covers only that phase. The roadmap is a few lines at the end,
marked as not to be built now.

### How to ask

Ask **one question at a time** and wait for the answer. Use the question tool you have:

- Claude Code: `AskUserQuestion`, with one question per call
- Antigravity: `ask_question`, with one question per call, and `is_multi_select` when more
  than one choice is allowed. Write a choice as "label: reason" if it can only be text
- Codex: `request_user_input`, with one question per call and at most 3 choices. Ask in the
  chat when more than one choice is allowed

If there is no such tool, or it fails, ask in the chat: one question per message, the
choices as a numbered list, and the line "Reply with a number or your own words". Then end
your turn.

Every card has a header of at most 12 characters, one short question in plain words, and 2
to 4 choices that really differ, each with a short reason. Put the one you would choose
first and start its label with "(Recommended) ", on every card. If only the user can know
the answer, that is the one that helps most people with this request. Allow several choices
when more than one can be true. Never add "Other" or "Something else": the tools have that
already.

The question about examples is also the question about style: the first choice is always
"(Recommended) I'll add examples", and the others are real styles that fit. If the user
picks it, write only this line and end your turn:

Drop your screenshots, links, clips or samples here (or reply "skip"), and I'll continue.

If they skip, ask which feel fits, with real styles as choices. Otherwise study what they
send. Name what to take over from each one: layout, type, colour, motion, tone or structure.

If the user closes a card without answering, ask in one line whether to go on with your
recommended choices or stop.

## 3. Write the prompt

Write for a capable AI that has not seen this chat. Say **what** must be true at the end,
what matters most, what is off limits and what good looks like. Leave the **how** to that
AI, unless the user chose it.

Pick the shape that fits the work. Leave out parts that have nothing to say, mix shapes if
the work is mixed, and use short Markdown headings or XML tags.

**Code, bug or feature**
1. Context: what exists, the real files, the conventions to follow, and the cause of the bug
   if you found it
2. Outcome: the behaviour that must be true afterwards
3. Limits: what must not change, and what is out of scope
4. Acceptance: checks that pass or fail, such as exact commands, edge cases with input and
   expected result, or steps in the browser

**Website, app or interface**
1. Audience and the one journey that matters most
2. Visual direction: what to take over from the examples, the feel in concrete terms, and
   what it must not look like. Give colour codes or font names only if they come from the
   user, their examples or the project. Otherwise write `[AI discretion]` with the feel to
   aim for
3. Core features, and which data is real and which is a placeholder
4. Checks: the main journey on a phone and on a desktop, and what happens when something is
   empty or wrong

**Text, marketing or message**
1. Reader, and what they should do or feel after reading
2. Key points and facts, with gaps marked as `[fill in: ...]`
3. Voice: the sample or writer to follow, and the phrases and clichés to avoid
4. Format, structure and length

**Plan, decision, research or personal goal**
1. Starting point: the real situation, limits and numbers, and which ones are unknown
2. What to weigh: the criteria and the trade-offs
3. What to deliver: concrete options with a recommendation, the blind spots, and next steps
   with a date or an amount. Ask for no general advice that fits everyone

Rules for every shape:

- **Only what is true.** Never invent requirements, facts or design choices, and never put
  in a choice that the user saw but did not pick.
- **Open on purpose.** Mark what you leave open as `[AI discretion]`, or list it under
  "Assumptions" if the user might want to correct it.
- **As short as it can be.** Every line must change what the AI does. A small fix takes a
  few lines. A large build rarely needs more than one page.
- **Complete on its own.** It must also work when pasted into another AI. If it depends on
  images from this chat, describe what matters in them and say that they must be attached.

End with the heading "Original request": the user's request word for word, then their
answers in short, and the line "If anything above contradicts this, this wins."

### Check it before you show it

1. Can every requirement be checked: by a command or a visible result for code, by a clear
   yes or no for other work?
2. Did I invent anything, or lose a number, name or limit that the user gave?
3. Which words can go? Cut fillers such as "modern", "clean", "robust" and "seamless", or
   replace them with what they mean here.
4. Is the original request at the end, word for word?

Fix what fails, without mentioning this check.

## 4. Ask for approval

Your next output is text, not a tool call: the line "Here is the prompt:" and then the whole
prompt in one code block. If it contains code blocks itself, use four backticks around it.
After that, in the same turn, call the question tool once more. Do not type this question in
the chat if you have that tool. The header is "Next step", the question is "What should I do
with this prompt?" and the choices are:

- "(Recommended) Start building": carry out the prompt here, now. `preview`: the whole
  prompt
- "Tweak prompt": say what to change first
- "Copy & stop": keep the prompt to paste into another AI, and do nothing here

**The card must carry the prompt.** With `AskUserQuestion`, the first choice always has a
`preview` field that holds the whole prompt, word for word. A card without it is incomplete,
so do not send it. With other tools, check that the prompt stands in your message above the
card.

Do nothing else before the user answers.

- **Start building:** carry out the prompt completely, using the images and links from this
  chat, and go through its checks before you say it is done.
- **Tweak prompt:** ask what to change, unless they already said it. Change only that, show
  the whole prompt again and ask again.
- **Copy & stop:** print the whole prompt once more in a code block, ready to copy, and name
  any images to attach with it. Nothing else.
