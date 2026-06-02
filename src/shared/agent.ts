export type AgentEventStatus =
  | "pending"
  | "running"
  | "completed"
  | "blocked"
  | "error";

export type AgentEventType =
  | "agent"
  | "tool"
  | "research"
  | "browser"
  | "step";

export interface AgentEvent {
  id: string;
  parentId?: string;
  type: AgentEventType;
  status: AgentEventStatus;
  title: string;
  tabId?: string;
  url?: string;
  toolName?: string;
  input?: unknown;
  output?: unknown;
  error?: string;
  timestamp: number;
}

export interface AgentActionBlocked {
  id: string;
  action: string;
  reason: string;
  tabId?: string;
  url?: string;
}

export interface BrowserToolResult {
  ok: boolean;
  tabId: string | null;
  url: string | null;
  title?: string;
  summary?: string;
  screenshot?: string;
  error?: string;
}

export interface ResearchAgentResult {
  title: string;
  url: string;
  summary: string;
  evidence: string[];
}

export interface ResearchAgentsResult {
  query: string;
  results: ResearchAgentResult[];
  notes: string;
}
