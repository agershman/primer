function isoAgo(daysAgo: number, h = 6, m = 30, s = 0): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(h, m, s, 0);
  return d.toISOString();
}

function dateStr(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

interface PipelineStep {
  stepKey: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  itemsProcessed: number | null;
  modelUsed: string | null;
  metadata: Record<string, unknown> | null;
}

function buildSteps(dayOffset: number): PipelineStep[] {
  const base = isoAgo(dayOffset, 6, 30, 0);
  const baseMs = new Date(base).getTime();
  let cursor = 0;

  function step(
    key: string,
    durationMs: number,
    items: number | null,
    model: string | null,
    meta: Record<string, unknown> | null,
  ): PipelineStep {
    const startedAt = new Date(baseMs + cursor).toISOString();
    cursor += durationMs;
    const finishedAt = new Date(baseMs + cursor).toISOString();
    return { stepKey: key, startedAt, finishedAt, durationMs, itemsProcessed: items, modelUsed: model, metadata: meta };
  }

  return [
    step("work_context", 2800, 1, null, {
      providers: [
        {
          id: "linear",
          name: "Linear",
          enabled: true,
          fetched: true,
          itemCount: 4,
          errored: false,
          sampleItems: [
            { title: "Implement circuit breaker for payment service" },
            { title: "gRPC migration: user service endpoints" },
          ],
        },
        {
          id: "slack",
          name: "Slack",
          enabled: true,
          fetched: true,
          itemCount: 12,
          errored: false,
          sampleItems: [{ title: "Circuit breaker discussion" }, { title: "gRPC streaming performance" }],
        },
        {
          id: "github",
          name: "GitHub",
          enabled: true,
          fetched: true,
          itemCount: 3,
          errored: false,
          sampleItems: [{ title: "feat: add circuit breaker middleware" }],
        },
        {
          id: "incident_io",
          name: "incident.io",
          enabled: false,
          fetched: false,
          itemCount: 0,
          errored: false,
          sampleItems: [],
        },
      ],
    }),
    step("slack_filter", 3200, 12, "claude-haiku-4-5-20251001", {
      totalSlackCount: 12,
      keptSlackCount: 8,
      failedOpen: false,
      droppedItems: [
        {
          id: "sl_drop_1",
          sourceType: "slack_thread",
          title: "Random lunch poll in #eng-platform",
          score: 0.12,
          reason: "Social/off-topic — no technical content",
        },
        {
          id: "sl_drop_2",
          sourceType: "slack_thread",
          title: "Office wifi issues thread",
          score: 0.08,
          reason: "Facilities concern, not engineering",
        },
        {
          id: "sl_drop_3",
          sourceType: "slack_thread",
          title: "Team outing planning",
          score: 0.05,
          reason: "Social coordination, no learning value",
        },
        {
          id: "sl_drop_4",
          sourceType: "slack_thread",
          title: "Vacation coverage thread",
          score: 0.15,
          reason: "Scheduling logistics, no technical substance",
        },
      ],
    }),
    step("concepts", 4100, 3, "claude-haiku-4-5-20251001", {
      workContextItems: 19,
      newConceptIds: 2,
      existingConceptIds: 8,
      tokensInput: 4200,
      tokensOutput: 1800,
      buckets: [{ filterLabel: "global", sourceTypes: ["linear_issue", "slack_thread", "github_pr"], itemCount: 19 }],
    }),
    step("adjacent", 1900, 2, "claude-haiku-4-5-20251001", {
      relevant: 2,
      nearMisses: 2,
      sourceErrors: 0,
    }),
    step("selecting", 5200, 6, "claude-haiku-4-5-20251001", {
      candidates: 6,
      outcomes: [
        {
          conceptName: "Circuit Breakers",
          conceptId: "cpt_demo_4",
          priority: 1,
          depthScore: 2.1,
          sourceType: "current-work",
          focusScore: 0.92,
          focusReason: "Directly relevant to API gateway reliability goal",
          selected: true,
          droppedReason: null,
        },
        {
          conceptName: "gRPC",
          conceptId: "cpt_demo_1",
          priority: 2,
          depthScore: 2.8,
          sourceType: "current-work",
          focusScore: 0.88,
          focusReason: "Core to REST-to-gRPC migration effort",
          selected: true,
          droppedReason: null,
        },
        {
          conceptName: "Distributed Tracing",
          conceptId: "cpt_demo_17",
          priority: 3,
          depthScore: 1.5,
          sourceType: "adjacent",
          focusScore: 0.85,
          focusReason: "Adjacent to OpenTelemetry exploration goal",
          selected: true,
          droppedReason: null,
        },
        {
          conceptName: "WebAssembly",
          conceptId: "cpt_x1",
          priority: 3,
          depthScore: 0.5,
          sourceType: "adjacent",
          focusScore: 0.32,
          focusReason: "Interesting but outside current focus areas",
          selected: false,
          droppedReason: "cap_adjacent",
        },
        {
          conceptName: "CSS Container Queries",
          conceptId: "cpt_x2",
          priority: 3,
          depthScore: 0.2,
          sourceType: "adjacent",
          focusScore: 0.12,
          focusReason: "Frontend topic, user is backend-focused",
          selected: false,
          droppedReason: "cap_adjacent",
        },
        {
          conceptName: "GraphQL Federation",
          conceptId: "cpt_x3",
          priority: 3,
          depthScore: 1.0,
          sourceType: "adjacent",
          focusScore: 0.41,
          focusReason: "API-adjacent but user focuses on gRPC, not GraphQL",
          selected: false,
          droppedReason: "cap_adjacent",
        },
      ],
    }),
    step("teaching_piece", 8500, 3, "claude-sonnet-4-20250514", {
      conceptName: "Circuit Breakers",
      pieceType: "explainer",
      targetDepth: 2.1,
      ok: true,
      continuation: null,
    }),
    step("quiz", 2100, 3, "gpt-4o-mini", null),
    step("finishing", 350, 1, null, null),
  ];
}

const BRIEFING_IDS = Array.from({ length: 5 }, (_, i) => `br_demo_${i + 1}`);

export function getDemoPipeline(briefingId: string) {
  const idx = BRIEFING_IDS.indexOf(briefingId);
  const dayOffset = idx >= 0 ? idx : 0;

  return {
    briefingId,
    status: "ready",
    briefingDate: dateStr(dayOffset),
    createdAt: isoAgo(dayOffset, 6, 30),
    updatedAt: isoAgo(dayOffset, 6, 31),
    generatedAt: isoAgo(dayOffset, 6, 31),
    workContextSources: [
      {
        type: "linear",
        label: "Linear",
        count: 4,
        items: [
          {
            id: "LIN-1234",
            title: "Implement circuit breaker for payment service",
            url: "https://linear.app/team/LIN-1234",
          },
          { id: "LIN-1235", title: "gRPC migration: user service endpoints", url: "https://linear.app/team/LIN-1235" },
          {
            id: "LIN-1236",
            title: "Add OpenTelemetry instrumentation to gateway",
            url: "https://linear.app/team/LIN-1236",
          },
          { id: "LIN-1237", title: "Rate limiter config for public API", url: "https://linear.app/team/LIN-1237" },
        ],
      },
      {
        type: "slack",
        label: "Slack",
        count: 12,
        items: [
          { id: "sl_1", title: "#backend-eng: Circuit breaker discussion" },
          { id: "sl_2", title: "#backend-eng: gRPC streaming performance" },
          { id: "sl_3", title: "#infra: K8s HPA custom metrics setup" },
          { id: "sl_4", title: "#incidents: Payment timeout investigation" },
          { id: "sl_5", title: "#backend-eng: Connection pool exhaustion" },
          { id: "sl_6", title: "#observability: OTel collector configuration" },
          { id: "sl_7", title: "#backend-eng: Proto schema review" },
          { id: "sl_8", title: "#infra: Service mesh evaluation" },
        ],
      },
      {
        type: "github",
        label: "GitHub",
        count: 3,
        items: [
          {
            id: "PR-891",
            title: "feat: add circuit breaker middleware",
            url: "https://github.com/org/gateway/pull/891",
          },
          {
            id: "PR-892",
            title: "refactor: gRPC client connection pooling",
            url: "https://github.com/org/services/pull/892",
          },
          { id: "PR-893", title: "chore: OpenTelemetry SDK upgrade", url: "https://github.com/org/platform/pull/893" },
        ],
      },
    ],
    modelsUsed: {
      conceptExtraction: "claude-haiku-4-5-20251001",
      adjacentScoring: "claude-haiku-4-5-20251001",
      teachingPiece: "claude-sonnet-4-20250514",
      quizGeneration: "claude-haiku-4-5-20251001",
      continuationClassifier: "claude-haiku-4-5-20251001",
      focusScoring: "claude-haiku-4-5-20251001",
    },
    redundantDrafts:
      dayOffset === 0
        ? []
        : [
            {
              predecessor_id: "tp_demo_prev",
              predecessor_title: "gRPC Basics",
              predecessor_series_id: "ser_demo_grpc",
              predecessor_part_number: 1,
              reason: "No new signals since Part 1 published",
            },
          ],
    deadStep: null,
    finalize: {
      reason: null,
      conceptsExtracted: 10,
      existingConceptsReferenced: 8,
      adjacentItemsScored: 5,
      candidateCount: 6,
      selectedCount: 3,
      totalPieces: 3,
      errors: [],
    },
    steps: buildSteps(dayOffset),
    nearMisses: [
      {
        title: "WebAssembly Edge Computing",
        sourceType: "rss",
        sourceLabel: "The New Stack",
        relevanceScore: 0.32,
        exclusionReason: "Below relevance floor (0.5)",
        url: "https://thenewstack.io/wasm-edge",
      },
      {
        title: "GraphQL Federation Patterns",
        sourceType: "rss",
        sourceLabel: "Apollo Blog",
        relevanceScore: 0.41,
        exclusionReason: "Below relevance floor (0.5)",
        url: "https://apollographql.com/blog/federation",
      },
    ],
    discovered: [
      {
        title: "OpenTelemetry Collector Architecture",
        sourceType: "rss",
        url: "https://opentelemetry.io/docs/collector/",
        summary: "Deep dive into the OTel Collector pipeline",
        relevanceScore: 0.85,
        relevanceConcepts: ["OpenTelemetry", "Distributed Tracing"],
      },
      {
        title: "Envoy Proxy Circuit Breaking",
        sourceType: "web",
        url: "https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/upstream/circuit_breaking",
        summary: "How Envoy implements circuit breaker patterns",
        relevanceScore: 0.78,
        relevanceConcepts: ["Circuit Breakers", "Service Mesh"],
      },
    ],
    pieces: [
      {
        id: "tp_demo_1",
        title: "Circuit Breaker Patterns for API Gateways",
        selectionReasoning: "Directly addresses current Linear work on payment service reliability",
        sourceType: "current-work",
        seriesId: null,
        partNumber: null,
        position: 1,
        targetDepth: 2.5,
      },
      {
        id: "tp_demo_2",
        title: "gRPC Bidirectional Streaming",
        selectionReasoning: "Continuation of gRPC series; user actively migrating services",
        sourceType: "current-work",
        seriesId: "ser_demo_grpc",
        partNumber: 2,
        position: 2,
        targetDepth: 3.0,
      },
      {
        id: "tp_demo_3",
        title: "Distributed Tracing Context Propagation",
        selectionReasoning: "Adjacent to OTel exploration; connects to tracing work in Slack",
        sourceType: "adjacent",
        seriesId: null,
        partNumber: null,
        position: 3,
        targetDepth: 2.0,
      },
    ],
  };
}
