import { contextBridge } from "electron";
import { electronAPI } from "@electron-toolkit/preload";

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

// Sidebar specific APIs
const sidebarAPI = {
  // Chat functionality
  beginChatMessage: (request: Partial<ChatRequest>): Promise<WorkspaceStartResponse> =>
    electronAPI.ipcRenderer.invoke("sidebar-chat-message", request),
  applySandboxResult: (result: SandboxExecutionResult): Promise<boolean> =>
    electronAPI.ipcRenderer.invoke("sidebar-apply-sandbox-result", result),
  completeChatMessage: (messageId: string): Promise<boolean> =>
    electronAPI.ipcRenderer.invoke("sidebar-complete-chat-message", messageId),

  clearChat: () => electronAPI.ipcRenderer.invoke("sidebar-clear-chat"),

  getMessages: () => electronAPI.ipcRenderer.invoke("sidebar-get-messages"),
  selectFiles: () => electronAPI.ipcRenderer.invoke("sidebar-select-files"),

  onChatResponse: (callback: (data: ChatResponse) => void) => {
    electronAPI.ipcRenderer.on("chat-response", (_, data) => callback(data));
  },

  onChatStateUpdated: (callback: (state: ChatState) => void) => {
    electronAPI.ipcRenderer.on("chat-state-updated", (_, state) =>
      callback(state)
    );
  },

  removeChatResponseListener: () => {
    electronAPI.ipcRenderer.removeAllListeners("chat-response");
  },

  removeChatStateUpdatedListener: () => {
    electronAPI.ipcRenderer.removeAllListeners("chat-state-updated");
  },

  // Page content access
  getPageContent: () => electronAPI.ipcRenderer.invoke("get-page-content"),
  getPageText: () => electronAPI.ipcRenderer.invoke("get-page-text"),
  getCurrentUrl: () => electronAPI.ipcRenderer.invoke("get-current-url"),

  // Tab information
  getActiveTabInfo: () => electronAPI.ipcRenderer.invoke("get-active-tab-info"),
};

// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld("electron", electronAPI);
    contextBridge.exposeInMainWorld("sidebarAPI", sidebarAPI);
  } catch (error) {
    console.error(error);
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = electronAPI;
  // @ts-ignore (define in dts)
  window.sidebarAPI = sidebarAPI;
}
