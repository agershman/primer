import { z } from "zod";
import { type Discovery, isSourceLink } from "./reader-sources.js";

const key = z.string().regex(/^[a-z0-9-]{1,80}$/);
const day = z.iso.date();
export const level = z.enum(["simple", "regular", "deep"]);
export const audience = z.enum(["general", "young", "teen", "adult"]);
export const shelfSchema = z.object({
  first: z.boolean(),
  last: day.nullable(),
  featured: key.nullable(),
  edition: day.nullable(),
  level,
  audience,
  saved: z.array(key).max(2000),
  muted: z.array(key).max(2000),
  interests: z.array(z.string().trim().min(1).max(80)).max(50),
  notes: z
    .array(
      z.object({
        id: key,
        text: z.string().trim().min(1).max(4000),
        purpose: z.enum(["context", "reference", "later"]),
        source: z.object({ label: z.string().trim().min(1).max(200), url: z.string().refine(isSourceLink) }).optional(),
        added: day,
        until: day.nullable(),
      }),
    )
    .max(160),
  history: z.record(
    key,
    z.object({
      seen: day,
      due: day,
      stage: z.number().int().min(0).max(5),
      tries: z.number().int().min(0),
      answer: z.string().max(1500).optional(),
    }),
  ),
});
export type Shelf = z.infer<typeof shelfSchema>;
export const updateShelf = z.object({ revision: z.number().int().min(0), state: shelfSchema });
export const exploreInput = z.object({
  id: z.string().uuid(),
  question: z.string().trim().min(2).max(350),
  noteId: key.optional(),
  audience,
});
export const lessonText = z.object({
  title: z.string().min(3).max(100),
  trail: z.string().min(2).max(60),
  intro: z.string().min(15).max(380),
  simple: z.string().min(20).max(650),
  body: z.string().min(45).max(3200),
  deep: z.string().min(25).max(1600),
  tryIt: z.string().min(10).max(650),
  question: z.string().min(5).max(320),
  answer: z.string().min(8).max(800),
});
export type Lesson = z.infer<typeof lessonText> & {
  id: string;
  art: number;
  keywords: string;
  sources: { label: string; url: string }[];
  generated?: boolean;
  passage?: string;
  origin?: string;
  date?: string;
};
export type ReaderData = {
  state: Shelf;
  revision: number;
  lessons: Lesson[];
  canResearch: boolean;
  aiPaused?: boolean;
  canManageSources: boolean;
  canConnect?: boolean;
  discoveries?: Discovery[];
};
