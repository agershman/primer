// Classify only failures from the binding. A malformed model completion or
// a generic 429 must never release a reservation or disable the rest of a day.
export class WorkersAiError extends Error {
  constructor(readonly kind: "quota" | "temporary") {
    super(kind === "quota" ? "Daily allocation exhausted" : "Inference unavailable");
  }
}

export async function workersInference<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    const failure = error as { internalCode?: number; code?: number; message?: string } | null;
    const message = String(failure?.message ?? error);
    const code = Number(failure?.internalCode ?? failure?.code);
    const quota =
      code === 4006 ||
      code === 3036 ||
      /^(?:[\w.]+:\s*)?(?:4006|3036)\b/.test(message) ||
      /used up your daily free allocation of (?:10,?000 )?neurons/i.test(message);
    throw new WorkersAiError(quota ? "quota" : "temporary");
  }
}
