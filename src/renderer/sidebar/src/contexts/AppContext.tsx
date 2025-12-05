import React, { createContext, useContext, useState, useEffect, useCallback } from 'react'
import type { MiniApp } from '../lib/types'
import { appStorage } from '../lib/appStorage'

export type ViewMode = 'chat' | 'app'

interface AppContextType {
  apps: MiniApp[]
  activeApp: MiniApp | null
  isLoading: boolean
  viewMode: ViewMode
  setViewMode: (mode: ViewMode) => void
  setActiveApp: (app: MiniApp | null) => void
  saveApp: (app: MiniApp) => Promise<void>
  deleteApp: (id: string) => Promise<void>
  refreshApps: () => Promise<void>
}

const AppContext = createContext<AppContextType | null>(null)

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [apps, setApps] = useState<MiniApp[]>([])
  const [activeApp, setActiveAppState] = useState<MiniApp | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [viewMode, setViewMode] = useState<ViewMode>('chat')

  // Auto-switch to app view when an app becomes active
  const setActiveApp = useCallback((app: MiniApp | null) => {
    setActiveAppState(app)
    if (app) {
      setViewMode('app')
    }
  }, [])

  const refreshApps = useCallback(async () => {
    try {
      const allApps = await appStorage.getAllApps()
      setApps(allApps.sort((a, b) => b.createdAt - a.createdAt))
    } catch (error) {
      console.error('Failed to load apps:', error)
    } finally {
      setIsLoading(false)
    }
  }, [])

  const saveApp = useCallback(async (app: MiniApp) => {
    await appStorage.saveApp(app)
    await refreshApps()
  }, [refreshApps])

  const deleteApp = useCallback(async (id: string) => {
    await appStorage.deleteApp(id)
    if (activeApp?.id === id) {
      setActiveApp(null)
    }
    await refreshApps()
  }, [activeApp, refreshApps])

  useEffect(() => {
    refreshApps()
  }, [refreshApps])

  return (
    <AppContext.Provider value={{
      apps,
      activeApp,
      isLoading,
      viewMode,
      setViewMode,
      setActiveApp,
      saveApp,
      deleteApp,
      refreshApps,
    }}>
      {children}
    </AppContext.Provider>
  )
}

export function useApps() {
  const ctx = useContext(AppContext)
  if (!ctx) {
    throw new Error('useApps must be used within AppProvider')
  }
  return ctx
}
