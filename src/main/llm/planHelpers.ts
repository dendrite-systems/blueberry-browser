/* eslint-disable @typescript-eslint/no-explicit-any */
import { AGENT_STEP_TYPES, coerceOptionalNumber } from "./schemas";
import type { AgentStep, AgentStepStatus, AgentStepType } from "./types";

export const normalizeStepType = (raw: unknown): AgentStepType => {
  const value = String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");

  const aliases: Record<string, AgentStepType> = {
    open_tab: "open_new_tab",
    new_tab: "open_new_tab",
    opennewtab: "open_new_tab",
    goto: "navigate",
    go_to: "navigate",
    visit: "navigate",
    find: "search",
    search_web: "search",
    take_screenshot: "screenshot",
    runjs: "run_js",
    run_js: "run_js",
    execute_js: "run_js",
    execute_script: "run_js",
    javascript: "run_js",
    click: "click_coordinates",
    click_at: "click_coordinates",
    click_element: "click_selector",
    input: "type",
    enter_text: "type",
    keypress: "press",
    finish: "done",
    complete: "done",
    end: "done",
  };

  const normalized = aliases[value] ?? value;
  if ((AGENT_STEP_TYPES as readonly string[]).includes(normalized)) {
    return normalized as AgentStepType;
  }

  return "wait";
};

export const createAgentStepFromRaw = (
  raw: any,
  index: number,
  nextStepId: (prefix?: string) => string,
): AgentStep => {
  const type = normalizeStepType(raw?.type);
  return {
    id: nextStepId(),
    parentId: undefined,
    type,
    title: raw?.title || `Step ${index + 1}`,
    description: raw?.description || type.replaceAll("_", " "),
    status: "pending" as AgentStepStatus,
    url: raw?.url,
    query: raw?.query,
    selector: raw?.selector,
    script: raw?.script,
    text: raw?.text,
    key: raw?.key,
    x: coerceOptionalNumber(raw?.x),
    y: coerceOptionalNumber(raw?.y),
    waitMs: coerceOptionalNumber(raw?.waitMs),
    result: undefined,
    error: undefined,
    subSteps: [],
  };
};

export const repairPlanFromError = (
  error: unknown,
  nextStepId: (prefix?: string) => string,
): AgentStep[] => {
  const rawText = (error as { text?: unknown })?.text;
  if (typeof rawText !== "string") return [];

  try {
    const parsed = JSON.parse(rawText);
    const maybeSteps =
      (Array.isArray(parsed?.steps) && parsed.steps) ||
      (Array.isArray(parsed?.plan) && parsed.plan) ||
      (Array.isArray(parsed?.actions) && parsed.actions) ||
      (Array.isArray(parsed?.properties?.steps) && parsed.properties.steps) ||
      [];

    return maybeSteps.map((step: any, index: number) =>
      createAgentStepFromRaw(step, index, nextStepId),
    );
  } catch {
    return [];
  }
};
