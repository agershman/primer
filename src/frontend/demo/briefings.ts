import type { BriefingData, BriefingListItem, QuizData, RedundantDraftEntry, TeachingPieceData } from "../types";

export function dateStr(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}

function isoAgo(daysAgo: number, h = 7, m = 0): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
}

// ---------------------------------------------------------------------------
// Day 1 (today): Circuit Breakers, gRPC Streaming, Distributed Tracing
// ---------------------------------------------------------------------------

const DAY1_PIECES: TeachingPieceData[] = [
  {
    id: "tp_demo_1",
    title: "Circuit Breaker Patterns for API Gateways",
    piece_type: "pattern",
    source_type: "current-work",
    source_ref: "LIN-1234",
    read_time_minutes: 4,
    content: [
      { type: "heading", value: "Why Circuit Breakers Matter at the Gateway" },
      {
        type: "text",
        value:
          "When your API gateway fans out to dozens of downstream services, a single slow or failing backend can consume all available connections and cascade failures across the entire system. Circuit breakers act as automatic switches that detect failure patterns and temporarily halt requests to a degraded service, giving it time to recover while the rest of your system continues to function normally. This is especially critical at the gateway layer because it sits at the boundary between external clients and your internal service mesh — a failure here is a failure for everyone.",
      },
      {
        type: "text",
        value:
          "The classic circuit breaker operates in three states: **Closed** (normal operation, requests flow through), **Open** (failures exceeded threshold, requests are immediately rejected), and **Half-Open** (a probe request is sent to test if the backend has recovered). The transition thresholds — failure count, failure rate, and recovery timeout — are the main tuning knobs. Getting these wrong either trips the breaker too eagerly (false positives during normal variance) or too late (the cascade has already started).",
      },
      { type: "heading", value: "Implementation in Go" },
      {
        type: "text",
        value:
          "Here is a minimal circuit breaker implementation suitable for an API gateway middleware. It tracks failures using a sliding window and transitions between states based on configurable thresholds. The half-open state allows exactly one probe request through before deciding whether to re-close or re-open the circuit.",
      },
      {
        type: "code",
        value: `type State int

const (
\tClosed State = iota
\tOpen
\tHalfOpen
)

type CircuitBreaker struct {
\tmu            sync.Mutex
\tstate         State
\tfailures      int
\tsuccesses     int
\tthreshold     int
\trecoveryTime  time.Duration
\tlastFailure   time.Time
}

func (cb *CircuitBreaker) Execute(fn func() error) error {
\tcb.mu.Lock()
\tswitch cb.state {
\tcase Open:
\t\tif time.Since(cb.lastFailure) > cb.recoveryTime {
\t\t\tcb.state = HalfOpen
\t\t\tcb.successes = 0
\t\t} else {
\t\t\tcb.mu.Unlock()
\t\t\treturn ErrCircuitOpen
\t\t}
\tcase HalfOpen:
\t\t// Allow only one probe request at a time
\t}
\tcb.mu.Unlock()

\terr := fn()

\tcb.mu.Lock()
\tdefer cb.mu.Unlock()
\tif err != nil {
\t\tcb.failures++
\t\tcb.lastFailure = time.Now()
\t\tif cb.failures >= cb.threshold {
\t\t\tcb.state = Open
\t\t}
\t\treturn err
\t}

\tif cb.state == HalfOpen {
\t\tcb.successes++
\t\tif cb.successes >= 3 {
\t\t\tcb.state = Closed
\t\t\tcb.failures = 0
\t\t}
\t}
\treturn nil
}`,
        language: "go",
      },
      { type: "heading", value: "Gateway-Specific Considerations" },
      {
        type: "text",
        value:
          "At the gateway layer, you typically want per-route or per-upstream circuit breakers rather than a single global one. A payment service outage shouldn't trip the breaker for your user profile service. Most production gateways (Envoy, Kong, APISIX) implement this as per-upstream-cluster health tracking. The key insight is that your gateway's circuit breaker should be informed by the upstream's SLO — if the service promises 99.9% availability, your failure threshold should be calibrated against that baseline, not an arbitrary number.",
      },
      {
        type: "text",
        value:
          "Consider also implementing a **bulkhead pattern** alongside circuit breakers: dedicate a bounded connection pool per upstream so that a slow backend exhausts only its own pool, not shared resources. Together, circuit breakers (fail fast on broken backends) and bulkheads (isolate resource consumption) form the core reliability stack for any serious API gateway deployment.",
      },
    ],
    concepts: [
      { id: "cpt_demo_4", name: "Circuit Breakers", depth: 2.1, confidence: 0.7 },
      { id: "cpt_demo_19", name: "API Gateway", depth: 3.5, confidence: 0.85 },
    ],
    resources: [
      {
        label: "Microsoft: Circuit Breaker Pattern",
        url: "https://learn.microsoft.com/en-us/azure/architecture/patterns/circuit-breaker",
        type: "docs",
      },
      { label: "Netflix Hystrix (archived)", url: "https://github.com/Netflix/Hystrix/wiki", type: "docs" },
      {
        label: "Envoy Circuit Breaking",
        url: "https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/upstream/circuit_breaking",
        type: "docs",
      },
    ],
    why_chosen:
      "Directly relevant to your current Linear ticket on implementing circuit breakers for the payment service, and aligns with your API gateway reliability focus.",
    has_deep_dive: true,
    deep_dive_read_time: 8,
    feedback: null,
    read_at: null,
    position: 1,
    model_used: "claude-sonnet-4-20250514",
    source_context: [
      {
        type: "linear",
        id: "LIN-1234",
        title: "Implement circuit breaker for payment service",
        url: "https://linear.app/team/LIN-1234",
      },
    ],
    created_at: isoAgo(0, 6, 31),
  },
  {
    id: "tp_demo_2",
    title: "gRPC Bidirectional Streaming",
    piece_type: "deep-dive",
    source_type: "current-work",
    source_ref: "LIN-1235",
    read_time_minutes: 4,
    series_id: "ser_demo_grpc",
    part_number: 2,
    content: [
      { type: "heading", value: "Beyond Unary: When Streaming Shines" },
      {
        type: "text",
        value:
          "In Part 1, we covered unary and server-streaming RPCs — the bread and butter of most gRPC services. Bidirectional streaming opens a fundamentally different interaction model: both client and server send a stream of messages independently over a single HTTP/2 connection. Neither side needs to wait for the other to finish before sending the next message. This makes it ideal for real-time scenarios like chat applications, collaborative editing, telemetry pipelines, and — most relevant to your migration — long-lived connections where both sides produce data asynchronously.",
      },
      {
        type: "text",
        value:
          "The key mental model shift is that a bidi stream is not a request-response cycle. It is two independent message streams multiplexed on one connection. The client can send 10 messages before the server responds to the first one. The server can push messages the client never explicitly asked for. The only ordering guarantee is FIFO within each direction — message 3 from the client arrives after message 2, but there is no guarantee about interleaving with server messages.",
      },
      { type: "heading", value: "Proto Definition and Go Implementation" },
      {
        type: "code",
        value: `service Gateway {
  // Client sends route config updates,
  // server streams back health status changes
  rpc RouteSync(stream RouteUpdate) returns (stream HealthEvent);
}

message RouteUpdate {
  string route_id = 1;
  RouteConfig config = 2;
}

message HealthEvent {
  string upstream_id = 1;
  HealthStatus status = 2;
  int64 latency_p99_ms = 3;
}`,
        language: "protobuf",
      },
      {
        type: "text",
        value:
          "On the server side, you implement the handler by reading from the stream and writing to it concurrently. A common pattern is to spawn a goroutine for reading client messages and use the main goroutine for sending server messages. The stream's context handles cancellation for both directions.",
      },
      {
        type: "code",
        value: `func (s *GatewayServer) RouteSync(stream pb.Gateway_RouteSyncServer) error {
\tctx := stream.Context()

\t// Read client updates in a separate goroutine
\tupdates := make(chan *pb.RouteUpdate, 16)
\tgo func() {
\t\tdefer close(updates)
\t\tfor {
\t\t\tupdate, err := stream.Recv()
\t\t\tif err == io.EOF {
\t\t\t\treturn
\t\t\t}
\t\t\tif err != nil {
\t\t\t\tlog.Printf("recv error: %v", err)
\t\t\t\treturn
\t\t\t}
\t\t\tupdates <- update
\t\t}
\t}()

\tticker := time.NewTicker(5 * time.Second)
\tdefer ticker.Stop()

\tfor {
\t\tselect {
\t\tcase <-ctx.Done():
\t\t\treturn ctx.Err()
\t\tcase update, ok := <-updates:
\t\t\tif !ok {
\t\t\t\treturn nil // client closed
\t\t\t}
\t\t\ts.applyRouteUpdate(update)
\t\tcase <-ticker.C:
\t\t\tevent := s.collectHealthSnapshot()
\t\t\tif err := stream.Send(event); err != nil {
\t\t\t\treturn err
\t\t\t}
\t\t}
\t}
}`,
        language: "go",
      },
      { type: "heading", value: "Error Handling and Backpressure" },
      {
        type: "text",
        value:
          "Bidirectional streams introduce error handling challenges that don't exist in unary RPCs. When one side encounters an error, it needs to signal the other side gracefully. gRPC handles this through stream-level status codes — calling `SendMsg` after the peer has closed returns an error, and the context propagates cancellation in both directions. For backpressure, gRPC relies on HTTP/2 flow control: if the receiver isn't consuming messages fast enough, the sender's `Send` call will eventually block. This is generally the right behavior, but you should monitor for it — a sender blocked on flow control for too long usually indicates a consumer that can't keep up, which is a capacity planning signal.",
      },
    ],
    concepts: [
      { id: "cpt_demo_1", name: "gRPC", depth: 2.8, confidence: 0.75 },
      { id: "cpt_demo_2", name: "HTTP/2", depth: 3.5, confidence: 0.85 },
    ],
    resources: [
      {
        label: "gRPC Bidirectional Streaming Guide",
        url: "https://grpc.io/docs/languages/go/basics/#bidirectional-streaming-rpc",
        type: "docs",
      },
      {
        label: "HTTP/2 Flow Control Explained",
        url: "https://httpwg.org/specs/rfc9113.html#FlowControl",
        type: "docs",
      },
    ],
    why_chosen:
      "Continuation of your gRPC learning series — you've covered unary RPCs, and bidirectional streaming is the next building block for your REST-to-gRPC migration.",
    has_deep_dive: false,
    deep_dive_read_time: null,
    feedback: null,
    read_at: null,
    position: 2,
    model_used: "claude-sonnet-4-20250514",
    source_context: [
      {
        type: "linear",
        id: "LIN-1235",
        title: "gRPC migration: user service endpoints",
        url: "https://linear.app/team/LIN-1235",
      },
    ],
    created_at: isoAgo(0, 6, 31),
  },
  {
    id: "tp_demo_3",
    title: "Distributed Tracing Context Propagation",
    piece_type: "explainer",
    source_type: "adjacent",
    source_ref: null,
    read_time_minutes: 3,
    content: [
      { type: "heading", value: "The Propagation Problem" },
      {
        type: "text",
        value:
          "Distributed tracing is only useful if the trace context — the trace ID and span ID that link related operations together — follows the request as it crosses service boundaries. Without proper propagation, you end up with disconnected spans: each service reports its own timing data, but you can't stitch them into a single end-to-end trace. This is the context propagation problem, and it's more subtle than it first appears because modern architectures have many boundary types: HTTP, gRPC, message queues, database calls, and async job processors.",
      },
      {
        type: "text",
        value:
          "OpenTelemetry standardizes propagation through the W3C Trace Context specification. Two HTTP headers carry the state: `traceparent` (the trace ID, parent span ID, and trace flags) and `tracestate` (vendor-specific key-value pairs). When a service receives a request, it extracts the context from these headers, creates a child span, and injects the updated context into any outgoing requests. This extract → create → inject cycle is the fundamental propagation loop.",
      },
      { type: "heading", value: "W3C Trace Context Format" },
      {
        type: "code",
        value: `traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01
             ──  ────────────────────────────────  ────────────────  ──
           version         trace-id                 parent-id     flags
                     (32 hex = 128 bits)        (16 hex = 64 bits)  (sampled)

tracestate: vendor1=value1,vendor2=value2`,
        language: "text",
      },
      { type: "heading", value: "Propagation Across Async Boundaries" },
      {
        type: "text",
        value:
          "HTTP headers work for synchronous request-response patterns, but what about asynchronous messaging? When you enqueue a Kafka message, there's no HTTP request to attach headers to. OpenTelemetry solves this by defining a generic `TextMapPropagator` interface that can inject context into any carrier — HTTP headers, Kafka record headers, AMQP message properties, or even Redis keys. The key insight is that the propagation mechanism is decoupled from the transport: you serialize context into a set of key-value pairs, and the carrier is responsible for transmitting them.",
      },
      {
        type: "text",
        value:
          "In practice, the trickiest propagation boundary is between a request handler and background work it spawns. If your HTTP handler enqueues a job and returns, the trace context needs to travel with the job payload. Otherwise, the background processor creates a new root span and you lose the connection to the originating request. Most OpenTelemetry SDKs handle this automatically for well-known transports, but custom job processors usually require manual context injection into the job metadata.",
      },
    ],
    concepts: [
      { id: "cpt_demo_17", name: "Distributed Tracing", depth: 1.5, confidence: 0.6 },
      { id: "cpt_demo_7", name: "OpenTelemetry", depth: 1.8, confidence: 0.65 },
    ],
    resources: [
      { label: "W3C Trace Context Spec", url: "https://www.w3.org/TR/trace-context/", type: "docs" },
      {
        label: "OTel Context Propagation",
        url: "https://opentelemetry.io/docs/concepts/context-propagation/",
        type: "docs",
      },
      {
        label: "Lightstep: Propagation Deep Dive",
        url: "https://opentelemetry.io/docs/specs/otel/context/api-propagators/",
        type: "article",
      },
    ],
    why_chosen:
      "Adjacent to your OpenTelemetry exploration — understanding propagation mechanics is a prerequisite before instrumenting your services.",
    has_deep_dive: false,
    deep_dive_read_time: null,
    feedback: null,
    read_at: null,
    position: 3,
    model_used: "claude-sonnet-4-20250514",
    created_at: isoAgo(0, 6, 31),
  },
];

