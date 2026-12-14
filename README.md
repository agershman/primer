# Primer

Primer turns a question, a passage or a work signal into a short lesson you can revisit. Start with the illustrated collection, choose a reading depth and try the question at the end. Follow an interest for tomorrow or let Primer pick something unexpected.

## Try it locally

Use Bun 1.3.10 and a current Node 22 or 24 runtime. From the repository root, run the following commands.

```sh
bun install --frozen-lockfile
bun run db:reader
bun run dev:reader
```

Open [localhost:5180](http://localhost:5180). The local Worker uses a test identity and local D1. Keep it on loopback. No credentials are needed for the collection, notes, saving or review. Live research requires an AI binding and explicit opt-in. For a sample of the original work experience, run `bun run demo` and open [localhost:5181](http://localhost:5181).

## Two starting points

| Surface | What it does | Where to look |
| --- | --- | --- |
| Today and Ask | Suggest a published lesson or offer a separate research action | `/` and `/ask` |
| Trails, Review and Saved | Explore a subject, practice recall and keep a reading list | `/trails`, `/review`, `/saved` |
| Your world | Add notes, links, text files and interests. Set a default depth and optional audience | `/world` |
| Work | Build briefings from configured work sources using About, Focus and calibration | `/work`, `/admin/sources` and [work usage](dev-docs/usage.md) |

A private note can influence the daily selection through local word matching. A link is stored as text. To teach from an article, paste the relevant passage and choose **Ask about this passage**. A generated lesson retains a copy of that passage. Public research sends a question to Cloudflare AI and looks up suggested article titles on English Wikipedia. A second model call checks the draft against the retrieved text. This can still miss mistakes. Inspect **How do we know?** for the evidence.

Work is optional. Its feed list starts empty. Read the [credential guides](src/frontend/help/credentials/overview.md) before connecting anything. Work sources and the reader’s notes are separate.

## Deploying Primer

- **One person on Cloudflare** — use the [single Worker runbook](dev-docs/personal.md). It covers Access, D1, Workers AI, static assets, validation and rollback. `bun run deploy:personal` targets this profile.
- **Separate Worker and Pages** — see [the split deployment guide](dev-docs/deploying.md). The existing `deploy` and `deploy:api` scripts target that setup.

Both profiles use the same numbered D1 migrations. Apply migrations to the intended database before deploying. The repository has no automatic production deployment on merge.

## Contributing

Run `bun run verify` for lint, type checking, Vitest and the production build. Run `bun run test:e2e:install` once, then `bun run test:e2e` for Chromium. The tests use local fixtures and D1. A Cloudflare login is unnecessary.

Start with [CONTRIBUTING.md](CONTRIBUTING.md), the [code map](dev-docs/architecture.md) and [agent guide](AGENTS.md). The [original revival report](dev-docs/revival.md) records the work briefing bugs that motivated this branch. See the [maintenance list](dev-docs/cleanup-roadmap.md) for remaining work.
