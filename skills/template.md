---
name: <command>
<!-- only t -->
description: Turns the user's rough request into a strong prompt by asking a few good questions, then carries it out. Use only when the user types /t or $t themselves. Never choose this skill on your own.
<!-- end -->
<!-- only tp -->
description: Turns the user's rough request into a strong prompt by asking a few good questions, shows the prompt, and waits for approval. Use only when the user types /tp or $tp themselves. Never choose this skill on your own.
<!-- end -->
<!-- only claude -->
disable-model-invocation: true
allowed-tools:
  - Bash(node "<skill-folder>/translate.mjs" *)
<!-- end -->
---
<!-- managed-by: local-prompt-translator -->

# Interview, write the prompt, then build

The request is everything the user typed after the command. If there is nothing, ask
what they want done and stop.

## 1. Send the request to the translator

Do this first. Do not read files, plan or start on the request yet. Pass the request
unchanged, including typos. Run it from the folder you are working in, and allow the
command 120 seconds.
<!-- only claude -->
Use the `Bash` tool, also on Windows. It is already allowed for this command. Use PowerShell
only if there is no `Bash` tool.
<!-- end -->

Bash, zsh or sh:

```bash
node "<skill-folder>/translate.mjs" --target <target> <<'RAW_TEXT_END'
the user's request, word for word
RAW_TEXT_END
```

PowerShell:

```powershell
$OutputEncoding = [Text.UTF8Encoding]::new($false); @'
the user's request, word for word
'@ | node "<skill-folder>/translate.mjs" --target <target>
```

If the user attached images or links as examples of the look, add this below the request,
in the same text:

```text
VISUAL REFERENCES:
- one line per image or link: what it shows, its layout, colours, typography and motion
```

The first line of the output tells you what to do: section 2, 3 or 4.

## 2. STATUS: needs_clarification

The output holds a list of questions as JSON. Ask them all, **one at a time and in order**.
Use the texts exactly as given. Do not print the list, answer for the user, or start on the
work.

<!-- only claude -->
Ask each question with the `AskUserQuestion` tool, with one question per call. Pass its
`header`, `question`, `multiSelect` and all its `options` in the given order. Do not add an
"Other" option: the card has one. Wait for the answer, then ask the next question.
<!-- end -->
<!-- only antigravity -->
Ask each question with the `ask_question` tool, with one question per call. Pass the
question, all its options in the given order, and `is_multi_select` with the value of
`multiSelect`. If an option can only be text, write it as "label: description". Wait for the
answer, then ask the next question.
<!-- end -->
<!-- only codex -->
If the `request_user_input` tool is available, use it with one question per call: a short
snake_case `id`, the `header`, the `question`, and the first 3 `options` in the given order.
That card allows one choice, so ask a question with `"multiSelect": true` in the chat.
<!-- end -->

If there is no such tool, or it fails, ask in the chat: one question per message, with its
options as a numbered list and the line "Reply with a number or your own words". Then end
your turn, and ask the next question when the user replies.

**Visual examples.** If the user picks the first option of a question with
`"expectsVisualUpload": true`, stop there, write only this line and end your turn:

Drop your screenshots, animation clips, or reference links here (or reply 'skip'), and I'll continue.

When they reply, look at what they sent, and go on with the next question.

If the user closes a card without answering, ask in one line whether to go on with the
recommended answers or stop.

**When all questions are answered**, run the translator again with the id from the `DRAFT:`
line. Write one line per question, with the header and the full answer. Keep the user's own
words as they are. Add the visual references only if they gave any.

Bash, zsh or sh:

```bash
node "<skill-folder>/translate.mjs" --target <target> --draft DRAFT_ID <<'RAW_TEXT_END'
Header: the answer
Other header: first choice, second choice

VISUAL REFERENCES:
- one line per image or link: what it shows, its layout, colours, typography and motion
RAW_TEXT_END
```

PowerShell:

```powershell
$OutputEncoding = [Text.UTF8Encoding]::new($false); @'
Header: the answer
'@ | node "<skill-folder>/translate.mjs" --target <target> --draft DRAFT_ID
```

The output may be a second, shorter round of questions with a new `DRAFT:` id. Handle it in
the same way.

## 3. STATUS: ready

<!-- only t -->
Carry out the text below the `PROJECT:` line now, as if the user had typed it. Do not show
it first. Use the images and links from this chat as it says. The original request at its
end wins over anything above it that contradicts it.
<!-- end -->
<!-- only tp -->
Show the user the whole text below the `PROJECT:` line as a code block in your message. Do
not shorten it. Then ask for approval.

### Approval

<!-- only claude -->
Use the `AskUserQuestion` tool with one question:
<!-- end -->
<!-- only antigravity -->
Use the `ask_question` tool with one question:
<!-- end -->
<!-- only codex -->
Use the `request_user_input` tool with one question if it is available. If not, ask it in the
chat as a numbered list and end your turn:
<!-- end -->

- Header: `Next step`. Question: `Is this prompt right?` One choice only.
- `(Recommended) Looks good — start building`: carry out the prompt as shown
- `Revise the prompt`: say what to change first
- `Cancel`: stop here, nothing is changed

Do not change files or run any other command before the user picks the first option.
- **Looks good:** carry out the prompt as if the user had typed it. Use the images and links
  from this chat as it says. The original request at its end wins over anything above it
  that contradicts it.
- **Revise:** ask what to change unless they already said it. Change the prompt yourself,
  show it in full and ask for approval again.
- **Cancel:** say that nothing was changed, and stop.
<!-- end -->

## 4. Anything else

**STATUS: offline**
Show the user these two lines from the output exactly: the one in square brackets and the
one that starts with `HINT:`.
<!-- only t -->
Then carry out the user's original request right away, together with any answers they gave.
<!-- end -->
<!-- only tp -->
Then show the user's original request with any answers they gave, and ask for approval in the
same way as in section 3.
<!-- end -->

**STATUS: blocked**
Your sandbox stopped the connection to this computer's own port. Ask for permission to run
the same command outside the sandbox, once. If that is not possible, treat it as offline.

**The script is missing, or `node` is not found**
Treat it as offline. At the end of your reply, add that the translator is not set up yet and
offer to go through `<setup-guide>` together.
