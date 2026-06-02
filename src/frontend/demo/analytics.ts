function dateStr(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

function isoAgo(daysAgo: number, h = 7, m = 12): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
}

export const DEMO_ANALYTICS_COST = {
  windowDays: 30,
  stepStats: [
    {
      stepKey: "work_context",
      modelUsed: null,
      runs: 25,
      itemsTotal: 25,
      avgMs: 2800,
      p50Ms: 2600,
      p95Ms: 4100,
      maxMs: 5200,
    },
    {
      stepKey: "slack_filter",
      modelUsed: "gpt-4o-mini",
      runs: 25,
      itemsTotal: 310,
      avgMs: 3200,
      p50Ms: 3100,
      p95Ms: 4500,
      maxMs: 5800,
    },
    {
      stepKey: "concepts",
      modelUsed: "claude-sonnet-4-20250514",
      runs: 25,
      itemsTotal: 60,
      avgMs: 4100,
      p50Ms: 3900,
      p95Ms: 5500,
      maxMs: 6800,
    },
    {
      stepKey: "adjacent",
      modelUsed: null,
      runs: 25,
      itemsTotal: 45,
      avgMs: 1900,
      p50Ms: 1700,
      p95Ms: 3200,
      maxMs: 4100,
    },
    {
      stepKey: "selecting",
      modelUsed: "claude-sonnet-4-20250514",
      runs: 25,
      itemsTotal: 90,
      avgMs: 5200,
      p50Ms: 5000,
      p95Ms: 7200,
      maxMs: 8900,
    },
    {
      stepKey: "teaching_piece",
      modelUsed: "claude-sonnet-4-20250514",
      runs: 78,
      itemsTotal: 78,
      avgMs: 8500,
      p50Ms: 8200,
      p95Ms: 12000,
      maxMs: 14500,
    },
    {
      stepKey: "quiz",
      modelUsed: "gpt-4o-mini",
      runs: 78,
      itemsTotal: 78,
      avgMs: 2100,
      p50Ms: 1900,
      p95Ms: 3200,
      maxMs: 4000,
    },
    { stepKey: "finishing", modelUsed: null, runs: 25, itemsTotal: 25, avgMs: 350, p50Ms: 300, p95Ms: 600, maxMs: 850 },
  ],
  briefingTotals: Array.from({ length: 5 }, (_, i) => ({
    briefingId: `br_demo_${i + 1}`,
    briefingDate: dateStr(i),
    totalMs: [28200, 31500, 25800, 29400, 27100][i],
  })),
  costByDay: Array.from({ length: 14 }, (_, i) => {
    const day = dateStr(13 - i);
    const base = 0.35 + Math.sin(i * 0.7) * 0.12;
    return {
      day,
      costUsd: Math.round(base * 1000) / 1000,
      tokens: 18000 + Math.floor(Math.random() * 6000),
      audioChars: 0,
      byProvider: {
        anthropic: Math.round(base * 0.65 * 1000) / 1000,
        openai: Math.round(base * 0.35 * 1000) / 1000,
      },
      byModality: { text: Math.round(base * 1000) / 1000 },
    };
  }),
  monthlyByProvider: { anthropic: 3.18, openai: 1.72 },
  monthlyByModality: { text: 4.9 },
};

export const DEMO_ANALYTICS_BRIEFINGS = {
  briefings: Array.from({ length: 5 }, (_, i) => ({
    id: `br_demo_${i + 1}`,
    briefingDate: dateStr(i),
    status: "ready",
    createdAt: isoAgo(i, 6, 30),
    updatedAt: isoAgo(i, 6, 31),
    generatedAt: isoAgo(i, 6, 31),
    modelsUsed: { "claude-sonnet-4-20250514": 4, "gpt-4o-mini": 2 },
    totalMs: [28200, 31500, 25800, 29400, 27100][i],
    steps: [
      {
        stepKey: "work_context",
        startedAt: isoAgo(i, 6, 30),
        finishedAt: isoAgo(i, 6, 30),
        durationMs: 2800,
        itemsProcessed: 1,
        modelUsed: null,
        metadata: null,
      },
      {
        stepKey: "slack_filter",
        startedAt: isoAgo(i, 6, 30),
        finishedAt: isoAgo(i, 6, 30),
        durationMs: 3200,
        itemsProcessed: 12,
        modelUsed: "gpt-4o-mini",
        metadata: null,
      },
      {
        stepKey: "concepts",
        startedAt: isoAgo(i, 6, 30),
        finishedAt: isoAgo(i, 6, 30),
        durationMs: 4100,
        itemsProcessed: 3,
        modelUsed: "claude-sonnet-4-20250514",
        metadata: null,
      },
      {
        stepKey: "adjacent",
        startedAt: isoAgo(i, 6, 30),
        finishedAt: isoAgo(i, 6, 30),
        durationMs: 1900,
        itemsProcessed: 2,
        modelUsed: null,
        metadata: null,
      },
      {
        stepKey: "selecting",
        startedAt: isoAgo(i, 6, 30),
        finishedAt: isoAgo(i, 6, 30),
        durationMs: 5200,
        itemsProcessed: 6,
        modelUsed: "claude-sonnet-4-20250514",
        metadata: null,
      },
      {
        stepKey: "teaching_piece",
        startedAt: isoAgo(i, 6, 30),
        finishedAt: isoAgo(i, 6, 31),
        durationMs: 8500,
        itemsProcessed: 3,
        modelUsed: "claude-sonnet-4-20250514",
        metadata: null,
      },
      {
        stepKey: "quiz",
        startedAt: isoAgo(i, 6, 31),
        finishedAt: isoAgo(i, 6, 31),
        durationMs: 2100,
        itemsProcessed: 3,
        modelUsed: "gpt-4o-mini",
        metadata: null,
      },
      {
        stepKey: "finishing",
        startedAt: isoAgo(i, 6, 31),
        finishedAt: isoAgo(i, 6, 31),
        durationMs: 350,
        itemsProcessed: 1,
        modelUsed: null,
        metadata: null,
      },
    ],
  })),
};

export const DEMO_ANALYTICS_CONCEPTS = {
  windowDays: 30,
  totalConcepts: 20,
  depthDistribution: [
    { bucket: 0, count: 3 },
    { bucket: 1, count: 5 },
    { bucket: 2, count: 5 },
    { bucket: 3, count: 5 },
    { bucket: 4, count: 2 },
  ],
  conceptsAddedByDay: Array.from({ length: 7 }, (_, i) => ({
    day: dateStr(20 - i * 3),
    count: [4, 3, 2, 3, 2, 3, 3][i],
  })),
  topMovers: [
    { id: "cpt_demo_1", name: "gRPC", currentDepth: 2.8, confidence: 0.75, delta: 1.3 },
    { id: "cpt_demo_4", name: "Circuit Breakers", currentDepth: 2.1, confidence: 0.7, delta: 0.9 },
    { id: "cpt_demo_7", name: "OpenTelemetry", currentDepth: 1.8, confidence: 0.65, delta: 0.8 },
    { id: "cpt_demo_17", name: "Distributed Tracing", currentDepth: 1.5, confidence: 0.6, delta: 0.7 },
    { id: "cpt_demo_3", name: "mTLS", currentDepth: 1.2, confidence: 0.55, delta: 0.4 },
  ],
  quizzes: { completed: 12, cumulativeDepthGain: 4.2 },
  feedback: { positive: 18, negative: 3 },
};
