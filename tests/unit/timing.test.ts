import { describe, it, expect, beforeEach } from "vitest";
import { recordTiming, startTiming, measureStep } from "../../src/worker/services/timing";

interface InsertedRow {
  id: string;
  briefing_id: string;
  user_id: string;
  step_key: string;
  started_at: string;
  finished_at: string;
  duration_ms: number;
  items_processed: number | null;
  model_used: string | null;
  metadata: string | null;
}

interface UpdatedRow {
  timingId: string;
  finished_at: string;
  duration_ms: number;
  items_processed: number | null;
  model_used: string | null;
  metadata: string | null;
}

class FakeD1 {
  public rows: InsertedRow[] = [];
  public updates: UpdatedRow[] = [];

  prepare(sql: string) {
    const db = this;
    const normalized = sql.replace(/\s+/g, " ").trim();
    const isUpdate = normalized.startsWith("UPDATE briefing_timings");
    return {
      bind(...params: unknown[]) {
        return {
          async run() {
            if (isUpdate) {
              const [finished_at, duration_ms, items_processed, model_used, metadata, timingId] = params as [
                string,
                number,
                number | null,
                string | null,
                string | null,
                string,
              ];
              db.updates.push({ timingId, finished_at, duration_ms, items_processed, model_used, metadata });
            } else if (params.length === 5) {
              // startTiming tombstone INSERT — only 5 bound params;
              // finished_at='', duration_ms=0, rest NULL are SQL literals.
              const [id, briefing_id, user_id, step_key, started_at] = params as [
                string,
                string,
                string,
                string,
                string,
              ];
              db.rows.push({
                id,
                briefing_id,
                user_id,
                step_key,
                started_at,
                finished_at: "",
                duration_ms: 0,
                items_processed: null,
                model_used: null,
                metadata: null,
              });
            } else {
              const [
                id,
                briefing_id,
                user_id,
                step_key,
                started_at,
                finished_at,
                duration_ms,
                items_processed,
                model_used,
                metadata,
              ] = params as [
                string,
                string,
                string,
                string,
                string,
                string,
                number,
                number | null,
                string | null,
                string | null,
              ];
              db.rows.push({
                id,
                briefing_id,
                user_id,
                step_key,
                started_at,
                finished_at,
                duration_ms,
                items_processed,
                model_used,
                metadata,
              });
            }
            return { success: true };
          },
        };
      },
    };
  }
}

let db: FakeD1;
beforeEach(() => {
  db = new FakeD1();
});

describe("recordTiming", () => {
  it("inserts a row with the expected columns", async () => {
    const startedAt = Date.now() - 5_000;
    await recordTiming(db as unknown as D1Database, {
      briefingId: "brf_x",
      userId: "usr_x",
      stepKey: "concepts",
      startedAt,
      itemsProcessed: 12,
      modelUsed: "claude-haiku-4-5-20251001",
      metadata: { batches: 3 },
    });
    expect(db.rows).toHaveLength(1);
    const r = db.rows[0];
    expect(r.briefing_id).toBe("brf_x");
    expect(r.user_id).toBe("usr_x");
    expect(r.step_key).toBe("concepts");
    expect(r.items_processed).toBe(12);
    expect(r.model_used).toBe("claude-haiku-4-5-20251001");
    expect(r.duration_ms).toBeGreaterThanOrEqual(4_900);
    expect(r.duration_ms).toBeLessThanOrEqual(6_000);
    expect(JSON.parse(r.metadata!)).toEqual({ batches: 3 });
    expect(r.id).toMatch(/^bt_/);
  });

  it("computes duration as max(0, finishedAt - startedAt)", async () => {
    await recordTiming(db as unknown as D1Database, {
      briefingId: "brf_x",
      userId: "usr_x",
      stepKey: "work_context",
      startedAt: 1000,
      finishedAt: 1500,
    });
    expect(db.rows[0].duration_ms).toBe(500);
  });

  it("clamps negative durations to 0 (clock skew safety)", async () => {
    await recordTiming(db as unknown as D1Database, {
      briefingId: "brf_x",
      userId: "usr_x",
      stepKey: "work_context",
      startedAt: 2000,
      finishedAt: 1000,
    });
    expect(db.rows[0].duration_ms).toBe(0);
  });

  it("does not throw if the underlying insert fails", async () => {
    const failingDb = {
      prepare() {
        return {
          bind() {
            return {
              async run() {
                throw new Error("D1 unavailable");
              },
            };
          },
        };
      },
    } as unknown as D1Database;

    await expect(
      recordTiming(failingDb, {
        briefingId: "brf_x",
        userId: "usr_x",
        stepKey: "concepts",
        startedAt: Date.now(),
      }),
    ).resolves.toBeUndefined();
  });
});

