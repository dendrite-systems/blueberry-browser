import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import { Activity, ArrowUp, Bot, ChevronDown, FileJson, FileSpreadsheet, FileText, Paperclip, Sparkles } from 'lucide-react'
import { useChat } from '../contexts/ChatContext'
import { cn } from '@common/lib/utils'
import { Button } from '@common/components/Button'

interface Message {
    id: string
    role: 'user' | 'assistant'
    content: string
    timestamp: number
}

const useAutoScroll = (deps: number[]) => {
    const scrollRef = useRef<HTMLDivElement>(null)

    useLayoutEffect(() => {
        scrollRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
    }, deps)

    return scrollRef
}

const Markdown: React.FC<{ content: string }> = ({ content }) => (
    <div className="prose prose-sm max-w-none dark:prose-invert prose-p:my-2 prose-pre:bg-muted prose-code:text-foreground">
        <ReactMarkdown
            remarkPlugins={[remarkGfm, remarkBreaks]}
            components={{
                a: ({ children, href }) => (
                    <a href={href} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                        {children}
                    </a>
                ),
            }}
        >
            {content}
        </ReactMarkdown>
    </div>
)

const MessageBubble: React.FC<{ message: Message }> = ({ message }) => (
    <div className={cn('flex', message.role === 'user' ? 'justify-end' : 'justify-start')}>
        <div
            className={cn(
                'max-w-[92%] rounded-2xl px-4 py-3 text-sm shadow-sm',
                message.role === 'user'
                    ? 'bg-foreground text-background'
                    : 'bg-secondary text-secondary-foreground'
            )}
        >
            {message.role === 'assistant' ? (
                <Markdown content={message.content} />
            ) : (
                <div className="whitespace-pre-wrap">{message.content}</div>
            )}
        </div>
    </div>
)

const eventStyles: Record<string, string> = {
    status: 'border-blue-200 bg-blue-50 text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-100',
    tool_start: 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100',
    tool_result: 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-100',
    artifact: 'border-fuchsia-200 bg-fuchsia-50 text-fuchsia-900 dark:border-fuchsia-900/60 dark:bg-fuchsia-950/30 dark:text-fuchsia-100',
    final: 'border-neutral-300 bg-neutral-100 text-neutral-900 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100',
    error: 'border-red-200 bg-red-50 text-red-900 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-100',
}

const ActivityFeed: React.FC = () => {
    const { events, isLoading } = useChat()

    return (
        <div className="space-y-2">
            {events.length === 0 && !isLoading && (
                <div className="rounded-2xl border border-dashed border-border px-4 py-3 text-sm text-muted-foreground">
                    Workspace steps will appear here while the agent reads the page and runs analysis.
                </div>
            )}

            {events.map((event) => (
                <div
                    key={event.id}
                    className={cn('rounded-2xl border px-3 py-2', eventStyles[event.type])}
                >
                    <div className="flex items-center justify-between gap-3">
                        <div className="text-sm font-medium">{event.label}</div>
                        <div className="text-[11px] opacity-70">
                            {new Date(event.timestamp).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                            })}
                        </div>
                    </div>
                    {event.detail && (
                        <div className="mt-1 whitespace-pre-wrap text-xs opacity-80">
                            {event.detail}
                        </div>
                    )}
                </div>
            ))}
        </div>
    )
}

const ArtifactCard: React.FC<{ artifact: { id: string; kind: string; title: string; content: string } }> = ({ artifact }) => {
    const Icon = artifact.kind === 'json'
        ? FileJson
        : artifact.kind === 'csv'
            ? FileSpreadsheet
            : FileText

    return (
        <div className="rounded-2xl border border-border bg-background/80 p-3">
            <div className="mb-2 flex items-center gap-2 text-sm font-medium">
                <Icon className="size-4" />
                <span>{artifact.title}</span>
            </div>
            <pre className="max-h-52 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-secondary p-3 text-xs text-secondary-foreground">
                {artifact.content}
            </pre>
        </div>
    )
}

const FoldableSection: React.FC<{
    title: string
    icon: React.ComponentType<{ className?: string }>
    defaultOpen?: boolean
    badge?: string
    children: React.ReactNode
}> = ({ title, icon: Icon, defaultOpen = true, badge, children }) => {
    const [isOpen, setIsOpen] = useState(defaultOpen)

    return (
        <div className="rounded-[28px] border border-border bg-card p-4">
            <button
                onClick={() => setIsOpen((open) => !open)}
                className="flex w-full items-center justify-between gap-3 text-left"
            >
                <div className="flex items-center gap-2 text-sm font-medium">
                    <Icon className="size-4" />
                    <span>{title}</span>
                    {badge && (
                        <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] text-muted-foreground">
                            {badge}
                        </span>
                    )}
                </div>
                <ChevronDown className={cn('size-4 transition-transform', isOpen && 'rotate-180')} />
            </button>

            {isOpen && (
                <div className="mt-3">
                    {children}
                </div>
            )}
        </div>
    )
}

