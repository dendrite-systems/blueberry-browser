import { BaseWindow, shell } from "electron";
import { Tab } from "./Tab";
import { TopBar } from "./TopBar";
import { SideBar } from "./SideBar";
import { SessionTracker } from "./SessionTracker";
import { DataManager } from "./DataManager";

export interface TabGroup {
  id: string;
  name: string;
  color?: string;
  collapsed?: boolean;
  tabIds: string[];
}

export class Window {
  private _baseWindow: BaseWindow;
  private tabsMap: Map<string, Tab> = new Map();
  private tabGroups: Map<string, TabGroup> = new Map();
  private activeTabId: string | null = null;
  private tabCounter: number = 0;
  private groupCounter: number = 0;
  private _topBar: TopBar;
  private _sideBar: SideBar;
  private _sessionTracker: SessionTracker;

  constructor() {
    // Create the browser window.
    this._baseWindow = new BaseWindow({
      width: 1000,
      height: 800,
      show: true,
      autoHideMenuBar: false,
      titleBarStyle: "hidden",
      ...(process.platform !== "darwin" ? { titleBarOverlay: true } : {}),
      trafficLightPosition: { x: 15, y: 13 },
    });

    this._baseWindow.setMinimumSize(1000, 800);

    this._topBar = new TopBar(this._baseWindow);
    this._sideBar = new SideBar(this._baseWindow);

    // Initialize session tracker
    const dataManager = new DataManager();
    this._sessionTracker = new SessionTracker(dataManager);
    
    // Give session tracker access to tabs for content extraction
    this._sessionTracker.setTabRetriever((id: string) => this.getTab(id) || undefined);

    // Set the window reference on the LLM client to avoid circular dependency
    this._sideBar.client.setWindow(this);

    // Set up window resize handler
    this._baseWindow.on("resize", () => {
      this.updateTabBounds();
      this._topBar.updateBounds();
      this._sideBar.updateBounds();
      // Notify renderer of resize through active tab
      const bounds = this._baseWindow.getBounds();
      if (this.activeTab) {
        this.activeTab.webContents.send("window-resized", {
          width: bounds.width,
          height: bounds.height,
        });
      }
    });

    // Handle external link opening
    this.tabsMap.forEach((tab) => {
      tab.webContents.setWindowOpenHandler((details) => {
        shell.openExternal(details.url);
        return { action: "deny" };
      });
    });

    this.setupEventListeners();
  }

  private setupEventListeners(): void {
    this._baseWindow.on("closed", () => {
      // Clean up all tabs when window is closed
      this.tabsMap.forEach((tab) => tab.destroy());
      this.tabsMap.clear();
    });
  }

  // Getters
  get window(): BaseWindow {
    return this._baseWindow;
  }

  get activeTab(): Tab | null {
    if (this.activeTabId) {
      return this.tabsMap.get(this.activeTabId) || null;
    }
    return null;
  }

  get allTabs(): Tab[] {
    return Array.from(this.tabsMap.values());
  }

  get tabCount(): number {
    return this.tabsMap.size;
  }

  // Tab management methods
  createTab(url?: string): Tab {
    const tabId = `tab-${++this.tabCounter}`;
    const tab = new Tab(tabId, url);

    // Set up navigation callback to track URL changes
    tab.setNavigationCallback((navigatedTab) => {
      this._sessionTracker.trackTabAdded(navigatedTab);
      // Notify UI when tab navigates
      this.notifyTabsChanged();
    });

    // Add the tab's WebContentsView to the window
    this._baseWindow.contentView.addChildView(tab.view);

    // Set the bounds to fill the window below the topbar and to the left of sidebar
    const bounds = this._baseWindow.getBounds();
    tab.view.setBounds({
      x: 0,
      y: 88, // Start below the topbar
      width: bounds.width - 400, // Subtract sidebar width
      height: bounds.height - 88, // Subtract topbar height
    });

    // Store the tab
    this.tabsMap.set(tabId, tab);

    // Track in session
    this._sessionTracker.trackTabAdded(tab);

    // If this is the first tab, make it active
    if (this.tabsMap.size === 1) {
      this.switchActiveTab(tabId);
    } else {
      // Hide the tab initially if it's not the first one
      tab.hide();
      
      // Notify TopBar that tabs have changed (only for non-first tabs)
      // First tab notification will be sent by switchActiveTab
      this.notifyTabsChanged();
    }

    return tab;
  }

  private notifyTabsChanged(): void {
    // Send update to TopBar renderer (only if webContents is ready)
    if (this._topBar?.webContents) {
      this._topBar.webContents.send('tabs-updated');
    }
  }

  private notifyGroupsChanged(): void {
    // Send update to TopBar renderer about groups
    if (this._topBar?.webContents) {
      this._topBar.webContents.send('groups-updated');
    }
  }

