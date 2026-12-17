# Local Prompt Translator

**Set it up by pasting this into Claude Code, Antigravity or Codex:**

```text
Read `SETUP.md` from this GitHub repo and walk me through setting up the Local Prompt Translator on my computer: https://github.com/Yasingumus/local-prompt-translator
```

You type a rough idea. It interviews you with a few good multiple-choice questions, writes a
strong prompt from your answers, and your AI builds from that. It runs on free AI models
through [FreeLLMAPI](https://github.com/tashfeenahmed/freellmapi).

## Use it in your AI

| | Claude Code and Antigravity | Codex |
|---|---|---|
| Questions, show the prompt, wait for OK | `/tp your idea` | `$tp your idea` |
| Questions, then start right away | `/t your idea` | `$t your idea` |

- **The questions fit the job:** 5 to 8 for a new website or app, 3 to 5 for a new feature, and
  none to 3 for a small fix. Each has ready choices with a recommended one first, and you can
  always type your own answer.
- **Show what you mean:** for anything visual it asks for screenshots, links or animations, and
  tells the AI to follow them.
- **Your exact words** are always added to the prompt, and they win over the rewrite.
- **If the translator is off or out of free requests,** the AI says so and works from your own
  words.

The app has to be running. Start it with `start.bat` on Windows, or `sh start.command` on
macOS and Linux. It opens http://localhost:4141.

## The page at localhost:4141

- **AI Commands:** install or remove the commands, and choose how much they ask.
- **Projects:** describe a project once and give its folder. The commands then use it whenever
  you work in that folder. Without one they use the start of `CLAUDE.md` or `AGENTS.md`.
- **Model:** starts on Gemini 3.5 Flash-Lite. If it is busy or out of free requests, another
  free model takes over.

## Your data

- Your idea, answers and project details go through FreeLLMAPI to free online AI services. Some
  may use them to train their models, so leave out anything private.
- Your key is saved in `config.local.json`, and your projects and history in `data/`. Git
  ignores both. The page cannot read the key back.

## Remove it

Choose **Remove All** on the page, then delete this folder. Only the `t` and `tp` commands
that it installed are deleted.

MIT licensed. See [LICENSE](LICENSE).