describe("startTiming", () => {
  it("inserts a tombstone row with empty finished_at and duration_ms = 0", async () => {
    const startedAt = Date.now();
    const id = await startTiming(db as unknown as D1Database, {
      briefingId: "brf_x",
      userId: "usr_x",
      stepKey: "work_context",
      startedAt,
    });
    expect(id).toMatch(/^bt_/);
    expect(db.rows).toHaveLength(1);
    const r = db.rows[0];
    expect(r.briefing_id).toBe("brf_x");
    expect(r.step_key).toBe("work_context");
    expect(r.finished_at).toBe("");
    expect(r.duration_ms).toBe(0);
    expect(r.items_processed).toBeNull();
    expect(r.metadata).toBeNull();
  });

  it("returns null on failure without throwing", async () => {
    const failingDb = {
      prepare() {
        return {
          bind() {
            return { async run() { throw new Error("D1 down"); } };
          },
        };
      },
    } as unknown as D1Database;

    const id = await startTiming(failingDb, {
      briefingId: "brf_x",
      userId: "usr_x",
      stepKey: "concepts",
      startedAt: Date.now(),
    });
    expect(id).toBeNull();
  });
});

describe("recordTiming with timingId (UPDATE path)", () => {
  it("updates an existing row when timingId is provided", async () => {
    await recordTiming(db as unknown as D1Database, {
      briefingId: "brf_x",
      userId: "usr_x",
      stepKey: "concepts",
      startedAt: 1000,
      finishedAt: 3000,
      itemsProcessed: 7,
      modelUsed: "claude-haiku-4-5-20251001",
      metadata: { foo: "bar" },
      timingId: "bt_existing123",
    });
    expect(db.rows).toHaveLength(0);
    expect(db.updates).toHaveLength(1);
    const u = db.updates[0];
    expect(u.timingId).toBe("bt_existing123");
    expect(u.duration_ms).toBe(2000);
    expect(u.items_processed).toBe(7);
    expect(u.model_used).toBe("claude-haiku-4-5-20251001");
    expect(JSON.parse(u.metadata!)).toEqual({ foo: "bar" });
  });
});

describe("measureStep", () => {
  it("records on success and returns the result", async () => {
    const out = await measureStep(
      db as unknown as D1Database,
      "brf_x",
      "usr_x",
      "concepts",
      async () => ({ concepts: [{ id: 1 }, { id: 2 }, { id: 3 }] }),
      { modelUsed: "claude-haiku-4-5-20251001" },
    );

    expect(out.ok).toBe(true);
    expect(out.itemsProcessed).toBe(3);
    expect(db.rows).toHaveLength(1);
    expect(db.rows[0].step_key).toBe("concepts");
    expect(db.rows[0].items_processed).toBe(3);
  });

  it("records timing AND rethrows on failure", async () => {
    const error = new Error("fetch hung");
    await expect(
      measureStep(
        db as unknown as D1Database,
        "brf_x",
        "usr_x",
        "adjacent",
        async () => {
          throw error;
        },
      ),
    ).rejects.toBe(error);

    expect(db.rows).toHaveLength(1);
    expect(db.rows[0].step_key).toBe("adjacent");
    expect(db.rows[0].items_processed).toBeNull();
    expect(JSON.parse(db.rows[0].metadata!)).toMatchObject({ error: expect.stringContaining("fetch hung") });
  });

  it("infers item count from arrays returned directly", async () => {
    const out = await measureStep(
      db as unknown as D1Database,
      "brf_x",
      "usr_x",
      "work_context",
      async () => [1, 2, 3, 4, 5],
    );
    expect(out.itemsProcessed).toBe(5);
  });
});
