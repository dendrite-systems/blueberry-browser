/* eslint-disable react-refresh/only-export-components */
import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
} from "react";
import type {
  AgentActionBlocked,
  AgentEvent,
} from "../../../../shared/agent";
import type { ChatArtifact } from "../../../../shared/artifact";

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: number;
  isStreaming?: boolean;
}

interface TextContentPart {
  type: "text";
  text: string;
}

interface ChatContextType {
  messages: Message[];
  agentEvents: AgentEvent[];
  blockedActions: AgentActionBlocked[];
  artifacts: ChatArtifact[];
  isLoading: boolean;

  // Chat actions
  sendMessage: (content: string) => Promise<void>;
  clearChat: () => void;
  openArtifact: (artifactId: string) => Promise<void>;
  revealArtifact: (artifactId: string) => Promise<void>;

  // Page content access
  getPageContent: () => Promise<string | null>;
  getPageText: () => Promise<string | null>;
  getCurrentUrl: () => Promise<string | null>;
}

const ChatContext = createContext<ChatContextType | null>(null);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isTextContentPart = (value: unknown): value is TextContentPart =>
  isRecord(value) && value.type === "text" && typeof value.text === "string";

const getMessageContent = (content: unknown): string => {
  if (typeof content === "string") {
    return content;
  }

  if (Array.isArray(content)) {
    return content.find(isTextContentPart)?.text || "";
  }

  return "";
};

const toMessage = (message: unknown, index: number): Message => {
  const role =
    isRecord(message) && message.role === "user" ? "user" : "assistant";

  return {
    id: `msg-${index}`,
    role,
    content: isRecord(message) ? getMessageContent(message.content) : "",
    timestamp: Date.now(),
    isStreaming: false,
  };
};

export const useChat = (): ChatContextType => {
  const context = useContext(ChatContext);
  if (!context) {
    throw new Error("useChat must be used within a ChatProvider");
  }
  return context;
};

export const ChatProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [messages, setMessages] = useState<Message[]>([]);
  const [agentEvents, setAgentEvents] = useState<AgentEvent[]>([]);
  const [blockedActions, setBlockedActions] = useState<AgentActionBlocked[]>(
    [],
  );
  const [artifacts, setArtifacts] = useState<ChatArtifact[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  // Load initial messages from main process
  useEffect(() => {
    const loadMessages = async (): Promise<void> => {
      try {
        const storedMessages = await window.sidebarAPI.getMessages();
        if (storedMessages && storedMessages.length > 0) {
          // Convert ModelMessage format to our frontend Message format
          const convertedMessages = storedMessages.map(toMessage);
          setMessages(convertedMessages);
        }
      } catch (error) {
        console.error("Failed to load messages:", error);
      }
    };
    loadMessages();
  }, []);

  useEffect(() => {
    const loadArtifacts = async (): Promise<void> => {
      try {
        const storedArtifacts = await window.sidebarAPI.getArtifacts();
        setArtifacts(storedArtifacts);
      } catch (error) {
        console.error("Failed to load artifacts:", error);
      }
    };

    loadArtifacts();
  }, []);

  const sendMessage = useCallback(async (content: string) => {
    setIsLoading(true);

    try {
      const messageId = Date.now().toString();

      // Send message to main process (which will handle context)
      await window.sidebarAPI.sendChatMessage({
        message: content,
        messageId: messageId,
      });

      // Messages will be updated via the chat-messages-updated event
    } catch (error) {
      console.error("Failed to send message:", error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const clearChat = useCallback(async () => {
    try {
      await window.sidebarAPI.clearChat();
      setMessages([]);
      setAgentEvents([]);
      setBlockedActions([]);
      setArtifacts([]);
    } catch (error) {
      console.error("Failed to clear chat:", error);
    }
  }, []);

  const getPageContent = useCallback(async () => {
    try {
      return await window.sidebarAPI.getPageContent();
    } catch (error) {
      console.error("Failed to get page content:", error);
      return null;
    }
  }, []);

  const getPageText = useCallback(async () => {
    try {
      return await window.sidebarAPI.getPageText();
    } catch (error) {
      console.error("Failed to get page text:", error);
      return null;
    }
  }, []);

  const getCurrentUrl = useCallback(async () => {
    try {
      return await window.sidebarAPI.getCurrentUrl();
    } catch (error) {
      console.error("Failed to get current URL:", error);
      return null;
    }
  }, []);

  const openArtifact = useCallback(async (artifactId: string) => {
    try {
      await window.sidebarAPI.openArtifact(artifactId);
    } catch (error) {
      console.error("Failed to open artifact:", error);
    }
  }, []);

  const revealArtifact = useCallback(async (artifactId: string) => {
    try {
      await window.sidebarAPI.revealArtifact(artifactId);
    } catch (error) {
      console.error("Failed to reveal artifact:", error);
    }
  }, []);

  // Set up message listeners
  useEffect(() => {
    // Listen for streaming response updates
    const handleChatResponse = (data: {
      messageId: string;
      content: string;
      isComplete: boolean;
    }): void => {
      if (data.isComplete) {
        setIsLoading(false);
      }
    };

    // Listen for message updates from main process
    const handleMessagesUpdated = (updatedMessages: unknown[]): void => {
      // Convert ModelMessage format to our frontend Message format
      const convertedMessages = updatedMessages.map(toMessage);
      setMessages(convertedMessages);
    };

    window.sidebarAPI.onChatResponse(handleChatResponse);
    window.sidebarAPI.onMessagesUpdated(handleMessagesUpdated);
    window.sidebarAPI.onAgentEvent((event) => {
      setAgentEvents((current) => {
        const existingIndex = current.findIndex((item) => item.id === event.id);
        if (existingIndex === -1) {
          return [...current, event];
        }

        const next = [...current];
        next[existingIndex] = event;
        return next;
      });
    });
    window.sidebarAPI.onAgentActionBlocked((event) => {
      setBlockedActions((current) => [...current, event]);
    });
    window.sidebarAPI.onAgentEventsCleared(() => {
      setAgentEvents([]);
      setBlockedActions([]);
    });
    window.sidebarAPI.onArtifactCreated((artifact) => {
      setArtifacts((current) => [...current, artifact]);
    });
    window.sidebarAPI.onArtifactsCleared(() => {
      setArtifacts([]);
    });

    return () => {
      window.sidebarAPI.removeChatResponseListener();
      window.sidebarAPI.removeMessagesUpdatedListener();
      window.sidebarAPI.removeAgentEventListeners();
      window.sidebarAPI.removeArtifactListeners();
    };
  }, []);

  const value: ChatContextType = {
    messages,
    agentEvents,
    blockedActions,
    artifacts,
    isLoading,
    sendMessage,
    clearChat,
    openArtifact,
    revealArtifact,
    getPageContent,
    getPageText,
    getCurrentUrl,
  };

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
};
