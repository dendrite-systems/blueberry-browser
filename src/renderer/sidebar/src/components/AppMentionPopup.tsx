import React, { useEffect, useRef } from 'react'
import type { MiniApp } from '../lib/types'
import { cn } from '@common/lib/utils'

interface AppMentionPopupProps {
  apps: MiniApp[]
  selectedIndex: number
  onSelect: (app: MiniApp) => void
  position: { top: number; left: number }
  filterText: string
}

export const AppMentionPopup: React.FC<AppMentionPopupProps> = ({
  apps,
  selectedIndex,
  onSelect,
  position,
  filterText,
}) => {
  const listRef = useRef<HTMLDivElement>(null)

  // Filter apps by name
  const filteredApps = apps.filter(app =>
    app.name.toLowerCase().includes(filterText.toLowerCase())
  )

  // Scroll selected item into view
  useEffect(() => {
    const selectedElement = listRef.current?.children[selectedIndex] as HTMLElement
    selectedElement?.scrollIntoView({ block: 'nearest' })
  }, [selectedIndex])

  if (filteredApps.length === 0) {
    return (
      <div
        className="absolute z-50 bg-popover border border-border rounded-lg shadow-lg py-2 px-3 text-sm text-muted-foreground"
        style={{ bottom: position.top, left: position.left }}
      >
        No apps found
      </div>
    )
  }

  return (
    <div
      className="absolute z-50 bg-popover border border-border rounded-lg shadow-lg py-1 max-h-48 overflow-y-auto min-w-[200px]"
      style={{ bottom: position.top, left: position.left }}
      ref={listRef}
    >
      {filteredApps.map((app, index) => (
        <button
          key={app.id}
          onClick={() => onSelect(app)}
          className={cn(
            "w-full px-3 py-2 text-left flex items-center gap-2 transition-colors",
            index === selectedIndex
              ? "bg-accent text-accent-foreground"
              : "hover:bg-muted"
          )}
        >
          {app.faviconUrl ? (
            <img src={app.faviconUrl} alt="" className="w-4 h-4 rounded" />
          ) : (
            <div className="w-4 h-4 rounded bg-primary/20 flex items-center justify-center text-xs">
              {app.name[0]}
            </div>
          )}
          <div className="flex-1 min-w-0">
            <div className="text-sm font-medium truncate">{app.name}</div>
            <div className="text-xs text-muted-foreground truncate">
              {app.description}
            </div>
          </div>
        </button>
      ))}
    </div>
  )
}

// Helper to extract mentioned app names from message text
export function extractMentionedApps(text: string, apps: MiniApp[]): MiniApp[] {
  const mentioned: MiniApp[] = []
  const lowerText = text.toLowerCase()

  // Check for each app name in the text (case-insensitive)
  for (const app of apps) {
    const mentionPattern = `@${app.name.toLowerCase()}`
    if (lowerText.includes(mentionPattern)) {
      if (!mentioned.some(m => m.id === app.id)) {
        mentioned.push(app)
      }
    }
  }

  return mentioned
}

// Format app for display in message (pill style)
export const AppMentionPill: React.FC<{ app: MiniApp }> = ({ app }) => (
  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-primary/10 text-primary rounded text-sm">
    {app.faviconUrl ? (
      <img src={app.faviconUrl} alt="" className="w-3 h-3 rounded" />
    ) : null}
    @{app.name}
  </span>
)
