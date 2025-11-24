import { ipcMain, WebContents } from "electron";
import type { Window } from "./Window";

export class EventManager {
  private mainWindow: Window;
  private readonly handlers = [
    'create-tab', 'close-tab', 'switch-tab', 'get-tabs',
    'toggle-sidebar', 'sidebar-ready', 'send-chat-message',
    'get-page-text', 'get-selection',
    'dark-mode-changed',
    'track-query', 'end-session', 'get-current-session', 
    'get-recommendations', 'get-insights', 'export-markdown',
    'restore-context', 'load-contexts',
    'create-tab-group', 'update-tab-group', 'delete-tab-group',
    'get-tab-groups', 'add-tabs-to-group', 'remove-tabs-from-group',
  ];

  constructor(mainWindow: Window) {
    this.mainWindow = mainWindow;
    this.removeOldHandlers();
    this.setupEventHandlers();
  }

  /**
   * Remove existing IPC handlers before re-registration
   */
  private removeOldHandlers(): void {
    this.handlers.forEach(handler => {
      try {
        ipcMain.removeHandler(handler);
      } catch (e) {
        // Handler doesn't exist, that's fine
      }
    });
  }

  private setupEventHandlers(): void {
    // Tab management events
    this.handleTabEvents();

    // Sidebar events
    this.handleSidebarEvents();

    // Page content events
    this.handlePageContentEvents();

    // Dark mode events
    this.handleDarkModeEvents();

    // Debug events
    this.handleDebugEvents();

    // Context memory events
    this.handleContextMemoryEvents();

    // Tab group events
    this.handleTabGroupEvents();
  }

  private handleTabEvents(): void {
    // Create new tab
    ipcMain.handle("create-tab", (_, url?: string) => {
      const newTab = this.mainWindow.createTab(url);
      return { id: newTab.id, title: newTab.title, url: newTab.url };
    });

    // Close tab
    ipcMain.handle("close-tab", (_, id: string) => {
      this.mainWindow.closeTab(id);
    });

    // Switch tab
    ipcMain.handle("switch-tab", (_, id: string) => {
      this.mainWindow.switchActiveTab(id);
    });

    // Get tabs
    ipcMain.handle("get-tabs", () => {
      const activeTabId = this.mainWindow.activeTab?.id;
      return this.mainWindow.allTabs.map((tab) => ({
        id: tab.id,
        title: tab.title,
        url: tab.url,
        isActive: activeTabId === tab.id,
        groupId: tab.groupId,
      }));
    });

    // Navigation (for compatibility with existing code)
    ipcMain.handle("navigate-to", (_, url: string) => {
      if (this.mainWindow.activeTab) {
        this.mainWindow.activeTab.loadURL(url);
      }
    });

    ipcMain.handle("navigate-tab", async (_, tabId: string, url: string) => {
      const tab = this.mainWindow.getTab(tabId);
      if (tab) {
        await tab.loadURL(url);
        return true;
      }
      return false;
    });

    ipcMain.handle("go-back", () => {
      if (this.mainWindow.activeTab) {
        this.mainWindow.activeTab.goBack();
      }
    });

    ipcMain.handle("go-forward", () => {
      if (this.mainWindow.activeTab) {
        this.mainWindow.activeTab.goForward();
      }
    });

    ipcMain.handle("reload", () => {
      if (this.mainWindow.activeTab) {
        this.mainWindow.activeTab.reload();
      }
    });

    // Tab-specific navigation handlers
    ipcMain.handle("tab-go-back", (_, tabId: string) => {
      const tab = this.mainWindow.getTab(tabId);
      if (tab) {
        tab.goBack();
        return true;
      }
      return false;
    });

    ipcMain.handle("tab-go-forward", (_, tabId: string) => {
      const tab = this.mainWindow.getTab(tabId);
      if (tab) {
        tab.goForward();
        return true;
      }
      return false;
    });

    ipcMain.handle("tab-reload", (_, tabId: string) => {
      const tab = this.mainWindow.getTab(tabId);
      if (tab) {
        tab.reload();
        return true;
      }
      return false;
    });

    ipcMain.handle("tab-screenshot", async (_, tabId: string) => {
      const tab = this.mainWindow.getTab(tabId);
      if (tab) {
        const image = await tab.screenshot();
        return image.toDataURL();
      }
      return null;
    });

    ipcMain.handle("tab-run-js", async (_, tabId: string, code: string) => {
      const tab = this.mainWindow.getTab(tabId);
      if (tab) {
        return await tab.runJs(code);
      }
      return null;
    });

    // Tab info
    ipcMain.handle("get-active-tab-info", () => {
      const activeTab = this.mainWindow.activeTab;
      if (activeTab) {
        return {
          id: activeTab.id,
          url: activeTab.url,
          title: activeTab.title,
          canGoBack: activeTab.webContents.canGoBack(),
          canGoForward: activeTab.webContents.canGoForward(),
        };
      }
      return null;
    });
  }

  private handleSidebarEvents(): void {
    // Toggle sidebar
    ipcMain.handle("toggle-sidebar", () => {
      this.mainWindow.sidebar.toggle();
      this.mainWindow.updateAllBounds();
      return true;
    });

    // Chat message
    ipcMain.handle("sidebar-chat-message", async (_, request) => {
      // The LLMClient now handles getting the screenshot and context directly
      await this.mainWindow.sidebar.client.sendChatMessage(request);
    });

    // Clear chat
    ipcMain.handle("sidebar-clear-chat", () => {
      this.mainWindow.sidebar.client.clearMessages();
      return true;
    });

    // Get messages
    ipcMain.handle("sidebar-get-messages", () => {
      return this.mainWindow.sidebar.client.getMessages();
    });
  }

