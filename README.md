<div align="center">
<h1>Lacerta our CodeZero Discord Bot</h1>
</div>

### Basic Overview:

CodeZero is a Discord bot developed in JavaScript, utilizing the discord.js client library along with a lightweight web server for GitHub OAuth authentication. This enables certain commands, such as retrieving commit and pull request data.

### Requirements:

- **Node.js 22** (tested, at least 18 is needed for the built-in `fetch`).

- **MongoDB 5.0 or newer:** The bot uses the MongoDB Stable API. Indexes (including the TTL index for Temp Entries) are created automatically on startup. Used for storing user and bot-related data, including:
  - XP statistics
  - Message count statistics
  - Command usage data
  - Flags
  - Temp Entries
  - Channel Stats
  - Slowed Channels
  - Git Commits
  - Logs

- **Discord Bot Application:**
  - Privileged Gateway Intents enabled in the Developer Portal: **Server Members Intent** and **Message Content Intent**.
  - Bot permissions on the server: Manage Server (invite tracking), Manage Roles (rank and gift roles), Manage Channels (auto slowmode), View Channels, Send Messages, Embed Links, Attach Files, Add Reactions, Read Message History, Create Private Threads (application threads).

- **HTTP Port:** Required for the GitHub OAuth callback, configured via `port` in `./http-config.json` (default `7581`). Only needed for `/open-contributor`.

- **GitHub OAuth App:** Required for `/open-contributor`. The Authorization callback URL must match `oauth.github` in `./http-config.json`.

- **GitHub Token:** Recommended for the Year Review GitHub stats and required for the GitHub status message (`modules.githubStatus` in `./config.json`), which keeps one message in a channel updated with open issues, open PRs, running pipelines and workflows failing on the default branch. Only public repositories are shown unless `includePrivateRepos` is `true`; private repositories also need the token to have Issues, Pull requests and Actions read access. A fine-grained token with **Public repositories (read-only)** access and no extra permissions is enough. Without it the GitHub API only allows 60 requests per hour.

### Setup:

1. `npm install`
2. Copy `./example.env` to `.env` (development) or `server.env` (production) and fill in the values.
3. Adjust the server, channel and role IDs in `./config.json`.
4. `npm run update` to register the slash commands for `GUILD_ID`.
5. `npm start`

The bot loads `.env` when a file named `.dev` exists in the project root, otherwise `server.env`. In development mode logs are not written to MongoDB.

### Environment Variables:

All variables are listed with explanations in `./example.env`.

| Variable | Required | Used for |
| --- | --- | --- |
| `TOKEN` | Yes | Discord bot login |
| `CLIENT_ID` | Yes | Registering slash commands (`npm run update`) |
| `GUILD_ID` | Yes | Server for slash commands, interactions and voice stats |
| `MONGO_URL` | Yes | MongoDB connection |
| `CRYPTO_KEY` | Yes | Encrypting the GitHub OAuth state |
| `GITHUB_CLIENT_ID` | For `/open-contributor` | GitHub OAuth app |
| `GITHUB_CLIENT_SECRET` | For `/open-contributor` | GitHub OAuth app |
| `GITHUB_TOKEN` | Recommended | Year Review GitHub stats, required for the GitHub status message |
| `MXI_AI_TOKEN` | No | AI translation in the language editor |
| `MXI_AI_URL` | No | AI endpoint for the language editor (has a default) |
| `MXI_AI_MODEL` | No | AI model for the language editor (has a default) |
| `EDITOR_HOST` / `EDITOR_PORT` | No | Language editor address (default `127.0.0.1:3000`) |
| `OLLAMA_URL` | No | Currently unused |
#

## Main Interactions

|     | Command                                      | Status       | Known Bugs
| --- | ---------------------------------------------| ------------ | --------- |
| 1   | `/open-contributer`                          | Finished     |      None |
| 2   | `/links`                                     | Finished     |      None |
| 3   | `/contributor`                               | Finished     |      None |
| 4   | `/rank` or `/rank @user` +uptodate15         | Finished     |      None |
| 5   | `/leaderboard` or `/leaderboard limit: 1-20` | Finished     |      None |
| 6   | `CodeZero Application Channel Threads`       | Finished     |      None |
| 7   | `/stats` or `/stats @user` + uptodate15      | Finished     |      None |
| 8   | `/logs show` or `/logs list`                 | Finished     |      None |
| 9   | `/debug` for debugging + Year Review         | Finished     |      None |
| 10  | `/git` charts / tables for Git activity      | Finished     |      None |
| 11  | `/mydata` return your current MongoDb entry  | Finished     |      None |
| 12  | `/settings` change discord server settings   | Missing Func.|      None |

