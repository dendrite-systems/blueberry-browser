import React, { createContext, useContext, useEffect, useState, useCallback } from 'react'
import SandboxWorker from '../workers/sandbox.worker?worker'

interface Message {
    id: string
    role: 'user' | 'assistant'
    content: string
    timestamp: number
}

interface WorkspaceEvent {
    id: string
    type: 'status' | 'tool_start' | 'tool_result' | 'artifact' | 'final' | 'error'
    label: string
    detail?: string
    timestamp: number
}

interface WorkspaceArtifact {
    id: string
    kind: 'text' | 'json' | 'csv'
    title: string
    content: string
}

interface WorkspaceAttachment {
    id: string
    name: string
    path: string
    mimeType: string
    content: string
    size: number
}

interface ChatState {
    messages: any[]
    events: WorkspaceEvent[]
    artifacts: WorkspaceArtifact[]
    attachments: WorkspaceAttachment[]
}

interface SandboxInput {
    code: string | null
    userRequest: string
    pageUrl: string | null
    pageText: string | null
    pageHtml: string | null
    extractedData: Record<string, unknown>
    pastedText: string | null
    attachments: Array<{
        name: string
        mimeType: string
        content: string
        size: number
    }>
}

interface SandboxExecutionResult {
    logs: string[]
    result: unknown
    error: string | null
}

interface ChatContextType {
    messages: Message[]
    events: WorkspaceEvent[]
    artifacts: WorkspaceArtifact[]
    attachments: WorkspaceAttachment[]
    isLoading: boolean
    sendMessage: (content: string) => Promise<void>
    clearChat: () => Promise<void>
    selectFiles: () => Promise<void>
}

const ChatContext = createContext<ChatContextType | null>(null)

export const useChat = () => {
    const context = useContext(ChatContext)
    if (!context) {
        throw new Error('useChat must be used within a ChatProvider')
    }
    return context
}

const toUiMessages = (rawMessages: any[]): Message[] =>
    rawMessages.map((msg: any, index: number) => ({
        id: `msg-${index}`,
        role: msg.role,
        content: typeof msg.content === 'string'
            ? msg.content
            : msg.content.find((part: any) => part.type === 'text')?.text || '',
        timestamp: Date.now() + index,
    }))

export const ChatProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [messages, setMessages] = useState<Message[]>([])
    const [events, setEvents] = useState<WorkspaceEvent[]>([])
    const [artifacts, setArtifacts] = useState<WorkspaceArtifact[]>([])
    const [attachments, setAttachments] = useState<WorkspaceAttachment[]>([])
    const [isLoading, setIsLoading] = useState(false)

    const applyState = useCallback((state: ChatState) => {
        setMessages(toUiMessages(state.messages || []))
        setEvents(state.events || [])
        setArtifacts(state.artifacts || [])
        setAttachments(state.attachments || [])
    }, [])

    useEffect(() => {
        const loadMessages = async () => {
            try {
                const snapshot = await window.sidebarAPI.getMessages()
                applyState(snapshot)
            } catch (error) {
                console.error('Failed to load workspace state:', error)
            }
        }

        loadMessages()
    }, [applyState])

    const sendMessage = useCallback(async (content: string) => {
        setIsLoading(true)

        try {
            const messageId = Date.now().toString()
            const start = await window.sidebarAPI.beginChatMessage({
                message: content,
                messageId
            })

            if (start.shouldRunSandbox && start.sandboxInput) {
                const sandboxResult = await runSandbox(start.sandboxInput)
                await window.sidebarAPI.applySandboxResult(sandboxResult)
            }

            await window.sidebarAPI.completeChatMessage(messageId)
        } catch (error) {
            console.error('Failed to send message:', error)
            setIsLoading(false)
        }
    }, [])

    const clearChat = useCallback(async () => {
        try {
            await window.sidebarAPI.clearChat()
            setIsLoading(false)
        } catch (error) {
            console.error('Failed to clear chat:', error)
        }
    }, [])

    const selectFiles = useCallback(async () => {
        try {
            await window.sidebarAPI.selectFiles()
        } catch (error) {
            console.error('Failed to select files:', error)
        }
    }, [])

    useEffect(() => {
        const handleChatResponse = (data: { isComplete: boolean }) => {
            if (data.isComplete) {
                setIsLoading(false)
            }
        }

        const handleStateUpdated = (state: ChatState) => {
            applyState(state)
        }

        window.sidebarAPI.onChatResponse(handleChatResponse)
        window.sidebarAPI.onChatStateUpdated(handleStateUpdated)

        return () => {
            window.sidebarAPI.removeChatResponseListener()
            window.sidebarAPI.removeChatStateUpdatedListener()
        }
    }, [applyState])

    const value: ChatContextType = {
        messages,
        events,
        artifacts,
        attachments,
        isLoading,
        sendMessage,
        clearChat,
        selectFiles,
    }

    return (
        <ChatContext.Provider value={value}>
            {children}
        </ChatContext.Provider>
    )
}

const runSandbox = (input: SandboxInput): Promise<SandboxExecutionResult> =>
    new Promise((resolve) => {
        const worker = new SandboxWorker()
        const timeoutId = window.setTimeout(() => {
            worker.terminate()
            resolve({
                logs: [],
                result: null,
                error: 'Sandbox timed out after 1500ms.',
            })
        }, 1500)

        worker.onmessage = (event: MessageEvent<SandboxExecutionResult>) => {
            window.clearTimeout(timeoutId)
            resolve(event.data)
            worker.terminate()
        }

        worker.onerror = (error) => {
            window.clearTimeout(timeoutId)
            resolve({
                logs: [],
                result: null,
                error: error.message || 'Unknown sandbox worker error.',
            })
            worker.terminate()
        }

        worker.postMessage(input)
    })