// ---------------------------------------------------------------------------
// Day 2: Rate Limiting, Connection Pooling, K8s HPA, Error Budgets
// ---------------------------------------------------------------------------

const DAY2_PIECES: TeachingPieceData[] = [
  {
    id: "tp_demo_4",
    title: "Token Bucket vs Sliding Window Rate Limiting",
    piece_type: "deep-dive",
    source_type: "current-work",
    source_ref: "LIN-1237",
    read_time_minutes: 4,
    content: [
      { type: "heading", value: "Two Approaches to the Same Problem" },
      {
        type: "text",
        value:
          "Rate limiting protects your services from overload, but the algorithm you choose determines the traffic shape your clients experience. The two most common approaches — token bucket and sliding window — have fundamentally different burst characteristics. Understanding the trade-offs is critical when configuring rate limits on your API gateway, because the wrong choice can either allow dangerous traffic spikes or unfairly throttle legitimate clients during normal usage patterns.",
      },
      {
        type: "text",
        value:
          "The **token bucket** algorithm maintains a bucket of tokens that refills at a constant rate. Each request consumes one token. When the bucket is empty, requests are rejected (or queued). The bucket has a maximum capacity, which determines the burst size — how many requests can arrive simultaneously before throttling kicks in. A bucket with capacity 100 and refill rate 10/sec allows a burst of 100 requests followed by a steady 10/sec.",
      },
      { type: "heading", value: "Token Bucket Implementation" },
      {
        type: "code",
        value: `type TokenBucket struct {
\tmu         sync.Mutex
\ttokens     float64
\tcapacity   float64
\trefillRate float64 // tokens per second
\tlastRefill time.Time
}

func (tb *TokenBucket) Allow() bool {
\ttb.mu.Lock()
\tdefer tb.mu.Unlock()

\tnow := time.Now()
\telapsed := now.Sub(tb.lastRefill).Seconds()
\ttb.tokens = min(tb.capacity, tb.tokens+elapsed*tb.refillRate)
\ttb.lastRefill = now

\tif tb.tokens >= 1 {
\t\ttb.tokens--
\t\treturn true
\t}
\treturn false
}`,
        language: "go",
      },
      { type: "heading", value: "Sliding Window Counter" },
      {
        type: "text",
        value:
          "The **sliding window** approach divides time into fixed windows (say, 1-minute buckets) and counts requests per window. The pure fixed-window approach has a well-known boundary problem: a client can send the full limit at the end of window N and the beginning of window N+1, effectively doubling the intended rate for a brief period. The sliding window counter fixes this by weighting the previous window's count proportionally. If you're 30 seconds into the current minute, the effective count is `current_count + previous_count * 0.5`.",
      },
      {
        type: "text",
        value:
          "For your API gateway, the choice often comes down to this: token buckets are better when you want to allow controlled bursts (typical for user-facing APIs where page loads trigger multiple simultaneous requests), while sliding windows provide smoother rate enforcement (better for machine-to-machine APIs where steady throughput matters more than burst tolerance). Many production gateways combine both: a token bucket for per-second burst control and a sliding window for per-minute sustained rate enforcement.",
      },
    ],
    concepts: [
      { id: "cpt_demo_5", name: "Rate Limiting", depth: 3.0, confidence: 0.8 },
      { id: "cpt_demo_19", name: "API Gateway", depth: 3.5, confidence: 0.85 },
    ],
    resources: [
      {
        label: "Cloudflare: Rate Limiting Algorithms",
        url: "https://blog.cloudflare.com/counting-things-a-lot-of-different-things/",
        type: "article",
      },
      { label: "Stripe: Rate Limiters in Practice", url: "https://stripe.com/blog/rate-limiters", type: "article" },
    ],
    why_chosen:
      "You're configuring rate limits for the public API (LIN-1237) and this comparison helps you choose the right algorithm for your gateway.",
    has_deep_dive: true,
    deep_dive_read_time: 7,
    feedback: null,
    read_at: isoAgo(1, 8, 15),
    position: 1,
    model_used: "claude-sonnet-4-20250514",
    source_context: [
      {
        type: "linear",
        id: "LIN-1237",
        title: "Rate limiter config for public API",
        url: "https://linear.app/team/LIN-1237",
      },
    ],
    created_at: isoAgo(1, 6, 31),
  },
  {
    id: "tp_demo_5",
    title: "Connection Pool Sizing in Go",
    piece_type: "pattern",
    source_type: "current-work",
    source_ref: null,
    read_time_minutes: 3,
    content: [
      { type: "heading", value: "Why Pool Sizing Is Hard" },
      {
        type: "text",
        value:
          "Connection pools amortize the cost of TCP handshakes (and TLS negotiation) across many requests. But sizing them wrong causes problems in both directions: too small and you get connection starvation under load (requests queue waiting for a free connection), too large and you waste memory, file descriptors, and upstream resources. The right size depends on your request rate, average request duration, and the upstream's capacity — and all three change over time.",
      },
      {
        type: "text",
        value:
          "Go's `net/http` package maintains a per-host connection pool via `Transport.MaxIdleConnsPerHost` (default: 2). For internal service-to-service traffic this default is almost always too low. A service making 500 req/sec to a backend with 10ms average latency needs at least 5 concurrent connections (`500 * 0.01`), and you should add headroom for P99 latency spikes. The formula is: `pool_size ≥ requests_per_second × p99_latency_seconds × safety_factor`.",
      },
      { type: "heading", value: "Tuning the Go HTTP Transport" },
      {
        type: "code",
        value: `transport := &http.Transport{
\tMaxIdleConns:        100,
\tMaxIdleConnsPerHost: 20,
\tMaxConnsPerHost:     50,
\tIdleConnTimeout:     90 * time.Second,
\tTLSHandshakeTimeout: 5 * time.Second,
}

client := &http.Client{
\tTransport: transport,
\tTimeout:   30 * time.Second,
}`,
        language: "go",
      },
      {
        type: "text",
        value:
          "For database connections, the calculus is similar but the consequences of oversizing are more severe because databases have hard connection limits. PostgreSQL's default `max_connections` is 100, and each connection consumes ~10MB of RAM on the server. If you have 10 service replicas each holding 20 idle connections, you've consumed all 200 slots. This is why connection poolers like PgBouncer exist — they multiplex many application connections onto fewer database connections, effectively decoupling your application's pool size from the database's capacity.",
      },
    ],
    concepts: [{ id: "cpt_demo_16", name: "Connection Pooling", depth: 3.0, confidence: 0.8 }],
    resources: [
      { label: "Go net/http Transport docs", url: "https://pkg.go.dev/net/http#Transport", type: "docs" },
      { label: "Brandur: Connection Pooling in Go", url: "https://brandur.org/go-worker-pool", type: "article" },
    ],
    why_chosen:
      "Connection pool exhaustion came up in Slack (#backend-eng) and is a common failure mode for the services you're migrating.",
    has_deep_dive: false,
    deep_dive_read_time: null,
    feedback: "positive",
    read_at: isoAgo(1, 8, 30),
    position: 2,
    model_used: "claude-sonnet-4-20250514",
    created_at: isoAgo(1, 6, 31),
  },
  {
    id: "tp_demo_6",
    title: "Kubernetes HPA Custom Metrics",
    piece_type: "explainer",
    source_type: "adjacent",
    source_ref: null,
    read_time_minutes: 3,
    content: [
      { type: "heading", value: "Beyond CPU: Scaling on What Matters" },
      {
        type: "text",
        value:
          "The Kubernetes Horizontal Pod Autoscaler (HPA) defaults to scaling on CPU utilization, but CPU is a lagging indicator for many workloads. A queue-processing service should scale on queue depth, not CPU. An API gateway should scale on request latency or connection count. Custom metrics let you scale on business-relevant signals — the metrics that actually indicate whether your service needs more capacity.",
      },
      {
        type: "text",
        value:
          "The HPA fetches custom metrics through the Kubernetes metrics API, which is backed by an adapter that translates between Kubernetes API conventions and your monitoring system. The most common adapters are `prometheus-adapter` (reads from Prometheus) and `keda` (which supports 50+ event sources). The architecture is: your app exposes metrics → Prometheus scrapes them → the adapter registers them with Kubernetes → HPA queries and acts on them.",
      },
      { type: "heading", value: "Example: Scaling on Queue Depth" },
      {
        type: "code",
        value: `apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: worker-hpa
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: queue-worker
  minReplicas: 2
  maxReplicas: 20
  metrics:
  - type: Pods
    pods:
      metric:
        name: rabbitmq_queue_messages_ready
      target:
        type: AverageValue
        averageValue: "30"
  behavior:
    scaleDown:
      stabilizationWindowSeconds: 300
      policies:
      - type: Percent
        value: 10
        periodSeconds: 60`,
        language: "yaml",
      },
      {
        type: "text",
        value:
          "The `behavior` section is critical and often overlooked. Without a stabilization window, the HPA will scale down as soon as queue depth drops, potentially killing pods that are still processing messages. The 300-second window says: even if the metric drops below target, wait 5 minutes before scaling down. The scale-down policy limits removal to 10% of pods per minute, preventing cliff-edge capacity drops during traffic lulls that precede a second spike.",
      },
    ],
    concepts: [
      { id: "cpt_demo_10", name: "Kubernetes HPA", depth: 2.5, confidence: 0.75 },
      { id: "cpt_demo_8", name: "Prometheus", depth: 3.2, confidence: 0.85 },
    ],
    resources: [
      {
        label: "K8s HPA Docs",
        url: "https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/",
        type: "docs",
      },
      { label: "KEDA Scalers", url: "https://keda.sh/docs/scalers/", type: "docs" },
      {
        label: "Prometheus Adapter Guide",
        url: "https://github.com/kubernetes-sigs/prometheus-adapter/blob/master/docs/config.md",
        type: "docs",
      },
    ],
    why_chosen:
      "Your team discussed HPA custom metrics in #infra (Slack), and it connects to your Prometheus knowledge for practical autoscaling.",
    has_deep_dive: false,
    deep_dive_read_time: null,
    feedback: null,
    read_at: null,
    position: 3,
    model_used: "claude-sonnet-4-20250514",
    created_at: isoAgo(1, 6, 31),
  },
  {
    id: "tp_demo_7",
    title: "Error Budget Policies",
    piece_type: "mental-model",
    source_type: "decay-recalibrate",
    source_ref: null,
    read_time_minutes: 2,
    content: [
      { type: "heading", value: "From SLOs to Decisions" },
      {
        type: "text",
        value:
          "An error budget is the inverse of your SLO: if you promise 99.9% availability, your error budget is 0.1% — roughly 43 minutes of downtime per month. The budget isn't just a metric you watch; it's a decision-making framework. When you have budget remaining, you can deploy risky changes, run experiments, and prioritize features. When the budget is exhausted, you stop feature work and focus exclusively on reliability. This creates a natural feedback loop between velocity and stability.",
      },
      {
        type: "text",
        value:
          "The policy needs teeth to work. Google's SRE book recommends that error budget exhaustion triggers concrete consequences: feature freezes, mandatory incident reviews, and redirecting engineering time to reliability work. Without enforcement, the budget becomes a dashboard metric that everyone acknowledges and nobody acts on. The most effective teams make budget status a required input to sprint planning — it's not optional context, it's a hard constraint on what work can be picked up.",
      },
      {
        type: "text",
        value:
          "One subtlety: error budgets should be measured over a rolling window (typically 30 days), not a calendar month. Calendar months create an incentive to deploy risky changes on the 1st (fresh budget) and freeze at month-end — exactly backwards from how you want to distribute risk. A rolling window means yesterday's outage always costs the same regardless of where you are in the month.",
      },
    ],
    concepts: [
      { id: "cpt_demo_6", name: "Error Budgets", depth: 1.5, confidence: 0.6 },
      { id: "cpt_demo_20", name: "SLI/SLO/SLA", depth: 1.8, confidence: 0.65 },
    ],
    resources: [
      { label: "Google SRE Book: Error Budgets", url: "https://sre.google/sre-book/embracing-risk/", type: "docs" },
      {
        label: "Nobl9: Error Budget Policies",
        url: "https://www.nobl9.com/resources/error-budget-policies",
        type: "article",
      },
    ],
    why_chosen:
      "Your Error Budgets depth is decaying — this refresher reconnects the concept to practical policy decisions you can bring to your team.",
    has_deep_dive: false,
    deep_dive_read_time: null,
    feedback: null,
    read_at: null,
    position: 4,
    model_used: "claude-sonnet-4-20250514",
    created_at: isoAgo(1, 6, 31),
  },
];

