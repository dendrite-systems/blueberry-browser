import React, { useEffect, useState } from 'react'
import { useApps } from '../contexts/AppContext'
import { Sparkles, X, Globe, Settings } from 'lucide-react'
import { AppSettings } from './AppSettings'
import type { MiniApp } from '../lib/types'

export const AppShelf: React.FC = () => {
  const { apps, activeApp, setActiveApp, deleteApp, isLoading } = useApps()
  const [currentOrigin, setCurrentOrigin] = useState<string | null>(null)
  const [settingsApp, setSettingsApp] = useState<MiniApp | null>(null)

  // Track the current tab's origin to enable/disable apps
  useEffect(() => {
    const updateOrigin = async () => {
      const url = await window.sidebarAPI.getCurrentUrl()
      if (url) {
        try {
          setCurrentOrigin(new URL(url).origin)
        } catch {
          setCurrentOrigin(null)
        }
      }
    }

    updateOrigin()
    // Poll for URL changes since we don't have a proper event
    const interval = setInterval(updateOrigin, 2000)
    return () => clearInterval(interval)
  }, [])

  if (isLoading || apps.length === 0) {
    return null
  }

  return (
    <div className="border-b border-border px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-2">
        <Sparkles size={12} />
        <span>Your Apps</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {apps.map((app) => {
          const isActive = activeApp?.id === app.id
          // Check if app matches current site
          const appOrigin = app.originUrl ? new URL(app.originUrl).origin : null
          const isMatchingSite = !appOrigin || appOrigin === currentOrigin
          const isDisabled = !isMatchingSite

          return (
            <div
              key={app.id}
              onClick={() => !isDisabled && setActiveApp(isActive ? null : app)}
              className={`
                group relative flex items-center gap-2 pl-2 pr-2 py-1.5 rounded-full text-xs
                transition-all duration-200
                ${isDisabled
                  ? 'opacity-40 cursor-not-allowed'
                  : 'cursor-pointer'
                }
                ${isActive
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : isDisabled
                    ? 'bg-muted/30 text-muted-foreground'
                    : 'bg-muted/50 hover:bg-muted text-foreground'
                }
              `}
              title={isDisabled ? `Only works on ${appOrigin}` : app.description}
            >
              {/* Favicon or default icon */}
              {app.faviconUrl ? (
                <img
                  src={app.faviconUrl}
                  alt=""
                  className="w-4 h-4 rounded-sm"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none'
                  }}
                />
              ) : (
                <Globe size={14} className="text-muted-foreground" />
              )}

              <span className="max-w-[100px] truncate font-medium">{app.name}</span>

              <button
                onClick={(e) => {
                  e.stopPropagation()
                  setSettingsApp(app)
                }}
                className={`
                  p-0.5 rounded-full transition-all
                  ${isActive
                    ? 'hover:bg-primary-foreground/20 text-primary-foreground/70 hover:text-primary-foreground'
                    : 'opacity-0 group-hover:opacity-100 hover:bg-background text-muted-foreground hover:text-foreground'
                  }
                `}
                title="App settings"
              >
                <Settings size={12} />
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  deleteApp(app.id)
                }}
                className={`
                  p-0.5 rounded-full transition-all
                  ${isActive
                    ? 'hover:bg-primary-foreground/20 text-primary-foreground/70 hover:text-primary-foreground'
                    : 'opacity-0 group-hover:opacity-100 hover:bg-background text-muted-foreground hover:text-foreground'
                  }
                `}
                title="Delete app"
              >
                <X size={12} />
              </button>
            </div>
          )
        })}
      </div>

      {/* Settings Modal */}
      {settingsApp && (
        <AppSettings app={settingsApp} onClose={() => setSettingsApp(null)} />
      )}
    </div>
  )
}
