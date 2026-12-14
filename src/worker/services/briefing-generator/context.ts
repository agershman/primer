import type { LLMClient } from "../../integrations/llm/types.js";
import type { Env, UserSettings } from "../../types.js";

// Immutable inputs for one claimed briefing. The error list collects recoverable
// failures for final status. Stage outputs travel explicitly to their consumers.
export interface RunContext {
  readonly db: D1Database;
  readonly userId: string;
  readonly briefingId: string;
  readonly env: Env;
  readonly llm: LLMClient;
  readonly errors: string[];
  readonly aboutStatement: string | null;
  readonly focusStatement: string | null;
  readonly focusVersionId: string | null;
  readonly userSettings?: UserSettings;
}
