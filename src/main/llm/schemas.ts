import { z } from "zod";

export const AGENT_STEP_TYPES = [
  "open_new_tab",
  "navigate",
  "search",
  "screenshot",
  "run_js",
  "click_coordinates",
  "click_selector",
  "type",
  "press",
  "scroll",
  "wait",
  "done",
] as const;

export const coerceOptionalNumber = (value: unknown): number | undefined => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const num = Number(value.replace(/[^\d.-]/g, ""));
    if (Number.isFinite(num)) return num;
  }
  return undefined;
};

export const NEEDS_ACTION_SCHEMA = z.object({ needsAction: z.boolean() });

export const STEP_SCHEMA = z.object({
  type: z.enum(AGENT_STEP_TYPES),
  title: z.string().optional().default("Step"),
  description: z.string().optional().default("Execute action"),
  url: z.string().optional(),
  query: z.string().optional(),
  selector: z.string().optional(),
  script: z.string().optional(),
  text: z.string().optional(),
  key: z.string().optional(),
  x: z.preprocess((v) => coerceOptionalNumber(v), z.number().optional()),
  y: z.preprocess((v) => coerceOptionalNumber(v), z.number().optional()),
  waitMs: z.preprocess((v) => coerceOptionalNumber(v), z.number().optional()),
});

export const RAW_STEP_SCHEMA = z
  .object({
    type: z.string().optional(),
    title: z.string().optional(),
    description: z.string().optional(),
    url: z.string().optional(),
    query: z.string().optional(),
    selector: z.string().optional(),
    script: z.string().optional(),
    text: z.string().optional(),
    key: z.string().optional(),
    x: z.union([z.string(), z.number()]).optional(),
    y: z.union([z.string(), z.number()]).optional(),
    waitMs: z.union([z.string(), z.number()]).optional(),
  })
  .passthrough();

export const LOOSE_PLAN_SCHEMA = z
  .object({
    steps: z.array(RAW_STEP_SCHEMA).optional(),
    plan: z.array(RAW_STEP_SCHEMA).optional(),
    actions: z.array(RAW_STEP_SCHEMA).optional(),
    reasoning: z.string().optional(),
    type: z.string().optional(),
    properties: z
      .object({
        steps: z.array(RAW_STEP_SCHEMA).optional(),
      })
      .optional(),
  })
  .passthrough();

export const INITIAL_PLAN_SCHEMA = z.object({
  steps: z.array(STEP_SCHEMA).min(1).max(20),
  reasoning: z.string().optional().default(""),
});

export const VISUAL_RESOLUTION_SCHEMA = z.object({
  type: z.enum([
    "click_coordinates",
    "click_selector",
    "run_js",
    "type",
    "press",
    "scroll",
    "wait",
    "done",
    "screenshot",
  ]),
  x: z.number().optional(),
  y: z.number().optional(),
  selector: z.string().optional(),
  text: z.string().optional(),
  key: z.string().optional(),
  targetMatched: z.boolean().optional().default(true),
  confidence: z.enum(["high", "medium", "low"]).optional().default("medium"),
  reasoning: z.string().optional().default(""),
});
