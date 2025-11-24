import React, { createContext, useContext, useEffect, useState, useCallback } from 'react'

interface TabInfo {
    id: string
    title: string
    url: string
    isActive: boolean
    groupId?: string | null
}

interface TabGroup {
    id: string
    name: string
    color?: string
    collapsed?: boolean
    tabIds: string[]
}

interface BrowserContextType {
    tabs: TabInfo[]
    groups: TabGroup[]
    activeTab: TabInfo | null
    isLoading: boolean

    // Tab management
    createTab: (url?: string) => Promise<void>
    closeTab: (tabId: string) => Promise<void>
    switchTab: (tabId: string) => Promise<void>
    refreshTabs: () => Promise<void>

    // Tab group management
    createTabGroup: (name: string, tabIds: string[], color?: string) => Promise<void>
    updateTabGroup: (groupId: string, updates: Partial<Omit<TabGroup, 'id'>>) => Promise<void>
    deleteTabGroup: (groupId: string) => Promise<void>
    refreshGroups: () => Promise<void>

    // Navigation
    navigateToUrl: (url: string) => Promise<void>
    goBack: () => Promise<void>
    goForward: () => Promise<void>
    reload: () => Promise<void>

    // Tab actions
    takeScreenshot: (tabId: string) => Promise<string | null>
    runJavaScript: (tabId: string, code: string) => Promise<any>
}

const BrowserContext = createContext<BrowserContextType | null>(null)

export const useBrowser = () => {
    const context = useContext(BrowserContext)
    if (!context) {
        throw new Error('useBrowser must be used within a BrowserProvider')
    }
    return context
}

