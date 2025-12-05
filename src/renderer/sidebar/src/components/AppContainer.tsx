import React, { useEffect, useState, useCallback } from 'react'
import { useApps } from '../contexts/AppContext'
import { appStorage } from '../lib/appStorage'
import type { MiniApp } from '../lib/types'
import { Play, X, Loader2, AlertCircle, Sparkles, Box } from 'lucide-react'

interface AppRuntime {
  dom: typeof window.sidebarAPI.domBridge
  storage: {
    get: <T = unknown>(key: string) => Promise<T | null>
    set: (key: string, value: unknown) => Promise<void>
  }
  ui: {
    setOutput: (output: unknown) => void
    setHtml: (html: string) => void
  }
}

function createAppRuntime(app: MiniApp, setOutput: (o: unknown) => void, setHtml: (h: string) => void): AppRuntime {
  return {
    dom: window.sidebarAPI.domBridge,
    storage: {
      get: <T = unknown>(key: string) => appStorage.getData<T>(app.id, key),
      set: (key: string, value: unknown) => appStorage.setData(app.id, key, value),
    },
    ui: {
      setOutput,
      setHtml,
    },
  }
}

async function executeApp(app: MiniApp, runtime: AppRuntime): Promise<unknown> {
  // Expose domBridge directly since LLM-generated scripts use it that way
  const wrappedScript = `
    return (async () => {
      ${app.script}
    })()
  `
  const fn = new Function('domBridge', 'storage', 'ui', wrappedScript)
  return await fn(runtime.dom, runtime.storage, runtime.ui)
}

export const AppContainer: React.FC = () => {
  const { activeApp, setActiveApp } = useApps()
  const [output, setOutput] = useState<unknown>(null)
  const [customHtml, setCustomHtml] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isRunning, setIsRunning] = useState(false)

  const runApp = useCallback(async (app: MiniApp) => {
    window.sidebarAPI.debugLog('[AppContainer] runApp called with:', app.name, app.id)
    window.sidebarAPI.debugLog('[AppContainer] script:', app.script)
    setIsRunning(true)
    setError(null)
    setOutput(null)
    setCustomHtml(null)

    try {
      const runtime = createAppRuntime(app, setOutput, setCustomHtml)
      window.sidebarAPI.debugLog('[AppContainer] executing app...')
      const result = await executeApp(app, runtime)
      window.sidebarAPI.debugLog('[AppContainer] result:', JSON.stringify(result))
      if (result !== undefined) {
        setOutput(result)
      }
    } catch (e) {
      window.sidebarAPI.debugLog('[AppContainer] error:', e instanceof Error ? e.message : 'Unknown error')
      setError(e instanceof Error ? e.message : 'Unknown error')
    } finally {
      setIsRunning(false)
    }
  }, [])

  // Run app when activeApp changes (including on mount)
  useEffect(() => {
    window.sidebarAPI.debugLog('[AppContainer] useEffect triggered, activeApp:', activeApp?.name, activeApp?.id)
    if (activeApp) {
      runApp(activeApp)
    }
  }, [activeApp?.id]) // Only re-run when app ID changes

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
            onClick={() => runApp(activeApp)}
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
      <div className="flex-1 overflow-auto p-4">
        {isRunning && !output && !error && (
          <div className="flex items-center justify-center py-8">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Running...</span>
            </div>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-3 p-3 bg-red-500/10 border border-red-500/20 rounded-lg">
            <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-medium text-red-500">Error</p>
              <p className="text-xs text-red-500/80 mt-0.5">{error}</p>
            </div>
          </div>
        )}

        {!error && !isRunning && (
          <>
            {activeApp.styles && (
              <style>{activeApp.styles}</style>
            )}

            {/* Render output results */}
            {output !== null && (
              <div className="app-results">
                {Array.isArray(output) ? (
                  output.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-8 text-center">
                      <div className="w-10 h-10 rounded-xl bg-muted/50 flex items-center justify-center mb-3">
                        <Box className="w-5 h-5 text-muted-foreground" />
                      </div>
                      <p className="text-sm text-muted-foreground">No results found</p>
                      <p className="text-xs text-muted-foreground/70 mt-1">Try a different page or selector</p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between mb-3">
                        <span className="text-xs font-medium text-muted-foreground">
                          {output.length} {output.length === 1 ? 'result' : 'results'}
                        </span>
                      </div>
                      {output.map((item, i) => (
                        <div
                          key={i}
                          className="group p-3 bg-muted/30 hover:bg-muted/50 rounded-xl text-sm transition-colors"
                        >
                          <div className="flex items-start gap-3">
                            <span className="flex-shrink-0 w-6 h-6 rounded-lg bg-primary/10 flex items-center justify-center text-xs font-medium text-primary">
                              {i + 1}
                            </span>
                            <span className="flex-1 min-w-0 break-words">
                              {typeof item === 'string' ? item : JSON.stringify(item)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                ) : (
                  <pre className="p-4 bg-muted/30 rounded-xl text-xs overflow-auto whitespace-pre-wrap font-mono">
                    {typeof output === 'string' ? output : JSON.stringify(output, null, 2)}
                  </pre>
                )}
              </div>
            )}

            {/* Show custom HTML if provided */}
            {customHtml && (
              <div
                className="app-content mt-4"
                dangerouslySetInnerHTML={{ __html: customHtml }}
              />
            )}
          </>
        )}
      </div>
    </div>
  )
}
