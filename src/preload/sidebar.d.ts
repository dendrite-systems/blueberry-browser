import { ElectronAPI } from "@electron-toolkit/preload";
import type { AgentActionBlocked, AgentEvent } from "../shared/agent";
import type { ChatArtifact } from "../shared/artifact";

interface ChatRequest {
  message: string;
  context?: {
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

interface TabInfo {
  id: string;
  title: string;
  url: string;
  isActive: boolean;
}

interface SidebarAPI {
  // Chat functionality
  sendChatMessage: (request: Partial<ChatRequest>) => Promise<void>;
  clearChat: () => Promise<boolean>;
  getMessages: () => Promise<unknown[]>;
  getArtifacts: () => Promise<ChatArtifact[]>;
  openArtifact: (artifactId: string) => Promise<boolean>;
  revealArtifact: (artifactId: string) => Promise<boolean>;
  onChatResponse: (callback: (data: ChatResponse) => void) => void;
  onMessagesUpdated: (callback: (messages: unknown[]) => void) => void;
  onAgentEvent: (callback: (event: AgentEvent) => void) => void;
  onAgentActionBlocked: (callback: (event: AgentActionBlocked) => void) => void;
  onAgentEventsCleared: (callback: () => void) => void;
  onArtifactCreated: (callback: (artifact: ChatArtifact) => void) => void;
  onArtifactsCleared: (callback: () => void) => void;
  removeChatResponseListener: () => void;
  removeMessagesUpdatedListener: () => void;
  removeAgentEventListeners: () => void;
  removeArtifactListeners: () => void;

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