  closeTab(tabId: string): boolean {
    const tab = this.tabsMap.get(tabId);
    if (!tab) {
      return false;
    }

    // Remove from group if in one
    if (tab.groupId) {
      this.removeTabsFromGroup(tab.groupId, [tabId]);
    }

    // Remove the WebContentsView from the window
    this._baseWindow.contentView.removeChildView(tab.view);

    // Destroy the tab
    tab.destroy();

    // Remove from our tabs map
    this.tabsMap.delete(tabId);

    // Track removal in session
    this._sessionTracker.trackTabRemoved(tabId);

    // If this was the active tab, switch to another tab
    if (this.activeTabId === tabId) {
      this.activeTabId = null;
      const remainingTabs = Array.from(this.tabsMap.keys());
      if (remainingTabs.length > 0) {
        this.switchActiveTab(remainingTabs[0]);
      }
    }

    // Notify TopBar that tabs have changed
    this.notifyTabsChanged();

    // If no tabs left, close the window
    if (this.tabsMap.size === 0) {
      this._baseWindow.close();
    }

    return true;
  }

  switchActiveTab(tabId: string): boolean {
    const tab = this.tabsMap.get(tabId);
    if (!tab) {
      return false;
    }

    // Hide the currently active tab
    if (this.activeTabId && this.activeTabId !== tabId) {
      const currentTab = this.tabsMap.get(this.activeTabId);
      if (currentTab) {
        currentTab.hide();
      }
    }

    // Show the new active tab
    tab.show();
    this.activeTabId = tabId;

    // Update the window title to match the tab title
    this._baseWindow.setTitle(tab.title || "Blueberry Browser");

    // Notify TopBar that active tab changed
    this.notifyTabsChanged();

    return true;
  }

  getTab(tabId: string): Tab | null {
    return this.tabsMap.get(tabId) || null;
  }

  // Window methods
  show(): void {
    this._baseWindow.show();
  }

  hide(): void {
    this._baseWindow.hide();
  }

  close(): void {
    this._baseWindow.close();
  }

  focus(): void {
    this._baseWindow.focus();
  }

  minimize(): void {
    this._baseWindow.minimize();
  }

  maximize(): void {
    this._baseWindow.maximize();
  }

  unmaximize(): void {
    this._baseWindow.unmaximize();
  }

  isMaximized(): boolean {
    return this._baseWindow.isMaximized();
  }

  setTitle(title: string): void {
    this._baseWindow.setTitle(title);
  }

  setBounds(bounds: {
    x?: number;
    y?: number;
    width?: number;
    height?: number;
  }): void {
    this._baseWindow.setBounds(bounds);
  }

  getBounds(): { x: number; y: number; width: number; height: number } {
    return this._baseWindow.getBounds();
  }

  // Handle window resize to update tab bounds
  private updateTabBounds(): void {
    const bounds = this._baseWindow.getBounds();
    // Only subtract sidebar width if it's visible
    const sidebarWidth = this._sideBar.getIsVisible() ? 400 : 0;

    this.tabsMap.forEach((tab) => {
      tab.view.setBounds({
        x: 0,
        y: 88, // Start below the topbar
        width: bounds.width - sidebarWidth,
        height: bounds.height - 88, // Subtract topbar height
      });
    });
  }

  // Public method to update all bounds when sidebar is toggled
  updateAllBounds(): void {
    this.updateTabBounds();
    this._sideBar.updateBounds();
  }

  // Getter for sidebar to access from main process
  get sidebar(): SideBar {
    return this._sideBar;
  }

  // Getter for topBar to access from main process
  get topBar(): TopBar {
    return this._topBar;
  }

  // Getter for all tabs as array
  get tabs(): Tab[] {
    return Array.from(this.tabsMap.values());
  }

  // Getter for baseWindow to access from Menu
  get baseWindow(): BaseWindow {
    return this._baseWindow;
  }

  // Getter for session tracker
  get sessionTracker(): SessionTracker {
    return this._sessionTracker;
  }

  // Tab Group Management
  
  /**
   * Create a new tab group
   */
  createTabGroup(name: string, tabIds: string[], color?: string): TabGroup {
    const groupId = `group-${++this.groupCounter}`;
    
    // Validate tab IDs
    const validTabIds = tabIds.filter(id => this.tabsMap.has(id));
    
    const group: TabGroup = {
      id: groupId,
      name,
      color: color || this.getNextGroupColor(),
      collapsed: false,
      tabIds: validTabIds,
    };
    
    this.tabGroups.set(groupId, group);
    
    // Update tabs with group reference
    validTabIds.forEach(tabId => {
      const tab = this.tabsMap.get(tabId);
      if (tab) {
        tab.setGroup(groupId);
      }
    });

    // Track in session
    this._sessionTracker.trackTabGroup(groupId, name, validTabIds, group.color, group.collapsed);
    
    // Notify UI of changes
    this.notifyGroupsChanged();
    this.notifyTabsChanged(); // Also notify tabs since they now have groupId
    
    return group;
  }

