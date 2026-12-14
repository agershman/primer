import type { Lesson } from "../../../shared/reading.js";
import { reserveReaderCall } from "../../db/reader-budget.js";
import { WorkersAiError, workersInference } from "../../integrations/workers-ai.js";
import type { Env } from "../../types.js";

const model = "@cf/black-forest-labs/flux-1-schnell";
// Four 512px tiles and four steps at 4.8 and 9.6 neurons respectively.
const price = 58 * 0.000011;
export async function illustrate(env: Env, userId: string, lesson: Lesson) {
  if (env.ENABLE_READER_ART !== "true" || lesson.passage || !lesson.sources.length) return;
  const hold = await reserveReaderCall(env, userId, { operation: "reader_plate", model, costUsd: price });
  if (!hold) return;
  const { image } = await workersInference(() =>
    env.AI.run(model, {
      steps: 4,
      prompt: `Fine editorial watercolor and engraved linework on warm ivory paper, restrained teal, ochre and ink. ${lesson.audience === "young" ? "A welcoming, child-friendly illustration with a clear visual example and no disturbing scenes." : ""} A single concrete object or landscape symbolic of ${lesson.title}. Subject: ${lesson.sources[0].label.slice(0, 95)}. Dynamic composition, generous blank margins, natural paper edges. No lettering, typography, logos, charts, people or portraits. Family friendly still life. Illustration only.`,
    }),
  ).catch(async (error) => {
    if (error instanceof WorkersAiError && error.kind === "quota") await hold.recordQuotaRefusal();
    throw error;
  });
  if (!image) return;
  await hold.settle(price);
  const native = (Uint8Array as typeof Uint8Array & { fromBase64?: (text: string) => Uint8Array<ArrayBuffer> })
    .fromBase64;
  const bytes = native ? native(image) : Uint8Array.from(atob(image), (c) => c.charCodeAt(0));
  if (bytes.length > 1_400_000 || bytes[0] !== 255 || bytes[1] !== 216) return;
  await env.DB.batch([
    env.DB.prepare(
      "INSERT OR IGNORE INTO reader_plates(user_id,id,image) SELECT user_id,id,? FROM reading_lessons WHERE user_id=? AND id=?",
    ).bind(bytes.buffer, userId, lesson.id),
    env.DB.prepare(
      "UPDATE reading_lessons SET lesson=json_set(lesson,'$.illustrated',json('true')) WHERE user_id=? AND id=?",
    ).bind(userId, lesson.id),
  ]);
  lesson.illustrated = true;
}
