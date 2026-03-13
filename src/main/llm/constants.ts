import type { LLMProvider } from "./types";

export const DEFAULT_MODELS: Record<LLMProvider, string> = {
  openai: "gpt-4o-mini",
  anthropic: "claude-3-5-sonnet-20241022",
};

export const MAX_CONTEXT_LENGTH = 4000;
export const DEFAULT_TEMPERATURE = 0.7;
export const MAX_JOB_HISTORY = 50;
