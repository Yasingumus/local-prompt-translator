---
name: tp
description: Turns the user's rough request into a strong prompt by asking a few good questions, shows the prompt, and waits for approval. Use only when the user types /tp or $tp themselves. Never choose this skill on your own.
disable-model-invocation: true
---

# Ask, write the prompt, then wait for approval

The request is everything the user typed after the command. If there is nothing, ask what
they want done and stop. Talk to the user in the language of their request.

Until the user approves the prompt, only read and ask. Do not change files, install anything or
start on the work.

## 1. Understand the request

Use what this chat already says. If the request is about the project in the current folder,
look at the few files that matter, so you never ask what you can find out yourself.

Decide what kind of result the user wants: something built or changed, a text, advice, a
plan, or research. **Do not assume they want software.** "I want to save more money" can mean
advice, a budget or an app. If the kind of result is not clear, make that your first question.

## 2. Ask questions

How many, over the whole interview:

- **Already clear, or a small fix:** 0 to 2. Ask nothing if you could do it well right now.
- **One new part,** such as a page, a feature, a script or a document: 3 to 5.
- **Something new and large,** such as a website or an app: 5 to 8. Cover what is still open
  of: the goal and audience, look and motion, pages and features, content, technology and
  hosting, and limits.

Ask only what changes the result, the most important first. Let every question build on the
answers before it. If an answer adds something big, such as payments or user accounts, ask
about that too, up to 10 questions in total.

Every question has:

- a header of at most 12 characters
- one short question without jargon, unless the user uses it too
- 3 or 4 concrete choices that fit this request, each with a short reason. The first is the
  one you would choose, and its label starts with "(Recommended) "
- more than one choice allowed when several can be true at once

Do not add an "Other" choice if the question tool has one.

### How to ask

Ask **one question at a time** and wait for the answer. Use the question tool you have:

- Claude Code: `AskUserQuestion`, with one question per call
- Antigravity: `ask_question`, with one question per call, and `is_multi_select` when more
  than one choice is allowed. Write a choice as "label: reason" if it can only be text
- Codex: `request_user_input`, with one question per call and at most 3 choices. Ask in the
  chat when more than one choice is allowed

If there is no such tool, or it fails, ask in the chat: one question per message, the choices
as a numbered list, and the line "Reply with a number or your own words". Then end your turn.

If the user closes a question without answering, ask in one line whether to go on with your
recommended choices or stop.

### Visual examples

If the result is something people look at, such as a website, an app, a design or an
animation, and the user gave no examples yet, make one question about the look. Its first
choice is "(Recommended) Yes, I will add examples", and the others are real styles that fit
the subject. Skip this for small fixes.

If the user picks that first choice, write only this line and end your turn:

Drop your screenshots, clips or links here (or reply "skip"), and I'll continue.

Look at what they send, then go on with the next question.

## 3. Write the prompt

Write it as a brief for an expert who has not seen this chat. Use short headings that fit the
request:

- **Goal:** the result, who it is for, and why
- **Context:** what exists already, with real file names if there are any
- **Requirements:** concrete and checkable
- **Limits:** what not to do or change
- **Done when:** how to check that the result is right

For a website, an app or another large build, also describe:

- every page or screen from top to bottom, with its main button
- every feature step by step, and what happens when something is empty or goes wrong
- the look: colours with hex codes, named fonts, the kind of pictures and the motion. If the
  user gave examples, those decide the look: describe what to take over from each one
- phones and accessibility

Match the length to the request: a few lines for a small fix, 400 to 800 words for a large
build. Be specific. Words like "modern" or "user-friendly" say nothing, so write what they
mean here. Never put in a choice that the user saw but did not pick. List what you assumed.
If two answers cannot work together, choose the smallest change that works and say so.

End the prompt with the user's original request, word for word, and their answers. If
anything above contradicts those, the user's words win.

## 4. Ask for approval

Show the whole prompt in a code block. Then, in the same turn, call the question tool once
more. Do not type this question in the chat if you have that tool. The header is "Next step",
the question is "Is this prompt right?" and the choices are:

- "(Recommended) Looks good, start": carry out the prompt as shown
- "Change something": say what to change first
- "Cancel": stop here, nothing is changed

Do nothing else before the user answers.

- **Looks good:** carry out the prompt completely, using the images and links from this chat.
- **Change something:** ask what, unless they already said it. Change the prompt, show it
  again and ask for approval again.
- **Cancel:** say that nothing was changed, and stop.
