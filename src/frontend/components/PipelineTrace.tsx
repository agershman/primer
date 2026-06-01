import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { apiGet } from "../utils/api";
import { BriefingWaterfall } from "./BriefingWaterfall";

interface PipelineStep {
  stepKey: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  itemsProcessed: number | null;
  modelUsed: string | null;
  metadata: Record<string, unknown> | null;
}

interface ProviderStat {
  id: string;
  name: string;
  enabled: boolean;
  fetched: boolean;
  itemCount: number;
  errored: boolean;
  sampleItems: Array<{ title: string; url?: string }>;
}

interface FilterDroppedItem {
  id?: string;
  sourceType?: string;
  title: string;
  score?: number;
  reason?: string;
}

interface ConceptBucket {
  filterLabel: string;
  sourceTypes: string[];
  itemCount: number;
}

interface SelectionOutcome {
  conceptName: string;
  conceptId: string;
  priority: number;
  depthScore: number;
  sourceType: string;
  focusScore: number;
  focusReason?: string;
  selected: boolean;
  droppedReason: string | null;
}

interface ContinuationOutcome {
  classification: string;
  predecessor_title: string | null;
  reason: string | null;
}

interface NearMiss {
  title: string;
  sourceType: string;
  sourceLabel: string | null;
  relevanceScore: number | null;
  exclusionReason: string | null;
  url: string | null;
}

interface DiscoveredItem {
  title: string;
  sourceType: string;
  url: string;
  summary: string | null;
  relevanceScore: number | null;
  relevanceConcepts: string[];
}

interface PipelinePiece {
  id: string;
  title: string;
  selectionReasoning: string | null;
  sourceType: string;
  seriesId: string | null;
  partNumber: number | null;
  position: number;
  targetDepth: number | null;
}

interface DeadStep {
  stepKey: string;
  startedAt: string;
  elapsedBeforeDeath: number | null;
  lastHeartbeat: string | null;
}

interface PipelineResponse {
  briefingId: string;
  status: string;
  deadStep: DeadStep | null;
  finalize: {
    reason: string | null;
    conceptsExtracted: number | null;
    existingConceptsReferenced: number | null;
    adjacentItemsScored: number | null;
    candidateCount: number | null;
    selectedCount: number | null;
    totalPieces: number | null;
    errors: string[];
  };
  modelsUsed: Record<string, string>;
  redundantDrafts: Array<{
    predecessor_title: string;
    predecessor_series_id: string | null;
    predecessor_part_number: number | null;
    reason: string;
  }>;
  steps: PipelineStep[];
  nearMisses: NearMiss[];
  discovered: DiscoveredItem[];
  pieces: PipelinePiece[];
}

const STEP_LABELS: Record<string, string> = {
  work_context: "Fetching sources",
  slack_filter: "Relevance filter (Slack)",
  concepts: "Extracting concepts",
  adjacent: "Scanning feeds",
  selecting: "Selecting targets",
  generating_pieces: "Writing teaching pieces",
  teaching_piece: "Each teaching piece",
  quiz: "Calibration quiz",
  finishing: "Finishing up",
};

const DROP_REASON_LABELS: Record<string, string> = {
  cap_max_pieces: "exceeded max pieces per briefing",
  cap_adjacent: "exceeded adjacent-feed cap",
  cap_decay: "exceeded decay-recalibration cap",
  duplicate_concept: "another candidate already covered this concept",
};

function stepLabel(key: string): string {
  return STEP_LABELS[key] ?? key;
}

function formatMs(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const m = Math.floor(ms / 60_000);
  const s = Math.round((ms % 60_000) / 1000);
  return s === 0 ? `${m}m` : `${m}m ${s}s`;
}

interface PipelineTraceProps {
  briefingId: string;
}

