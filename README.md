# Prompt Translator

Type a rough idea. Your AI asks a few good questions, turns your answers into a strong
prompt, and then does the work. Works in Claude Code, Antigravity and Codex.

There is no app, no API key and nothing running in the background. It is two small text
files that your AI reads.

## Install

Paste this into Claude Code, Antigravity or Codex:

```text
Install the two skills from https://github.com/Yasingumus/local-prompt-translator for me. Follow "Where the files go" in its README.
```

Then open a **new** chat.

## Use

| | Claude Code and Antigravity | Codex |
|---|---|---|
| Questions, show the prompt, then you choose: build, tweak or copy | `/tp your idea` | `$tp your idea` |
| Questions, show the prompt, start right away | `/t your idea` | `$t your idea` |

Try it with `/tp i want to make a burger website`.

- It looks at your project first, then asks only what it would otherwise have to guess. A clear
  request gets no questions.
- One question at a time, with ready choices, the recommended one first, and what each choice
  means for you. You can always type your own answer.
- It asks for examples you like and for what would ruin the result.
- The prompt fits the job: code, a website, a text or a plan each get their own shape.
- Too big for one go? It offers a small first version with a roadmap.
- Use `/tp` and pick "Copy & stop" to get a prompt for any other AI.
- It uses your normal Claude, Antigravity or Codex plan.

## Where the files go

Copy the folders `skills/t` and `skills/tp` from this repository into the skills folder of
each app that the user has:

| App | Folder |
|---|---|
| Claude Code | `~/.claude/skills/` |
| Antigravity | `~/.gemini/config/skills/` |
| Codex | `~/.agents/skills/` |

On Windows, `~` is `C:\Users\<name>`. If a folder named `t` or `tp` is already there and it is
not from this repository, ask the user before you replace it.

To remove the commands, delete those `t` and `tp` folders.

MIT licensed. See [LICENSE](LICENSE).
