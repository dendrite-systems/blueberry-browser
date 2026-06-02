import React from "react";
import { ExternalLink, FileText, FolderOpen, Plus } from "lucide-react";
import { useChat } from "../contexts/ChatContext";
import { cn } from "@common/lib/utils";
import { Button } from "@common/components/Button";
import type { AgentEventStatus } from "../../../../shared/agent";
import type { ChatArtifact } from "../../../../shared/artifact";
import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
  ConversationScrollButton,
} from "@common/components/ai-elements/conversation";
import {
  Message,
  MessageContent,
  MessageResponse,
} from "@common/components/ai-elements/message";
import {
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
} from "@common/components/ai-elements/prompt-input";
import {
  Task,
  TaskContent,
  TaskItem,
  TaskTrigger,
} from "@common/components/ai-elements/task";

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: number;
  isStreaming?: boolean;
}

const statusClassName: Record<AgentEventStatus, string> = {
  pending: "text-muted-foreground",
  running: "text-blue-600 dark:text-blue-400",
  completed: "text-green-600 dark:text-green-400",
  blocked: "text-orange-600 dark:text-orange-400",
  error: "text-red-600 dark:text-red-400",
};

const formatPayload = (payload: unknown): string | null => {
  if (!payload) return null;

  if (typeof payload === "string") return payload;

  try {
    return JSON.stringify(payload, null, 2);
  } catch {
    return String(payload);
  }
};

const ChatMessage: React.FC<{ message: Message }> = ({ message }) => (
  <Message from={message.role}>
    <MessageContent
      className={cn(
        message.role === "user" && "rounded-3xl px-6 py-4",
        message.role === "assistant" && "w-full",
      )}
    >
      {message.role === "assistant" ? (
        <MessageResponse>{message.content}</MessageResponse>
      ) : (
        <div className="whitespace-pre-wrap">{message.content}</div>
      )}
    </MessageContent>
  </Message>
);

const artifactTypeLabel: Record<ChatArtifact["type"], string> = {
  markdown: "Markdown",
  html: "HTML",
  json: "JSON",
  text: "Text",
  csv: "CSV",
};

const ArtifactCard: React.FC<{ artifact: ChatArtifact }> = ({ artifact }) => {
  const { openArtifact, revealArtifact } = useChat();

  return (
    <div className="rounded-md border border-border/70 bg-background p-3">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 rounded-md bg-muted p-2 text-muted-foreground">
          <FileText className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <div className="truncate font-medium">{artifact.title}</div>
            <span className="shrink-0 rounded-sm bg-muted px-1.5 py-0.5 text-2xs text-muted-foreground">
              {artifactTypeLabel[artifact.type]}
            </span>
          </div>
          {artifact.summary && (
            <div className="mt-1 text-sm text-muted-foreground">
              {artifact.summary}
            </div>
          )}
          <div className="mt-1 truncate text-xs text-muted-foreground">
            {artifact.fileName}
          </div>
        </div>
      </div>
      <div className="mt-3 flex gap-2">
        <Button
          onClick={() => void openArtifact(artifact.id)}
          size="xs"
          variant="secondary"
        >
          <ExternalLink className="size-3.5" />
          Open
        </Button>
        <Button
          onClick={() => void revealArtifact(artifact.id)}
          size="xs"
          variant="ghost"
        >
          <FolderOpen className="size-3.5" />
          Reveal
        </Button>
      </div>
    </div>
  );
};

const ArtifactList: React.FC = () => {
  const { artifacts } = useChat();

  if (artifacts.length === 0) return null;

  return (
    <div className="space-y-3">
      {artifacts.map((artifact) => (
        <ArtifactCard artifact={artifact} key={artifact.id} />
      ))}
    </div>
  );
};

const AgentActivity: React.FC = () => {
  const { agentEvents, blockedActions } = useChat();
  const visibleEvents = agentEvents.slice(-24);

  if (visibleEvents.length === 0 && blockedActions.length === 0) {
    return null;
  }

  return (
    <Task
      className="mt-8 rounded-md border border-border/70 p-3"
      defaultOpen={false}
    >
      <TaskTrigger title="Browser agent activity" />
      <TaskContent className="mt-3 space-y-3">
        {blockedActions.slice(-5).map((action) => (
          <TaskItem
            key={action.id}
            className="rounded-md border border-orange-500/30 bg-orange-500/5 p-2 text-orange-700 dark:text-orange-300"
          >
            <div className="font-medium">Blocked {action.action}</div>
            <div>{action.reason}</div>
            {action.url && (
              <div className="truncate text-xs opacity-80">{action.url}</div>
            )}
          </TaskItem>
        ))}

        {visibleEvents.map((event) => {
          const payload = formatPayload(event.output ?? event.error);

          return (
            <TaskItem key={event.id} className="space-y-1">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate font-medium text-foreground">
                    {event.title}
                  </div>
                  <div className="truncate text-xs">
                    {event.toolName ?? event.type}
                    {event.tabId ? ` · ${event.tabId}` : ""}
                    {event.url ? ` · ${event.url}` : ""}
                  </div>
                </div>
                <span
                  className={cn(
                    "shrink-0 text-xs capitalize",
                    statusClassName[event.status],
                  )}
                >
                  {event.status}
                </span>
              </div>
              {payload && (
                <pre className="max-h-36 overflow-auto rounded-md bg-muted/60 p-2 text-2xs text-foreground">
                  {payload}
                </pre>
              )}
            </TaskItem>
          );
        })}
      </TaskContent>
    </Task>
  );
};

const ChatComposer: React.FC<{
  onSend: (message: string) => void;
  disabled: boolean;
}> = ({ onSend, disabled }) => (
  <PromptInput
    className="rounded-3xl border border-border bg-background shadow-chat dark:bg-secondary"
    onSubmit={(message) => {
      const text = message.text.trim();
      if (!text || disabled) return;
      onSend(text);
    }}
  >
    <PromptInputBody>
      <PromptInputTextarea
        className="min-h-6 resize-none border-0 bg-transparent px-4 py-3 shadow-none focus-visible:ring-0"
        disabled={disabled}
        placeholder="Send a message..."
      />
    </PromptInputBody>
    <PromptInputFooter className="px-3 pb-3 pt-0">
      <div className="flex-1" />
      <PromptInputSubmit
        className="size-9 rounded-full"
        disabled={disabled}
        status={disabled ? "streaming" : "ready"}
      />
    </PromptInputFooter>
  </PromptInput>
);

export const Chat: React.FC<{ isDarkMode: boolean }> = () => {
  const { messages, isLoading, sendMessage, clearChat } = useChat();

  return (
    <div className="flex h-full flex-col bg-background">
      <Conversation className="flex-1">
        <div className="h-8 max-w-3xl px-4 pt-2">
          {messages.length > 0 && (
            <Button onClick={clearChat} title="Start new chat" variant="ghost">
              <Plus className="size-4" />
              New Chat
            </Button>
          )}
        </div>

        <ConversationContent className="mx-auto w-full max-w-3xl gap-8 px-4 pb-8 pt-4">
          {messages.length === 0 ? (
            <ConversationEmptyState
              description="Press ⌘E to toggle the sidebar"
              icon={<span className="text-2xl">🫐</span>}
              title=""
            />
          ) : (
            <>
              {messages.map((message) => (
                <ChatMessage key={message.id} message={message} />
              ))}
              <ArtifactList />
              <AgentActivity />
            </>
          )}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>

      <div className="p-4">
        <ChatComposer disabled={isLoading} onSend={sendMessage} />
      </div>
    </div>
  );
};
