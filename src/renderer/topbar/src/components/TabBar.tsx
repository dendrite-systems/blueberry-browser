import React from 'react'
import { Plus, X, ChevronDown, ChevronRight } from 'lucide-react'
import { useBrowser } from '../contexts/BrowserContext'
import { Favicon } from '../components/Favicon'
import { TabBarButton } from '../components/TabBarButton'
import { cn } from '@common/lib/utils'

interface TabGroup {
    id: string
    name: string
    color?: string
    collapsed?: boolean
    tabIds: string[]
}

interface TabItemProps {
    id: string
    title: string
    favicon?: string | null
    isActive: boolean
    isPinned?: boolean
    groupColor?: string
    onClose: () => void
    onActivate: () => void
}

interface TabGroupHeaderProps {
    group: TabGroup
    onToggleCollapse: () => void
}

const TabGroupHeader: React.FC<TabGroupHeaderProps> = ({ group, onToggleCollapse }) => {
    return (
        <div className="py-1 px-0.5 flex items-center">
            <button
                onClick={onToggleCollapse}
                className="flex items-center gap-1 px-2 h-6 rounded-md text-xs
                         text-muted-foreground hover:bg-muted/50 dark:hover:bg-muted/30
                         transition-colors app-region-no-drag"
            >
                {group.collapsed ? (
                    <ChevronRight className="size-3" />
                ) : (
                    <ChevronDown className="size-3" />
                )}
                <div
                    className="size-2 rounded-full"
                    style={{ backgroundColor: group.color || '#3b82f6' }}
                />
                <span className="font-medium">{group.name}</span>
                <span className="text-muted-foreground">({group.tabIds.length})</span>
            </button>
        </div>
    )
}

const TabItem: React.FC<TabItemProps> = ({
    title,
    favicon,
    isActive,
    isPinned = false,
    groupColor,
    onClose,
    onActivate
}) => {
    const baseClassName = cn(
        "relative flex items-center h-8 pl-2 pr-1.5 select-none rounded-md",
        "text-primary group/tab transition-all duration-200 cursor-pointer",
        "app-region-no-drag", // Make tabs clickable
        isActive
            ? "bg-background shadow-tab dark:bg-secondary dark:shadow-none"
            : "bg-transparent hover:bg-muted/50 dark:hover:bg-muted/30",
        isPinned ? "w-8 !px-0 justify-center" : ""
    )

    return (
        <div className="py-1 px-0.5 relative">
            {/* Group indicator - vertical bar */}
            {groupColor && (
                <div
                    className="absolute left-0 top-2 bottom-2 w-0.5 rounded-full"
                    style={{ backgroundColor: groupColor }}
                />
            )}
            <div
                className={baseClassName}
                onClick={() => !isActive && onActivate()}
            >
                {/* Favicon */}
                <div className={cn(!isPinned && "mr-2")}>
                    <Favicon src={favicon} />
                </div>

                {/* Title (hide for pinned tabs) */}
                {!isPinned && (
                    <span className="text-xs truncate max-w-[200px] flex-1">
                        {title || 'New Tab'}
                    </span>
                )}

                {/* Close button (shows on hover) */}
                {!isPinned && (
                    <div
                        onClick={(e) => {
                            e.stopPropagation()
                            onClose()
                        }}
                        className={cn(
                            "flex-shrink-0 p-1 rounded-md transition-opacity",
                            "hover:bg-muted dark:hover:bg-muted/50",
                            "opacity-0 group-hover/tab:opacity-100",
                            isActive && "opacity-100"
                        )}
                    >
                        <X className="size-3 text-primary dark:text-primary" />
                    </div>
                )}
            </div>
        </div>
    )
}

export const TabBar: React.FC = () => {
    const { tabs, groups, createTab, closeTab, switchTab, updateTabGroup, isLoading } = useBrowser()

    const handleCreateTab = () => {
        createTab('https://www.google.com')
    }

    // Extract favicon from URL (simplified - you might want to improve this)
    const getFavicon = (url: string) => {
        try {
            const domain = new URL(url).hostname
            return `https://www.google.com/s2/favicons?domain=${domain}&sz=32`
        } catch {
            return null
        }
    }

    const toggleGroupCollapse = (groupId: string, currentCollapsed: boolean) => {
        updateTabGroup(groupId, { collapsed: !currentCollapsed })
    }

    // Organize tabs by group
    const ungroupedTabs = tabs.filter(tab => !tab.groupId)
    const groupedSections = groups.map(group => ({
        group,
        tabs: tabs.filter(tab => tab.groupId === group.id)
    }))

    return (
        <div className="flex-1 overflow-x-hidden flex items-center">
            {/* macOS traffic lights spacing */}
            <div className="pl-20" />

            {/* Tabs */}
            <div className="flex-1 overflow-x-auto flex">
                {/* Ungrouped tabs first */}
                {ungroupedTabs.map(tab => (
                    <TabItem
                        key={tab.id}
                        id={tab.id}
                        title={tab.title}
                        favicon={getFavicon(tab.url)}
                        isActive={tab.isActive}
                        onClose={() => closeTab(tab.id)}
                        onActivate={() => switchTab(tab.id)}
                    />
                ))}

                {/* Grouped tabs */}
                {groupedSections.map(({ group, tabs: groupTabs }) => (
                    <React.Fragment key={group.id}>
                        <TabGroupHeader
                            group={group}
                            onToggleCollapse={() => toggleGroupCollapse(group.id, group.collapsed || false)}
                        />
                        {!group.collapsed && groupTabs.map(tab => (
                            <TabItem
                                key={tab.id}
                                id={tab.id}
                                title={tab.title}
                                favicon={getFavicon(tab.url)}
                                isActive={tab.isActive}
                                groupColor={group.color}
                                onClose={() => closeTab(tab.id)}
                                onActivate={() => switchTab(tab.id)}
                            />
                        ))}
                    </React.Fragment>
                ))}
            </div>

            {/* Add Tab Button */}
            <div className="pl-1 pr-2">
                <TabBarButton
                    Icon={Plus}
                    onClick={handleCreateTab}
                />
            </div>
        </div>
    )
}

