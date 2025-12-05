import React from 'react'
import { useApps } from '../contexts/AppContext'

export const MatchedAppsBar: React.FC = () => {
  const { matchedApps, setActiveApp } = useApps()

  // Don't show if no matched apps
  if (matchedApps.length === 0) return null

  return (
    <div className="bg-primary/10 border-b border-primary/20 px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-primary font-medium truncate">
          {matchedApps.length === 1
            ? `"${matchedApps[0].name}" matches this page`
            : `${matchedApps.length} apps match this page`}
        </span>
        <div className="flex gap-1">
          {matchedApps.slice(0, 2).map((app) => (
            <button
              key={app.id}
              onClick={() => setActiveApp(app)}
              className="text-xs bg-primary text-primary-foreground px-2 py-1 rounded hover:bg-primary/90 transition-colors"
            >
              {matchedApps.length === 1 ? 'Run' : app.name.slice(0, 10)}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
