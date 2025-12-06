import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react'
import type { MiniApp } from '../lib/types'
import { appStorage } from '../lib/appStorage'
import { matchesAnyPattern } from '../lib/urlMatcher'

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
  // Auto-activate features
  matchedApps: MiniApp[]
  currentUrl: string | null
  updateAppTriggers: (appId: string, triggers: MiniApp['triggers']) => Promise<void>
  findMatchingApps: (url: string) => MiniApp[]
}

const AppContext = createContext<AppContextType | null>(null)

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [apps, setApps] = useState<MiniApp[]>([])
  const [activeApp, setActiveAppState] = useState<MiniApp | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [viewMode, setViewMode] = useState<ViewMode>('chat')
  const [matchedApps, setMatchedApps] = useState<MiniApp[]>([])
  const [currentUrl, setCurrentUrl] = useState<string | null>(null)
  const appsRef = useRef<MiniApp[]>([])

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
  }, [activeApp, refreshApps, setActiveApp])

  // Find apps that match a given URL
  const findMatchingApps = useCallback((url: string): MiniApp[] => {
    return appsRef.current.filter(app => {
      if (!app.triggers?.urlPatterns?.length) return false
      return matchesAnyPattern(url, app.triggers.urlPatterns)
    })
  }, [])

  // Update app triggers
  const updateAppTriggers = useCallback(async (appId: string, triggers: MiniApp['triggers']) => {
    const app = apps.find(a => a.id === appId)
    if (!app) return

    const updatedApp: MiniApp = { ...app, triggers }
    await appStorage.saveApp(updatedApp)
    await refreshApps()
  }, [apps, refreshApps])

  // Keep appsRef in sync with apps state
  useEffect(() => {
    appsRef.current = apps
  }, [apps])

  // Handle navigation events
  useEffect(() => {
    const handleNavigation = ({ url }: { url: string; tabId: string }) => {
      setCurrentUrl(url)
      const matched = findMatchingApps(url)
      setMatchedApps(matched)

      // If there's exactly one matching app with autoRun enabled, activate it
      if (matched.length === 1 && matched[0].triggers?.autoRun) {
        setActiveApp(matched[0])
      }
    }

    window.sidebarAPI?.onTabNavigated(handleNavigation)

    return () => {
      window.sidebarAPI?.removeTabNavigatedListener()
    }
  }, [findMatchingApps, setActiveApp])

  // Check for matching apps when apps list loads or current URL is known
  // This handles the case where sidebar loads on a page that has matching apps
  useEffect(() => {
    if (!isLoading && apps.length > 0) {
      window.sidebarAPI?.getCurrentUrl().then((url) => {
        if (url) {
          setCurrentUrl(url)
          const matched = findMatchingApps(url)
          setMatchedApps(matched)
        }
      })
    }
  }, [isLoading, apps.length, findMatchingApps])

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
      matchedApps,
      currentUrl,
      updateAppTriggers,
      findMatchingApps,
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
