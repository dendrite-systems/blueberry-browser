/* eslint-disable react-refresh/only-export-components */
/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/explicit-function-return-type */
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";

// Agent steps
export type AgentStepStatus =
  | "pending"
  | "in-progress"
  | "completed"
  | "failed";

export interface AgentStep {
  id: string;
  parentId?: string;
  type: string;
  title: string;
  description: string;
  status: AgentStepStatus;
  result?: string;
  error?: string;
  subSteps?: AgentStep[];
}

export interface AgentJob {
  id: string;
  messageId: string;
  goal: string;
  status:
    | "queued"
    | "planning"
    | "awaiting_approval"
    | "running"
    | "completed"
    | "failed"
    | "declined";
  createdAt: number;
  steps: AgentStep[];
}

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: number;
  isStreaming?: boolean;
}

interface ChatContextType {
  messages: Message[];
  isLoading: boolean;
  jobs: AgentJob[];
  awaitingApprovalJob: AgentJob | null;
  sendMessage: (content: string) => Promise<void>;
  approveJob: (jobId: string) => Promise<void>;
  declineJob: (jobId: string) => Promise<void>;
  clearChat: () => void;
  getPageContent: () => Promise<string | null>;
  getPageText: () => Promise<string | null>;
  getCurrentUrl: () => Promise<string | null>;
}

const ChatContext = createContext<ChatContextType | null>(null);

export const useChat = () => {
  const ctx = useContext(ChatContext);
  if (!ctx) throw new Error("useChat must be used within a ChatProvider");
  return ctx;
};

export const ChatProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  // Agent state
  const [jobs, setJobs] = useState<AgentJob[]>([]);
  const awaitingApprovalJob =
    jobs.find((job) => job.status === "awaiting_approval") ?? null;

  // Load initial messages
  useEffect(() => {
    (async () => {
      try {
        const stored = await window.sidebarAPI.getMessages();
        if (stored?.length) {
          setMessages(
            stored.map((m: any, i: number) => ({
              id: `msg-${i}`,
              role: m.role,
              content:
                typeof m.content === "string"
                  ? m.content
                  : (m.content?.find((p: any) => p.type === "text")?.text ??
                    ""),
              timestamp: Date.now(),
              isStreaming: false,
            })),
          );
        }
      } catch (e) {
        console.error("Failed to load messages:", e);
      }
    })();
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const existingJobs = await window.sidebarAPI.getAgentRuns();
        setJobs(existingJobs ?? []);
      } catch (error) {
        console.error("Failed to load agent jobs:", error);
      }
    })();
  }, []);

  useEffect(() => {
    const handleChatResponse = (data: {
      messageId: string;
      content: string;
      isComplete: boolean;
    }) => {
      if (data.isComplete) setIsLoading(false);
    };

    const handleMessagesUpdated = (updated: any[]) => {
      setMessages(
        updated.map((m, i) => ({
          id: `msg-${i}`,
          role: m.role,
          content:
            typeof m.content === "string"
              ? m.content
              : (m.content?.find((p: any) => p.type === "text")?.text ?? ""),
          timestamp: Date.now(),
          isStreaming: false,
        })),
      );
    };

    const handleJobsUpdated = (updatedJobs: AgentJob[]) => {
      setJobs(updatedJobs ?? []);
      const hasRunning = updatedJobs?.some(
        (j) =>
          j.status === "queued" ||
          j.status === "planning" ||
          j.status === "running",
      );
      if (!hasRunning) setIsLoading(false);
    };

    const handleStepUpdate = (step: AgentStep) => {
      setJobs((prev) =>
        prev.map((job) => ({
          ...job,
          steps: patchStep(job.steps, step),
        })),
      );
    };

    window.sidebarAPI.onChatResponse(handleChatResponse);
    window.sidebarAPI.onMessagesUpdated(handleMessagesUpdated);
    if (window.sidebarAPI.onAgentJobsUpdated) {
      window.sidebarAPI.onAgentJobsUpdated(handleJobsUpdated);
    } else if (window.sidebarAPI.onAgentRunsUpdated) {
      window.sidebarAPI.onAgentRunsUpdated(handleJobsUpdated as any);
    }
    window.sidebarAPI.onAgentStepUpdate(handleStepUpdate);

    return () => {
      window.sidebarAPI.removeChatResponseListener();
      window.sidebarAPI.removeMessagesUpdatedListener();
      if (window.sidebarAPI.removeAgentJobsUpdatedListener) {
        window.sidebarAPI.removeAgentJobsUpdatedListener();
      } else if (window.sidebarAPI.removeAgentRunsUpdatedListener) {
        window.sidebarAPI.removeAgentRunsUpdatedListener();
      }
      window.sidebarAPI.removeAgentStepUpdateListener();
    };
  }, []);

  const sendMessage = useCallback(async (content: string) => {
    setIsLoading(true);
    try {
      const messageId = Date.now().toString();
      await window.sidebarAPI.sendChatMessage({ message: content, messageId });
    } catch (e) {
      console.error("Failed to send message:", e);
      setIsLoading(false);
    }
  }, []);

  const approveJob = useCallback(async (jobId: string) => {
    try {
      await window.sidebarAPI.approveAgentJob(jobId);
      setIsLoading(true);
    } catch (e) {
      console.error("Failed to approve job:", e);
    }
  }, []);

  const declineJob = useCallback(async (jobId: string) => {
    try {
      await window.sidebarAPI.declineAgentJob(jobId);
      setIsLoading(false);
    } catch (e) {
      console.error("Failed to decline job:", e);
    }
  }, []);

  const clearChat = useCallback(async () => {
    try {
      await window.sidebarAPI.clearChat();
      setMessages([]);
      setJobs([]);
    } catch (e) {
      console.error("Failed to clear chat:", e);
    }
  }, []);

  const getPageContent = useCallback(async () => {
    try {
      return await window.sidebarAPI.getPageContent();
    } catch {
      return null;
    }
  }, []);

  const getPageText = useCallback(async () => {
    try {
      return await window.sidebarAPI.getPageText();
    } catch {
      return null;
    }
  }, []);

  const getCurrentUrl = useCallback(async () => {
    try {
      return await window.sidebarAPI.getCurrentUrl();
    } catch {
      return null;
    }
  }, []);

  return (
    <ChatContext.Provider
      value={{
        messages,
        isLoading,
        jobs,
        awaitingApprovalJob,
        sendMessage,
        approveJob,
        declineJob,
        clearChat,
        getPageContent,
        getPageText,
        getCurrentUrl,
      }}
    >
      {children}
    </ChatContext.Provider>
  );
};

function patchStep(steps: AgentStep[], update: AgentStep): AgentStep[] {
  return steps.map((s) => {
    if (s.id === update.id) return { ...s, ...update };
    if (s.subSteps?.length)
      return { ...s, subSteps: patchStep(s.subSteps, update) };
    return s;
  });
}
