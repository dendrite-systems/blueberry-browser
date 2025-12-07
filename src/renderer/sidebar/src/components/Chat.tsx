import React, { useState, useRef, useEffect, useLayoutEffect, useCallback } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkBreaks from 'remark-breaks'
import { ArrowUp, Plus } from 'lucide-react'
import { useChat } from '../contexts/ChatContext'
import { useApps } from '../contexts/AppContext'
import { parseAppFromMessage, hasAppBlock, hasIncompleteAppBlock, stripAppBlock } from '../lib/parseApp'
import { AppCreationCard } from './AppCreationCard'
import { AppProgressCard, parseProgressFromMessage, hasProgressBlock, stripProgressBlock } from './AppProgressCard'
import { SchemaPreviewCard, parseSchemaPreviewFromMessage, hasSchemaPreviewBlock, stripSchemaPreviewBlock } from './SchemaPreviewCard'
import { RecipePreviewCard, parseRecipePreviewFromMessage, hasRecipePreviewBlock, stripRecipePreviewBlock, hasRecipeCreatedBlock, stripRecipeCreatedBlock, parseRecipeCreatedFromMessage } from './RecipePreviewCard'
import { AppMentionPopup, extractMentionedApps } from './AppMentionPopup'
import { useRecipes } from '../contexts/RecipeContext'
import type { MiniApp } from '../lib/types'
import { cn } from '@common/lib/utils'
import { Button } from '@common/components/Button'

interface Message {
    id: string
    role: 'user' | 'assistant'
    content: string
    timestamp: number
    isStreaming?: boolean
}

// Auto-scroll hook
const useAutoScroll = (messages: Message[]) => {
    const scrollRef = useRef<HTMLDivElement>(null)
    const prevCount = useRef(0)

    useLayoutEffect(() => {
        if (messages.length > prevCount.current) {
            setTimeout(() => {
                scrollRef.current?.scrollIntoView({
                    behavior: 'smooth',
                    block: 'end'
                })
            }, 100)
        }
        prevCount.current = messages.length
    }, [messages.length])

    return scrollRef
}

// User Message Component - appears on the right
const UserMessage: React.FC<{ content: string }> = ({ content }) => (
    <div className="relative max-w-[85%] ml-auto animate-fade-in">
        <div className="bg-muted dark:bg-muted/50 rounded-3xl px-6 py-4">
            <div className="text-foreground" style={{ whiteSpace: 'pre-wrap' }}>
                {content}
            </div>
        </div>
    </div>
)

// Streaming Text Component
const StreamingText: React.FC<{ content: string }> = ({ content }) => {
    const [displayedContent, setDisplayedContent] = useState('')
    const [currentIndex, setCurrentIndex] = useState(0)

    useEffect(() => {
        if (currentIndex >= content.length) return
        const timer = setTimeout(() => {
            setDisplayedContent(content.slice(0, currentIndex + 1))
            setCurrentIndex(currentIndex + 1)
        }, 10)
        return () => clearTimeout(timer)
    }, [content, currentIndex])

    return (
        <div className="whitespace-pre-wrap text-foreground">
            {displayedContent}
            {currentIndex < content.length && (
                <span className="inline-block w-2 h-5 bg-primary/60 dark:bg-primary/40 ml-0.5 animate-pulse" />
            )}
        </div>
    )
}

// Markdown Renderer Component
const Markdown: React.FC<{ content: string }> = ({ content }) => (
    <div className="prose prose-sm dark:prose-invert max-w-none 
                    prose-headings:text-foreground prose-p:text-foreground 
                    prose-strong:text-foreground prose-ul:text-foreground 
                    prose-ol:text-foreground prose-li:text-foreground
                    prose-a:text-primary hover:prose-a:underline
                    prose-code:bg-muted prose-code:px-1 prose-code:py-0.5 
                    prose-code:rounded prose-code:text-sm prose-code:text-foreground
                    prose-pre:bg-muted dark:prose-pre:bg-muted/50 prose-pre:p-3 
                    prose-pre:rounded-lg prose-pre:overflow-x-auto">
        <ReactMarkdown
            remarkPlugins={[remarkGfm, remarkBreaks]}
            components={{
                // Custom code block styling
                code: ({ node, className, children, ...props }) => {
                    const inline = !className
                    return inline ? (
                        <code className="bg-muted dark:bg-muted/50 px-1 py-0.5 rounded text-sm text-foreground" {...props}>
                            {children}
                        </code>
                    ) : (
                        <code className={className} {...props}>
                            {children}
                        </code>
                    )
                },
                // Custom link styling
                a: ({ children, href }) => (
                    <a
                        href={href}
                        className="text-primary hover:underline"
                        target="_blank"
                        rel="noopener noreferrer"
                    >
                        {children}
                    </a>
                ),
            }}
        >
            {content}
        </ReactMarkdown>
    </div>
)