  /**
   * Get a tab group by ID
   */
  getTabGroup(groupId: string): TabGroup | null {
    return this.tabGroups.get(groupId) || null;
  }

  /**
   * Get all tab groups
   */
  getAllTabGroups(): TabGroup[] {
    return Array.from(this.tabGroups.values());
  }

  /**
   * Update a tab group
   */
  updateTabGroup(groupId: string, updates: Partial<Omit<TabGroup, 'id'>>): boolean {
    const group = this.tabGroups.get(groupId);
    if (!group) return false;
    
    // Update group properties
    if (updates.name !== undefined) group.name = updates.name;
    if (updates.color !== undefined) group.color = updates.color;
    if (updates.collapsed !== undefined) group.collapsed = updates.collapsed;
    
    // Update tab IDs if provided
    if (updates.tabIds !== undefined) {
      // Remove old tabs from group
      group.tabIds.forEach(tabId => {
        const tab = this.tabsMap.get(tabId);
        if (tab && !updates.tabIds!.includes(tabId)) {
          tab.setGroup(null);
        }
      });
      
      // Add new tabs to group
      const validTabIds = updates.tabIds.filter(id => this.tabsMap.has(id));
      validTabIds.forEach(tabId => {
        const tab = this.tabsMap.get(tabId);
        if (tab) {
          tab.setGroup(groupId);
        }
      });
      
      group.tabIds = validTabIds;
    }

    // Track in session
    this._sessionTracker.trackTabGroup(groupId, group.name, group.tabIds, group.color, group.collapsed);
    
    // Notify UI of changes
    this.notifyGroupsChanged();
    this.notifyTabsChanged();
    
    return true;
  }

  /**
   * Delete a tab group (tabs remain, just ungrouped)
   */
  deleteTabGroup(groupId: string): boolean {
    const group = this.tabGroups.get(groupId);
    if (!group) return false;
    
    // Remove group reference from all tabs
    group.tabIds.forEach(tabId => {
      const tab = this.tabsMap.get(tabId);
      if (tab) {
        tab.setGroup(null);
      }
    });
    
    this.tabGroups.delete(groupId);

    // Track deletion in session
    this._sessionTracker.trackTabGroupDeleted(groupId);
    
    // Notify UI of changes
    this.notifyGroupsChanged();
    this.notifyTabsChanged();
    
    return true;
  }

  /**
   * Add tabs to an existing group
   */
  addTabsToGroup(groupId: string, tabIds: string[]): boolean {
    const group = this.tabGroups.get(groupId);
    if (!group) return false;
    
    const validTabIds = tabIds.filter(id => this.tabsMap.has(id) && !group.tabIds.includes(id));
    
    validTabIds.forEach(tabId => {
      const tab = this.tabsMap.get(tabId);
      if (tab) {
        // Remove from old group if any
        if (tab.groupId) {
          this.removeTabsFromGroup(tab.groupId, [tabId]);
        }
        tab.setGroup(groupId);
        group.tabIds.push(tabId);
      }
    });
    
    // Notify UI of changes
    if (validTabIds.length > 0) {
      this.notifyGroupsChanged();
      this.notifyTabsChanged();
    }
    
    return validTabIds.length > 0;
  }

  /**
   * Remove tabs from a group
   */
  removeTabsFromGroup(groupId: string, tabIds: string[]): boolean {
    const group = this.tabGroups.get(groupId);
    if (!group) return false;
    
    tabIds.forEach(tabId => {
      const index = group.tabIds.indexOf(tabId);
      if (index !== -1) {
        group.tabIds.splice(index, 1);
        const tab = this.tabsMap.get(tabId);
        if (tab) {
          tab.setGroup(null);
        }
      }
    });
    
    // Delete group if empty
    if (group.tabIds.length === 0) {
      this.tabGroups.delete(groupId);
    }
    
    // Notify UI of changes
    this.notifyGroupsChanged();
    this.notifyTabsChanged();
    
    return true;
  }

  /**
   * Get next group color (cycles through preset colors)
   */
  private getNextGroupColor(): string {
    const colors = [
      '#3b82f6', // blue
      '#10b981', // green
      '#f59e0b', // amber
      '#ef4444', // red
      '#8b5cf6', // violet
      '#ec4899', // pink
      '#06b6d4', // cyan
      '#84cc16', // lime
    ];
    return colors[this.groupCounter % colors.length];
  }

  /**
   * Get tabs in a group
   */
  getTabsInGroup(groupId: string): Tab[] {
    const group = this.tabGroups.get(groupId);
    if (!group) return [];
    
    return group.tabIds
      .map(id => this.tabsMap.get(id))
      .filter((tab): tab is Tab => tab !== undefined);
  }
}
