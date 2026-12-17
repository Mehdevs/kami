# Kami 神

**An all-in-one Discord bot with a web dashboard: security, moderation, detailed logs, community features and utilities in one self-hosted TypeScript monorepo.**

[![CI](https://github.com/Mehdevs/kami/actions/workflows/ci.yml/badge.svg)](https://github.com/Mehdevs/kami/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)
![discord.js](https://img.shields.io/badge/discord.js-v14-5865f2)
![Next.js](https://img.shields.io/badge/Next.js-16-000000)
![License: MIT](https://img.shields.io/badge/license-MIT-green)

Kami ships **94 commands (122 subcommands)**. Each command is defined once and is available both as a prefix command (`+ban`) and as a slash command (`/mod ban`). A **Next.js dashboard** with Discord OAuth2 sign-in lets you configure the bot and act on the server from your browser. Only whitelisted Discord IDs can use the dashboard.

> The bot and dashboard interfaces are in French. The code, architecture and docs are language-agnostic.

---

## Features

### Security (anti-raid): 23 commands
- **18 protection modules**: antiban, antikick, antibot, antichannel, antirole, antiupdate, antiwebhook, antieveryone, pingraid, antilink, antispam, antijoin, antideco, createlimit and more.
- Security presets `secur off / on / max`, configurable punishments (derank, kick, ban), and a **raid mode** that locks the server.
- **Automatic restoration** of deleted channels and roles from snapshots, and rollback of unauthorized edits.
- Whitelist, **global blacklist** (ban on every server, re-ban on rejoin) and rank blacklist.

### Moderation: 23 commands
- Ban and temp-ban, kick, mute/timeout, unban, derank, massrole, nickname, voice moves.
- **Warns with automatic thresholds**, full sanction history, and revocable sanctions.
- Filtered `clear`, lock/unlock, hide/unhide, slowmode, channel `renew`.

### Logs
- Message edits (before/after) and deletions, with **attachments archived locally**. Bulk deletions are exported as JSON.
- Members, roles, voice sessions with durations, server changes with permission diffs, invites, boosts, AutoMod and bot commands.
- Everything is stored in SQLite, browsable in the dashboard and streamed live over SSE.
- One command sets up a private log category with one channel per log type.

### Community: 16 commands
- Welcome and leave messages, rendered as **generated image cards**.
- Invite tracking (valid, fake and left joins, plus bonuses) and invite rewards.
- **Text and voice XP levels**, rank cards, leaderboards and role rewards.
- Giveaways with requirements, role menus (buttons, select menus or reactions), temporary voice channels, live counters, status-based "support" roles, auto-reactions and sticky messages.

### Utility and server management: 22 commands
- User, server, channel and role info; snipe and editsnipe; a calculator; `say`; an embed builder; custom commands; emoji tools.
- **Full server backups** (channels, roles, permissions, emojis) with a safe restore order.
- An auto-generated statistics dashboard, plus `setpp`, which periodically posts a random member's profile picture.

### Bot administration: 9 commands
- Permission hierarchy: **Creator** (from `.env`) > **bot owners** > roles granted `owner` / `admin` / `mods`, then the public. `giveaway` is a separate permission.
- **Automatic setup** (`+setup`): Kami recognises existing channels and roles by name (welcome, staff, levels, voice hub…), creates what is missing, and fills settings without overwriting existing values.
- Configurable prefix, theme, presence and profile.

### Web dashboard
- **Discord OAuth2 login** restricted to `CREATOR_IDS` and bot owners. Sessions are stored server-side and can be revoked, cookies are signed, mutations are checked for origin, and every action is written to an audit log.
- Pages: overview with activity charts, live logs, moderation (sanctions, quick actions, access lists), anti-raid, community (levels, invites, giveaways, role menus, embed builder), settings, backups, and bot access.
- **Settings forms are generated from zod schemas**. Adding a setting to the schema makes it appear in the dashboard.

---

## Architecture

```mermaid
flowchart LR
  subgraph Discord
    G[Guilds and users]
    OAuth[Discord OAuth2]
  end

  subgraph Kami["Kami (single host or container)"]
    direction LR
    Bot["apps/bot<br/>discord.js v14 bot"]
    API["Internal HTTP API<br/>127.0.0.1 only, shared secret"]
    Web["apps/web<br/>Next.js 16 dashboard"]
    Core["packages/core<br/>schema, settings, API contract,<br/>permissions, crypto"]
    DB[("SQLite (WAL)<br/>data/kami.db")]
    Sup["scripts/supervisor.mjs<br/>process supervisor"]
  end

  G <-- gateway and REST --> Bot
  Bot --- API
  Web -- "typed actions, status, SSE logs" --> API
  Web -- "login" --> OAuth
  Bot <--> DB
  Web <--> DB
  Core -. imported by .-> Bot
  Core -. imported by .-> Web
  Sup -- spawns and restarts --> Bot
  Sup -- spawns and restarts --> Web
```

- **Monorepo** with npm workspaces and TypeScript in strict mode everywhere.
- **`@kami/core`** is shared by the bot and the dashboard. It holds the Drizzle schema and migrations, the per-guild settings (zod) with descriptors for the dashboard forms, the **typed bot⇄dashboard action contract**, the permission logic and helpers.
- **One command definition** produces both the prefix and the slash variant. The registry enforces Discord limits (25 subcommands per group, 100 top-level commands), and a test catches duplicate names and aliases.
- **The internal API** listens on localhost only and requires `INTERNAL_API_SECRET`. The dashboard calls it from the server side only, for typed actions such as `mod.ban`, `backup.create` or `giveaway.create`, for metadata and for the live log stream.
- **Storage** is a single SQLite database in WAL mode with automatic backups every 6 hours. All paths derive from `DATA_DIR`, so moving from a home PC to a VPS or a container needs no code change.

```
packages/core/   shared library: db schema + migrations, settings, api-contract, perms, crypto
apps/bot/        discord.js bot: framework/ (registry, args, perms, scheduler, internal API), modules/, render/, ui/
apps/web/        Next.js App Router dashboard: app/(dash)/g/[guildId]/…, app/api/…, proxy.ts (auth gate)
scripts/         supervisor.mjs (runs and restarts bot + dashboard), autostart.ps1 (Windows scheduled task)
```

## Tech stack

| Layer | Tools |
|---|---|
| Language | TypeScript 5.9 (strict, `noUncheckedIndexedAccess`), Node.js ≥ 22 |
| Bot | discord.js v14 (Components V2), pino, tsx |
| Dashboard | Next.js 16 (App Router, React 19), Tailwind CSS v4, Recharts, lucide-react, jose |
| Data | SQLite (better-sqlite3), Drizzle ORM and drizzle-kit migrations, zod 4 |
| Rendering | @napi-rs/canvas for rank, welcome, leaderboard, raid and stats cards |
| Tooling | node:test, GitHub Actions, Docker |

---

## Quickstart

### Requirements
- Node.js 22 or newer
- A Discord application with a bot token ([Developer Portal](https://discord.com/developers/applications)). Enable the **Server Members**, **Message Content** and **Presence** intents.
- In OAuth2 settings, add the redirect URL `<PUBLIC_URL>/api/auth/callback`.

### Run locally

```bash
git clone https://github.com/Mehdevs/kami.git
cd kami
npm install
cp .env.example .env        # then fill it in (see below)
npm run dev:bot             # bot in watch mode
npm run dev:web             # dashboard on http://localhost:3000
```

For production, `npm start` builds the dashboard if needed and supervises both processes. It restarts them on crash and writes logs to `data/logs`. Database migrations run automatically on startup.

### Run with Docker

```bash
cp .env.example .env        # fill it in
docker compose up -d --build
```

The dashboard is served on port 3000. Data persists in `./data`.

### Scripts

| Command | Description |
|---|---|
| `npm run typecheck` | Type-check core, bot and dashboard |
| `npm test` | Unit tests (node:test) for all workspaces |
| `npm run build` | Production build of the dashboard |
| `npm start` | Supervisor: bot and dashboard with auto-restart |
| `npm run db:generate` | Generate a migration after a schema change |
| `npm -w @kami/bot run icons` | Regenerate the hanko icon set |
| `npm run autostart:install` | Windows: register a scheduled task that starts Kami at logon or boot |

## Configuration

All configuration lives in `.env`. Per-server settings are edited in the dashboard or with bot commands.

| Variable | Required | Description |
|---|---|---|
| `DISCORD_TOKEN` | yes | Bot token |
| `DISCORD_CLIENT_ID` | yes | Application ID, used for slash commands and OAuth2 |
| `DISCORD_CLIENT_SECRET` | dashboard | OAuth2 client secret |
| `CREATOR_IDS` | yes | Comma-separated Discord user IDs with the highest, non-revocable level and dashboard access |
| `DEV_GUILD_IDS` | no | Guilds where slash commands are registered instantly. Leave empty for global registration |
| `PUBLIC_URL` | dashboard | Public URL of the dashboard, without trailing slash |
| `SESSION_SECRET` | dashboard | Secret used to sign session cookies (48 random bytes recommended) |
| `INTERNAL_API_SECRET` | yes | Shared secret between the dashboard and the bot's internal API |
| `INTERNAL_API_PORT` | no | Internal API port, default `3101` (always bound to 127.0.0.1) |
| `WEB_HOST` / `WEB_PORT` | no | Interface and port used by `npm start` for the dashboard, default `127.0.0.1:3000` |
| `DATA_DIR` | no | Data folder (database, archived attachments, backups, logs), default `./data` |
| `LOG_LEVEL` | no | pino log level, default `info` |

Generate secrets with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

## Design note: "traditional Japan" identity

Kami (神, "spirit") has a consistent visual identity across the bot and the dashboard. It follows a traditional Japanese theme with a **kitsune** mascot, sumi-e ink on washi paper, and **hanko seals**.

- **Palette** (`apps/bot/src/ui/theme.ts`): ink `#1B1B1B`, paper `#F2EBDD`, vermillion `#D2452D` (brand), indigo `#2B4C7E` (info), moss `#5B7553` (success), gold `#B8893B`, blood red `#8E1B1B` (raid and errors).
- **Icons**: 70 hanko-style seals are generated from Lucide pictograms (`apps/bot/scripts/generate-icons.ts`, in `apps/bot/assets/icons`). They sync as application emojis at startup, with Unicode fallbacks.
- **Messages**: 100% Discord Components V2, using colored-accent containers, sections with thumbnails, inline buttons and live-updating messages.
- **Generated images**: rank cards, leaderboards, level-ups, welcome and leave cards, raid alerts and the stats dashboard use Shippori Mincho and Zen Kaku Gothic New (OFL).
- The dashboard uses the same "ink and paper" theme.

Optional assets are not included in the repository: the AI-generated illustrations go in `apps/bot/assets/art/*.jpg` and the fonts in `apps/bot/assets/fonts/`. Without them, Kami falls back to a plain paper texture and system fonts. Preview scripts (`apps/bot/scripts/preview-*.ts`) render every card to `data/previews/` for visual checks.

## Testing

```bash
npm test
```

48 unit tests cover:
- duration parsing, the permission hierarchy, settings parsing and merging, security presets, and the HMAC and token helpers;
- applying migrations to a fresh database;
- the command registry and slash command generation, argument parsing, anti-raid link and spam detection, warn thresholds, and log diffs;
- server auto-detection, backup serialization, the calculator, stats, and dashboard helpers (duration input, formatting, rate limiting).

CI runs install, typecheck, tests and the production build on every push.

## License

[MIT](LICENSE) © 2026 Mehdi Sraïeb