// Assistant Message Component - appears on the left
const AssistantMessage: React.FC<{ content: string; isStreaming?: boolean }> = ({
    content,
    isStreaming
}) => {
    const { saveApp, apps } = useApps()
    const { saveRecipe } = useRecipes()
    const [isSchemaLoading, setIsSchemaLoading] = useState(false)
    const [isRecipeLoading, setIsRecipeLoading] = useState(false)

    const hasApp = hasAppBlock(content) || hasIncompleteAppBlock(content)
    const hasProgress = hasProgressBlock(content)
    const hasSchemaPreview = hasSchemaPreviewBlock(content)
    const hasRecipePreview = hasRecipePreviewBlock(content)
    const hasRecipeCreated = hasRecipeCreatedBlock(content)
    const progressSteps = hasProgress ? parseProgressFromMessage(content) : null
    const schemaPreview = hasSchemaPreview ? parseSchemaPreviewFromMessage(content) : null
    const recipePreview = hasRecipePreview ? parseRecipePreviewFromMessage(content) : null
    const recipeCreated = hasRecipeCreated ? parseRecipeCreatedFromMessage(content) : null
    const isAppStreaming = hasIncompleteAppBlock(content)

    // Strip progress, schema-preview, recipe-preview, recipe-created, and app blocks from displayed text
    let strippedContent = content
    if (hasProgress) strippedContent = stripProgressBlock(strippedContent)
    if (hasSchemaPreview) strippedContent = stripSchemaPreviewBlock(strippedContent)
    if (hasRecipePreview) strippedContent = stripRecipePreviewBlock(strippedContent)
    if (hasRecipeCreated) strippedContent = stripRecipeCreatedBlock(strippedContent)
    if (hasApp) strippedContent = stripAppBlock(strippedContent)

    // Determine if progress is complete (has done/error, has app block, schema preview, or recipe preview)
    const progressComplete = hasApp || hasSchemaPreview || hasRecipePreview || progressSteps?.some(s => s.type === 'done' || s.type === 'error')

    // Handle schema approval
    const handleApproveSchema = async () => {
        setIsSchemaLoading(true)
        try {
            const result = await window.sidebarAPI.approveSchemaPreview()
            console.log('[Chat] Approve result:', result)
            console.log('[Chat] result.app.id:', result.app?.id)
            if (result.success && result.app) {
                // Check if this is modifying an existing app (has id from backend)
                const existingApp = result.app.id ? apps.find(a => a.id === result.app.id) : null
                console.log('[Chat] existingApp found:', existingApp?.id)

                if (existingApp) {
                    // Modifying existing app - preserve original metadata
                    saveApp({
                        ...result.app,
                        id: existingApp.id,
                        createdAt: existingApp.createdAt,
                        permissions: existingApp.permissions,
                        originUrl: existingApp.originUrl,
                        faviconUrl: existingApp.faviconUrl,
                        triggers: existingApp.triggers,
                    })
                } else {
                    // Creating new app - generate id and add defaults
                    const tabInfo = await window.sidebarAPI.getActiveTabInfo()
                    const id = `app-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
                    saveApp({
                        ...result.app,
                        id,
                        createdAt: Date.now(),
                        permissions: {
                            domRead: true,
                            domWrite: true,
                            storage: true,
                        },
                        originUrl: tabInfo?.url || undefined,
                        faviconUrl: tabInfo?.faviconUrl || undefined,
                    })
                }
            }
        } catch (error) {
            console.error('Error approving schema:', error)
        } finally {
            setIsSchemaLoading(false)
        }
    }

    // Handle schema refinement
    const handleRefineSchema = async (feedback: string) => {
        console.log('[Chat] handleRefineSchema called with feedback:', feedback)
        setIsSchemaLoading(true)
        try {
            const result = await window.sidebarAPI.refineSchemaPreview(feedback)
            console.log('[Chat] Refine result:', result)
        } catch (error) {
            console.error('Error refining schema:', error)
        } finally {
            setIsSchemaLoading(false)
        }
    }

    // Handle recipe approval
    const handleApproveRecipe = async () => {
        setIsRecipeLoading(true)
        const log = (...args: unknown[]) => window.sidebarAPI?.debugLog('[Chat]', ...args)
        try {
            log('handleApproveRecipe called')
            const result = await window.sidebarAPI.approveRecipePreview()
            log('Recipe approve result:', result)
            if (result.success && result.recipe) {
                const newRecipe = {
                    id: result.recipe.id,
                    ...result.recipe.config,
                    createdAt: Date.now(),
                }
                // Save the recipe
                await saveRecipe(newRecipe)
                log('Recipe saved:', newRecipe.name)

                // Check if current URL matches and execute immediately
                const currentUrl = await window.sidebarAPI.getCurrentUrl()
                log('Current URL:', currentUrl)
                if (currentUrl) {
                    const urlPatterns = newRecipe.triggers?.urlPatterns || []
                    log('URL patterns:', urlPatterns)
                    const { matchesAnyPattern } = await import('../lib/urlMatcher')
                    const matches = matchesAnyPattern(currentUrl, urlPatterns)
                    log('URL matches patterns:', matches)
                    if (matches) {
                        log('Executing recipe...')
                        // Execute directly with the recipe object since it might not be in the context yet
                        const execResult = await window.sidebarAPI.executeRecipe(newRecipe)
                        log('Execute result:', execResult)
                    }
                }
            } else {
                log('Approval failed or no recipe:', result)
            }
        } catch (error) {
            log('Error approving recipe:', error)
            console.error('Error approving recipe:', error)
        } finally {
            setIsRecipeLoading(false)
        }
    }

    // Handle recipe refinement
    const handleRefineRecipe = async (feedback: string) => {
        console.log('[Chat] handleRefineRecipe called with feedback:', feedback)
        setIsRecipeLoading(true)
        try {
            const result = await window.sidebarAPI.refineRecipePreview(feedback)
            console.log('[Chat] Recipe refine result:', result)
        } catch (error) {
            console.error('Error refining recipe:', error)
        } finally {
            setIsRecipeLoading(false)
        }
    }

    return (
        <div className="relative w-full animate-fade-in">
            <div className="py-1">
                {/* Show progress card if there's a progress block */}
                {hasProgress && progressSteps && (
                    <AppProgressCard steps={progressSteps} isComplete={!!progressComplete} />
                )}

                {/* Show schema preview card if there's a schema-preview block */}
                {hasSchemaPreview && schemaPreview && (
                    <SchemaPreviewCard
                        preview={schemaPreview}
                        onApprove={handleApproveSchema}
                        onRefine={handleRefineSchema}
                        isLoading={isSchemaLoading}
                    />
                )}

                {/* Show recipe preview card if there's a recipe-preview block */}
                {hasRecipePreview && recipePreview && (
                    <RecipePreviewCard
                        preview={recipePreview}
                        onApprove={handleApproveRecipe}
                        onRefine={handleRefineRecipe}
                        isLoading={isRecipeLoading}
                    />
                )}

                {/* Show recipe created success card */}
                {hasRecipeCreated && recipeCreated && (
                    <div className="my-3 rounded-xl border border-green-500/30 bg-green-500/5 p-4">
                        <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full bg-green-500/20 flex items-center justify-center">
                                <span className="text-green-600 dark:text-green-400">✓</span>
                            </div>
                            <div>
                                <p className="font-medium text-foreground">Recipe Created</p>
                                <p className="text-sm text-muted-foreground">{recipeCreated.name} is now active and will run on matching pages.</p>
                            </div>
                        </div>
                    </div>
                )}

                {/* Show app creation card if there's an app block */}
                {hasApp && (
                    <AppCreationCard content={content} isStreaming={isAppStreaming} />
                )}

                {/* Show remaining text content */}
                {strippedContent && (
                    isStreaming && !hasApp && !hasProgress && !hasSchemaPreview && !hasRecipePreview ? (
                        <StreamingText content={strippedContent} />
                    ) : (
                        <Markdown content={strippedContent} />
                    )
                )}
            </div>
        </div>
    )
}

// Loading Indicator with dancing dots
const LoadingIndicator: React.FC = () => {
    return (
        <div className="flex items-center gap-1 py-2">
            <span className="w-2 h-2 bg-primary/60 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
            <span className="w-2 h-2 bg-primary/60 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
            <span className="w-2 h-2 bg-primary/60 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
        </div>
    )
}

// Chat Input Component with pill design and @ mention support
const ChatInput: React.FC<{
    onSend: (message: string, mentionedApps: MiniApp[]) => void
    disabled: boolean
    apps: MiniApp[]
}> = ({ onSend, disabled, apps }) => {
    const [value, setValue] = useState('')
    const [isFocused, setIsFocused] = useState(false)
    const textareaRef = useRef<HTMLTextAreaElement>(null)
    const containerRef = useRef<HTMLDivElement>(null)

    // Mention state
    const [showMentionPopup, setShowMentionPopup] = useState(false)
    const [mentionFilter, setMentionFilter] = useState('')
    const [mentionIndex, setMentionIndex] = useState(0)
    const [mentionStartPos, setMentionStartPos] = useState(-1)

    // Get filtered apps for mention popup
    const filteredApps = apps.filter(app =>
        app.name.toLowerCase().includes(mentionFilter.toLowerCase())
    )

    // Auto-resize textarea
    useEffect(() => {
        if (textareaRef.current) {
            textareaRef.current.style.height = 'auto'
            const scrollHeight = textareaRef.current.scrollHeight
            const newHeight = Math.min(scrollHeight, 200) // Max 200px
            textareaRef.current.style.height = `${newHeight}px`
        }
    }, [value])

    // Handle mention selection
    const handleMentionSelect = useCallback((app: MiniApp) => {
        if (mentionStartPos === -1) return

        const before = value.slice(0, mentionStartPos)
        const after = value.slice(textareaRef.current?.selectionStart || mentionStartPos)
        const newValue = `${before}@${app.name} ${after}`

        setValue(newValue)
        setShowMentionPopup(false)
        setMentionFilter('')
        setMentionStartPos(-1)

        // Focus back on textarea
        setTimeout(() => {
            textareaRef.current?.focus()
            const newPos = mentionStartPos + app.name.length + 2 // +2 for @ and space
            textareaRef.current?.setSelectionRange(newPos, newPos)
        }, 0)
    }, [value, mentionStartPos])

    // Handle input change - detect @ mentions
    const handleChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
        const newValue = e.target.value
        const cursorPos = e.target.selectionStart

        setValue(newValue)

        // Check if we just typed @
        if (newValue[cursorPos - 1] === '@') {
            // Check if @ is at start or preceded by whitespace
            if (cursorPos === 1 || /\s/.test(newValue[cursorPos - 2])) {
                setShowMentionPopup(true)
                setMentionStartPos(cursorPos - 1)
                setMentionFilter('')
                setMentionIndex(0)
                return
            }
        }

        // If popup is showing, update filter
        if (showMentionPopup && mentionStartPos >= 0) {
            const filterText = newValue.slice(mentionStartPos + 1, cursorPos)

            // Close popup if we hit space or deleted the @
            if (filterText.includes(' ') || !newValue[mentionStartPos] || newValue[mentionStartPos] !== '@') {
                setShowMentionPopup(false)
                setMentionFilter('')
                setMentionStartPos(-1)
            } else {
                setMentionFilter(filterText)
                setMentionIndex(0)
            }
        }
    }, [showMentionPopup, mentionStartPos])

    const handleSubmit = useCallback(() => {
        if (value.trim() && !disabled) {
            const mentioned = extractMentionedApps(value, apps)
            onSend(value.trim(), mentioned)
            setValue('')
            setShowMentionPopup(false)
            // Reset textarea height
            if (textareaRef.current) {
                textareaRef.current.style.height = '24px'
            }
        }
    }, [value, disabled, apps, onSend])

    const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
        // Handle mention popup navigation
        if (showMentionPopup && filteredApps.length > 0) {
            if (e.key === 'ArrowDown') {
                e.preventDefault()
                setMentionIndex(i => Math.min(i + 1, filteredApps.length - 1))
                return
            }
            if (e.key === 'ArrowUp') {
                e.preventDefault()
                setMentionIndex(i => Math.max(i - 1, 0))
                return
            }
            if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault()
                handleMentionSelect(filteredApps[mentionIndex])
                return
            }
            if (e.key === 'Escape') {
                e.preventDefault()
                setShowMentionPopup(false)
                return
            }
        }

        // Regular enter to send
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            handleSubmit()
        }
    }, [showMentionPopup, filteredApps, mentionIndex, handleMentionSelect, handleSubmit])

    return (
        <div
            ref={containerRef}
            className={cn(
                "relative w-full border p-3 rounded-3xl bg-background dark:bg-secondary",
                "shadow-chat animate-spring-scale outline-none transition-all duration-200",
                isFocused ? "border-primary/20 dark:border-primary/30" : "border-border"
            )}
        >
            {/* Mention Popup */}
            {showMentionPopup && apps.length > 0 && (
                <AppMentionPopup
                    apps={apps}
                    selectedIndex={mentionIndex}
                    onSelect={handleMentionSelect}
                    position={{ top: 60, left: 12 }}
                    filterText={mentionFilter}
                />
            )}

            {/* Input Area */}
            <div className="w-full px-3 py-2">
                <div className="w-full flex items-start gap-3">
                    <div className="relative flex-1 overflow-hidden">
                        <textarea
                            ref={textareaRef}
                            value={value}
                            onChange={handleChange}
                            onFocus={() => setIsFocused(true)}
                            onBlur={() => {
                                setIsFocused(false)
                                // Delay hiding popup to allow click
                                setTimeout(() => setShowMentionPopup(false), 200)
                            }}
                            onKeyDown={handleKeyDown}
                            placeholder="Send a message... (use @ to mention apps)"
                            className="w-full resize-none outline-none bg-transparent
                                     text-foreground placeholder:text-muted-foreground
                                     min-h-[24px] max-h-[200px]"
                            rows={1}
                            style={{ lineHeight: '24px' }}
                        />
                    </div>
                </div>
            </div>

            {/* Send Button */}
            <div className="w-full flex items-center gap-1.5 px-1 mt-2 mb-1">
                <div className="flex-1" />
                <button
                    onClick={handleSubmit}
                    disabled={disabled || !value.trim()}
                    className={cn(
                        "size-9 rounded-full flex items-center justify-center",
                        "transition-all duration-200",
                        "bg-primary text-primary-foreground",
                        "hover:opacity-80 disabled:opacity-50"
                    )}
                >
                    <ArrowUp className="size-5" />
                </button>
            </div>
        </div>
    )
}

// Conversation Turn Component
interface ConversationTurn {
    user?: Message
    assistant?: Message
}

const ConversationTurnComponent: React.FC<{
    turn: ConversationTurn
    isLoading?: boolean
}> = ({ turn, isLoading }) => (
    <div className="pt-12 flex flex-col gap-8">
        {turn.user && <UserMessage content={turn.user.content} />}
        {turn.assistant && (
            <AssistantMessage
                content={turn.assistant.content}
                isStreaming={turn.assistant.isStreaming}
            />
        )}
        {isLoading && (
            <div className="flex justify-start">
                <LoadingIndicator />
            </div>
        )}
    </div>
)

// Main Chat Component
export const Chat: React.FC = () => {
    const { messages, isLoading, sendMessage, clearChat } = useChat()
    const { saveApp, apps } = useApps()
    const scrollRef = useAutoScroll(messages)
    const prevMessageCount = useRef(messages.length)
    const wasLoading = useRef(false)

    // Detect and save apps only when loading finishes with new messages
    useEffect(() => {
        const hadLoading = wasLoading.current
        wasLoading.current = isLoading

        // Only trigger when: was loading -> now not loading -> have new message
        if (!hadLoading || isLoading) return
        if (messages.length <= prevMessageCount.current) return

        prevMessageCount.current = messages.length

        const lastMessage = messages[messages.length - 1]
        if (lastMessage?.role === 'assistant' && hasAppBlock(lastMessage.content)) {
            const app = parseAppFromMessage(lastMessage.content)
            if (app) {
                // Check if this is an update (app ID already exists in our apps)
                const existingApp = apps.find(a => a.id === app.id)

                if (existingApp) {
                    // This is a modification - save to update the existing app
                    // Preserve original metadata (createdAt, originUrl, faviconUrl, triggers)
                    saveApp({
                        ...app,
                        createdAt: existingApp.createdAt,
                        originUrl: existingApp.originUrl,
                        faviconUrl: existingApp.faviconUrl,
                        triggers: existingApp.triggers,
                    })
                } else {
                    // New app - check for duplicates by name+config
                    const isDuplicate = apps.some(a => a.name === app.name && JSON.stringify(a.config) === JSON.stringify(app.config))
                    if (!isDuplicate) {
                        // Fetch current tab info to attach site context
                        window.sidebarAPI.getActiveTabInfo().then(tabInfo => {
                            saveApp({
                                ...app,
                                originUrl: tabInfo?.url || undefined,
                                faviconUrl: tabInfo?.faviconUrl || undefined,
                            })
                        })
                    }
                }
            }
        }
    }, [messages, isLoading, saveApp, apps])

    // Group messages into conversation turns
    const conversationTurns: ConversationTurn[] = []
    for (let i = 0; i < messages.length; i++) {
        if (messages[i].role === 'user') {
            const turn: ConversationTurn = { user: messages[i] }
            if (messages[i + 1]?.role === 'assistant') {
                turn.assistant = messages[i + 1]
                i++ // Skip next message since we've paired it
            }
            conversationTurns.push(turn)
        } else if (messages[i].role === 'assistant' &&
            (i === 0 || messages[i - 1]?.role !== 'user')) {
            // Handle standalone assistant messages
            conversationTurns.push({ assistant: messages[i] })
        }
    }

    // Check if we need to show loading after the last turn
    const showLoadingAfterLastTurn = isLoading &&
        messages[messages.length - 1]?.role === 'user'

    return (
        <div className="flex flex-col h-full bg-background">
            {/* Messages Area */}
            <div className="flex-1 overflow-y-auto">
                <div className="h-8 max-w-3xl mx-auto px-4">
                    {/* New Chat Button - Floating */}
                    {messages.length > 0 && (
                        <Button
                            onClick={clearChat}
                            title="Start new chat"
                            variant="ghost"
                        >
                            <Plus className="size-4" />
                            New Chat
                        </Button>
                    )}
                </div>

                <div className="pb-4 relative max-w-3xl mx-auto px-4">

                    {messages.length === 0 ? (
                        // Empty State
                        <div className="flex items-center justify-center h-full min-h-[400px]">
                            <div className="text-center animate-fade-in max-w-md mx-auto gap-2 flex flex-col">
                                <h3 className="text-2xl font-bold">🫐</h3>
                                <p className="text-muted-foreground text-sm">
                                    Press ⌘E to toggle the sidebar
                                </p>
                            </div>
                        </div>
                    ) : (
                        <>

                            {/* Render conversation turns */}
                            {conversationTurns.map((turn, index) => (
                                <ConversationTurnComponent
                                    key={`turn-${index}`}
                                    turn={turn}
                                    isLoading={
                                        showLoadingAfterLastTurn &&
                                        index === conversationTurns.length - 1
                                    }
                                />
                            ))}
                        </>
                    )}

                    {/* Scroll anchor */}
                    <div ref={scrollRef} />
                </div>
            </div>

            {/* Input Area */}
            <div className="p-4">
                <ChatInput
                    onSend={(message, mentionedApps) => sendMessage(message, mentionedApps)}
                    disabled={isLoading}
                    apps={apps}
                />
            </div>
        </div>
    )
}