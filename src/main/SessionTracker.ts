import { EventEmitter } from 'events';
import type { Tab } from './Tab';
import { DataManager } from './DataManager';
import { ContextNamingService } from './ContextNamingService';
import { ContentProcessor } from './ContentProcessor';
import { CONFIG } from './config';

/**
 * SessionTracker
 * 
 * Tracks browsing sessions and automatically detects context boundaries.
 * Emits events for session changes and saves contexts automatically.
 */

interface TabGroupData {
  id: string;
  name: string;
  color?: string;
  collapsed?: boolean;
  tabIds: string[];
}

interface SessionData {
  id: string;
  startTime: number;
  tabs: Map<string, TabInfo>;
  groups: Map<string, TabGroupData>;
  queries: string[];
  lastActivity: number;
}

interface TabVisit {
  url: string;
  title: string;
  timestamp: number;
}

interface TabInfo {
  id: string;
  visits: TabVisit[];  // Track all URLs visited in this tab
  addedAt: number;
}

export class SessionTracker extends EventEmitter {
  private currentSession: SessionData | null = null;
  private dataManager: DataManager;
  private namingService: ContextNamingService;
  private contentProcessor: ContentProcessor;
  private getTabById: ((id: string) => Tab | undefined) | null = null;
  private saveTimer: NodeJS.Timeout | null = null;

  constructor(dataManager: DataManager) {
    super();
    this.dataManager = dataManager;
    this.namingService = new ContextNamingService();
    this.contentProcessor = new ContentProcessor();
  }

  /**
   * Set tab retrieval function (called by Window after construction)
   */
  setTabRetriever(getTabById: (id: string) => Tab | undefined): void {
    this.getTabById = getTabById;
  }

  /**
   * Track tab addition or navigation to current session
   */
  trackTabAdded(tab: Tab): void {
    if (!this.currentSession || this.isSessionExpired()) {
      this.startNewSession();
    }

    const existingTab = this.currentSession!.tabs.get(tab.id);
    
    if (existingTab) {
      // Tab already exists - this is navigation within the tab
      // Add new visit to history
      existingTab.visits.push({
        url: tab.url,
        title: tab.title,
        timestamp: Date.now(),
      });
    } else {
      // New tab - create entry with first visit
      this.currentSession!.tabs.set(tab.id, {
        id: tab.id,
        visits: [{
          url: tab.url,
          title: tab.title,
          timestamp: Date.now(),
        }],
        addedAt: Date.now(),
      });
    }

    this.updateActivity();
  }

  /**
   * Track tab removal
   */
  trackTabRemoved(tabId: string): void {
    if (this.currentSession) {
      this.currentSession.tabs.delete(tabId);
      
      // Remove tab from any groups
      this.currentSession.groups.forEach((group, groupId) => {
        const index = group.tabIds.indexOf(tabId);
        if (index !== -1) {
          group.tabIds.splice(index, 1);
          // Remove group if empty
          if (group.tabIds.length === 0) {
            this.currentSession!.groups.delete(groupId);
          }
        }
      });
      
      this.updateActivity();
    }
  }

  /**
   * Track tab group creation or update
   */
  trackTabGroup(groupId: string, name: string, tabIds: string[], color?: string, collapsed?: boolean): void {
    if (!this.currentSession || this.isSessionExpired()) {
      this.startNewSession();
    }

    this.currentSession!.groups.set(groupId, {
      id: groupId,
      name,
      color,
      collapsed,
      tabIds: [...tabIds], // Clone array
    });

    this.updateActivity();
  }

  /**
   * Track tab group deletion
   */
  trackTabGroupDeleted(groupId: string): void {
    if (this.currentSession) {
      this.currentSession.groups.delete(groupId);
      this.updateActivity();
    }
  }

  /**
   * Track user query in chat
   */
  trackQuery(query: string): void {
    if (!this.currentSession || this.isSessionExpired()) {
      this.startNewSession();
    }

    this.currentSession!.queries.push(query);
    this.updateActivity();
  }

  /**
   * Get current session info
   */
  getCurrentSession(): SessionData | null {
    return this.currentSession;
  }

