import * as fs from 'fs';
import * as path from 'path';
import { app } from 'electron';
import { CONFIG } from './config';

interface DataStore {
  contexts: Context[];
  sessions: Session[];
  metadata: {
    version: string;
    lastUpdated: number;
  };
}

interface Context {
  id: string;
  name: string;
  tabs: TabSnapshot[];
  queries?: string[]; // User queries from chat during session
  embedding?: number[];
  timestamp: number;
  duration?: number;
}

interface Session {
  id: string;
  contextId: string;
  startTime: number;
  endTime?: number;
  queries: string[];
}

export interface TabSnapshot {
  id: string;
  visits: Array<{  // Full navigation history in this tab
    url: string;
    title: string;
    timestamp: number;
  }>;
  contentHash?: string;
}

/**
 * Helper to get the most recent visit from a tab
 * Handles backward compatibility with old data format
 */
export function getLastVisit(tab: any): { url: string; title: string; timestamp: number } {
  // New format with visits array
  if (tab.visits && tab.visits.length > 0) {
    return tab.visits[tab.visits.length - 1];
  }
  
  // OLD format (backward compatibility) - migrate on the fly
  if (tab.url && tab.title) {
    return {
      url: tab.url,
      title: tab.title,
      timestamp: Date.now(),
    };
  }
  
  // Fallback for invalid data
  return {
    url: 'about:blank',
    title: 'Unknown',
    timestamp: Date.now(),
  };
}

export class DataManager {
  private dataPath: string;
  private storePath: string;

  constructor() {
    this.dataPath = path.join(app.getPath('userData'), 'blueberry-contexts');
    this.storePath = path.join(this.dataPath, 'store.json');
    this.ensureDataDir();
  }

  /**
   * Save context with atomic write
   */
  async saveContext(context: Context): Promise<void> {
    const store = await this.loadStore();
    
    const index = store.contexts.findIndex(c => c.id === context.id);
    if (index >= 0) {
      store.contexts[index] = context;
    } else {
      store.contexts.push(context);
    }

    await this.writeStore(store);
  }

  /**
   * Load all contexts, optionally filtered
   */
  async loadContexts(filter?: { afterDate?: number; limit?: number }): Promise<Context[]> {
    const store = await this.loadStore();
    let contexts = store.contexts;

    if (filter?.afterDate) {
      const afterDate = filter.afterDate;
      contexts = contexts.filter(c => c.timestamp > afterDate);
    }

    if (filter?.limit) {
      contexts = contexts.slice(-filter.limit);
    }

    return contexts.sort((a, b) => b.timestamp - a.timestamp);
  }

  /**
   * Get specific context by ID
   */
  async getContext(id: string): Promise<Context | null> {
    const store = await this.loadStore();
    return store.contexts.find(c => c.id === id) || null;
  }

  /**
   * Delete old contexts based on retention policy
   */
  async cleanup(retentionDays = 90): Promise<number> {
    const store = await this.loadStore();
    const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
    
    const before = store.contexts.length;
    store.contexts = store.contexts.filter(c => c.timestamp > cutoff);
    const deleted = before - store.contexts.length;

    if (deleted > 0) {
      await this.writeStore(store);
    }

    return deleted;
  }

  /**
   * Export data for backup
   */
  async exportData(): Promise<string> {
    const store = await this.loadStore();
    return JSON.stringify(store, null, 2);
  }

  /**
   * Load store with error handling
   */
  private async loadStore(): Promise<DataStore> {
    try {
      if (fs.existsSync(this.storePath)) {
        const data = fs.readFileSync(this.storePath, 'utf-8');
        return JSON.parse(data);
      }
    } catch (error) {
      console.error('Error loading store:', error);
    }

    return this.createEmptyStore();
  }

  /**
   * Write store with atomic operation
   */
  private async writeStore(store: DataStore): Promise<void> {
    store.metadata.lastUpdated = Date.now();
    
    const tempPath = this.storePath + '.tmp';
    fs.writeFileSync(tempPath, JSON.stringify(store, null, 2));
    fs.renameSync(tempPath, this.storePath);
  }

  /**
   * Create empty store structure
   */
  private createEmptyStore(): DataStore {
    return {
      contexts: [],
      sessions: [],
      metadata: {
        version: CONFIG.DATA.VERSION,
        lastUpdated: Date.now(),
      },
    };
  }

  /**
   * Ensure data directory exists
   */
  private ensureDataDir(): void {
    if (!fs.existsSync(this.dataPath)) {
      fs.mkdirSync(this.dataPath, { recursive: true });
    }
  }
}

