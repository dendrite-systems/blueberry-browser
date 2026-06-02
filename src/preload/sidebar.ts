import { contextBridge } from "electron";
import { electronAPI } from "@electron-toolkit/preload";
import type { AgentActionBlocked, AgentEvent } from "../shared/agent";
import type { ChatArtifact } from "../shared/artifact";

interface ChatRequest {
  message: string;
  context: {
    url: string | null;
    content: string | null;
    text: string | null;
  };
  messageId: string;
}

interface ChatResponse {
  messageId: string;
  content: string;
  isComplete: boolean;
}

// Sidebar specific APIs
const sidebarAPI = {
  // Chat functionality
  sendChatMessage: (request: Partial<ChatRequest>) =>
    electronAPI.ipcRenderer.invoke("sidebar-chat-message", request),

  clearChat: () => electronAPI.ipcRenderer.invoke("sidebar-clear-chat"),

  getMessages: () => electronAPI.ipcRenderer.invoke("sidebar-get-messages"),

  getArtifacts: () => electronAPI.ipcRenderer.invoke("sidebar-get-artifacts"),

  openArtifact: (artifactId: string) =>
    electronAPI.ipcRenderer.invoke("sidebar-open-artifact", artifactId),

  revealArtifact: (artifactId: string) =>
    electronAPI.ipcRenderer.invoke("sidebar-reveal-artifact", artifactId),

  onChatResponse: (callback: (data: ChatResponse) => void) => {
    electronAPI.ipcRenderer.on("chat-response", (_, data) => callback(data));
  },

  onMessagesUpdated: (callback: (messages: unknown[]) => void) => {
    electronAPI.ipcRenderer.on("chat-messages-updated", (_, messages) =>
      callback(messages),
    );
  },

  onAgentEvent: (callback: (event: AgentEvent) => void) => {
    electronAPI.ipcRenderer.on("agent-event", (_, event) => callback(event));
  },

  onAgentActionBlocked: (callback: (event: AgentActionBlocked) => void) => {
    electronAPI.ipcRenderer.on("agent-action-blocked", (_, event) =>
      callback(event),
    );
  },

  onAgentEventsCleared: (callback: () => void) => {
    electronAPI.ipcRenderer.on("agent-events-cleared", () => callback());
  },

  onArtifactCreated: (callback: (artifact: ChatArtifact) => void) => {
    electronAPI.ipcRenderer.on("artifact-created", (_, artifact) =>
      callback(artifact),
    );
  },

  onArtifactsCleared: (callback: () => void) => {
    electronAPI.ipcRenderer.on("artifacts-cleared", () => callback());
  },

  removeChatResponseListener: () => {
    electronAPI.ipcRenderer.removeAllListeners("chat-response");
  },

  removeMessagesUpdatedListener: () => {
    electronAPI.ipcRenderer.removeAllListeners("chat-messages-updated");
  },

  removeAgentEventListeners: () => {
    electronAPI.ipcRenderer.removeAllListeners("agent-event");
    electronAPI.ipcRenderer.removeAllListeners("agent-action-blocked");
    electronAPI.ipcRenderer.removeAllListeners("agent-events-cleared");
  },

  removeArtifactListeners: () => {
    electronAPI.ipcRenderer.removeAllListeners("artifact-created");
    electronAPI.ipcRenderer.removeAllListeners("artifacts-cleared");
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