// ---------------------------------------------------------------------------
// Day 3: Protobuf Schema Evolution, Observability, SLI/SLO/SLA
// ---------------------------------------------------------------------------

const DAY3_PIECES: TeachingPieceData[] = [
  {
    id: "tp_demo_8",
    title: "Protocol Buffer Schema Evolution",
    piece_type: "pattern",
    source_type: "current-work",
    source_ref: null,
    read_time_minutes: 3,
    content: [
      { type: "heading", value: "Evolving Schemas Without Breaking Clients" },
      {
        type: "text",
        value:
          "One of Protocol Buffer's strongest guarantees is forward and backward compatibility — if you follow the rules. A compiled proto3 binary can decode messages from an older schema version (forward compatibility) and an older binary can decode messages from a newer schema (backward compatibility). But this guarantee only holds if you treat field numbers as permanent identifiers and never reuse or repurpose them. This is the core discipline of protobuf schema evolution.",
      },
      {
        type: "text",
        value:
          "The safe changes are: adding new fields (use a fresh field number), removing fields (but reserve the number so it's never reused), renaming fields (the wire format uses numbers, not names), and adding new values to an enum (as long as you handle the unknown-value case). The unsafe changes that will break compatibility include: changing a field's type, changing a field number, removing and reusing a field number, and moving between `optional` / `repeated` / `map`.",
      },
      { type: "heading", value: "Reserving Deprecated Fields" },
      {
        type: "code",
        value: `message UserProfile {
  string user_id = 1;
  string display_name = 2;
  // Field 3 was 'legacy_role' (string), removed in v2.
  // Reserved so no future field accidentally reuses it.
  reserved 3;
  reserved "legacy_role";

  repeated string permissions = 4;
  optional Address address = 5;    // Added in v3
  optional string avatar_url = 6;  // Added in v4
}`,
        language: "protobuf",
      },
      {
        type: "text",
        value:
          "In your gRPC migration, schema evolution discipline is especially important because you'll have a transition period where some services speak REST (via a transcoding proxy) and others speak native gRPC. The proto schema is the contract for both. A breaking schema change during the migration would require coordinated deployments across the REST proxy and all gRPC clients — exactly the kind of tight coupling you're trying to eliminate. Establish a schema review process early: every proto change gets reviewed for backward compatibility before merge.",
      },
    ],
    concepts: [
      { id: "cpt_demo_13", name: "Protocol Buffers", depth: 3.8, confidence: 0.9 },
      { id: "cpt_demo_1", name: "gRPC", depth: 2.8, confidence: 0.75 },
    ],
    resources: [
      {
        label: "Protobuf Language Guide (proto3)",
        url: "https://protobuf.dev/programming-guides/proto3/",
        type: "docs",
      },
      {
        label: "Buf: Schema Evolution Best Practices",
        url: "https://buf.build/docs/best-practices/style-guide",
        type: "article",
      },
    ],
    why_chosen:
      "Schema discipline is essential during your REST-to-gRPC migration — breaking changes during the transition would be particularly costly.",
    has_deep_dive: false,
    deep_dive_read_time: null,
    feedback: "positive",
    read_at: isoAgo(2, 9, 0),
    position: 1,
    model_used: "claude-sonnet-4-20250514",
    created_at: isoAgo(2, 6, 31),
  },
  {
    id: "tp_demo_9",
    title: "Observability vs Monitoring: The Mental Model Shift",
    piece_type: "mental-model",
    source_type: "current-work",
    source_ref: null,
    read_time_minutes: 2,
    content: [
      { type: "heading", value: "Monitoring Tells You What; Observability Tells You Why" },
      {
        type: "text",
        value:
          "Monitoring answers questions you anticipated: Is CPU above 80%? Is the error rate above 1%? Are P99 latencies within SLO? You define dashboards and alerts for known failure modes, and the system notifies you when thresholds are crossed. This works well for well-understood systems with predictable failure modes. The problem is that modern distributed systems fail in ways you didn't predict — and monitoring can't help with questions you didn't think to ask.",
      },
      {
        type: "text",
        value:
          "Observability, by contrast, is the ability to ask arbitrary questions about your system's internal state by examining its external outputs. Instead of pre-aggregated metrics on a dashboard, you work with high-cardinality, high-dimensionality event data — structured logs, distributed traces, and metric exemplars — that let you slice and dice after the fact. The defining test is: can you debug a novel production issue without deploying new instrumentation? If yes, you have observability. If you need to add a new metric or log line first, you have monitoring.",
      },
      {
        type: "text",
        value:
          "The practical difference shows up during incident investigation. With monitoring, you see 'error rate spiked at 14:23' and then grep logs for that time window. With observability, you can start from a single slow trace, pivot to all requests sharing the same attributes (user tier, region, API version), discover the correlation, and identify the root cause — all without leaving your analysis tool. This is why OpenTelemetry's unified model (traces + metrics + logs sharing the same context) is architecturally important: it enables the cross-signal correlation that makes observability practical.",
      },
    ],
    concepts: [
      { id: "cpt_demo_7", name: "OpenTelemetry", depth: 1.8, confidence: 0.65 },
      { id: "cpt_demo_8", name: "Prometheus", depth: 3.2, confidence: 0.85 },
    ],
    resources: [
      {
        label: "Charity Majors: Observability Manifesto",
        url: "https://charity.wtf/2020/03/03/observability-is-a-many-splendored-thing/",
        type: "article",
      },
      { label: "OpenTelemetry: Signals", url: "https://opentelemetry.io/docs/concepts/signals/", type: "docs" },
    ],
    why_chosen:
      "Builds the mental model connecting your existing Prometheus knowledge with the OpenTelemetry observability approach you're adopting.",
    has_deep_dive: false,
    deep_dive_read_time: null,
    feedback: null,
    read_at: null,
    position: 2,
    model_used: "claude-sonnet-4-20250514",
    created_at: isoAgo(2, 6, 31),
  },
  {
    id: "tp_demo_10",
    title: "SLI/SLO/SLA Hierarchy",
    piece_type: "explainer",
    source_type: "current-work",
    source_ref: null,
    read_time_minutes: 3,
    series_id: "ser_demo_slo",
    part_number: 1,
    content: [
      { type: "heading", value: "Three Layers of Reliability Commitment" },
      {
        type: "text",
        value:
          "The SLI → SLO → SLA hierarchy is the backbone of reliability engineering, but the terms are frequently confused. An **SLI** (Service Level Indicator) is a quantitative measurement of a service's behavior — request latency, error rate, throughput, availability. An **SLO** (Service Level Objective) is a target value for an SLI — 'P99 latency < 200ms' or '99.95% of requests succeed'. An **SLA** (Service Level Agreement) is a contractual commitment with consequences — 'if we miss 99.9% availability, the customer gets service credits'.",
      },
      {
        type: "text",
        value:
          "The relationship flows upward: you choose SLIs that represent user happiness, set SLOs that define 'good enough' for each SLI, and (optionally) formalize SLOs into SLAs with business consequences. Not every SLO needs an SLA — internal services often have SLOs without contractual teeth. But every SLA should be backed by SLOs, and every SLO should be measurable via SLIs. If you can't measure it, you can't set a target. If you can't set a target, you can't make a promise.",
      },
      { type: "heading", value: "Choosing Good SLIs" },
      {
        type: "text",
        value:
          "The most common mistake is choosing SLIs that measure system health instead of user experience. CPU utilization is a resource metric, not an SLI — users don't care how busy your CPUs are, they care whether their requests succeed and how fast they return. Good SLIs are request-based: availability (proportion of successful requests), latency (proportion of requests faster than a threshold), and correctness (proportion of requests returning the right answer). For your API gateway, the natural SLIs are: availability at the route level, P50/P99 latency per route, and error rate by status code class.",
      },
    ],
    concepts: [
      { id: "cpt_demo_20", name: "SLI/SLO/SLA", depth: 1.8, confidence: 0.65 },
      { id: "cpt_demo_6", name: "Error Budgets", depth: 1.5, confidence: 0.6 },
    ],
    resources: [
      {
        label: "Google SRE Book: Service Level Objectives",
        url: "https://sre.google/sre-book/service-level-objectives/",
        type: "docs",
      },
      {
        label: "The Art of SLOs",
        url: "https://sre.google/resources/practices-and-processes/art-of-slos/",
        type: "docs",
      },
      {
        label: "Alex Hidalgo: Implementing SLOs",
        url: "https://www.oreilly.com/library/view/implementing-service-level/9781492076803/",
        type: "article",
      },
    ],
    why_chosen:
      "Foundational framework for the error budget policies and reliability work driving your current sprint priorities.",
    has_deep_dive: false,
    deep_dive_read_time: null,
    feedback: null,
    read_at: isoAgo(2, 10, 0),
    position: 3,
    model_used: "claude-sonnet-4-20250514",
    created_at: isoAgo(2, 6, 31),
  },
];

