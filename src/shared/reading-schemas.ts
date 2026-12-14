import { z } from "zod";
import { type Discovery, isSourceLink, type ReaderUsage, type ReadingSource } from "./reader-sources.js";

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
  morning: z.enum(["off", "interests", "daily"]).optional(),
  familiarity: z
    .array(z.object({ topic: z.string().trim().min(1).max(100), level: z.enum(["new", "familiar", "experienced"]) }))
    .max(100)
    .optional(),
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
export const runMorningInput = z
  .object({
    id: z.string().uuid(),
    mode: z.enum(["interests", "daily"]),
  })
  .strict();
export type RunMorningInput = z.infer<typeof runMorningInput>;
export const clearLessonsInput = z
  .object({
    revision: z.number().int().nonnegative(),
    ids: z
      .array(key)
      .min(1)
      .max(500)
      .refine((ids) => new Set(ids).size === ids.length),
  })
  .strict();
export const exploreInput = z
  .object({
    id: z.string().uuid(),
    question: z.string().trim().min(2).max(350),
    interest: z.string().trim().min(1).max(80).optional(),
    noteId: key.optional(),
    excerpt: z
      .object({
        title: z.string().trim().min(1).max(200),
        text: z.string().trim().min(80).max(4000),
        url: z.string().refine(isSourceLink).optional(),
      })
      .strict()
      .optional(),
    audience,
  })
  .strict()
  .refine((request) => !(request.noteId && request.excerpt));
export const diveInput = z.object({ id: z.string().uuid(), lessonId: key }).strict();
export type DiveInput = z.infer<typeof diveInput>;
export type ResearchTask = ExploreInput | RunMorningInput | DiveInput;
export type ResearchStatus = { job?: string; stage?: string; error?: string; lesson?: Lesson };
export type ExploreInput = z.infer<typeof exploreInput>;
export const lessonText = z.object({
  title: z.string().min(3).max(100),
  trail: z.string().min(2).max(60),
  intro: z.string().min(15).max(380),
  simple: z.string().max(1400).optional().default(""),
  body: z.string().min(45).max(17200),
  deep: z.string().max(1600).optional().default(""),
  diagram: z.array(z.string().min(1).max(95)).min(2).max(5).optional().catch(undefined),
  followUp: z.string().min(8).max(310).optional().catch(undefined),
  tryIt: z.string().min(10).max(650),
  question: z.string().min(5).max(320),
  answer: z.string().min(8).max(800),
});
export type Lesson = z.infer<typeof lessonText> & {
  id: string;
  art: number;
  interest?: string;
  audience?: Shelf["audience"];
  illustrated?: boolean;
  dive?: {
    audience?: Shelf["audience"];
    title: string;
    body: string;
    sources: { label: string; url: string }[];
    diagram?: string[];
  };
  keywords: string;
  sources: { label: string; url: string }[];
  generated?: boolean;
  passage?: string;
  origin?: string;
  date?: string;
};
export type DailyEdition = { following: ReadingSource[]; discoveries: Discovery[]; morningLesson: Lesson | null };
export type ReaderData = {
  state: Shelf;
  revision: number;
  lessons: Lesson[];
  canResearch: boolean;
  activeJob?: string;
  aiPaused?: boolean;
  usage?: ReaderUsage;
  canManageSources: boolean;
  canConnect?: boolean;
  discoveries?: Discovery[];
  following?: ReadingSource[];
};
