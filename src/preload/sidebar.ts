import { contextBridge } from "electron";
import { electronAPI } from "@electron-toolkit/preload";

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

  // Schema preview actions (for iterative app creation)
  approveSchemaPreview: () => electronAPI.ipcRenderer.invoke("approve-schema-preview"),
  refineSchemaPreview: (feedback: string) =>
    electronAPI.ipcRenderer.invoke("refine-schema-preview", feedback),
  getPendingPreview: () => electronAPI.ipcRenderer.invoke("get-pending-preview"),

  // Recipe preview actions (for iterative recipe creation)
  approveRecipePreview: () => electronAPI.ipcRenderer.invoke("approve-recipe-preview"),
  refineRecipePreview: (feedback: string) =>
    electronAPI.ipcRenderer.invoke("refine-recipe-preview", feedback),
  getPendingRecipePreview: () => electronAPI.ipcRenderer.invoke("get-pending-recipe-preview"),
  executeRecipe: (recipe: any, cachedData?: Record<string, unknown>) =>
    electronAPI.ipcRenderer.invoke("execute-recipe", recipe, cachedData),

  onRecipeResult: (callback: (data: any) => void) => {
    electronAPI.ipcRenderer.on("recipe-result", (_, data) => callback(data));
  },

  removeRecipeResultListener: () => {
    electronAPI.ipcRenderer.removeAllListeners("recipe-result");
  },

  onChatResponse: (callback: (data: ChatResponse) => void) => {
    electronAPI.ipcRenderer.on("chat-response", (_, data) => callback(data));
  },

  onMessagesUpdated: (callback: (messages: any[]) => void) => {
    electronAPI.ipcRenderer.on("chat-messages-updated", (_, messages) =>
      callback(messages)
    );
  },

  removeChatResponseListener: () => {
    electronAPI.ipcRenderer.removeAllListeners("chat-response");
  },

  removeMessagesUpdatedListener: () => {
    electronAPI.ipcRenderer.removeAllListeners("chat-messages-updated");
  },

  // Navigation events - for auto-activating apps
  onTabNavigated: (callback: (data: { url: string; tabId: string }) => void) => {
    electronAPI.ipcRenderer.on("tab-navigated", (_, data) => callback(data));
  },

  removeTabNavigatedListener: () => {
    electronAPI.ipcRenderer.removeAllListeners("tab-navigated");
  },

  // Activity events - for UI glow effects on webview
  setWebviewActivity: (activity: 'idle' | 'designing' | 'navigating') =>
    electronAPI.ipcRenderer.invoke("set-webview-activity", activity),

  // Page content access
  getPageContent: () => electronAPI.ipcRenderer.invoke("get-page-content"),
  getPageText: () => electronAPI.ipcRenderer.invoke("get-page-text"),
  getCurrentUrl: () => electronAPI.ipcRenderer.invoke("get-current-url"),

  // Tab information
  getActiveTabInfo: () => electronAPI.ipcRenderer.invoke("get-active-tab-info"),

  // DOM bridge for mini-apps to interact with tab content
  domBridge: {
    query: (selector: string) =>
      electronAPI.ipcRenderer.invoke("dom-query", selector),
    queryAll: (selector: string) =>
      electronAPI.ipcRenderer.invoke("dom-query-all", selector),
    click: (selector: string) =>
      electronAPI.ipcRenderer.invoke("dom-click", selector),
    fill: (selector: string, value: string) =>
      electronAPI.ipcRenderer.invoke("dom-fill", selector, value),
    getAttribute: (selector: string, attribute: string) =>
      electronAPI.ipcRenderer.invoke("dom-get-attribute", selector, attribute),
    execute: (code: string) =>
      electronAPI.ipcRenderer.invoke("dom-execute", code),
  },

  // Navigation - control browser from sidebar
  navigate: (url: string) =>
    electronAPI.ipcRenderer.invoke("sidebar-navigate", url),

  // Vision extraction - use LLM to extract structured data from page screenshot
  vision: {
    extract: (schema: Record<string, { type: string; description?: string }>) =>
      electronAPI.ipcRenderer.invoke("vision-extract", schema),
    screenshot: () =>
      electronAPI.ipcRenderer.invoke("vision-screenshot"),
  },

  // Debug utilities
  openDevTools: () => electronAPI.ipcRenderer.invoke("open-sidebar-devtools"),
  debugLog: (...args: unknown[]) =>
    electronAPI.ipcRenderer.send("debug-log", ...args),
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