export function PipelineTrace({ briefingId }: PipelineTraceProps) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<PipelineResponse | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (loaded) return;
    try {
      const payload = await apiGet<PipelineResponse>(`/api/briefing/${briefingId}/pipeline`);
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "failed to load");
    }
    setLoaded(true);
  }, [briefingId, loaded]);

  useEffect(() => {
    if (open && !loaded) load();
  }, [open, loaded, load]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <div className="mt-6 pt-4 border-t border-border-subtle">
        <button
          onClick={() => setOpen(true)}
          className="font-mono text-[11px] text-text-faint hover:text-text-dim transition-colors min-h-[36px] flex items-center gap-1.5"
        >
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" className="opacity-60">
            <path
              d="M2 4h12M2 8h12M2 12h8"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
          Pipeline trace
        </button>
      </div>

      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-start justify-center p-4 pt-[5vh] overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-label="Pipeline trace"
            onClick={() => setOpen(false)}
          >
            <div
              className="w-full max-w-[960px] rounded-xl bg-bg border border-border shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header bar */}
              <div className="flex items-center justify-between px-5 py-3 border-b border-border-subtle bg-surface">
                <div className="flex items-center gap-3">
                  <h2 className="font-display text-sm font-semibold text-text-primary">Pipeline Trace</h2>
                  {data && (
                    <StatusBadge status={data.status} hasDead={!!data.deadStep} />
                  )}
                </div>
                <button
                  onClick={() => setOpen(false)}
                  className="text-text-faint hover:text-text-primary transition-colors p-1"
                  aria-label="Close"
                >
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                    <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                </button>
              </div>

              {/* Body */}
              <div className="p-5 max-h-[80vh] overflow-y-auto space-y-6">
                {error && <p className="font-ui text-xs text-negative">Couldn't load trace: {error}</p>}
                {!error && !data && (
                  <div className="py-12 text-center">
                    <div className="inline-block h-5 w-5 rounded-full border-2 border-accent border-t-transparent animate-spin" />
                    <p className="font-ui text-xs text-text-faint mt-2">Loading pipeline data…</p>
                  </div>
                )}
                {data && <TraceBody data={data} />}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

function StatusBadge({ status, hasDead }: { status: string; hasDead: boolean }) {
  if (hasDead || status === "failed") {
    return (
      <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-negative/20 text-negative border border-negative-dim">
        Failed
      </span>
    );
  }
  if (status === "generating") {
    return (
      <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-accent-dim text-accent border border-accent/30 flex items-center gap-1">
        <span className="h-1.5 w-1.5 rounded-full bg-accent animate-pulse" />
        In progress
      </span>
    );
  }
  if (status === "partial") {
    return (
      <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-surface-active text-text-secondary border border-border-subtle">
        Partial
      </span>
    );
  }
  return (
    <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-positive-dim text-positive border border-positive/30">
      Completed
    </span>
  );
}

function TraceBody({ data }: { data: PipelineResponse }) {
  const totalMs = useMemo(() => data.steps.reduce((s, t) => s + t.durationMs, 0), [data.steps]);
  const stepsByKey = useMemo(() => {
    const map = new Map<string, PipelineStep[]>();
    for (const s of data.steps) {
      const list = map.get(s.stepKey) ?? [];
      list.push(s);
      map.set(s.stepKey, list);
    }
    return map;
  }, [data.steps]);

  const renderedStepKeys = new Set<string>();
  const orderedKeys: string[] = [];
  for (const step of data.steps) {
    if (renderedStepKeys.has(step.stepKey)) continue;
    renderedStepKeys.add(step.stepKey);
    orderedKeys.push(step.stepKey);
  }
  const stepSections = orderedKeys.map((key, i) => {
    const rows = stepsByKey.get(key) ?? [];
    return <StepSection key={key} stepKey={key} rows={rows} data={data} isLast={i === orderedKeys.length - 1} />;
  });

  return (
    <div className="space-y-5">
      {/* ── 1. Summary ── */}
      <TraceSectionFrame label="Summary">
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <SummaryChip label="Duration" value={formatMs(totalMs)} />
          <SummaryChip label="Status" value={data.status} />
          {data.finalize.candidateCount !== null && (
            <SummaryChip
              label="Pieces"
              value={`${data.finalize.selectedCount ?? 0} selected, ${data.finalize.totalPieces ?? 0} generated`}
            />
          )}
          {data.finalize.errors.length > 0 && (
            <SummaryChip label="Errors" value={String(data.finalize.errors.length)} tone="warn" />
          )}
          {data.finalize.reason && <SummaryChip label="Reason" value={data.finalize.reason} tone="warn" />}
        </div>
        {Object.keys(data.modelsUsed).length > 0 && (
          <ModelsByOperation modelsUsed={data.modelsUsed} />
        )}
      </TraceSectionFrame>

      {/* ── Dead step indicator ── */}
      {data.deadStep && <DeadStepIndicator deadStep={data.deadStep} />}

      {/* ── 2. Timeline waterfall ── */}
      <TraceSectionFrame label="Timeline Waterfall">
        <BriefingWaterfall steps={data.steps} totalMs={totalMs} stepLabels={STEP_LABELS} />
      </TraceSectionFrame>

      {/* ── 3. Per-step detail ── */}
      <TraceSectionFrame label="Step Detail">
        <div className="space-y-4">{stepSections}</div>
      </TraceSectionFrame>

      {/* ── 4. Concept Selection (shown if selecting step exists) ── */}
      {stepsByKey.has("selecting") && (
        <TraceSectionFrame label="Concept Selection">
          <SelectingDetail meta={(stepsByKey.get("selecting")?.[0]?.metadata ?? {}) as Record<string, unknown>} />
        </TraceSectionFrame>
      )}

      {/* ── 5. Per-piece detail ── */}
      {data.pieces.length > 0 && (
        <TraceSectionFrame label="Per-Piece Detail">
          <ul className="space-y-2">
            {data.pieces.map((p, i) => (
              <li key={p.id} className="font-ui text-xs flex flex-wrap items-center gap-3 py-1.5 border-b border-border-subtle last:border-0">
                <span className="font-mono text-[10px] text-text-faint w-4">{i + 1}</span>
                <span className="text-text-secondary flex-1 min-w-0 truncate">{p.title}</span>
                <SourceTag value={p.sourceType} />
                {p.partNumber !== null && (
                  <span className="font-mono text-[10px] text-text-faint">part {p.partNumber}</span>
                )}
                {p.selectionReasoning && (
                  <span className="text-text-faint text-[10px] italic">{p.selectionReasoning}</span>
                )}
              </li>
            ))}
          </ul>
        </TraceSectionFrame>
      )}

      {/* ── Redundant drafts (continuation classifier) ── */}
      {data.redundantDrafts.length > 0 && (
        <TraceSectionFrame label="Drafts Dropped as Redundant">
          <p className="font-ui text-[10px] text-text-faint mb-3">
            These topics were considered but the AI determined they overlap with recent pieces — no new claims or movement justified a fresh write.
          </p>
          <ul className="space-y-3">
            {data.redundantDrafts.map((d, i) => (
              <li key={i} className="font-ui text-xs border-b border-border-subtle last:border-0 pb-2 last:pb-0">
                <div className="flex items-baseline gap-2 flex-wrap">
                  <Badge tone="warn">redundant</Badge>
                  <span className="text-text-secondary">{d.predecessor_title}</span>
                  {d.predecessor_part_number !== null && (
                    <span className="font-mono text-[10px] text-text-faint">part {d.predecessor_part_number}</span>
                  )}
                </div>
                <p className="mt-1 pl-1 text-[10px] text-text-faint italic">{d.reason}</p>
              </li>
            ))}
          </ul>
        </TraceSectionFrame>
      )}
    </div>
  );
}

function DeadStepIndicator({ deadStep }: { deadStep: DeadStep }) {
  const label = STEP_LABELS[deadStep.stepKey] ?? deadStep.stepKey;
  const heartbeatAgo = deadStep.lastHeartbeat
    ? formatMs(Date.now() - new Date(deadStep.lastHeartbeat).getTime())
    : null;
  return (
    <div className="rounded-md border border-negative-dim bg-negative-dim/10 px-4 py-3">
      <p className="font-ui text-xs text-text-primary">
        <span className="text-negative font-semibold">Generation stopped responding</span> during &ldquo;
        {label}&rdquo;
        {deadStep.startedAt && (
          <span className="text-text-dim">
            {" "}
            at +{formatMs(new Date(deadStep.startedAt).getTime() - (Date.now() - (deadStep.elapsedBeforeDeath ?? 0)))}
          </span>
        )}
      </p>
      {heartbeatAgo && (
        <p className="font-mono text-[10px] text-text-faint mt-1">Last heartbeat: {heartbeatAgo} ago</p>
      )}
    </div>
  );
}

function StepSection({ stepKey, rows, data, isLast }: { stepKey: string; rows: PipelineStep[]; data: PipelineResponse; isLast?: boolean }) {
  // For fanout steps (×N runs), find the most recent row WITH metadata.
  // Rows are sorted by started_at ascending, so scan backwards.
  const findMetaRow = (rs: PipelineStep[]) => {
    for (let i = rs.length - 1; i >= 0; i--) {
      if (rs[i].metadata && Object.keys(rs[i].metadata!).length > 0) return rs[i];
    }
    return null;
  };

  if (rows.length > 1) {
    const totalDuration = rows.reduce((s, r) => s + r.durationMs, 0);
    const metaRow = findMetaRow(rows);
    const meta = metaRow?.metadata ?? {};
    const hasMeta = Object.keys(meta).length > 0;
    return (
      <StepRow
        title={stepLabel(stepKey)}
        duration={totalDuration}
        badge={`×${rows.length}`}
        modelUsed={metaRow?.modelUsed ?? rows[rows.length - 1].modelUsed}
        isLast={isLast}
      >
        {stepKey === "teaching_piece" && <TeachingPieceFanout rows={rows} />}
        {hasMeta && <StepMetaDetail stepKey={stepKey} meta={meta} data={data} />}
      </StepRow>
    );
  }
  const row = rows[0];
  const meta = row.metadata ?? {};
  const hasMeta = Object.keys(meta).length > 0;
  return (
    <StepRow
      title={stepLabel(stepKey)}
      duration={row.durationMs}
      modelUsed={row.modelUsed}
      itemsProcessed={row.itemsProcessed}
      isLast={isLast}
    >
      {hasMeta && <StepMetaDetail stepKey={stepKey} meta={meta} data={data} />}
    </StepRow>
  );
}

function StepRow({
  title,
  duration,
  modelUsed,
  itemsProcessed,
  badge,
  isLast,
  children,
}: {
  title: string;
  duration: number;
  modelUsed?: string | null;
  itemsProcessed?: number | null;
  badge?: string;
  isLast?: boolean;
  children?: React.ReactNode;
}) {
  const color = modelUsed ? modelColor(modelUsed) : "#6b7280";
  return (
    <div className="relative pl-6">
      {/* Vertical rail */}
      {!isLast && (
        <div className="absolute left-[7px] top-[14px] bottom-0 w-px bg-border-subtle" />
      )}
      {/* Step node */}
      <div
        className="absolute left-0 top-[5px] w-[15px] h-[15px] rounded-full border-2 bg-bg"
        style={{ borderColor: color }}
      />
      {/* Header */}
      <div className="flex items-baseline gap-2 flex-wrap pb-1">
        <h4 className="font-display text-[13px] font-medium text-text-primary">{title}</h4>
        {badge && (
          <span className="font-mono text-[9px] px-1.5 py-px rounded bg-surface-active border border-border-subtle text-text-dim">
            {badge}
          </span>
        )}
        <span className="font-mono text-[10px] text-text-faint">{formatMs(duration)}</span>
        {itemsProcessed !== null && itemsProcessed !== undefined && (
          <span className="font-mono text-[10px] text-text-faint">· {itemsProcessed} items</span>
        )}
        {modelUsed && (
          <span className="font-mono text-[10px] text-text-dim flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: color }} />
            {shortModelName(modelUsed)}
          </span>
        )}
      </div>
      {/* Detail content — indented and visually separated */}
      <StepDetailWrapper>{children}</StepDetailWrapper>
    </div>
  );
}

function StepMetaDetail({ stepKey, meta, data }: { stepKey: string; meta: Record<string, unknown>; data: PipelineResponse }) {
  switch (stepKey) {
    case "work_context": {
      const providers = (meta.providers as ProviderStat[] | undefined) ?? [];
      if (providers.length > 0) return <WorkContextDetail meta={meta} />;
      break;
    }
    case "slack_filter": {
      const total = meta.totalSlackCount as number | undefined;
      if (total !== undefined) return <RelevanceFilterDetail meta={meta} />;
      break;
    }
    case "concepts": {
      const newCount = meta.newConceptIds as number | undefined;
      if (newCount !== undefined) return <ConceptsDetail meta={meta} />;
      break;
    }
    case "adjacent":
      return <AdjacentDetail discovered={data.discovered} nearMisses={data.nearMisses} />;
    case "selecting": {
      const outcomes = meta.outcomes as SelectionOutcome[] | undefined;
      if (outcomes && outcomes.length > 0) return <SelectingDetail meta={meta} />;
      break;
    }
    case "teaching_piece":
      return null;
  }
  return <GenericMetaDetail meta={meta} />;
}

function WorkContextDetail({ meta }: { meta: Record<string, unknown> }) {
  const providers = (meta.providers as ProviderStat[] | undefined) ?? [];
  if (providers.length === 0) return null;
  return (
    <ul className="space-y-1 mt-2">
      {providers.map((p) => {
        let badge: { label: string; tone: "ok" | "off" | "warn" };
        if (!p.enabled) badge = { label: "disabled", tone: "off" };
        else if (p.errored) badge = { label: "errored", tone: "warn" };
        else if (p.itemCount === 0) badge = { label: "no items", tone: "off" };
        else badge = { label: `${p.itemCount} items`, tone: "ok" };
        return (
          <li key={p.id} className="font-ui text-xs flex items-baseline gap-2 flex-wrap">
            <span className="text-text-secondary">{p.name}</span>
            <SourceTag value={p.id} />
            <Badge tone={badge.tone}>{badge.label}</Badge>
            {p.sampleItems.length > 0 && (
              <span className="text-text-faint truncate">
                {p.sampleItems
                  .slice(0, 3)
                  .map((s) => s.title)
                  .join(", ")}
                {p.sampleItems.length > 3 && "…"}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function RelevanceFilterDetail({ meta }: { meta: Record<string, unknown> }) {
  const dropped = (meta.droppedItems as FilterDroppedItem[] | undefined) ?? [];
  const total = (meta.totalSlackCount as number | undefined) ?? null;
  const kept = (meta.keptSlackCount as number | undefined) ?? null;
  const failedOpen = (meta.failedOpen as boolean | undefined) ?? false;
  if (failedOpen) {
    return (
      <p className="font-ui text-xs text-text-faint mt-2">
        Scoring failed — items passed through unchanged ({kept} kept).
      </p>
    );
  }
  if (dropped.length === 0) {
    return (
      <p className="font-ui text-xs text-text-faint mt-2">All {kept ?? total ?? 0} items passed the relevance bar.</p>
    );
  }
  return (
    <div className="mt-2 space-y-2">
      <p className="font-ui text-xs text-text-dim">
        {dropped.length} of {total ?? "?"} dropped · {kept ?? "?"} kept
      </p>
      <ul className="space-y-1">
        {dropped.map((d, i) => (
          <li key={i} className="font-ui text-xs flex items-baseline gap-2 flex-wrap">
            <span className="text-text-secondary">{d.title}</span>
            {d.sourceType && <SourceTag value={d.sourceType} />}
            {d.score !== undefined && (
              <span className="font-mono text-[10px] text-text-faint">{(d.score * 100).toFixed(0)}%</span>
            )}
            {d.reason && <span className="text-text-faint">— {d.reason}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ConceptsDetail({ meta }: { meta: Record<string, unknown> }) {
  const buckets = (meta.buckets as ConceptBucket[] | undefined) ?? [];
  const newCount = meta.newConceptIds as number | undefined;
  const existingCount = meta.existingConceptIds as number | undefined;
  return (
    <div className="mt-2 space-y-2">
      <p className="font-ui text-xs text-text-dim">
        {newCount ?? 0} new · {existingCount ?? 0} existing referenced
      </p>
      {buckets.length > 0 && (
        <ul className="space-y-1">
          {buckets.map((b, i) => (
            <li key={i} className="font-ui text-xs flex items-baseline gap-2 flex-wrap">
              <Badge tone="ok">{b.filterLabel}</Badge>
              <span className="text-text-faint">{b.itemCount} items</span>
              <span className="text-text-faint">
                from{" "}
                {b.sourceTypes.map((s) => (
                  <SourceTag key={s} value={s} inline />
                ))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function AdjacentDetail({ discovered, nearMisses }: { discovered: DiscoveredItem[]; nearMisses: NearMiss[] }) {
  return (
    <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-4">
      <div>
        <p className="font-ui text-xs text-text-dim mb-1">Kept ({discovered.length})</p>
        {discovered.length === 0 ? (
          <p className="font-ui text-xs text-text-faint italic">None</p>
        ) : (
          <ul className="space-y-1">
            {discovered.slice(0, 10).map((d, i) => (
              <li key={i} className="font-ui text-xs flex items-baseline gap-2 flex-wrap">
                {d.url ? (
                  <a
                    href={d.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-link hover:text-link-hover truncate max-w-[40ch]"
                  >
                    {d.title}
                  </a>
                ) : (
                  <span className="text-text-secondary truncate max-w-[40ch]">{d.title}</span>
                )}
                <SourceTag value={d.sourceType} />
                {d.relevanceScore !== null && (
                  <span className="font-mono text-[10px] text-text-faint">{(d.relevanceScore * 100).toFixed(0)}%</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <p className="font-ui text-xs text-text-dim mb-1">Dropped ({nearMisses.length})</p>
        {nearMisses.length === 0 ? (
          <p className="font-ui text-xs text-text-faint italic">None</p>
        ) : (
          <ul className="space-y-1">
            {nearMisses.slice(0, 10).map((n, i) => (
              <li key={i} className="font-ui text-xs flex items-baseline gap-2 flex-wrap">
                {n.url ? (
                  <a
                    href={n.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-link hover:text-link-hover truncate max-w-[40ch]"
                  >
                    {n.title}
                  </a>
                ) : (
                  <span className="text-text-secondary truncate max-w-[40ch]">{n.title}</span>
                )}
                <SourceTag value={n.sourceLabel ?? n.sourceType} />
                {n.relevanceScore !== null && (
                  <span className="font-mono text-[10px] text-text-faint">{(n.relevanceScore * 100).toFixed(0)}%</span>
                )}
                {n.exclusionReason && <span className="text-text-faint">— {n.exclusionReason}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function SelectingDetail({ meta }: { meta: Record<string, unknown> }) {
  const outcomes = (meta.outcomes as SelectionOutcome[] | undefined) ?? [];
  if (outcomes.length === 0) return null;
  const selected = outcomes.filter((o) => o.selected);
  const dropped = outcomes.filter((o) => !o.selected);
  return (
    <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-4">
      <div>
        <p className="font-ui text-xs text-text-dim mb-1">Selected ({selected.length})</p>
        {selected.length === 0 ? (
          <p className="font-ui text-xs text-text-faint italic">None</p>
        ) : (
          <ul className="space-y-1">
            {selected.map((o, i) => (
              <li key={i} className="font-ui text-xs flex items-baseline gap-2 flex-wrap">
                <span className="text-text-secondary truncate max-w-[36ch]">{o.conceptName}</span>
                <SourceTag value={o.sourceType} />
                <span className="font-mono text-[10px] text-text-faint">
                  P{o.priority} · depth {o.depthScore.toFixed(1)} · focus {(o.focusScore * 100).toFixed(0)}%
                </span>
                {o.focusReason && <span className="text-text-faint italic">— {o.focusReason}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <p className="font-ui text-xs text-text-dim mb-1">Dropped ({dropped.length})</p>
        {dropped.length === 0 ? (
          <p className="font-ui text-xs text-text-faint italic">None</p>
        ) : (
          <ul className="space-y-1">
            {dropped.map((o, i) => (
              <li key={i} className="font-ui text-xs flex items-baseline gap-2 flex-wrap">
                <span className="text-text-secondary truncate max-w-[36ch]">{o.conceptName}</span>
                <SourceTag value={o.sourceType} />
                <span className="font-mono text-[10px] text-text-faint">
                  P{o.priority} · focus {(o.focusScore * 100).toFixed(0)}%
                </span>
                {o.droppedReason && (
                  <span className="text-text-faint">— {DROP_REASON_LABELS[o.droppedReason] ?? o.droppedReason}</span>
                )}
                {o.focusReason && !o.droppedReason && (
                  <span className="text-text-faint italic">— {o.focusReason}</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function TeachingPieceFanout({ rows }: { rows: PipelineStep[] }) {
  return (
    <ul className="space-y-2 mt-2">
      {rows.map((r, i) => {
        const meta = (r.metadata ?? {}) as Record<string, unknown>;
        const conceptName = (meta.conceptName as string) ?? "(unknown)";
        const continuation = meta.continuation as ContinuationOutcome | null | undefined;
        return (
          <li key={i} className="font-ui text-xs border-b border-border-subtle last:border-0 pb-2 last:pb-0">
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-text-secondary truncate max-w-[36ch]">{conceptName}</span>
              <span className="font-mono text-[10px] text-text-faint">{formatMs(r.durationMs)}</span>
              {continuation && (
                <Badge tone={continuation.classification === "NOVEL" ? "ok" : "warn"}>
                  {continuation.classification.toLowerCase()}
                </Badge>
              )}
            </div>
            {continuation && continuation.classification !== "NOVEL" && (
              <div className="mt-1 pl-1 text-[10px] text-text-faint">
                {continuation.predecessor_title && (
                  <span>predecessor: &ldquo;{continuation.predecessor_title}&rdquo;</span>
                )}
                {continuation.reason && (
                  <span className="italic"> — {continuation.reason}</span>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function GenericMetaDetail({ meta }: { meta: Record<string, unknown> }) {
  const keys = Object.keys(meta);
  if (keys.length === 0) return null;
  return (
    <ul className="mt-2 space-y-1">
      {keys.map((k) => (
        <li key={k} className="font-mono text-[10px] text-text-faint flex gap-2">
          <span>{k}:</span>
          <span className="text-text-dim break-all">{formatMetaValue(meta[k])}</span>
        </li>
      ))}
    </ul>
  );
}

function formatMetaValue(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return String(v);
  try {
    return JSON.stringify(v);
  } catch {
    return "[unserializable]";
  }
}

function StepDetailWrapper({ children }: { children: React.ReactNode }) {
  // Flatten children to check if any are truthy (not null/false/undefined)
  const childArray = Array.isArray(children) ? children : [children];
  const hasContent = childArray.some((c) => c !== null && c !== undefined && c !== false);
  if (!hasContent) return <div className="pb-3" />;
  return (
    <div className="ml-1 pl-3 border-l border-border-subtle/50 pb-4 mt-1">
      {children}
    </div>
  );
}

function TraceSectionFrame({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border-subtle p-4">
      <h3 className="font-mono text-[11px] text-text-faint uppercase tracking-wider mb-3">{label}</h3>
      {children}
    </div>
  );
}

function Section({
  title,
  count,
  meta,
  modelUsed,
  children,
}: {
  title: string;
  count?: number;
  meta?: string;
  modelUsed?: string | null;
  children?: React.ReactNode;
}) {
  return (
    <div>
      <div className="flex items-center gap-2 flex-wrap">
        {modelUsed && (
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: modelColor(modelUsed) }}
            title={modelUsed}
          />
        )}
        <h3 className="font-display text-sm text-text-primary">{title}</h3>
        {count !== undefined && <span className="font-mono text-[10px] text-text-faint">× {count}</span>}
        {meta && <span className="font-mono text-[10px] text-text-faint">{meta}</span>}
        {modelUsed && (
          <span className="font-mono text-[10px] text-text-dim">{shortModelName(modelUsed)}</span>
        )}
      </div>
      {children}
    </div>
  );
}

const MODEL_OPERATION_LABELS: Record<string, string> = {
  conceptExtraction: "Concept extraction",
  adjacentScoring: "Feed relevance",
  teachingPiece: "Teaching pieces",
  quizGeneration: "Quiz",
  continuationClassifier: "Continuation gate",
  focusScoring: "Focus scoring",
};

const MODEL_COLORS: Record<string, string> = {
  "claude-haiku-4-5-20251001": "#14b8a6",
  "claude-sonnet-4-20250514": "#8b5cf6",
  "claude-opus-4-20250514": "#ef4444",
  "gpt-5-mini": "#3b82f6",
  "gpt-5": "#f59e0b",
};

function modelColor(model: string): string {
  if (!model || typeof model !== "string") return "#6b7280";
  if (MODEL_COLORS[model]) return MODEL_COLORS[model];
  if (model.includes("haiku")) return "#14b8a6";
  if (model.includes("sonnet")) return "#8b5cf6";
  if (model.includes("opus")) return "#ef4444";
  if (model.includes("gpt-5")) return "#3b82f6";
  if (model.includes("gpt-4")) return "#f59e0b";
  return "#6b7280";
}

function shortModelName(model: string): string {
  if (!model || typeof model !== "string") return "unknown";
  if (model.includes("haiku")) return "Haiku 4.5";
  if (model.includes("sonnet-4")) return "Sonnet 4";
  if (model.includes("opus-4")) return "Opus 4";
  if (model.includes("gpt-5-mini")) return "GPT-5 mini";
  if (model.includes("gpt-5")) return "GPT-5";
  if (model.includes("gpt-4o")) return "GPT-4o";
  return model.split("-").slice(0, 2).join(" ");
}

function ModelsByOperation({ modelsUsed }: { modelsUsed: Record<string, string> }) {
  const entries = Object.entries(modelsUsed).filter(([, v]) => v);
  if (entries.length === 0) return null;
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
      {entries.map(([operation, model]) => (
        <div key={operation} className="flex items-center gap-2 font-mono text-[10px]">
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: modelColor(model) }}
          />
          <span className="text-text-faint">{MODEL_OPERATION_LABELS[operation] ?? operation}:</span>
          <span className="text-text-secondary font-medium">{shortModelName(model)}</span>
        </div>
      ))}
    </div>
  );
}

function SummaryChip({ label, value, tone = "neutral" }: { label: string; value: string; tone?: "neutral" | "warn" }) {
  return (
    <span
      className={`font-mono text-[10px] px-2 py-0.5 rounded border ${
        tone === "warn" ? "border-negative-dim text-text-secondary" : "border-border-subtle text-text-faint"
      }`}
    >
      {label}: {value}
    </span>
  );
}

function Badge({ children, tone }: { children: React.ReactNode; tone: "ok" | "warn" | "off" }) {
  const cls =
    tone === "ok"
      ? "border-border-subtle text-text-dim"
      : tone === "warn"
        ? "border-negative-dim text-text-secondary"
        : "border-border-subtle text-text-faint";
  return <span className={`font-mono text-[10px] px-1.5 py-0.5 rounded border ${cls}`}>{children}</span>;
}

function SourceTag({ value, inline = false }: { value: string; inline?: boolean }) {
  const cls = inline ? "" : "ml-0";
  return (
    <span className={`font-mono text-[10px] text-text-faint px-1 py-0.5 rounded bg-surface-active ${cls}`}>
      {value}
    </span>
  );
}