  /**
   * Manually end current session and save
   */
  async endSession(): Promise<void> {
    if (this.currentSession && this.currentSession.tabs.size > 0) {
      await this.saveSession(this.currentSession);
      this.currentSession = null;
      this.emit('session-ended');
    }
  }

  /**
   * Start a new session
   */
  private startNewSession(): void {
    if (this.currentSession) {
      this.saveSession(this.currentSession).catch(console.error);
    }

    this.currentSession = {
      id: `session-${Date.now()}`,
      startTime: Date.now(),
      tabs: new Map(),
      groups: new Map(),
      queries: [],
      lastActivity: Date.now(),
    };

    this.emit('session-started', this.currentSession.id);
  }

  /**
   * Check if session has expired
   */
  private isSessionExpired(): boolean {
    if (!this.currentSession) return true;
    return Date.now() - this.currentSession.lastActivity > CONFIG.SESSION.TIMEOUT_MS;
  }

  /**
   * Update last activity timestamp
   */
  private updateActivity(): void {
    if (this.currentSession) {
      this.currentSession.lastActivity = Date.now();
      this.scheduleSave();
    }
  }

  /**
   * Schedule automatic session save
   */
  private scheduleSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    
    this.saveTimer = setTimeout(() => {
      if (this.currentSession) {
        this.saveSession(this.currentSession).catch(console.error);
      }
    }, CONFIG.SESSION.AUTO_SAVE_INTERVAL_MS);
  }

  /**
   * Save session to persistent storage
   */
  private async saveSession(session: SessionData): Promise<void> {
    // Convert TabInfo with visits array to TabSnapshot format
    // Filter out tabs that never navigated from "New Tab"
    const tabs = Array.from(session.tabs.values())
      .filter(tabInfo => {
        // Keep tabs that have meaningful visits
        if (tabInfo.visits.length === 0) return false;
        
        const lastVisit = tabInfo.visits[tabInfo.visits.length - 1];
        
        // Skip if it's just a New Tab or blank page
        if (lastVisit.title === 'New Tab' || lastVisit.url === 'about:blank') {
          return false;
        }
        
        // Skip if it's just google.com homepage (default new tab)
        if (lastVisit.url.includes('google.com/') && lastVisit.url.split('/').length <= 4) {
          return false;
        }
        
        return true;
      })
      .map(tabInfo => ({
        id: tabInfo.id,
        visits: tabInfo.visits,  // Full navigation history
      }));

    // Don't save sessions with no meaningful tabs
    if (tabs.length === 0) {
      return;
    }

    // Convert groups to plain objects
    const groups = Array.from(session.groups.values());

    const context = {
      id: session.id,
      name: await this.generateContextName(session),
      tabs,
      queries: session.queries.length > 0 ? session.queries : undefined, // Include queries if any
      groups: groups.length > 0 ? groups : undefined, // Only include if groups exist
      timestamp: session.startTime,
      duration: Date.now() - session.startTime,
    };

    await this.dataManager.saveContext(context);
  }

  /**
   * Generate descriptive name for context using AI and page content
   */
  private async generateContextName(session: SessionData): Promise<string> {
    const tabInfos = Array.from(session.tabs.values());
    
    if (tabInfos.length === 0) {
      return 'Empty Session';
    }

    // Flatten all visits from all tabs for naming
    const allVisits = tabInfos.flatMap(tabInfo => 
      tabInfo.visits.map(visit => ({
        id: tabInfo.id,
        url: visit.url,
        title: visit.title,
      }))
    );

    // Try to extract actual page content if we have tab access
    let tabContents: Array<{ title: string; url: string; text: string }> = [];
    
    if (this.getTabById) {
      const tabs = tabInfos
        .map(info => this.getTabById!(info.id))
        .filter((tab): tab is Tab => tab !== undefined);
      
      if (tabs.length > 0) {
        try {
          const contents = await this.contentProcessor.processMultipleTabs(tabs);
          tabContents = contents.map(c => ({
            title: c.title,
            url: c.url,
            text: c.text // Full extracted content (already limited to 10k by ContentProcessor)
          }));
        } catch (error) {
          console.error('Failed to extract tab content:', error);
        }
      }
    }

    // Use AI to generate descriptive name (using all visits + content if available)
    const name = await this.namingService.generateName(allVisits, tabContents);
    return name;
  }
}

