import React, { useState, useCallback } from 'react'
import { useApps } from '../contexts/AppContext'
import type { MiniApp } from '../lib/types'
import { Play, X, Loader2, AlertCircle, Sparkles, Box } from 'lucide-react'
import { AppSandbox } from './AppSandbox'

export const AppContainer: React.FC = () => {
  const { activeApp, setActiveApp } = useApps()
  const [output, setOutput] = useState<unknown>(null)
  const [error, setError] = useState<string | null>(null)
  const [isRunning, setIsRunning] = useState(false)
  const [appKey, setAppKey] = useState(0)

  const handleOutput = useCallback((value: unknown) => {
    setOutput(value)
    setIsRunning(false)
  }, [])

  const handleError = useCallback((errorMsg: string) => {
    setError(errorMsg)
    setIsRunning(false)
  }, [])

  const handleReady = useCallback(() => {
    console.log('[AppContainer] handleReady called, setting isRunning to false')
    setIsRunning(false)
  }, [])

  const rerunApp = useCallback(() => {
    setIsRunning(true)
    setError(null)
    setOutput(null)
    // Increment key to force iframe remount
    setAppKey((k) => k + 1)
  }, [])

  // Reset state when active app changes
  React.useEffect(() => {
    if (activeApp) {
      setIsRunning(true)
      setError(null)
      setOutput(null)
      setAppKey((k) => k + 1)
    }
  }, [activeApp?.id])

  if (!activeApp) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
        <div className="w-12 h-12 rounded-2xl bg-muted/50 flex items-center justify-center mb-4">
          <Box className="w-6 h-6 text-muted-foreground" />
        </div>
        <p className="text-sm text-muted-foreground mb-1">No app selected</p>
        <p className="text-xs text-muted-foreground/70">
          Ask the chat to create one for you!
        </p>
      </div>
    )
  }

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Header */}
      <div className="px-4 py-3 border-b border-border flex items-center justify-between">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
            <Sparkles className="w-3.5 h-3.5 text-primary" />
          </div>
          <div className="min-w-0">
            <h3 className="font-medium text-sm truncate">{activeApp.name}</h3>
            {activeApp.description && (
              <p className="text-xs text-muted-foreground truncate">{activeApp.description}</p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={rerunApp}
            disabled={isRunning}
            className="p-1.5 rounded-lg hover:bg-muted disabled:opacity-50 transition-colors"
            title="Re-run app"
          >
            {isRunning ? (
              <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
            ) : (
              <Play className="w-4 h-4 text-muted-foreground" />
            )}
          </button>
          <button
            onClick={() => setActiveApp(null)}
            className="p-1.5 rounded-lg hover:bg-muted transition-colors"
            title="Close app"
          >
            <X className="w-4 h-4 text-muted-foreground" />
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-hidden">
        {error ? (
          <div className="h-full p-3">
            <div className="flex items-start gap-3 p-3 bg-red-500/10 border border-red-500/20 rounded-lg">
              <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-medium text-red-500">Error</p>
                <p className="text-xs text-red-500/80 mt-0.5">{error}</p>
              </div>
            </div>
          </div>
        ) : (
          <div className="h-full overflow-hidden">
            <AppSandbox
              key={appKey}
              app={activeApp}
              onOutput={handleOutput}
              onError={handleError}
              onReady={handleReady}
            />
          </div>
        )}
      </div>
    </div>
  )
}
