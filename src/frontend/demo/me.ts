export const DEMO_ME = {
  email: "alex@example.com",
  displayName: "Alex Chen",
  avatarUrl: "https://api.dicebear.com/7.x/avataaars/svg?seed=AlexChen",
  focusStatement:
    "Improving our API gateway reliability and migrating from REST to gRPC for internal services. Also exploring OpenTelemetry for distributed tracing.",
  focusVersionId: "fv_demo_1",
  aboutStatement:
    "Senior software engineer focused on building reliable distributed systems. Background in backend services, API design, and cloud infrastructure. Comfortable with Go, TypeScript, and Python. Learning Rust on the side.",
  aboutVersionId: "av_demo_1",
  settings: {
    budgetCapMonthly: 35,
    briefingCron: "0 5 * * *",
    relevanceThreshold: 0.4,
    nearMissFloor: 0.25,
    retentionDays: 365,
    signalSurfaceMap: {
      github: { username: "alexchen-dev" },
      slack: { channels: ["C01DEMO1", "C01DEMO2"], channelNames: ["#eng-platform", "#incidents"], historyDays: 7 },
    },
    enabledSourceIds: ["linear", "slack", "github"],
  },
  identity: { type: "cloudflare-access", email: "alex@example.com" },
  isAdmin: true,
  needsBootstrapWelcome: false,
};