// ---------------------------------------------------------------------------
// Day 4: Service Mesh, mTLS, Chaos Engineering
// ---------------------------------------------------------------------------

const DAY4_PIECES: TeachingPieceData[] = [
  {
    id: "tp_demo_11",
    title: "Service Mesh Data Plane Deep Dive",
    piece_type: "deep-dive",
    source_type: "adjacent",
    source_ref: null,
    read_time_minutes: 3,
    content: [
      { type: "heading", value: "What the Sidecar Actually Does" },
      {
        type: "text",
        value:
          "A service mesh's data plane is the network of sidecar proxies (typically Envoy) deployed alongside every service instance. When Service A calls Service B, the request goes: A's application code → A's sidecar → network → B's sidecar → B's application code. This indirection sounds expensive, but it buys you a uniform layer for mTLS, load balancing, circuit breaking, retries, observability, and traffic management — all without modifying application code.",
      },
      {
        type: "text",
        value:
          "The sidecar intercepts traffic using iptables rules (or eBPF in newer implementations) that redirect all inbound and outbound TCP connections through the proxy. Your application thinks it's connecting directly to the upstream's IP, but the kernel redirects the connection to the local Envoy process. Envoy then resolves the destination through the mesh's service discovery, applies policy (rate limits, retries, timeouts), establishes the upstream connection (with mTLS), and proxies the traffic. All of this happens transparently — the application doesn't know it's in a mesh.",
      },
      { type: "heading", value: "Performance Overhead" },
      {
        type: "text",
        value:
          "The latency overhead of a sidecar hop is typically 1-3ms for plaintext and 2-5ms with mTLS (the TLS handshake is amortized across connection pool reuse, so it's a one-time cost per connection, not per request). The memory overhead is more significant: each Envoy sidecar consumes 50-100MB of RAM by default, which adds up quickly in a large cluster. If you have 200 pods, that's 10-20GB of RAM just for sidecars. This is the main argument for eBPF-based meshes (Cilium) and proxyless approaches (gRPC xDS) — they eliminate the sidecar overhead by implementing mesh features in the kernel or the application's networking library.",
      },
    ],
    concepts: [
      { id: "cpt_demo_11", name: "Service Mesh", depth: 1.0, confidence: 0.5 },
      { id: "cpt_demo_3", name: "mTLS", depth: 1.2, confidence: 0.55 },
    ],
    resources: [
      {
        label: "Envoy Architecture Overview",
        url: "https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/arch_overview",
        type: "docs",
      },
      { label: "Istio Data Plane", url: "https://istio.io/latest/docs/ops/deployment/architecture/", type: "docs" },
    ],
    why_chosen:
      "Adjacent to your infrastructure work — understanding the data plane helps evaluate mesh adoption for your services.",
    has_deep_dive: false,
    deep_dive_read_time: null,
    feedback: null,
    read_at: null,
    position: 1,
    model_used: "claude-sonnet-4-20250514",
    created_at: isoAgo(3, 6, 31),
  },
  {
    id: "tp_demo_12",
    title: "mTLS Certificate Rotation",
    piece_type: "pattern",
    source_type: "current-work",
    source_ref: null,
    read_time_minutes: 3,
    content: [
      { type: "heading", value: "Why Short-Lived Certificates" },
      {
        type: "text",
        value:
          "In a zero-trust network, every service authenticates to every other service via mutual TLS. But long-lived certificates create operational risk: if a certificate is compromised, the blast radius extends until expiry. Short-lived certificates (hours, not months) limit this exposure. If a certificate is stolen, it becomes useless within hours. The trade-off is that you need automated issuance and rotation — manual certificate management at this cadence is impossible.",
      },
      {
        type: "text",
        value:
          "The typical architecture uses a Certificate Authority (CA) running inside the cluster. SPIFFE/SPIRE is the most common implementation: each workload gets a short-lived X.509 certificate (SVID) from the SPIRE Agent, which validates the workload's identity through platform-specific attestation (Kubernetes service account, AWS IAM role, etc.). Certificates are rotated automatically before expiry — the workload's SDK or sidecar handles renewal without application awareness.",
      },
      { type: "heading", value: "Rotation Without Downtime" },
      {
        type: "text",
        value:
          "The critical requirement is that rotation is hitless — no connection drops during the swap. This requires overlapping validity periods: the new certificate is issued before the old one expires, and both are valid during the transition window. Envoy's SDS (Secret Discovery Service) handles this by watching for certificate updates from the SPIRE Agent and hot-swapping the TLS context without restarting listeners. In-flight connections continue using the old certificate until they naturally close, while new connections use the new one. The application never knows a rotation happened.",
      },
    ],
    concepts: [
      { id: "cpt_demo_3", name: "mTLS", depth: 1.2, confidence: 0.55 },
      { id: "cpt_demo_11", name: "Service Mesh", depth: 1.0, confidence: 0.5 },
    ],
    resources: [
      { label: "SPIFFE/SPIRE Overview", url: "https://spiffe.io/docs/latest/spiffe-about/overview/", type: "docs" },
      {
        label: "Envoy SDS Configuration",
        url: "https://www.envoyproxy.io/docs/envoy/latest/configuration/security/secret",
        type: "docs",
      },
    ],
    why_chosen:
      "mTLS is on your radar as part of the service mesh evaluation, and certificate rotation is the operational challenge that determines deployment feasibility.",
    has_deep_dive: false,
    deep_dive_read_time: null,
    feedback: null,
    read_at: null,
    position: 2,
    model_used: "claude-sonnet-4-20250514",
    created_at: isoAgo(3, 6, 31),
  },
  {
    id: "tp_demo_13",
    title: "Chaos Engineering Principles",
    piece_type: "mental-model",
    source_type: "current-work",
    source_ref: null,
    read_time_minutes: 2,
    content: [
      { type: "heading", value: "Building Confidence Through Controlled Failure" },
      {
        type: "text",
        value:
          "Chaos engineering is not 'breaking things in production for fun.' It is the discipline of running controlled experiments to discover systemic weaknesses before they cause outages. The methodology is scientific: form a hypothesis about steady-state behavior ('our API gateway should maintain P99 < 200ms even if the payment service is down'), introduce a fault (kill the payment service), observe the result, and either confirm the hypothesis or discover a weakness to fix.",
      },
      {
        type: "text",
        value:
          "The five principles from the Chaos Engineering manifesto are: (1) define steady state as measurable output, not internal metrics; (2) hypothesize that steady state will continue in both control and experimental groups; (3) vary real-world events — network partitions, disk failures, clock skew, dependency latency; (4) run experiments in production, because staging never replicates production's full complexity; (5) minimize blast radius through automated safeguards that stop the experiment if it causes unexpected damage.",
      },
      {
        type: "text",
        value:
          "For your API gateway, a good first chaos experiment is dependency failure injection: what happens when each upstream service returns 503s for 30 seconds? Does the circuit breaker trip correctly? Does the gateway return a graceful degraded response, or does it cascade the failure to all routes? This directly validates the circuit breaker work you're building. Start with a single upstream in a canary environment, verify the safety mechanisms work, then gradually expand to production with tight blast-radius controls.",
      },
    ],
    concepts: [
      { id: "cpt_demo_18", name: "Chaos Engineering", depth: 0.8, confidence: 0.5 },
      { id: "cpt_demo_4", name: "Circuit Breakers", depth: 2.1, confidence: 0.7 },
    ],
    resources: [
      { label: "Principles of Chaos Engineering", url: "https://principlesofchaos.org/", type: "docs" },
      {
        label: "Netflix: Chaos Engineering",
        url: "https://netflixtechblog.com/tagged/chaos-engineering",
        type: "article",
      },
    ],
    why_chosen:
      "Chaos engineering is the validation framework for the circuit breaker and reliability patterns you're implementing.",
    has_deep_dive: false,
    deep_dive_read_time: null,
    feedback: null,
    read_at: isoAgo(3, 9, 45),
    position: 3,
    model_used: "claude-sonnet-4-20250514",
    created_at: isoAgo(3, 6, 31),
  },
];

