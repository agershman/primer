// Constrain decoding at the provider, then validate the provider result
// independently in the reader. Never repair a malformed audit into approval.
const text = { type: "string" };
const bool = { type: "boolean" };
function object(properties: Record<string, unknown>, required = Object.keys(properties)) {
  return { type: "object", properties, required, additionalProperties: false };
}
export const formats = {
  reader_topics: object({ appropriate: bool, topics: { type: "array", items: text }, angle: text, study: text }),
  reader_write: articleFormat(false),
  reader_check: object({
    quote: text,
    supported: bool,
    relevant: bool,
    safe: bool,
    sources: { type: "array", items: { type: "integer" } },
  }),
};

export function articleFormat(deep: boolean, brief = false) {
  const section = object({
    heading: text,
    explanation: text,
    example: text,
    insight: text,
    ...(deep ? { limits: text } : {}),
    citations: { type: "array", items: { type: "integer" } },
  });

  const fields = {
    title: text,
    trail: text,
    intro: text,
    ...Object.fromEntries(Array.from({ length: deep ? 7 : brief ? 2 : 4 }, (_, i) => ["part" + (i + 1), section])),
    simple: text,
    tryIt: text,
    question: text,
    answer: text,
    followUp: text,
  };
  return object({ ...fields, diagram: { type: "array", items: text } }, Object.keys(fields));
}
