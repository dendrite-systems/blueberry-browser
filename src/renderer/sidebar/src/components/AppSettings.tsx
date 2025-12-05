import React, { useState } from 'react'
import type { MiniApp } from '../lib/types'
import { useApps } from '../contexts/AppContext'
import { X, Plus, Zap, Link, Trash2 } from 'lucide-react'

interface AppSettingsProps {
  app: MiniApp
  onClose: () => void
}

export const AppSettings: React.FC<AppSettingsProps> = ({ app, onClose }) => {
  const { updateAppTriggers, currentUrl } = useApps()
  const [urlPatterns, setUrlPatterns] = useState<string[]>(
    app.triggers?.urlPatterns || []
  )
  const [autoRun, setAutoRun] = useState(app.triggers?.autoRun || false)
  const [newPattern, setNewPattern] = useState('')

  const handleSave = async () => {
    await updateAppTriggers(app.id, { urlPatterns, autoRun })
    onClose()
  }

  const addPattern = () => {
    const pattern = newPattern.trim()
    if (pattern && !urlPatterns.includes(pattern)) {
      setUrlPatterns([...urlPatterns, pattern])
      setNewPattern('')
    }
  }

  const removePattern = (index: number) => {
    setUrlPatterns(urlPatterns.filter((_, i) => i !== index))
  }

  const addCurrentUrl = () => {
    if (currentUrl) {
      try {
        const url = new URL(currentUrl)
        // Create a pattern from current URL: hostname + pathname with wildcard
        const pattern = `${url.hostname}${url.pathname}*`
        if (!urlPatterns.includes(pattern)) {
          setUrlPatterns([...urlPatterns, pattern])
        }
      } catch {
        // Invalid URL
      }
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
      <div className="bg-background border border-border rounded-xl shadow-xl w-full max-w-md">
        <div className="flex items-center justify-between p-4 border-b border-border">
          <div className="flex items-center gap-2">
            {app.faviconUrl && (
              <img src={app.faviconUrl} alt="" className="w-5 h-5 rounded" />
            )}
            <h3 className="font-semibold text-foreground">{app.name}</h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-4 space-y-4">
          {/* Auto-run toggle */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Zap size={16} className="text-primary" />
              <span className="text-sm font-medium">Auto-run on match</span>
            </div>
            <button
              onClick={() => setAutoRun(!autoRun)}
              className={`
                relative w-11 h-6 rounded-full transition-colors
                ${autoRun ? 'bg-primary' : 'bg-muted'}
              `}
            >
              <span
                className={`
                  absolute top-1 w-4 h-4 rounded-full bg-white shadow transition-transform
                  ${autoRun ? 'translate-x-6' : 'translate-x-1'}
                `}
              />
            </button>
          </div>
          <p className="text-xs text-muted-foreground -mt-2">
            When enabled, this app will automatically start when you visit a matching page.
          </p>

          {/* URL Patterns */}
          <div>
            <div className="flex items-center gap-2 mb-2">
              <Link size={16} className="text-primary" />
              <span className="text-sm font-medium">URL Patterns</span>
            </div>
            <p className="text-xs text-muted-foreground mb-3">
              App will match pages whose URL contains any of these patterns.
              Use <code className="bg-muted px-1 rounded">*</code> as wildcard.
            </p>

            {/* Pattern list */}
            <div className="space-y-2 mb-3">
              {urlPatterns.length === 0 ? (
                <p className="text-xs text-muted-foreground italic">
                  No patterns configured. App won&apos;t auto-activate.
                </p>
              ) : (
                urlPatterns.map((pattern, index) => (
                  <div
                    key={index}
                    className="flex items-center gap-2 bg-muted/50 rounded-lg px-3 py-2"
                  >
                    <code className="flex-1 text-xs font-mono truncate">
                      {pattern}
                    </code>
                    <button
                      onClick={() => removePattern(index)}
                      className="p-1 rounded hover:bg-background text-muted-foreground hover:text-red-500"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))
              )}
            </div>

            {/* Add pattern input */}
            <div className="flex gap-2">
              <input
                type="text"
                value={newPattern}
                onChange={(e) => setNewPattern(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addPattern()}
                placeholder="e.g., linkedin.com/in/*"
                className="flex-1 text-sm px-3 py-2 rounded-lg bg-muted/50 border border-border focus:outline-none focus:ring-2 focus:ring-primary/50"
              />
              <button
                onClick={addPattern}
                disabled={!newPattern.trim()}
                className="px-3 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Plus size={16} />
              </button>
            </div>

            {/* Add current URL button */}
            {currentUrl && (
              <button
                onClick={addCurrentUrl}
                className="mt-2 text-xs text-primary hover:underline flex items-center gap-1"
              >
                <Plus size={12} />
                Add pattern from current page
              </button>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2 p-4 border-t border-border">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm rounded-lg hover:bg-muted text-muted-foreground"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            className="px-4 py-2 text-sm rounded-lg bg-primary text-primary-foreground hover:bg-primary/90"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  )
}
