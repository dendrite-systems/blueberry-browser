import React, { useEffect } from 'react'
import { ChatProvider } from './contexts/ChatContext'
import { AppProvider, useApps } from './contexts/AppContext'
import { ActivityProvider } from './contexts/ActivityContext'
import { RecipeProvider } from './contexts/RecipeContext'
import { Chat } from './components/Chat'
import { AppShelf } from './components/AppShelf'
import { AppContainer } from './components/AppContainer'
import { MatchedAppsBar } from './components/MatchedAppsBar'
import { useDarkMode } from '@common/hooks/useDarkMode'

const SidebarContent: React.FC = () => {
    const { isDarkMode } = useDarkMode()
    const { viewMode, setViewMode } = useApps()

    useEffect(() => {
        if (isDarkMode) {
            document.documentElement.classList.add('dark')
        } else {
            document.documentElement.classList.remove('dark')
        }
    }, [isDarkMode])

    return (
        <div className="h-screen flex flex-col bg-background border-l border-border">
            <div className="flex border-b border-border">
                <button
                    onClick={() => setViewMode('chat')}
                    className={`flex-1 px-3 py-2 text-sm font-medium transition-colors ${
                        viewMode === 'chat'
                            ? 'bg-background text-foreground border-b-2 border-primary'
                            : 'bg-muted/30 text-muted-foreground hover:text-foreground'
                    }`}
                >
                    Chat
                </button>
                <button
                    onClick={() => setViewMode('app')}
                    className={`flex-1 px-3 py-2 text-sm font-medium transition-colors ${
                        viewMode === 'app'
                            ? 'bg-background text-foreground border-b-2 border-primary'
                            : 'bg-muted/30 text-muted-foreground hover:text-foreground'
                    }`}
                >
                    Apps
                </button>
            </div>

            <MatchedAppsBar />
            <AppShelf />

            <div className="flex-1 flex flex-col min-h-0">
                {viewMode === 'chat' ? <Chat /> : <AppContainer />}
            </div>
        </div>
    )
}

export const SidebarApp: React.FC = () => {
    return (
        <AppProvider>
            <RecipeProvider>
                <ChatProvider>
                    <ActivityProvider>
                        <SidebarContent />
                    </ActivityProvider>
                </ChatProvider>
            </RecipeProvider>
        </AppProvider>
    )
}