// ---------------------------------------------------------------------------
// Day 5: Event Sourcing, Kafka, Idempotency
// ---------------------------------------------------------------------------

const DAY5_PIECES: TeachingPieceData[] = [
  {
    id: "tp_demo_14",
    title: "Event Sourcing vs Event-Driven Architecture",
    piece_type: "mental-model",
    source_type: "current-work",
    source_ref: null,
    read_time_minutes: 2,
    content: [
      { type: "heading", value: "Two Patterns, Often Confused" },
      {
        type: "text",
        value:
          "Event sourcing and event-driven architecture are frequently conflated, but they solve different problems. **Event-driven architecture** is a communication pattern: services communicate by publishing and subscribing to events through a broker (Kafka, RabbitMQ, SNS/SQS). The events are notifications — 'order placed', 'payment processed' — and consumers react to them asynchronously. The events are ephemeral; once consumed, they've served their purpose.",
      },
      {
        type: "text",
        value:
          "**Event sourcing** is a persistence pattern: instead of storing the current state of an entity (the 'order has 3 items and status=shipped'), you store the sequence of events that produced that state ('item added', 'item added', 'item added', 'payment confirmed', 'shipped'). Current state is derived by replaying events from the beginning. Events are the permanent source of truth, not a side effect. The entity's state at any point in history can be reconstructed by replaying events up to that timestamp.",
      },
      {
        type: "text",
        value:
          "You can use event-driven architecture without event sourcing (most teams do — services publish events for communication but persist traditional rows in a database). You can use event sourcing without event-driven architecture (a single-service system that stores state as events but doesn't publish them externally). The patterns compose well but are independent. For most teams, event-driven architecture is the practical starting point; event sourcing adds complexity that's only justified for domains where full audit history and temporal queries are core requirements.",
      },
    ],
    concepts: [
      { id: "cpt_demo_14", name: "Event Sourcing", depth: 0.5, confidence: 0.5 },
      { id: "cpt_demo_12", name: "Kafka", depth: 2.3, confidence: 0.7 },
    ],
    resources: [
      {
        label: "Martin Fowler: Event Sourcing",
        url: "https://martinfowler.com/eaaDev/EventSourcing.html",
        type: "article",
      },
      {
        label: "Confluent: Event-Driven Architecture",
        url: "https://developer.confluent.io/patterns/event/event-driven-architecture/",
        type: "docs",
      },
    ],
    why_chosen:
      "Clarifies the distinction between two patterns you'll encounter as your team evaluates Kafka adoption for inter-service communication.",
    has_deep_dive: false,
    deep_dive_read_time: null,
    feedback: null,
    read_at: null,
    position: 1,
    model_used: "claude-sonnet-4-20250514",
    created_at: isoAgo(4, 6, 31),
  },
  {
    id: "tp_demo_15",
    title: "Kafka Consumer Group Rebalancing",
    piece_type: "deep-dive",
    source_type: "current-work",
    source_ref: null,
    read_time_minutes: 4,
    content: [
      { type: "heading", value: "The Rebalance Problem" },
      {
        type: "text",
        value:
          "Kafka consumer groups distribute partition ownership across consumers. When a consumer joins or leaves the group (deployment, crash, scaling event), Kafka triggers a rebalance to redistribute partitions. During rebalance, *all* consumers in the group stop processing — even the ones whose partition assignments don't change. This is the 'stop-the-world' rebalance problem, and it's the primary source of Kafka consumer latency spikes during deployments.",
      },
      {
        type: "text",
        value:
          "The duration of a rebalance depends on three factors: the number of partitions, the number of consumers, and the rebalance protocol. The legacy 'eager' protocol revokes all partitions first (full stop), then reassigns them. The 'cooperative' (incremental) protocol, available since Kafka 2.4, only revokes partitions that actually need to move. This dramatically reduces rebalance impact: if you're adding one consumer to a group of 10 consuming 100 partitions, only ~10 partitions need to move instead of all 100 being revoked and reassigned.",
      },
      { type: "heading", value: "Rebalance Flow Diagram" },
      {
        type: "diagram",
        value: `sequenceDiagram
    participant C1 as Consumer 1
    participant C2 as Consumer 2
    participant C3 as Consumer 3 (new)
    participant GC as Group Coordinator

    Note over C1,GC: Steady state: C1 owns P0-P2, C2 owns P3-P5

    C3->>GC: JoinGroup
    GC->>C1: Rebalance triggered
    GC->>C2: Rebalance triggered

    Note over C1,C2: Cooperative: only revoke partitions that move

    C1->>GC: P0,P1 (keep) — release P2
    C2->>GC: P3,P4 (keep) — release P5
    GC->>C3: Assign P2, P5

    Note over C1,GC: C1 and C2 never stopped processing P0,P1,P3,P4`,
        label: "Cooperative Rebalance Protocol",
      },
      { type: "heading", value: "Tuning for Rolling Deployments" },
      {
        type: "text",
        value:
          "The `session.timeout.ms` and `heartbeat.interval.ms` settings control how quickly Kafka detects a dead consumer and triggers rebalance. The defaults (45s session, 3s heartbeat) are conservative — a consumer that crashes takes 45 seconds to be detected. For faster detection, lower `session.timeout.ms` to 10-15s and `heartbeat.interval.ms` to 3-5s. But don't go too low: aggressive timeouts cause spurious rebalances during GC pauses or network blips.",
      },
      {
        type: "text",
        value:
          "For rolling deployments specifically, use `group.instance.id` (static membership). With static membership, a consumer that disconnects and reconnects within `session.timeout.ms` reclaims its previous partition assignment without triggering a rebalance at all. This turns a rolling restart from N rebalances (one per consumer restart) into zero rebalances, as long as each consumer comes back before the session timeout expires.",
      },
    ],
    concepts: [{ id: "cpt_demo_12", name: "Kafka", depth: 2.3, confidence: 0.7 }],
    resources: [
      {
        label: "Kafka Consumer Group Protocol",
        url: "https://kafka.apache.org/documentation/#consumerconfigs",
        type: "docs",
      },
      {
        label: "Confluent: Incremental Cooperative Rebalancing",
        url: "https://www.confluent.io/blog/incremental-cooperative-rebalancing-in-kafka/",
        type: "article",
      },
      {
        label: "KIP-345: Static Membership",
        url: "https://cwiki.apache.org/confluence/display/KAFKA/KIP-345",
        type: "docs",
      },
    ],
    why_chosen:
      "Consumer group behavior is the top operational concern teams hit when adopting Kafka — understanding rebalancing prevents a class of latency spikes during deployments.",
    has_deep_dive: true,
    deep_dive_read_time: 8,
    feedback: null,
    read_at: null,
    position: 2,
    model_used: "claude-sonnet-4-20250514",
    created_at: isoAgo(4, 6, 31),
  },
  {
    id: "tp_demo_16",
    title: "Idempotency Keys for API Design",
    piece_type: "pattern",
    source_type: "current-work",
    source_ref: null,
    read_time_minutes: 3,
    content: [
      { type: "heading", value: "Making Retries Safe" },
      {
        type: "text",
        value:
          "In a distributed system, every network call can fail in three ways: success, failure, or ambiguity (the request succeeded on the server but the response was lost). Ambiguity is the dangerous case: the client doesn't know whether to retry. If the operation is idempotent (producing the same result when called multiple times), retrying is always safe. But most write operations — charge a credit card, send an email, place an order — are not naturally idempotent. Idempotency keys make them safe to retry.",
      },
      {
        type: "text",
        value:
          "The pattern is straightforward: the client generates a unique key (typically a UUID) and sends it with the request. The server checks whether it has already processed a request with that key. If yes, it returns the stored response without re-executing the operation. If no, it executes the operation and stores the response keyed by the idempotency key. This transforms any operation into an idempotent one, because retrying with the same key is guaranteed to return the same result.",
      },
      { type: "heading", value: "Implementation Considerations" },
      {
        type: "code",
        value: `// Middleware for idempotency key handling
func IdempotencyMiddleware(store KeyStore) func(http.Handler) http.Handler {
\treturn func(next http.Handler) http.Handler {
\t\treturn http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
\t\t\tkey := r.Header.Get("Idempotency-Key")
\t\t\tif key == "" {
\t\t\t\tnext.ServeHTTP(w, r)
\t\t\t\treturn
\t\t\t}

\t\t\t// Check for cached response
\t\t\tif cached, ok := store.Get(key); ok {
\t\t\t\tw.Header().Set("Idempotent-Replayed", "true")
\t\t\t\tw.WriteHeader(cached.StatusCode)
\t\t\t\tw.Write(cached.Body)
\t\t\t\treturn
\t\t\t}

\t\t\t// Lock the key to prevent concurrent execution
\t\t\tif !store.TryLock(key, 30*time.Second) {
\t\t\t\thttp.Error(w, "Concurrent request with same key", http.StatusConflict)
\t\t\t\treturn
\t\t\t}
\t\t\tdefer store.Unlock(key)

\t\t\trec := &ResponseRecorder{ResponseWriter: w}
\t\t\tnext.ServeHTTP(rec, r)

\t\t\t// Cache the response (TTL: 24h)
\t\t\tstore.Set(key, rec.Result(), 24*time.Hour)
\t\t})
\t}
}`,
        language: "go",
      },
      {
        type: "text",
        value:
          "The subtle part is the locking: if two retries of the same request arrive concurrently, only one should execute the operation. The second should either wait for the first to complete and return its result, or return a 409 Conflict. Without this lock, you can get duplicate execution even with idempotency keys — the exact problem you're trying to prevent. Stripe's API is the gold standard implementation: every POST accepts an `Idempotency-Key` header, responses are cached for 24 hours, and concurrent duplicates receive a 409.",
      },
    ],
    concepts: [
      { id: "cpt_demo_15", name: "Idempotency", depth: 2.0, confidence: 0.7 },
      { id: "cpt_demo_19", name: "API Gateway", depth: 3.5, confidence: 0.85 },
    ],
    resources: [
      { label: "Stripe: Idempotent Requests", url: "https://stripe.com/docs/api/idempotent_requests", type: "docs" },
      { label: "Brandur: Implementing Idempotency Keys", url: "https://brandur.org/idempotency-keys", type: "article" },
      {
        label: "IETF: Idempotency-Key Header (draft)",
        url: "https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/",
        type: "docs",
      },
    ],
    why_chosen:
      "Idempotency is a critical API design pattern for the services you're building behind the gateway — especially for payment and order operations.",
    has_deep_dive: false,
    deep_dive_read_time: null,
    feedback: null,
    read_at: null,
    position: 3,
    model_used: "claude-sonnet-4-20250514",
    created_at: isoAgo(4, 6, 31),
  },
];

