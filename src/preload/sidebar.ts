/* eslint-disable @typescript-eslint/no-explicit-any */
import { electronAPI } from "@electron-toolkit/preload";
import { contextBridge } from "electron";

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

  onChatResponse: (callback: (data: ChatResponse) => void) => {
    electronAPI.ipcRenderer.on("chat-response", (_, data) => callback(data));
  },

  onMessagesUpdated: (callback: (messages: any[]) => void) => {
    electronAPI.ipcRenderer.on("chat-messages-updated", (_, messages) =>
      callback(messages),
    );
  },

  removeChatResponseListener: () => {
    electronAPI.ipcRenderer.removeAllListeners("chat-response");
  },

  removeMessagesUpdatedListener: () => {
    electronAPI.ipcRenderer.removeAllListeners("chat-messages-updated");
  },

  // Page content access
  getPageContent: () => electronAPI.ipcRenderer.invoke("get-page-content"),
  getPageText: () => electronAPI.ipcRenderer.invoke("get-page-text"),
  getCurrentUrl: () => electronAPI.ipcRenderer.invoke("get-current-url"),

  // Tab information
  getActiveTabInfo: () => electronAPI.ipcRenderer.invoke("get-active-tab-info"),

  // Agent plan and step updates
  onAgentPlan: (callback: (plan: any[]) => void) => {
    electronAPI.ipcRenderer.on("agent-plan", (_, plan) => callback(plan));
  },

  onAgentStepUpdate: (callback: (update: any) => void) => {
    electronAPI.ipcRenderer.on("agent-step-update", (_, update) =>
      callback(update),
    );
  },

  removeAgentPlanListener: () => {
    electronAPI.ipcRenderer.removeAllListeners("agent-plan");
  },

  removeAgentStepUpdateListener: () => {
    electronAPI.ipcRenderer.removeAllListeners("agent-step-update");
  },

  getAgentRuns: () => electronAPI.ipcRenderer.invoke("sidebar-get-agent-runs"),

  approveAgentJob: (jobId: string) =>
    electronAPI.ipcRenderer.invoke("sidebar-approve-agent-job", jobId),

  declineAgentJob: (jobId: string) =>
    electronAPI.ipcRenderer.invoke("sidebar-decline-agent-job", jobId),

  onAgentJobsUpdated: (callback: (jobs: any[]) => void) => {
    electronAPI.ipcRenderer.on("agent-jobs-updated", (_, jobs) =>
      callback(jobs),
    );
  },
  removeAgentJobsUpdatedListener: () => {
    electronAPI.ipcRenderer.removeAllListeners("agent-jobs-updated");
  },

  onAgentRunsUpdated: (callback: (runs: any[]) => void) => {
    electronAPI.ipcRenderer.on("agent-runs-updated", (_, runs) =>
      callback(runs),
    );
  },
  removeAgentRunsUpdatedListener: () => {
    electronAPI.ipcRenderer.removeAllListeners("agent-runs-updated");
  },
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
