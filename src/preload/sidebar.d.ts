import { ElectronAPI } from "@electron-toolkit/preload";

interface ChatRequest {
  message: string;
  messageId: string;
}

interface ChatResponse {
  messageId: string;
  content: string;
  isComplete: boolean;
}

interface WorkspaceEvent {
  id: string;
  type: "status" | "tool_start" | "tool_result" | "artifact" | "final" | "error";
  label: string;
  detail?: string;
  timestamp: number;
}

interface WorkspaceArtifact {
  id: string;
  kind: "text" | "json" | "csv";
  title: string;
  content: string;
}

interface WorkspaceAttachment {
  id: string;
  name: string;
  path: string;
  mimeType: string;
  content: string;
  size: number;
}

interface ChatState {
  messages: any[];
  events: WorkspaceEvent[];
  artifacts: WorkspaceArtifact[];
  attachments: WorkspaceAttachment[];
}

interface SandboxInput {
  code: string | null;
  userRequest: string;
  pageUrl: string | null;
  pageText: string | null;
  pageHtml: string | null;
  extractedData: Record<string, unknown>;
  pastedText: string | null;
  attachments: Array<{
    name: string;
    mimeType: string;
    content: string;
    size: number;
  }>;
}

interface WorkspaceStartResponse {
  shouldRunSandbox: boolean;
  sandboxInput: SandboxInput | null;
}

interface SandboxExecutionResult {
  logs: string[];
  result: unknown;
  error: string | null;
}

interface TabInfo {
  id: string;
  title: string;
  url: string;
  isActive: boolean;
}

interface SidebarAPI {
  // Chat functionality
  beginChatMessage: (request: ChatRequest) => Promise<WorkspaceStartResponse>;
  applySandboxResult: (result: SandboxExecutionResult) => Promise<boolean>;
  completeChatMessage: (messageId: string) => Promise<boolean>;
  onChatResponse: (callback: (data: ChatResponse) => void) => void;
  onChatStateUpdated: (callback: (state: ChatState) => void) => void;
  removeChatResponseListener: () => void;
  removeChatStateUpdatedListener: () => void;
  clearChat: () => Promise<void>;
  getMessages: () => Promise<ChatState>;
  selectFiles: () => Promise<WorkspaceAttachment[]>;

  // Page content access
  getPageContent: () => Promise<string | null>;
  getPageText: () => Promise<string | null>;
  getCurrentUrl: () => Promise<string | null>;

  // Tab information
  getActiveTabInfo: () => Promise<TabInfo | null>;
}

declare global {
  interface Window {
    electron: ElectronAPI;
    sidebarAPI: SidebarAPI;
  }
}
