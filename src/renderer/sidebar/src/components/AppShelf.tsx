import React, { useState } from 'react'
import { useApps } from '../contexts/AppContext'
import { Sparkles, X, Globe, Settings } from 'lucide-react'
import { AppSettings } from './AppSettings'
import type { MiniApp } from '../lib/types'

export const AppShelf: React.FC = () => {
  const { apps, activeApp, setActiveApp, deleteApp, isLoading } = useApps()
  const [settingsApp, setSettingsApp] = useState<MiniApp | null>(null)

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

          return (
            <div
              key={app.id}
              onClick={() => setActiveApp(isActive ? null : app)}
              className={`
                group relative flex items-center gap-2 pl-2 pr-2 py-1.5 rounded-full text-xs
                transition-all duration-200 cursor-pointer
                ${isActive
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'bg-muted/50 hover:bg-muted text-foreground'
                }
              `}
              title={app.description}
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
