# Antigravity Discord Presence

![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
![Node.js ≥ 18](https://img.shields.io/badge/node-%E2%89%A5%2018-339933.svg)
![Platform: Windows | macOS | Linux](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-0078D6.svg)
![Dependencies: 0](https://img.shields.io/badge/dependencies-0-brightgreen.svg)

Show on Discord what you are building in Google Antigravity: the project, what the agent is doing right now, the tokens used and the model.

<table>
  <tr>
    <td align="center"><img src="assets/screenshot-working.png" alt="Discord card while the agent is working: project, Editing files and the token count" width="300"><br><sub><b>Agent is working</b></sub></td>
    <td align="center"><img src="assets/screenshot-waiting.png" alt="Discord card while Antigravity waits for you: Waiting for you and the token count" width="300"><br><sub><b>Waiting for you</b></sub></td>
  </tr>
  <tr>
    <td align="center"><img src="assets/screenshot-usage.png" alt="Discord card showing the share of the weekly and 5-hour limit used" width="300"><br><sub><b>Real usage limits</b>, in turn with the status</sub></td>
    <td align="center"><img src="assets/screenshot-done.png" alt="Discord card after a task ends: Task done and the token count" width="300"><br><sub><b>Task done</b></sub></td>
  </tr>
</table>

- **Live status:** Thinking, Planning, Editing files, Reading code, Running commands, Browsing the web, Running agents, Waiting for approval, Stopping, then Task done, Stopped or Hit an error for 10 minutes after a task ends, and Waiting for you.
- **Real usage limits:** how much of your weekly and 5-hour Antigravity limit is used, read from Antigravity itself. It takes turns with the status line every 15 seconds, and the weekly reset date is in the image tooltip.
- **Tokens** for the current conversation, plus the model and plan in the image tooltip.
- **Private by default:** conversation titles are off, and prompts, code, file paths and your account are never sent.
- **Zero dependencies**, Node.js 18+. Windows, macOS and Linux.

> Unofficial project. Not created, sponsored, endorsed by or affiliated with Google or Discord.

[Wersja polska](#polski)

## Setup

### 1. Requirements

- Google Antigravity and the **Discord desktop app** on the same computer. The browser version of Discord cannot show Rich Presence.
- Node.js 18 or newer. Check with `node -v`.
- In Discord: **User Settings, Activity Privacy, Share your detected activities with others** turned on.

### 2. Create a Discord application (one time, about a minute)

Discord shows the name and icon of an "application" you own.

1. Open [discord.com/developers/applications](https://discord.com/developers/applications) and click **New Application**.
2. Name it **Antigravity**. That name appears after "Watching".
3. Optional: under **General Information, App Icon**, upload an icon. Use your own image rather than Google's logo.
4. Copy the **Application ID**. It is a long number, and it is public, not a secret.

### 3. Install

Download this repository (green **Code** button, **Download ZIP**) and unzip it. Or clone it:

```sh
git clone https://github.com/Raxu14/antigravity-discord-presence
cd antigravity-discord-presence
```

Then run the installer:

- **Windows:** double-click `install.cmd`.
- **macOS or Linux:** run `./install.sh`.

It asks for the Application ID, starts the background process, sets it to start at login and runs a check.

To do the same by hand:

```sh
node app/cli.js set-app-id <YOUR_APPLICATION_ID>
node app/cli.js install
node app/cli.js doctor
```

Open Antigravity and your status appears on Discord within a few seconds.

## Commands

| Command | What it does |
| --- | --- |
| `node app/cli.js status` | What is on Discord right now |
| `node app/cli.js doctor` | Checks every requirement and says how to fix what is missing |
| `node app/cli.js start` / `stop` | Start or stop the background process |
| `node app/cli.js language pl` | Polish labels (`en` or `pl`) |
| `node app/cli.js project off` | Hide the project name |
| `node app/cli.js title on` | Also show the conversation title (off by default) |
| `node app/cli.js tokens off` | Hide token counts |
| `node app/cli.js usage off` | Hide the weekly and 5-hour limit usage |
| `node app/cli.js alias "secret-app" "Side project"` | Show a different name for a project |
| `node app/cli.js pause 60` | Hide the activity for 60 minutes (no number = until `resume`) |
| `node app/cli.js uninstall` | Stop and remove autostart |
| `node app/cli.js logs` | Last lines of the log |

All settings live in `config.json` in the data folder and are applied within a few seconds. See [config.example.json](config.example.json) for every option.

The data folder is `%LOCALAPPDATA%\Antigravity Discord Presence` on Windows, `~/Library/Application Support/antigravity-discord-presence` on macOS and `~/.local/share/antigravity-discord-presence` on Linux.

## How it works

Antigravity has no plugin hooks, so a small background process checks every few seconds:

1. **Is Antigravity running?** It finds the running language server through `~/.gemini/antigravity/daemon/hub_*.json`.
2. **Which conversation is active?** The running one, otherwise the one changed or opened most recently.
3. **What is the agent doing?** It asks Antigravity's own local language server, on `127.0.0.1` only, which conversation is running, its last steps, how it ended, the project name, the token usage, the model and your usage limits. These calls only read data.
4. **What to show?** It updates Discord over its local socket, at most 5 times per 20 seconds as Discord allows, and only when something changed.

If the local API changes in an Antigravity update, it falls back to file timestamps and still shows Working or Waiting.

## Privacy

Sent to Discord: the project name or an alias, the status, a token count, the share of your usage limits used and the reset date, the model, the plan name, the start time, the app icon and a link to this repository. With `title on`, the conversation title is sent too.

Never read or sent: your prompts, the agent's replies, code, file paths, your name or email. Nothing goes anywhere except your local Discord app. The only network request is to Discord's public API, to look up your application's icon.

## Limitations

- The local Antigravity API is undocumented, so an Antigravity update can change it. Run `doctor` if something stops working, and please open an issue.
- Token counts are the fresh input and output tokens of the current conversation. Re-read cached context is not counted. They are estimates, not a bill.

## Development

```sh
npm test
```

The test starts a fake Discord and a fake Antigravity and checks the states, the Polish labels, the privacy defaults and the clearing on exit.

Inspired by [claude-code-discord-presence](https://github.com/MarcelBaka/claude-code-discord-presence) and [codex-discord-presence](https://github.com/MarcelBaka/codex-discord-presence).

## License

[MIT](LICENSE). Antigravity, Gemini and Google are trademarks of Google LLC. Discord is a trademark of Discord Inc.

---

## Polski

Pokazuje na Discordzie, nad czym pracujesz w Google Antigravity: projekt, co agent teraz robi (myśli, edytuje pliki, czeka na zgodę, skończył zadanie...), ile zużył tokenów, jaki model i ile procent limitu tygodniowego i 5-godzinnego już zużyłeś.

1. Zainstaluj Node.js 18+ i otwórz aplikację Discord na komputerze, nie w przeglądarce.
2. Na [discord.com/developers/applications](https://discord.com/developers/applications) kliknij **New Application** i nazwij ją **Antigravity**. Skopiuj **Application ID**.
3. Pobierz to repozytorium i uruchom `install.cmd` (Windows) albo `./install.sh` (macOS, Linux). Wklej Application ID, kiedy instalator o nie poprosi.
4. Napisy po polsku włączysz komendą `node app/cli.js language pl`.

Treść rozmów, kod, ścieżki plików i Twoje konto nigdy nie trafiają na Discorda. Tytuły rozmów są domyślnie ukryte. Nieoficjalny projekt, niezwiązany z Google ani z Discordem.