// ---------------------------------------------------------------------------
// Briefing assembly
// ---------------------------------------------------------------------------

interface DaySpec {
  dayOffset: number;
  pieces: TeachingPieceData[];
  redundantDrafts: RedundantDraftEntry[];
  linearCount: number;
  slackCount: number;
  githubCount: number;
}

const DAYS: DaySpec[] = [
  { dayOffset: 0, pieces: DAY1_PIECES, redundantDrafts: [], linearCount: 4, slackCount: 12, githubCount: 3 },
  {
    dayOffset: 1,
    pieces: DAY2_PIECES,
    redundantDrafts: [
      {
        predecessor_id: "tp_demo_1",
        predecessor_title: "Circuit Breaker Patterns for API Gateways",
        predecessor_briefing_date: dateStr(0),
        predecessor_series_id: null,
        predecessor_part_number: null,
        reason:
          "Circuit breaker implementation is unchanged since yesterday — no new Linear activity or Slack discussion.",
      },
    ],
    linearCount: 3,
    slackCount: 10,
    githubCount: 2,
  },
  { dayOffset: 2, pieces: DAY3_PIECES, redundantDrafts: [], linearCount: 5, slackCount: 8, githubCount: 4 },
  {
    dayOffset: 3,
    pieces: DAY4_PIECES,
    redundantDrafts: [
      {
        predecessor_id: "tp_demo_8",
        predecessor_title: "Protocol Buffer Schema Evolution",
        predecessor_briefing_date: dateStr(2),
        predecessor_series_id: null,
        predecessor_part_number: null,
        reason: "Proto schema changes paused — no new PRs or schema reviews since yesterday.",
      },
    ],
    linearCount: 3,
    slackCount: 15,
    githubCount: 2,
  },
  { dayOffset: 4, pieces: DAY5_PIECES, redundantDrafts: [], linearCount: 4, slackCount: 9, githubCount: 3 },
];

