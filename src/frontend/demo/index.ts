import { DEMO_ANALYTICS_BRIEFINGS, DEMO_ANALYTICS_CONCEPTS, DEMO_ANALYTICS_COST } from "./analytics";
import { DEMO_BRIEFING_LIST, DEMO_DATES_RESPONSE, DEMO_STATUS, dateStr, getDemoBriefingByDate } from "./briefings";
import { DEMO_CONCEPT_RELATIONS, DEMO_CONCEPTS } from "./concepts";
import { DEMO_ME } from "./me";
import { DEMO_NOTIFICATIONS } from "./notifications";
import { getDemoPipeline } from "./pipeline";

/**
 * Maps an API method+path to static demo fixture data.
 * Returns `null` for paths that should fall through to the real backend
 * (shouldn't happen in demo mode, but defensive).
 */
export function resolveDemoResponse(method: string, rawPath: string): unknown | null {
  // Strip query string for matching — fixture data doesn't vary by params
  const path = rawPath.split("?")[0];

  // GET routes
  if (method === "GET") {
    if (path === "/api/me") return DEMO_ME;

    if (path === "/api/briefing/today") {
      return getDemoBriefingByDate(dateStr(0));
    }

    if (path === "/api/briefing/status") return DEMO_STATUS;

    if (path === "/api/briefings/dates" || path === "/api/briefing/dates") {
      return DEMO_DATES_RESPONSE;
    }

    if (path === "/api/briefings") {
      return {
        briefings: DEMO_BRIEFING_LIST,
        total: DEMO_BRIEFING_LIST.length,
        hasMore: false,
      };
    }

    // GET /api/briefing/:id/pipeline
    const pipelineMatch = path.match(/^\/api\/briefing\/([^/]+)\/pipeline$/);
    if (pipelineMatch) {
      return getDemoPipeline(pipelineMatch[1]);
    }

    // GET /api/briefing/:id/work-context
    const wcMatch = path.match(/^\/api\/briefing\/([^/]+)\/work-context$/);
    if (wcMatch) {
      const pipeline = getDemoPipeline(wcMatch[1]);
      return { sources: pipeline.workContextSources };
    }

    // GET /api/briefing/:id/near-misses
    const nmMatch = path.match(/^\/api\/briefing\/([^/]+)\/near-misses$/);
    if (nmMatch) {
      const pipeline = getDemoPipeline(nmMatch[1]);
      return { items: pipeline.nearMisses };
    }

    // GET /api/briefing/:date (YYYY-MM-DD pattern)
    const dateMatch = path.match(/^\/api\/briefing\/(\d{4}-\d{2}-\d{2})$/);
    if (dateMatch) {
      return getDemoBriefingByDate(dateMatch[1]);
    }

    // GET /api/concept/:id/history
    const historyMatch = path.match(/^\/api\/concept\/([^/]+)\/history$/);
    if (historyMatch) {
      const concept = DEMO_CONCEPTS.find((c) => c.id === historyMatch[1]);
      if (concept) {
        const history = (concept.depthHistory ?? []).map((depth, i) => ({
          depth,
          confidence: 0.5 + i * 0.05,
          source: i % 3 === 0 ? "quiz_calibration" : "briefing_exposure",
          detail: i % 3 === 0 ? "Calibration quiz — demonstrated applied understanding" : "Briefing piece exposure",
          date: new Date(Date.now() - (concept.depthHistory!.length - i) * 3 * 86400_000).toISOString().slice(0, 10),
        }));
        return { history };
      }
      return { history: [] };
    }

    // GET /api/concepts/:id
    const conceptIdMatch = path.match(/^\/api\/concepts\/([^/]+)$/);
    if (conceptIdMatch) {
      const concept = DEMO_CONCEPTS.find((c) => c.id === conceptIdMatch[1]);
      if (concept) {
        const relations = DEMO_CONCEPT_RELATIONS.filter(
          (r) => r.source_concept_id === concept.id || r.target_concept_id === concept.id,
        );
        const depthHistory = (concept.depthHistory ?? []).map((depth, i) => ({
          depth,
          confidence: 0.5 + i * 0.05,
          source: i % 3 === 0 ? "quiz_calibration" : "briefing_exposure",
          detail: i % 3 === 0 ? "Calibration quiz — demonstrated applied understanding" : "Briefing piece exposure",
          date: new Date(Date.now() - (concept.depthHistory!.length - i) * 3 * 86400_000).toISOString().slice(0, 10),
        }));
        return { concept, relations, artifacts: [], depthHistory };
      }
      return { error: "Concept not found" };
    }

    if (path === "/api/concepts") {
      return {
        concepts: DEMO_CONCEPTS,
        relations: DEMO_CONCEPT_RELATIONS,
        total: DEMO_CONCEPTS.length,
        hasMore: false,
      };
    }

    if (path === "/api/analytics/performance" || path === "/api/analytics/cost") {
      return DEMO_ANALYTICS_COST;
    }

    if (path === "/api/analytics/briefings") {
      return DEMO_ANALYTICS_BRIEFINGS;
    }

    if (path === "/api/analytics/learning") {
      return DEMO_ANALYTICS_CONCEPTS;
    }

    if (path === "/api/analytics/usage") {
      return {
        windowDays: 30,
        totals: {
          calls: 156,
          inputTokens: 420000,
          outputTokens: 185000,
          reasoningTokens: 0,
          cacheReadTokens: 32000,
          cacheWriteTokens: 15000,
          audioChars: 0,
          costUsd: 4.9,
        },
        byOperation: [
          {
            operation: "teaching_piece",
            modality: "text",
            calls: 78,
            inputTokens: 210000,
            outputTokens: 95000,
            reasoningTokens: 0,
            cacheReadTokens: 18000,
            cacheWriteTokens: 8000,
            audioChars: 0,
            costUsd: 2.45,
          },
          {
            operation: "selecting",
            modality: "text",
            calls: 25,
            inputTokens: 85000,
            outputTokens: 32000,
            reasoningTokens: 0,
            cacheReadTokens: 6000,
            cacheWriteTokens: 3000,
            audioChars: 0,
            costUsd: 1.1,
          },
          {
            operation: "concept_extraction",
            modality: "text",
            calls: 25,
            inputTokens: 65000,
            outputTokens: 28000,
            reasoningTokens: 0,
            cacheReadTokens: 4000,
            cacheWriteTokens: 2000,
            audioChars: 0,
            costUsd: 0.75,
          },
          {
            operation: "quiz",
            modality: "text",
            calls: 28,
            inputTokens: 60000,
            outputTokens: 30000,
            reasoningTokens: 0,
            cacheReadTokens: 4000,
            cacheWriteTokens: 2000,
            audioChars: 0,
            costUsd: 0.6,
          },
        ],
        byModel: [
          {
            provider: "anthropic",
            model: "claude-sonnet-4-20250514",
            modality: "text",
            calls: 128,
            inputTokens: 360000,
            outputTokens: 155000,
            reasoningTokens: 0,
            cacheReadTokens: 28000,
            cacheWriteTokens: 13000,
            audioChars: 0,
            costUsd: 3.18,
          },
          {
            provider: "openai",
            model: "gpt-4o-mini",
            modality: "text",
            calls: 28,
            inputTokens: 60000,
            outputTokens: 30000,
            reasoningTokens: 0,
            cacheReadTokens: 4000,
            cacheWriteTokens: 2000,
            audioChars: 0,
            costUsd: 1.72,
          },
        ],
        byOperationModel: [],
        byDay: [],
        currentTtsCharsInWindow: 0,
        ttsCatalog: [],
      };
    }

    if (path === "/api/analytics/budget") {
      return {
        cap: 35,
        spend: 4.9,
        monthStart: new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString(),
        byOperation: [
          { operation: "teaching_piece", modality: "text" as const, costUsd: 2.45, calls: 78 },
          { operation: "selecting", modality: "text" as const, costUsd: 1.1, calls: 25 },
          { operation: "concept_extraction", modality: "text" as const, costUsd: 0.75, calls: 25 },
          { operation: "quiz", modality: "text" as const, costUsd: 0.6, calls: 28 },
        ],
        byProvider: [
          { provider: "anthropic", costUsd: 3.18, calls: 128 },
          { provider: "openai", costUsd: 1.72, calls: 28 },
        ],
      };
    }

    if (path === "/api/notifications") {
      return {
        notifications: DEMO_NOTIFICATIONS,
        unreadCount: 1,
        inProgressCount: 0,
      };
    }

    if (path === "/api/settings") {
      return {
        settings: {
          signalSurfaceMap: DEMO_ME.settings.signalSurfaceMap,
          enabledSourceIds: DEMO_ME.settings.enabledSourceIds,
          filterPrompt: null,
          sourceFilterOverrides: {},
          budgetCapMonthly: 35,
          relevanceThreshold: 0.4,
        },
        slackChannels: [
          { id: "C01DEMO1", name: "eng-platform", memberCount: 24 },
          { id: "C01DEMO2", name: "incidents", memberCount: 45 },
          { id: "C01DEMO3", name: "backend-dev", memberCount: 18 },
        ],
      };
    }

    if (path === "/api/tts-models") {
      return { models: [], defaultId: null };
    }

    if (path === "/api/chat/threads") {
      return { threads: [] };
    }

    if (path === "/api/slack/channels") {
      return {
        channels: [
          { id: "C01DEMO1", name: "eng-platform", memberCount: 24 },
          { id: "C01DEMO2", name: "incidents", memberCount: 45 },
          { id: "C01DEMO3", name: "backend-dev", memberCount: 18 },
          { id: "C01DEMO4", name: "infra-alerts", memberCount: 12 },
        ],
      };
    }

    if (path === "/api/bookmarks") {
      return { bookmarks: [] };
    }

    if (path === "/api/onboarding/status") {
      return { isNewUser: false, hasConceptGraph: true, hasBaseline: true, hasBriefings: true, suggestBaseline: false };
    }

    if (path === "/api/quiz/baseline/status") {
      return { status: "idle", generating: false };
    }

    if (path === "/api/quiz/baseline") {
      return { generating: false, questions: [] };
    }

    // GET /api/piece/:id/series
    const seriesMatch = path.match(/^\/api\/piece\/([^/]+)\/series$/);
    if (seriesMatch) {
      return { seriesId: null, parts: [] };
    }

    if (path.startsWith("/api/settings/preview")) {
      return { channels: [], items: [], threads: [], incidents: [] };
    }

    if (path === "/api/users") {
      return {
        users: [
          {
            id: "usr_demo",
            email: DEMO_ME.email,
            displayName: DEMO_ME.displayName,
            isAdmin: true,
            createdAt: new Date(Date.now() - 30 * 86400_000).toISOString(),
            welcomedAsAdminAt: new Date(Date.now() - 29 * 86400_000).toISOString(),
          },
        ],
      };
    }

    if (path === "/api/health") {
      return { status: "ok", integrations: { anthropic: true, openai: true, linear: true, slack: true, github: true } };
    }

    if (path === "/api/stats") {
      return { monthlySpend: 4.9, budgetCap: 35, briefingsGenerated: 25, conceptCount: 20 };
    }
  }

  // POST routes
  if (method === "POST") {
    if (/^\/api\/quiz\/[^/]+\/answer$/.test(path)) {
      return {
        assessedDepth: 2.5,
        previousDepth: 2,
        reasoning: "Sample assessment. Demo mode doesn’t grade or save your answer.",
        gaps: { summary: "", specifics: [] },
        learningPath: [],
        conceptUpdated: true,
      };
    }
    if (path === "/api/briefing/generate") {
      return { status: "generated" };
    }
    return { ok: true };
  }

  // PATCH / DELETE / PUT fallback
  if (method === "PATCH" || method === "DELETE" || method === "PUT") {
    return { ok: true };
  }

  // In demo mode, never fall through to the real API — return an
  // empty-ish response for any unmatched GET path so the UI doesn't
  // crash or leak real user data.
  if (method === "GET") {
    return {};
  }

  return { ok: true };
}
