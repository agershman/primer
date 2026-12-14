# Primer

Primer turns a public interest, question or selected passage into an illustrated reading edition. Read a sourced article, request a deeper companion, or practice recall. Find personal lessons by interest in Trails. The example collection lives at `/collection`.

## Try it locally

Use Bun 1.3.10 and a current Node 22 or 24 runtime. From the repository root, run the following commands.

```sh
bun install --frozen-lockfile
bun run db:reader
bun run dev:reader
```

Open [localhost:5180](http://localhost:5180). The local Worker uses a test identity and local D1. Keep it on loopback. No credentials are needed for the collection, notes, saving or review. Live research requires an AI binding and explicit opt-in. For a local browser-only edition without connected services, run `bun run demo` and open [localhost:5181](http://localhost:5181).

## Finding your way

| Surface | What it does | Where to look |
| --- | --- | --- |
| Today and Ask | Create a checked lesson from an interest or passage, or read a collection pick | `/` and `/ask` |
| Trails, Review and Saved | Explore a subject, practice recall and keep a reading list | `/trails`, `/review`, `/saved` |
| Your world | Choose interests, familiarity and audience. Pause cloud AI, review narration counts and lower the $20 monthly estimate limit | `/world` |
| Your sources | Paste a link, import a file, follow a publication or connect an account | `/sources` and [reading guide](dev-docs/usage.md) |

Today suggests a subject locally. A persistent status indicator follows manual research across pages. **Create lesson** requests a new lesson. **Your world → Morning lesson** is off by default. On the personal Worker, optionally allow one attempt at 10:00 UTC from public interests or include new excerpts from daily sources. Connecting an account or selecting a daily check alone never authorizes inference. **Generate now** runs once with the same limits. Clear selected results under **Generated lessons** without changing sources, preferences or usage.

A private note can influence the daily selection through local word matching. Choose **Read link & find updates** to inspect a public page. Review a passage, save it and choose **Ask about this passage**. A generated lesson retains a copy of that passage. Public research sends a question to Cloudflare AI and looks up approved titles on English Wikipedia. Scientific questions can also use PubMed abstracts from Europe PMC. A separate model call checks the draft against the retrieved text. This can still miss mistakes. Inspect **How do we know?** for the evidence.

There is one reader. Existing bookmarks such as `/work` and `/admin/sources` open Your sources. The publication list starts empty. See [provider credentials](src/frontend/help/credentials/overview.md) for integration permissions. For the current reader, start with [Add source](dev-docs/usage.md#bring-your-own-material). **Keep me up to date** lets the owner choose up to eight publications or accounts for a daily check. These checks use no AI.

## Deploying Primer

- **One person on Cloudflare** — use the [single Worker runbook](dev-docs/personal.md). It covers Access, D1, Workers AI, static assets, validation and rollback. `bun run deploy:personal` targets this profile.
- **Separate Worker and Pages** — see [the split deployment guide](dev-docs/deploying.md). The `deploy` and `deploy:api` scripts target that setup, including its compatibility API and separate job schedule.

Both profiles use the same numbered D1 migrations. Apply migrations to the intended database before deploying. The repository has no automatic production deployment on merge.

## Contributing

Run `bun run verify` for lint, type checking, Vitest and the production build. Run `bun run test:e2e:install` once, then `bun run test:e2e` for Chromium. The tests use local fixtures and D1. A Cloudflare login is unnecessary.

Start with [CONTRIBUTING.md](CONTRIBUTING.md), the [code map](dev-docs/architecture.md) and [agent guide](AGENTS.md). The [original revival report](dev-docs/revival.md) records the work briefing bugs that motivated this branch. See the [maintenance list](dev-docs/cleanup-roadmap.md) for remaining work.
