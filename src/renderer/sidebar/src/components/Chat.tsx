/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { Button } from "@common/components/Button";
import { cn } from "@common/lib/utils";
import { ArrowUp, Plus } from "lucide-react";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import { useChat } from "../contexts/ChatContext";
import { AgentJobsPanel } from "./AgentJobDisplay";
interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: number;
  isStreaming?: boolean;
}

const useAutoScroll = (
  dep: unknown,
): React.RefObject<HTMLDivElement | null> => {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    setTimeout(
      () => ref.current?.scrollIntoView({ behavior: "smooth", block: "end" }),
      80,
    );
  }, [dep]);
  return ref;
};

const UserMessage: React.FC<{ content: string }> = ({ content }) => (
  <div className="relative max-w-[85%] ml-auto animate-fade-in">
    <div className="bg-muted dark:bg-muted/50 rounded-3xl px-6 py-4">
      <div className="text-foreground whitespace-pre-wrap">{content}</div>
    </div>
  </div>
);

const Markdown: React.FC<{ content: string }> = ({ content }) => (
  <div className="prose prose-sm dark:prose-invert max-w-none prose-headings:text-foreground prose-p:text-foreground prose-strong:text-foreground prose-code:bg-muted prose-code:rounded prose-code:text-sm">
    <ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]}>
      {content}
    </ReactMarkdown>
  </div>
);

const AssistantMessage: React.FC<{ content: string }> = ({ content }) => (
  <div className="relative w-full animate-fade-in py-1">
    <Markdown content={content} />
  </div>
);

const LoadingDots: React.FC = () => (
  <div className="flex gap-1 py-2">
    {[0, 1, 2].map((i) => (
      <span
        key={i}
        className="size-1.5 rounded-full bg-muted-foreground/50 animate-bounce"
        style={{ animationDelay: `${i * 0.15}s` }}
      />
    ))}
  </div>
);

const ChatInput: React.FC<{
  onSend: (msg: string) => void;
  disabled: boolean;
}> = ({ onSend, disabled }) => {
  const [value, setValue] = useState("");
  const [focused, setFocused] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (ref.current) {
      ref.current.style.height = "auto";
      ref.current.style.height = `${Math.min(ref.current.scrollHeight, 200)}px`;
    }
  }, [value]);

  const submit = () => {
    if (value.trim() && !disabled) {
      onSend(value.trim());
      setValue("");
      if (ref.current) ref.current.style.height = "24px";
    }
  };

  return (
    <div
      className={cn(
        "w-full border p-3 rounded-3xl bg-background dark:bg-secondary shadow-chat transition-all duration-200",
        focused ? "border-primary/20 dark:border-primary/30" : "border-border",
      )}
    >
      <div className="w-full px-3 py-2">
        <textarea
          ref={ref}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="Send a message..."
          className="w-full resize-none outline-none bg-transparent text-foreground placeholder:text-muted-foreground min-h-[24px] max-h-[200px]"
          rows={1}
          style={{ lineHeight: "24px" }}
        />
      </div>
      <div className="flex items-center gap-1.5 px-1 mt-2 mb-1">
        <div className="flex-1" />
        <button
          onClick={submit}
          disabled={disabled || !value.trim()}
          className="size-9 rounded-full flex items-center justify-center bg-primary text-primary-foreground hover:opacity-80 disabled:opacity-50 transition-all duration-200"
        >
          <ArrowUp className="size-5" />
        </button>
      </div>
    </div>
  );
};

interface Turn {
  user?: Message;
  assistant?: Message;
}

export const Chat: React.FC = () => {
  const {
    messages,
    isLoading,
    jobs,
    awaitingApprovalJob,
    sendMessage,
    approveJob,
    declineJob,
    clearChat,
  } = useChat();
  const scrollRef = useAutoScroll(messages.length + jobs.length);

  // Pair messages into turns
  const turns: Turn[] = [];

  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    if (msg.role !== "user") continue;

    const turn: Turn = {
      user: msg,
    };
    if (messages[i + 1]?.role === "assistant") {
      turn.assistant = messages[i + 1];
      i++;
    }
    turns.push(turn);
  }

  return (
    <div className="flex flex-col h-full bg-background">
      <div className="flex-1 overflow-y-auto">
        <div className="h-8 max-w-3xl mx-auto px-4">
          {messages.length > 0 && (
            <Button onClick={clearChat} variant="ghost">
              <Plus className="size-4" /> New Chat
            </Button>
          )}
        </div>

        <div className="pb-4 max-w-3xl mx-auto px-4">
          {messages.length === 0 ? (
            <div className="flex items-center justify-center min-h-[400px]">
              <div className="text-center animate-fade-in flex flex-col gap-2">
                <h3 className="text-2xl font-bold">🫐</h3>
                <p className="text-muted-foreground text-sm">
                  Press ⌘E to toggle the sidebar
                </p>
              </div>
            </div>
          ) : (
            <>
              {jobs.length > 0 && (
                <AgentJobsPanel
                  jobs={jobs}
                  onApprove={approveJob}
                  onDecline={declineJob}
                />
              )}

              {turns.map((turn, idx) => {
                const isLast = idx === turns.length - 1;

                return (
                  <div key={idx} className="pt-10 flex flex-col gap-6">
                    {turn.user && <UserMessage content={turn.user.content} />}

                    {turn.assistant && (
                      <AssistantMessage content={turn.assistant.content} />
                    )}

                    {isLast && isLoading && !turn.assistant && <LoadingDots />}
                  </div>
                );
              })}

              {awaitingApprovalJob && (
                <div className="mt-6 rounded-xl border bg-card p-3 flex items-center gap-2">
                  <div className="text-xs text-muted-foreground flex-1">
                    Plan ready for:{" "}
                    <span className="font-medium text-foreground">
                      {awaitingApprovalJob.goal}
                    </span>
                  </div>
                  <Button onClick={() => approveJob(awaitingApprovalJob.id)}>
                    Approve
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => declineJob(awaitingApprovalJob.id)}
                  >
                    Decline
                  </Button>
                </div>
              )}
            </>
          )}
          <div ref={scrollRef} />
        </div>
      </div>

      <div className="p-4">
        <ChatInput
          onSend={sendMessage}
          disabled={isLoading || Boolean(awaitingApprovalJob)}
        />
      </div>
    </div>
  );
};