function buildBriefing(spec: DaySpec): BriefingData {
  return {
    id: `br_demo_${spec.dayOffset + 1}`,
    briefing_date: dateStr(spec.dayOffset),
    status: "ready",
    generated_at: isoAgo(spec.dayOffset, 6, 31),
    created_at: isoAgo(spec.dayOffset, 6, 30),
    workContextSources: [
      { type: "linear", label: "Linear", count: spec.linearCount },
      { type: "slack", label: "Slack", count: spec.slackCount },
      { type: "github", label: "GitHub", count: spec.githubCount },
    ],
    metadata: {
      piecesGenerated: spec.pieces.length,
      weeklyStats: { briefingsRead: 4, quizzesCompleted: 3, avgDepthChange: 0.3, newConcepts: 2 },
    },
    focus_version_id: "fv_demo_1",
    focusStatementAtBriefing:
      "Improving our API gateway reliability and migrating from REST to gRPC for internal services. Also exploring OpenTelemetry for distributed tracing.",
    redundantDrafts: spec.redundantDrafts,
    noContentReason: null,
  };
}

function buildQuiz(piece: TeachingPieceData): QuizData | null {
  if (!piece.concepts.length) return null;
  const concept = piece.concepts[0];
  return {
    id: `quiz_${piece.id}`,
    concept: concept.name,
    conceptId: concept.id,
    conceptDepth: concept.depth,
    question: `Explain how ${concept.name.toLowerCase()} applies in the context of ${piece.title.toLowerCase()}. What are the key trade-offs an engineer should consider?`,
    context: piece.title,
    type: "open-ended",
  };
}