  private handlePageContentEvents(): void {
    // Get page content
    ipcMain.handle("get-page-content", async () => {
      if (this.mainWindow.activeTab) {
        try {
          return await this.mainWindow.activeTab.getTabHtml();
        } catch (error) {
          console.error("Error getting page content:", error);
          return null;
        }
      }
      return null;
    });

    // Get page text
    ipcMain.handle("get-page-text", async () => {
      if (this.mainWindow.activeTab) {
        try {
          return await this.mainWindow.activeTab.getTabText();
        } catch (error) {
          console.error("Error getting page text:", error);
          return null;
        }
      }
      return null;
    });

    // Get current URL
    ipcMain.handle("get-current-url", () => {
      if (this.mainWindow.activeTab) {
        return this.mainWindow.activeTab.url;
      }
      return null;
    });
  }

  private handleDarkModeEvents(): void {
    // Dark mode broadcasting
    ipcMain.on("dark-mode-changed", (event, isDarkMode) => {
      this.broadcastDarkMode(event.sender, isDarkMode);
    });
  }

  private handleDebugEvents(): void {
    // Ping test
    ipcMain.on("ping", () => console.log("pong"));
  }

  private handleContextMemoryEvents(): void {
    // Track chat query in session
    ipcMain.on("track-query", (_, query: string) => {
      this.mainWindow.sessionTracker.trackQuery(query);
    });

    // End current session
    ipcMain.handle("end-session", async () => {
      await this.mainWindow.sessionTracker.endSession();
      return true;
    });

    // Get current session info
    ipcMain.handle("get-current-session", () => {
      return this.mainWindow.sessionTracker.getCurrentSession();
    });

    // Get recommendations for current workspace
    ipcMain.handle("get-recommendations", async () => {
      const recommendations = await this.mainWindow.sidebar.client.getRecommendations();
      console.log('[get-recommendations] Returning:', recommendations.length, 'recommendations');
      return recommendations;
    });

    // Get insights about browsing patterns
    ipcMain.handle("get-insights", async (_, forceRefresh: boolean = false) => {
      const insights = await this.mainWindow.sidebar.client.getInsights(forceRefresh);
      console.log('[get-insights] Returning:', insights.length, 'insights');
      return insights;
    });

    // Export markdown
    ipcMain.handle("export-markdown", async (_, data: any, saveToFile: boolean) => {
      return this.mainWindow.sidebar.client.exportMarkdown(data, saveToFile);
    });

    // Restore context by ID
    ipcMain.handle("restore-context", async (_, contextId: string) => {
      return this.mainWindow.sidebar.client.restoreContext(contextId);
    });

    // Load contexts for UI
    ipcMain.handle("load-contexts", async (_, limit?: number) => {
      const contexts = await this.mainWindow.sidebar.client.listRecentContexts(limit || 20);
      console.log('[load-contexts] Returning:', contexts.length, 'contexts');
      return contexts;
    });
  }

  private handleTabGroupEvents(): void {
    // Create tab group
    ipcMain.handle("create-tab-group", (_, name: string, tabIds: string[], color?: string) => {
      const group = this.mainWindow.createTabGroup(name, tabIds, color);
      return {
        id: group.id,
        name: group.name,
        color: group.color,
        collapsed: group.collapsed,
        tabIds: group.tabIds,
      };
    });

    // Update tab group
    ipcMain.handle("update-tab-group", (_, groupId: string, updates: any) => {
      const success = this.mainWindow.updateTabGroup(groupId, updates);
      if (!success) {
        return { error: 'Group not found' };
      }
      const group = this.mainWindow.getTabGroup(groupId);
      return group;
    });

    // Delete tab group
    ipcMain.handle("delete-tab-group", (_, groupId: string) => {
      const success = this.mainWindow.deleteTabGroup(groupId);
      return { success };
    });

    // Get all tab groups
    ipcMain.handle("get-tab-groups", () => {
      return this.mainWindow.getAllTabGroups();
    });

    // Add tabs to group
    ipcMain.handle("add-tabs-to-group", (_, groupId: string, tabIds: string[]) => {
      const success = this.mainWindow.addTabsToGroup(groupId, tabIds);
      if (!success) {
        return { error: 'Group not found' };
      }
      const group = this.mainWindow.getTabGroup(groupId);
      return group;
    });

    // Remove tabs from group
    ipcMain.handle("remove-tabs-from-group", (_, groupId: string, tabIds: string[]) => {
      const success = this.mainWindow.removeTabsFromGroup(groupId, tabIds);
      return { success };
    });
  }

  private broadcastDarkMode(sender: WebContents, isDarkMode: boolean): void {
    // Send to topbar
    if (this.mainWindow.topBar.view.webContents !== sender) {
      this.mainWindow.topBar.view.webContents.send(
        "dark-mode-updated",
        isDarkMode
      );
    }

    // Send to sidebar
    if (this.mainWindow.sidebar.view.webContents !== sender) {
      this.mainWindow.sidebar.view.webContents.send(
        "dark-mode-updated",
        isDarkMode
      );
    }

    // Send to all tabs
    this.mainWindow.allTabs.forEach((tab) => {
      if (tab.webContents !== sender) {
        tab.webContents.send("dark-mode-updated", isDarkMode);
      }
    });
  }

  // Clean up event listeners
  public cleanup(): void {
    ipcMain.removeAllListeners();
  }
}
