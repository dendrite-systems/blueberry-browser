/* eslint-disable @typescript-eslint/no-explicit-any */
import { ElectronAPI } from "@electron-toolkit/preload";
import {
  AgentJob,
  AgentStep,
} from "src/renderer/sidebar/src/contexts/ChatContext";

interface ChatRequest {
  message: string;
  context?: { url: string | null; content: string | null; text: string | null };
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
  sendChatMessage: (request: ChatRequest) => Promise<void>;
  onChatResponse: (callback: (data: ChatResponse) => void) => void;
  removeChatResponseListener: () => void;

  getMessages: () => Promise<any[]>;
  clearChat: () => Promise<void>;

  getPageContent: () => Promise<string | null>;
  getPageText: () => Promise<string | null>;
  getCurrentUrl: () => Promise<string | null>;

  onMessagesUpdated: (callback: (messages: any[]) => void) => void;
  removeMessagesUpdatedListener: () => void;

  getActiveTabInfo: () => Promise<TabInfo | null>;

  // Agent jobs (replaces runs)
  onAgentJobsUpdated: (callback: (jobs: AgentJob[]) => void) => void;
  removeAgentJobsUpdatedListener: () => void;

  onAgentStepUpdate: (callback: (step: AgentStep) => void) => void;
  removeAgentStepUpdateListener: () => void;

  // Legacy
  onAgentPlan: (listener: (steps: AgentStep[]) => void) => void;
  removeAgentPlanListener: () => void;
  getAgentRuns: () => Promise<any[]>;
  approveAgentJob: (jobId: string) => Promise<boolean>;
  declineAgentJob: (jobId: string) => Promise<boolean>;
  onAgentRunsUpdated: (callback: (runs: any[]) => void) => void;
  removeAgentRunsUpdatedListener: () => void;
}

declare global {
  interface Window {
    electron: ElectronAPI;
    sidebarAPI: SidebarAPI;
  }
}