## Functions

|     | Function                                     | Status       | Known Bugs
| --- | ---------------------------------------------| ------------ | --------- |
| 1   | Stats and Xp from sent messages              | Finished     |      None |
| 2   | Voice Stats                                  | Finished     |      None |
| 3   | Event prereminder                            | Finished     |      None |
| 4   | Channel Auto Slowmo                          | Finished     |      None |
| 5   | Git rank + Chart everyday                    | Finished     |      None |
| 6   | Invite Tracker                               | Finished     |      None |
| 7   | Global Voice and Message count per channel   | Finished     |      None |
| 8   | Year Review (CodeZero Rewind) at New Year    | Finished     |      None |

## Year Review (CodeZero Rewind)

Every New Year the bot posts a review of the past year into a configured channel.

The message contains 4 embeds:

| Embed | Content | Data source |
| --- | --- | --- |
| 🎉 Thank you | Member count, members who joined this year, server creation date | Discord |
| 💬 Discord in numbers | Total messages and voice time, top text and voice channels | MongoDB (`channels`) |
| 🏆 Community highlights | Top 3 members by messages, voice time, XP and invites | MongoDB (`users`) |
| 🛠️ GitHub | Commits, contributors, repositories, merged / opened PRs, issues, lines changed, stars, new repositories, top contributors and repositories, busiest month + monthly commit chart | GitHub API (`code0-tech`) |

Notes:

- Discord stats are counted since tracking started, GitHub stats are for the selected year only.
- GitHub stats come from the GitHub API, not from the bot's webhook log, so they stay correct even if the bot was offline.
- GitHub commit stats only include the default branch of every public, non-fork repository. Bot accounts from `modules.gitRank.users` are excluded.
- If the GitHub API fails, the GitHub embed shows an error instead of wrong data.
- Members who left, bots and users with the `removedData` flag are not shown in the highlights.
- The texts are in the language files under `year-review` and can be edited in the language editor.

### Schedule

- Runs at `00:05` on January 1st (Europe/Berlin) and posts the review of the year that just ended.
- If the bot was offline at New Year, it posts during the first 7 days of January after starting.
- A year is only posted once, this is saved as Temp Entry `yearReviewPosted`.

Configured in `./config.json`:

```json
"yearReview": {
    "enabled": true,
    "channelName": "test",           // key of "server.channels"
    "schedule": "5 0 1 1 *",         // cron
    "timezone": "Europe/Berlin",
    "catchUpDays": 7
}
```

### Manual execution

Via `/debug`:

- `[YearReview] => Preview year review (only you)` - shows the review only to you, with fresh GitHub data.
- `[YearReview] => Post year review to the channel now` - posts it into the configured channel. This also counts as posted for that year.

Both accept the optional `year` option. Default is the current year, in January the last year.

### Caching

GitHub stats are cached for 6 hours as Temp Entry `githubYearStatsV2` (identifier addition = year). The first fetch takes up to a minute, because GitHub computes the repository stats in the background.

Code: `./src/dc-guild/year-review.js` and `./src/utils/github-year-stats.js`

## Language

We currently provide `3` languages

- german.json
- english.json
- lolcat.json (custom version)

Made by using the inbuild web editor...

Run it via `npm run editor` then visit `http://localhost:3000` via a browser

Note: If a german key for translation is missing, the bot will fallback to english

## Tracking

The bot collects and processes certain statistics, as visible in the source code:

- Message Statistics: Number of messages, words, and characters sent.
- Voice Statistics: Join/leave events, channel switches, and total voice time.

## GitHub OAuth
For /open-contributer, OAuth URLs are not stored. This means authentication is required each time the command is executed.

## Command Tracking

