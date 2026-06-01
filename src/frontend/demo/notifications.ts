import type { AppNotification } from "../hooks/useNotifications";

function hoursAgo(h: number): string {
  return new Date(Date.now() - h * 3600_000).toISOString();
}

export const DEMO_NOTIFICATIONS: AppNotification[] = [
  {
    id: "notif_demo_1",
    kind: "briefing_generation",
    status: "ready",
    title: "Today's briefing is ready",
    body: "3 teaching pieces covering circuit breakers, gRPC streaming, and distributed tracing.",
    actionUrl: "/",
    progress: null,
    payload: {},
    acknowledgedAt: null,
    createdAt: hoursAgo(2),
    updatedAt: hoursAgo(2),
  },
  {
    id: "notif_demo_2",
    kind: "deep_dive",
    status: "ready",
    title: "Deep dive generated",
    body: 'Your deep dive on "Token Bucket vs Sliding Window Rate Limiting" is ready to read.',
    actionUrl: "/briefing",
    progress: null,
    payload: { pieceId: "tp_demo_4" },
    acknowledgedAt: hoursAgo(18),
    createdAt: hoursAgo(20),
    updatedAt: hoursAgo(20),
  },
  {
    id: "notif_demo_3",
    kind: "briefing_generation",
    status: "failed",
    title: "Briefing generation failed",
    body: "Upstream rate limit from OpenAI — try regenerating in a few minutes.",
    actionUrl: null,
    progress: null,
    payload: { error: "rate_limited" },
    acknowledgedAt: hoursAgo(44),
    createdAt: hoursAgo(48),
    updatedAt: hoursAgo(47),
  },
  {
    id: "notif_demo_4",
    kind: "briefing_generation",
    status: "ready",
    title: "Yesterday's briefing is ready",
    body: "4 pieces on rate limiting, connection pooling, Kubernetes HPA, and error budgets.",
    actionUrl: "/",
    progress: null,
    payload: {},
    acknowledgedAt: hoursAgo(22),
    createdAt: hoursAgo(24),
    updatedAt: hoursAgo(24),
  },
];