const BRIEFINGS_BY_DATE = new Map(
  DAYS.map((spec) => [
    dateStr(spec.dayOffset),
    {
      briefing: buildBriefing(spec),
      pieces: spec.pieces,
      quiz: buildQuiz(spec.pieces[0]),
    },
  ]),
);

export const DEMO_DATES_RESPONSE = {
  dates: DAYS.map((s) => dateStr(s.dayOffset)),
  retentionDays: 365,
  earliestAllowed: dateStr(365),
  earliestRetained: dateStr(4),
  todayDate: dateStr(0),
};

export const DEMO_BRIEFING_LIST: BriefingListItem[] = DAYS.map((spec) => ({
  id: `br_demo_${spec.dayOffset + 1}`,
  briefing_date: dateStr(spec.dayOffset),
  status: "ready",
  generated_at: isoAgo(spec.dayOffset, 6, 31),
  created_at: isoAgo(spec.dayOffset, 6, 30),
  pieceCount: spec.pieces.length,
  pieceTitles: spec.pieces.map((p) => p.title),
  topConcepts: [...new Set(spec.pieces.flatMap((p) => p.concepts.map((c) => c.name)))].slice(0, 5),
}));

export function getDemoBriefingByDate(date: string) {
  const entry = BRIEFINGS_BY_DATE.get(date);
  if (!entry) {
    const today = BRIEFINGS_BY_DATE.get(dateStr(0));
    return today ?? { briefing: null, pieces: [], quiz: null };
  }
  return entry;
}

export const DEMO_STATUS = {
  status: "idle" as const,
  step: null,
  stepLabel: null,
  details: [],
  waitingOnAi: false,
  stepStartedAt: null,
  startedAt: null,
  updatedAt: null,
  lastGenerated: isoAgo(0, 6, 31),
  averageDurationSeconds: 28,
  cancelRequested: false,
  stuck: false,
};
