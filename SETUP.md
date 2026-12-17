# Setup

For the AI assistant: guide the user through these three steps, one at a time, in plain and
friendly words. Ask before you install, download or start anything. **Never ask for an API key
in this chat, and never read `config.local.json`.** The user pastes keys into the apps.

## 1. FreeLLMAPI and free keys

1. Install FreeLLMAPI from https://github.com/tashfeenahmed/freellmapi and open it. The desktop
   app is the easiest. A self-hosted server works too.
2. Click its tray icon, choose **Open Dashboard**, and go to **Keys**.
3. Add two or three free keys, so there is a backup when one reaches its daily limit:
   - Google AI Studio: https://aistudio.google.com/apikey
   - Groq: https://console.groq.com/keys
   - OpenRouter: https://openrouter.ai/keys

## 2. This app

1. Check that `node --version` shows 20.3 or newer. If not, install Node.js from
   https://nodejs.org.
2. If this repository is not on the computer yet, clone it, or download and unpack the ZIP.
   Pick a folder that can stay there.
3. Start the app from that folder, in its own window:
   - Windows: double-click `start.bat`
   - macOS and Linux: run `sh start.command` in a terminal
4. The page opens with the **Connect FreeLLMAPI** window. Click the FreeLLMAPI tray icon, choose
   **Copy Key**, paste it in that window and press **Save & Connect**. Wait for the green
   message.
5. Click **Install All** at the bottom of the page.

## 3. Try it

Open a **new** chat in Claude Code or Antigravity and type:

```text
/tp i want to make a burger website
```

In Codex, type `$tp` instead of `/tp`. It asks its questions one by one, shows the finished
prompt, and waits for your OK. Use `/t` to skip that last check.

## If something is wrong

- **"Translator offline or rate-limited":** check that this app and FreeLLMAPI are both open. If
  they are, the free requests are used up. Add another free key in FreeLLMAPI, or wait.
- **The command is not found:** open a new chat, and check that the page says Installed.
- **Codex asks in the chat, not with a card:** normal. Codex shows cards only in Plan mode.
