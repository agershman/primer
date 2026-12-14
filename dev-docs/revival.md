# Primer revival review

December 13, 2026 · Reviewed against [d250d05](https://github.com/agershman/primer/tree/d250d05494078c89d790740cec1943e398d394fe)

**Keep the app and narrow the daily experience.** Primer's most valuable feature is the connection between something a person just worked on and a question that checks whether they can reason about it later. The code already has the source history, concept tracking, teaching pieces, and feedback needed to do this.

## Try the repaired version

With the repository's pinned Bun version, run `bun install --frozen-lockfile` and `bun run demo`. Open [localhost:5181](http://localhost:5181). Read a lesson and submit an answer to the question at the end of the day's briefing. The demo shows a labeled sample assessment. It has no live grading or chat. For a real Worker, follow the [setup instructions](../README.md) and check the [cost assumptions](deploying.md#cost-estimate) before turning on sources.

## What broke

| Symptom | Evidence | Repair on this branch |
| --- | --- | --- |
| An installation can suddenly stop writing lessons | The defaults and saved overrides used [retired Claude model IDs](https://platform.claude.com/docs/en/about-claude/model-deprecations). An OpenAI-only install could still select Anthropic. | Use active Claude defaults, map old IDs at read time, and pick appropriate defaults for an OpenAI-only install. Explicit provider choices stay explicit. |
| Generate spins after completion | In a local mobile run, D1 recorded a completed empty briefing in 34 ms. The UI waited to see a running status at a two-second poll. A notification said a briefing was ready. | Accept the final stream response even when no poll saw the job. Show distinct messages for no fresh material, a missing provider, a budget block, and a failed run. |
| A second trigger can lose work | The scheduled path used SQLite replacement on the same user and date. Replacement deletes the old parent and can cascade to lessons. | Claim the row once. A repeat scheduled event skips it. A second tab follows the active run, while a later manual refresh can add content. |
| Lesson data looks better in the demo | The dated feed omitted questions, the home view had no inline quiz, and concept IDs reached components expecting names and scores. | Both read paths share hydration. Display real concept details, resources and a pending quiz. Show the completed grade, preserve the draft on error, and reject duplicate answers. |
| Settings and charges disagree | The saved limit was ignored, cache and reasoning counts overlapped in cost calculations, and some web search fees were missing. The chat picker changed a label without routing the request. | Read the saved limit on both trigger paths. Normalize usage and charge for reported searches. Validate chat model choices and send each turn once. |
| Old install instructions are hazardous | Only one of 15 historical migration names matches the ten current migrations. The deployment workflow described in the old README is absent. | Prevent the legacy command from writing to the current schema. Document fresh setup, existing database checks, local auth and manual deployment. |

## What to keep

- **About and Focus.** A stable background and a changing goal let the same source lead to different lessons. Keep both lightweight.
- **Source links, deep dives and concept history.** A reader should be able to inspect the originating change, explore the mechanism, and see what they previously struggled with.
- **Workers, Pages, D1 and the provider adapters.** These fit a personal daily workload. A platform rewrite would leave the application failures above unresolved.
- **Per-step timings and the usage ledger.** Keep these in a diagnostics view. They help separate “no useful input” from “we paid for a call that failed to produce a lesson.”

## What to change next

1. **Make one decision the unit of learning.** Start with one read-only repository and a paste box for a sanitized diff or incident. Before enabling a source, preview the last few matches, explain why each qualifies and show how much text will go to the selected provider. A personal install should avoid company material without permission.
2. **Give the reader a question before the explanation.** For a change that raises a database connection limit, ask where requests queue, then ask what happens to total connections when the service scales from 10 replicas to 40. Show the original diff, assumptions, and one authoritative reference. Keep additional lessons available on demand.
3. **Return to the gap.** If the answer overlooks replica count, ask a different version three to seven days later. Record the reasoning that improved. Track delayed correct answers and useful lessons per week. Opening a lesson gives little evidence of understanding.
4. **Make long runs independent of a browser.** The open stream handles a fast finish. [Cloudflare allows up to 30 seconds after disconnection](https://developers.cloudflare.com/workers/runtime-apis/context/#waituntil). A phone going to sleep can still interrupt a longer manual run. Evaluate [Workflows](https://developers.cloudflare.com/workflows/) with a unique run ID, idempotent writes, checkpoints, and D1 status. Pass references between steps and avoid replaying paid calls after a retry.
5. **Keep setup small.** Fold model selection, premium voices, baseline batches, team roles and pipeline charts into advanced settings. Offer explicit opt-in for additional sources once the first lesson has been useful. Avoid broad automatic Slack ingestion at first. Verify admin settings across two accounts before advertising shared defaults.

## Validation and limits

The original suite passed 1,424 tests while the fast-run bug remained reproducible. Many checks inspect source text. Keep those for structural conventions and give each critical user journey an execution test.

- [Worker round trips](../tests/integration/briefing-roundtrip.test.ts) use a local Worker runtime and D1 with fixture HTTP responses. They cover the GitHub-to-lesson-to-answer flow, two simultaneous tabs, cron deduplication, failed grading and retry, both provider configurations, model selection, health checks and billing.
- [Browser tests](../tests/e2e/briefing.spec.ts) cover fast failure, a mobile sample answer, local date boundaries and long inline formulas. The existing onboarding test exercises source selection. The browser suite uses a mocked API or the built-in demo. A separate local smoke check connected the UI to the Worker for a budget-blocked run.
- No live API quality comparison, production migration, Access login, real cron, paid audio, or billing reconciliation was performed. The saved budget is a check before a briefing starts. It cannot stop an in-flight generation or cap every optional action.

## First week with real data

Start in a separate database behind Access. Use one personal source and one model provider. Run the same input manually twice, verify that only one copy of each lesson exists, answer its question and reload. Try a day with no changes. Check the next scheduled result, scan the raw source links and compare Analytics to the provider bill. After a week, decide whether the lessons changed a decision or improved recall. Expand coverage only after that test.
