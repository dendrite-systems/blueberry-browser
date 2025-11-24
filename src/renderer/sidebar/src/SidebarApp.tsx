import React, { useEffect, useState } from 'react'
import { ChatProvider } from './contexts/ChatContext'
import { Chat } from './components/Chat'
import { ContextTimeline } from './components/ContextTimeline'
import { useDarkMode } from '@common/hooks/useDarkMode'
import { ErrorBoundary } from '@common/components/ErrorBoundary'
import { MessageSquare, Clock } from 'lucide-react'
import { cn } from '@common/lib/utils'

type View = 'chat' | 'timeline';

const SidebarContent: React.FC = () => {
    const { isDarkMode } = useDarkMode()
    const [view, setView] = useState<View>('chat')

    // Apply dark mode class to the document
    useEffect(() => {
        if (isDarkMode) {
            document.documentElement.classList.add('dark')
        } else {
            document.documentElement.classList.remove('dark')
        }
    }, [isDarkMode])

    return (
        <div className="h-screen flex flex-col bg-background border-l border-border">
            {/* Tab Navigation */}
            <div className="flex border-b border-border bg-background">
                <button
                    onClick={() => setView('chat')}
                    className={cn(
                        "flex-1 flex items-center justify-center gap-2 px-4 py-3",
                        "text-sm font-medium transition-colors",
                        view === 'chat'
                            ? "text-foreground border-b-2 border-primary"
                            : "text-muted-foreground hover:text-foreground"
                    )}
                >
                    <MessageSquare className="size-4" />
                    Chat
                </button>
                <button
                    onClick={() => setView('timeline')}
                    className={cn(
                        "flex-1 flex items-center justify-center gap-2 px-4 py-3",
                        "text-sm font-medium transition-colors",
                        view === 'timeline'
                            ? "text-foreground border-b-2 border-primary"
                            : "text-muted-foreground hover:text-foreground"
                    )}
                >
                    <Clock className="size-4" />
                    History
                </button>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-hidden">
                {view === 'chat' ? <Chat /> : <ContextTimeline />}
            </div>
        </div>
    )
}

export const SidebarApp: React.FC = () => {
    return (
        <ErrorBoundary>
            <ChatProvider>
                <SidebarContent />
            </ChatProvider>
        </ErrorBoundary>
    )
}