Real Example:
```json
{
  "id": "380808844093292555",
  "rawxp": 4321,
  "stats": {
    "messages": {
      "words": 9380,
      "chars": 52074,
      "count": 1499
    },
    "invites": {
      "total": 5,
      "real": 1,
      "usersInvited": [
        {
          "id": "703586032578199641",
          "time": {
            "$numberLong": "1765912177218"
          }
        }
      ]
    },
    "voice": {
      "_totalCalculated": 269009,
      "activeTime": 240876,
      "joinCount": 65,
      "channelSwitches": 2,
      "selfMuteTime": 15953,
      "selfDeafTime": 3100,
      "streamingTime": 3320
    }
  },
  "flags": {
    "invitesGiftReceived": false,
    "emojiInfoForMessageXp": false
  },
  "commandUsage": {
    "debug": {
      "command": 132,
      "button": 32,
      "selectmenu": 23
    },
    "leaderboard": {
      "command": 115
    },
    "stats": {
      "command": 162
    }
    // More
  }
}
```

Last MongoDB structure update: 27.10.2026

Tip: You can mention a Discord user by their ID using `<@user_id>`.

## Database

The MongoDb tables are defined in ./src/models/Mongo.js

## Missing Files
This repository mirrors the live bot but excludes sensitive or unnecessary files:

- `node_modules/` – Not included (use npm install to generate).
- `server.env / .env` – Contains private configuration and tokens, use `example.env` as template.
- `unused-temp.js` – Unused code snippets, kept for reference.
- `a-workon/` – Work-in-progress features.
- `.gitignore` – Specifies ignored files.

💡 If you need a setup template, feel free to contact me on Discord: [DC: nixkuchen].

## Documentation

Currently, no official documentation is available. However, you can explore the bot’s functionality yourself or contact [DC: nixkuchen] for guidance.

## Unused Discord Bot Files

Files located in `./_app/*` are for Discord server setup (e.g., images).

## Versions

The bot is fully functional with the following package versions:
```json
"@discordjs/voice": "^0.19.2",          // [27.10.2026]
"chartjs-node-canvas": "^5.0.0",        // [27.10.2026]
"chrome-remote-interface": "^0.34.0",   // [27.10.2026]
"discord-simpletable": "^1.1.6",        // [27.10.2026]
"discord.js": "^14.27.0",               // [27.10.2026]
"dotenv": "^18.0.9",                    // [27.10.2026]
"libsodium-wrappers": "^0.8.4",         // [27.10.2026]
"mongo": "^0.1.0",                      // [27.10.2026]
"node-fetch": "2.6.12",                 // [27.10.2026] (@latest 3.3.2)
"node-schedule": "^2.1.2",              // [27.10.2026]
"puppeteer": "^23.11.1"                 // [27.10.2026] (@latest 25.16.0) - unused and outdated
```

Tips:

- Run `npm outdated` to check which packages can be updated
- Run `npm update <package-name>` to update a single package

or use the build in script

- npm run outdated

## Commit Naming Conventions

- `wip` – Work in progress.
- `todo` – Task that needs to be completed.
- `readme` – README updates.
- `naming` – Renaming constants, variables, or text.
- `v/version` – Version updates in package.json.

## What does ... mean?

- uptodate15: This means the message will be updated when changes occur up to 15 more minutes after the interaction execution.

## Code Quality & Development Philosophy
Software is always evolving, and CodeZero is no exception. Here’s why code may sometimes appear incomplete or unpolished:

1. Rapid Development: The goal is to ensure functionality first.
2. Changing Requirements: Features are frequently adjusted to meet new needs.
3. Ongoing Refinements: Code is continuously improved for efficiency and maintainability.
4. Organized Messiness: While some sections may seem unstructured, they function correctly. Any outstanding issues are documented in TODO (index.js).
5. Fast-Paced Changes: In the early stages, speed often takes priority over perfection.

Since CodeZero is actively in development, expect ongoing improvements and changes.
## Nicusch Versioning System (NVS)
- `0.0.1` – Minor bug fixes or small functional improvements.
- `0.1.0` – Command modifications or updates that impact functionality.
- `1.0.0` – Major changes affecting class structures and breaking compatibility.

💡 This system has been in use since 10.07.2024, but earlier commits may not follow it consistently.
## Know issues

- 📱 Mobile UI Bug: Tables, charts and Progress Bar's do not display correctly on mobile devices, but there are currently no plans to fix it soon, and it may remain unresolved indefinitely  (Reported: 01.01.2025).