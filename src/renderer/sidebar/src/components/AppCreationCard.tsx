import React from 'react'
import { Loader2, Sparkles, Check, Play } from 'lucide-react'
import { parseAppFromMessage } from '../lib/parseApp'
import { useApps } from '../contexts/AppContext'

interface AppCreationCardProps {
  content: string
  isStreaming: boolean
}

export const AppCreationCard: React.FC<AppCreationCardProps> = ({ content, isStreaming }) => {
  const { setActiveApp, apps } = useApps()

  const parsedApp = parseAppFromMessage(content)
  const isComplete = parsedApp !== null && !isStreaming

  // Prefer saved app (has site context), fallback to parsed app for immediate run
  const savedApp = apps.find(a => a.name === parsedApp?.name)

  const handleRun = () => {
    // Use saved app if available, otherwise use parsed app directly
    // This allows running immediately even before async save completes
    const appToRun = savedApp || parsedApp
    window.sidebarAPI.debugLog('[AppCreationCard] handleRun clicked, appToRun:', appToRun?.name, appToRun?.id)
    window.sidebarAPI.debugLog('[AppCreationCard] parsedApp:', parsedApp?.name, 'savedApp:', savedApp?.name)
    if (appToRun) {
      setActiveApp(appToRun)
    }
  }

  return (
    <div className="my-3 p-4 rounded-xl border border-border bg-muted/30">
      <div className="flex items-center gap-3">
        <div className={`
          w-10 h-10 rounded-xl flex items-center justify-center
          ${isComplete ? 'bg-green-500/10' : 'bg-primary/10'}
        `}>
          {isComplete ? (
            <Check className="w-5 h-5 text-green-500" />
          ) : (
            <Loader2 className="w-5 h-5 text-primary animate-spin" />
          )}
        </div>

        <div className="flex-1 min-w-0">
          {isComplete ? (
            <>
              <div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                <Sparkles className="w-3.5 h-3.5 text-primary" />
                {parsedApp?.name}
              </div>
              {parsedApp?.description && (
                <p className="text-xs text-muted-foreground mt-0.5 truncate">
                  {parsedApp.description}
                </p>
              )}
            </>
          ) : (
            <>
              <p className="text-sm font-medium text-foreground">Creating app...</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Generating code and UI
              </p>
            </>
          )}
        </div>

        {isComplete && parsedApp && (
          <button
            onClick={handleRun}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:opacity-90 transition-opacity"
          >
            <Play className="w-3.5 h-3.5" />
            Run
          </button>
        )}
      </div>
    </div>
  )
}