export const BrowserProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [tabs, setTabs] = useState<TabInfo[]>([])
    const [groups, setGroups] = useState<TabGroup[]>([])
    const [isLoading, setIsLoading] = useState(false)

    const activeTab = tabs.find(tab => tab.isActive) || null

    const refreshTabs = useCallback(async () => {
        try {
            const tabsData = await window.topBarAPI.getTabs()
            setTabs(tabsData)
        } catch (error) {
            console.error('Failed to refresh tabs:', error)
        }
    }, [])

    // Load tabs on mount and listen for updates
    useEffect(() => {
        // Initial load
        refreshTabs()

        // Listen for tab updates from main process
        const handleTabsUpdated = () => {
            refreshTabs()
        }

        window.electron.ipcRenderer.on('tabs-updated', handleTabsUpdated)

        return () => {
            window.electron.ipcRenderer.removeListener('tabs-updated', handleTabsUpdated)
        }
    }, [refreshTabs])

    const refreshGroups = useCallback(async () => {
        try {
            const groupsData = await window.electron.ipcRenderer.invoke('get-tab-groups')
            setGroups(groupsData)
        } catch (error) {
            console.error('Failed to refresh groups:', error)
        }
    }, [])

    // Load groups on mount and listen for updates
    useEffect(() => {
        // Initial load
        refreshGroups()

        // Listen for group updates from main process
        const handleGroupsUpdated = () => {
            refreshGroups()
        }

        window.electron.ipcRenderer.on('groups-updated', handleGroupsUpdated)

        return () => {
            window.electron.ipcRenderer.removeListener('groups-updated', handleGroupsUpdated)
        }
    }, [refreshGroups])

    const createTab = useCallback(async (url?: string) => {
        setIsLoading(true)
        try {
            await window.topBarAPI.createTab(url)
            await refreshTabs()
        } catch (error) {
            console.error('Failed to create tab:', error)
        } finally {
            setIsLoading(false)
        }
    }, [refreshTabs])

    const closeTab = useCallback(async (tabId: string) => {
        setIsLoading(true)
        try {
            await window.topBarAPI.closeTab(tabId)
            await refreshTabs()
        } catch (error) {
            console.error('Failed to close tab:', error)
        } finally {
            setIsLoading(false)
        }
    }, [refreshTabs])

    const switchTab = useCallback(async (tabId: string) => {
        setIsLoading(true)
        try {
            await window.topBarAPI.switchTab(tabId)
            await refreshTabs()
        } catch (error) {
            console.error('Failed to switch tab:', error)
        } finally {
            setIsLoading(false)
        }
    }, [refreshTabs])

    const createTabGroup = useCallback(async (name: string, tabIds: string[], color?: string) => {
        try {
            await window.electron.ipcRenderer.invoke('create-tab-group', name, tabIds, color)
            await refreshGroups()
            await refreshTabs()
        } catch (error) {
            console.error('Failed to create tab group:', error)
        }
    }, [refreshGroups, refreshTabs])

    const updateTabGroup = useCallback(async (groupId: string, updates: Partial<Omit<TabGroup, 'id'>>) => {
        try {
            await window.electron.ipcRenderer.invoke('update-tab-group', groupId, updates)
            await refreshGroups()
            await refreshTabs()
        } catch (error) {
            console.error('Failed to update tab group:', error)
        }
    }, [refreshGroups, refreshTabs])

    const deleteTabGroup = useCallback(async (groupId: string) => {
        try {
            await window.electron.ipcRenderer.invoke('delete-tab-group', groupId)
            await refreshGroups()
            await refreshTabs()
        } catch (error) {
            console.error('Failed to delete tab group:', error)
        }
    }, [refreshGroups, refreshTabs])

    const navigateToUrl = useCallback(async (url: string) => {
        if (!activeTab) return

        setIsLoading(true)
        try {
            await window.topBarAPI.navigateTab(activeTab.id, url)
            // Wait a bit for navigation to start, then refresh tabs to get updated URL
            setTimeout(() => refreshTabs(), 500)
        } catch (error) {
            console.error('Failed to navigate:', error)
        } finally {
            setIsLoading(false)
        }
    }, [activeTab, refreshTabs])

    const goBack = useCallback(async () => {
        if (!activeTab) return

        try {
            await window.topBarAPI.goBack(activeTab.id)
            setTimeout(() => refreshTabs(), 500)
        } catch (error) {
            console.error('Failed to go back:', error)
        }
    }, [activeTab, refreshTabs])

    const goForward = useCallback(async () => {
        if (!activeTab) return

        try {
            await window.topBarAPI.goForward(activeTab.id)
            setTimeout(() => refreshTabs(), 500)
        } catch (error) {
            console.error('Failed to go forward:', error)
        }
    }, [activeTab, refreshTabs])

    const reload = useCallback(async () => {
        if (!activeTab) return

        try {
            await window.topBarAPI.reload(activeTab.id)
            setTimeout(() => refreshTabs(), 500)
        } catch (error) {
            console.error('Failed to reload:', error)
        }
    }, [activeTab, refreshTabs])

    const takeScreenshot = useCallback(async (tabId: string) => {
        try {
            return await window.topBarAPI.tabScreenshot(tabId)
        } catch (error) {
            console.error('Failed to take screenshot:', error)
            return null
        }
    }, [])

    const runJavaScript = useCallback(async (tabId: string, code: string) => {
        try {
            return await window.topBarAPI.tabRunJs(tabId, code)
        } catch (error) {
            console.error('Failed to run JavaScript:', error)
            return null
        }
    }, [])

    useEffect(() => {
        refreshTabs()
        refreshGroups()
    }, [refreshTabs, refreshGroups])

    const value: BrowserContextType = {
        tabs,
        groups,
        activeTab,
        isLoading,
        createTab,
        closeTab,
        switchTab,
        refreshTabs,
        createTabGroup,
        updateTabGroup,
        deleteTabGroup,
        refreshGroups,
        navigateToUrl,
        goBack,
        goForward,
        reload,
        takeScreenshot,
        runJavaScript
    }

    return (
        <BrowserContext.Provider value={value}>
            {children}
        </BrowserContext.Provider>
    )
}


