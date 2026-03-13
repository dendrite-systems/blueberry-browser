export interface ChatRequest {
  message: string;
  messageId: string;
}

export interface StreamChunk {
  content: string;
  isComplete: boolean;
}

export type AgentStepStatus =
  | "pending"
  | "in-progress"
  | "completed"
  | "failed";

export type AgentStepType =
  | "open_new_tab"
  | "navigate"
  | "search"
  | "screenshot"
  | "run_js"
  | "click_coordinates"
  | "click_selector"
  | "type"
  | "press"
  | "scroll"
  | "wait"
  | "done";

export interface AgentStep {
  id: string;
  parentId?: string;
  type: AgentStepType;
  title: string;
  description: string;
  status: AgentStepStatus;
  url?: string;
  query?: string;
  selector?: string;
  script?: string;
  text?: string;
  key?: string;
  x?: number;
  y?: number;
  waitMs?: number;
  result?: string;
  error?: string;
  subSteps?: AgentStep[];
}

export type AgentJobStatus =
  | "queued"
  | "planning"
  | "awaiting_approval"
  | "running"
  | "completed"
  | "failed"
  | "declined";

export interface AgentJob {
  id: string;
  messageId: string;
  goal: string;
  status: AgentJobStatus;
  createdAt: number;
  steps: AgentStep[];
}

export interface QueuedAgentJob extends AgentJob {
  resolve: () => void;
  reject: (error: unknown) => void;
}

export interface PageContext {
  url: string | null;
  pageText: string | null;
  screenshot: string | null;
  viewport: { width: number; height: number } | null;
}

export type LLMProvider = "openai" | "anthropic";
