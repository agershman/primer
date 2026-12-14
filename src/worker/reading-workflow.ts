import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import { executeJob } from "./services/editorial/jobs.js";
import type { Env } from "./types.js";

type Key = { userId: string; id: string };
export class ReadingWorkflow extends WorkflowEntrypoint<Env, Key> {
  async run(event: WorkflowEvent<Key>, step: WorkflowStep) {
    // Never retry a billable generation automatically. The encrypted payload,
    // progress and publication are scoped to one reader in D1.
    await step.do("Prepare edition", { retries: { limit: 0, delay: "1 second" }, timeout: "10 minutes" }, async () => {
      await executeJob(this.env, event.payload);
      return true;
    });
  }
}