const AttachmentList: React.FC = () => {
    const { attachments, selectFiles } = useChat()

    return (
        <FoldableSection
            title="Files"
            icon={Paperclip}
            defaultOpen={attachments.length > 0}
            badge={attachments.length > 0 ? String(attachments.length) : undefined}
        >
            <div className="mb-3 flex justify-end">
                <Button variant="outline" size="sm" onClick={() => void selectFiles()}>
                    Attach
                </Button>
            </div>

            <div className="space-y-2">
                {attachments.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-border px-4 py-4 text-sm text-muted-foreground">
                        No files attached. Add `.txt`, `.md`, `.json`, or `.csv` files for the sandbox tool.
                    </div>
                ) : (
                    attachments.map((file) => (
                        <div key={file.id} className="rounded-2xl border border-border bg-secondary/60 px-3 py-3">
                            <div className="text-sm font-medium">{file.name}</div>
                            <div className="mt-1 text-xs text-muted-foreground">
                                {file.mimeType} • {file.size} bytes
                            </div>
                            <pre className="mt-2 max-h-28 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-background p-2 text-xs">
                                {file.content.slice(0, 400)}
                            </pre>
                        </div>
                    ))
                )}
            </div>
        </FoldableSection>
    )
}

const WorkspaceOverview: React.FC = () => {
    const { artifacts, events } = useChat()

    return (
        <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl border border-border bg-secondary/60 p-3">
                <div className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Events</div>
                <div className="mt-2 text-2xl font-semibold">{events.length}</div>
            </div>
            <div className="rounded-2xl border border-border bg-secondary/60 p-3">
                <div className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Artifacts</div>
                <div className="mt-2 text-2xl font-semibold">{artifacts.length}</div>
            </div>
        </div>
    )
}

const ChatInput: React.FC<{
    onSend: (message: string) => void
    disabled: boolean
}> = ({ onSend, disabled }) => {
    const [value, setValue] = useState('')
    const textareaRef = useRef<HTMLTextAreaElement>(null)

    useEffect(() => {
        if (!textareaRef.current) {
            return
        }

        textareaRef.current.style.height = 'auto'
        textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 220)}px`
    }, [value])

    const handleSubmit = () => {
        if (!value.trim() || disabled) {
            return
        }

        onSend(value.trim())
        setValue('')
    }

    return (
        <div className="rounded-[28px] border border-border bg-background p-3 shadow-sm">
            <textarea
                ref={textareaRef}
                value={value}
                onChange={(event) => setValue(event.target.value)}
                onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey) {
                        event.preventDefault()
                        handleSubmit()
                    }
                }}
                rows={1}
                placeholder={'Ask Blueberry Workspace to inspect the page, extract links, or run JS on the page text.\nTip: include a ```js``` block to run custom sandbox code.'}
                className="min-h-[72px] w-full resize-none bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
            <div className="mt-3 flex items-center justify-between gap-3">
                <div className="text-xs text-muted-foreground">
                    Browser context + local JS sandbox
                </div>
                <button
                    onClick={handleSubmit}
                    disabled={disabled || !value.trim()}
                    className="flex size-10 items-center justify-center rounded-full bg-foreground text-background transition-opacity hover:opacity-85 disabled:opacity-40"
                >
                    <ArrowUp className="size-4.5" />
                </button>
            </div>
        </div>
    )
}

export const Chat: React.FC = () => {
    const { messages, events, artifacts, attachments, isLoading, sendMessage, clearChat } = useChat()
    const scrollRef = useAutoScroll([messages.length, events.length, artifacts.length, attachments.length])

    return (
        <div className="flex h-full flex-col bg-background">
            <div className="border-b border-border px-4 py-4">
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <div className="flex items-center gap-2 text-sm font-semibold">
                            <Sparkles className="size-4" />
                            Blueberry Workspace
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground">
                            One sidebar flow for browser inspection and lightweight code execution.
                        </div>
                    </div>
                    {messages.length > 0 && (
                        <Button variant="ghost" size="sm" onClick={() => void clearChat()}>
                            Reset
                        </Button>
                    )}
                </div>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-4">
                <div className="mx-auto flex max-w-3xl flex-col gap-4">
                    <WorkspaceOverview />

                    <div className="grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
                        <FoldableSection
                            title="Conversation"
                            icon={Bot}
                            defaultOpen={true}
                            badge={messages.length > 0 ? String(messages.length) : undefined}
                        >
                            <div className="space-y-3">
                                {messages.length === 0 ? (
                                    <div className="rounded-2xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                                        Ask for things like “extract all links on this page and give me CSV” or paste a `js` code block to run against page text.
                                    </div>
                                ) : (
                                    messages.map((message) => (
                                        <MessageBubble key={message.id} message={message} />
                                    ))
                                )}
                            </div>
                        </FoldableSection>

                        <FoldableSection
                            title="Live Activity"
                            icon={Activity}
                            defaultOpen={false}
                            badge={events.length > 0 ? String(events.length) : undefined}
                        >
                            <ActivityFeed />
                        </FoldableSection>
                    </div>

                    <AttachmentList />

                    <FoldableSection
                        title="Outputs"
                        icon={FileText}
                        defaultOpen={false}
                        badge={artifacts.length > 0 ? String(artifacts.length) : undefined}
                    >
                        <div className="space-y-3">
                            {artifacts.length === 0 ? (
                                <div className="rounded-2xl border border-dashed border-border px-4 py-6 text-sm text-muted-foreground">
                                    Structured outputs and sandbox results will show up here.
                                </div>
                            ) : (
                                artifacts.map((artifact) => (
                                    <ArtifactCard key={artifact.id} artifact={artifact} />
                                ))
                            )}
                        </div>
                    </FoldableSection>

                    {isLoading && (
                        <div className="rounded-2xl border border-border bg-secondary/70 px-4 py-3 text-sm text-secondary-foreground">
                            Workspace is running.
                        </div>
                    )}

                    <div ref={scrollRef} />
                </div>
            </div>

            <div className="border-t border-border px-4 py-4">
                <div className="mx-auto max-w-3xl">
                    <ChatInput onSend={sendMessage} disabled={isLoading} />
                </div>
            </div>
        </div>
    )
}
