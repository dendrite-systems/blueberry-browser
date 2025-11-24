import { SemanticSearch } from './SemanticSearch';
import { DataManager, getLastVisit } from './DataManager';
import { PatternAnalyzer } from './PatternAnalyzer';
import { CONFIG } from './config';

type ContextSearchResult = {
  id: string;
  name: string;
  timestamp: number;
  score: number;
  tabCount: number;
  preview: string;
};

type Insight = {
  type: string;
  message: string;
  confidence: number;
  data?: any;
};

export class ContextMemory {
  private semanticSearch: SemanticSearch;
  private dataManager: DataManager;
  private patternAnalyzer: PatternAnalyzer;
  private insightsCache: { insights: Insight[]; timestamp: number } | null = null;

  constructor(
    dataManager: DataManager,
    semanticSearch: SemanticSearch
  ) {
    this.dataManager = dataManager;
    this.semanticSearch = semanticSearch;
    this.patternAnalyzer = new PatternAnalyzer(dataManager);
  }

  /**
   * Search for contexts using natural language
   */
  async recallContexts(
    query: string,
    options?: {
      afterDate?: Date;
      limit?: number;
    }
  ): Promise<ContextSearchResult[]> {
    try {
      const contexts = await this.dataManager.loadContexts({
        afterDate: options?.afterDate?.getTime(),
        limit: options?.limit || 50,
      });

      if (contexts.length === 0) return [];

      // Prepare context descriptions for search
      const searchableContexts = contexts.map(ctx => ({
        tabId: ctx.id,
        url: '',
        title: ctx.name,
        text: this.buildContextDescription(ctx),
      }));

      const results = await this.semanticSearch.search(query, searchableContexts);

      return results.map(result => {
        const context = contexts.find(c => c.id === result.tabId)!;
        return {
          id: context.id,
          name: context.name,
          timestamp: context.timestamp,
          score: result.score,
          tabCount: context.tabs.length,
          preview: result.snippet,
        };
      });
    } catch (error) {
      if (error instanceof Error && error.message.includes('AZURE_EMBEDDING_DEPLOYMENT')) {
        console.warn('⚠️  Context recall disabled: Azure embedding deployment not configured.');
        return [];
      }
      throw error;
    }
  }

  /**
   * Get full context by ID for restoration
   */
  async getContext(id: string): Promise<any> {
    return this.dataManager.getContext(id);
  }

  /**
   * List recent contexts without search
   */
  async listRecentContexts(limit = 10) {
    const contexts = await this.dataManager.loadContexts({ limit });
    
    return contexts.map(ctx => ({
      id: ctx.id,
      name: ctx.name,
      timestamp: ctx.timestamp,
      tabCount: ctx.tabs.length,
      duration: ctx.duration || 0,
    }));
  }

  /**
   * Build searchable description of a context
   */
  private buildContextDescription(context: any): string {
    const parts = [
      context.name,
      `Opened at ${new Date(context.timestamp).toLocaleString()}`,
      `${context.tabs.length} tabs`,
      ...context.tabs.map((tab: any) => {
        const visit = getLastVisit(tab);
        return `${visit.title} - ${visit.url}`;
      }),
    ];
    
    return parts.join(' | ');
  }

  /**
   * Get proactive insights about browsing patterns
   */
  async getInsights(forceRefresh = false): Promise<Insight[]> {
    if (!forceRefresh && this.insightsCache) {
      const age = Date.now() - this.insightsCache.timestamp;
      if (age < CONFIG.CACHE.INSIGHTS_TTL_MS) {
        return this.insightsCache.insights;
      }
    }

    try {
      const patterns = await this.patternAnalyzer.analyzePatterns();
      
      const insights: Insight[] = patterns.map(pattern => ({
        type: pattern.type,
        message: pattern.description,
        confidence: pattern.confidence,
        data: pattern.data,
      }));

      // Cache the results
      this.insightsCache = {
        insights,
        timestamp: Date.now(),
      };

      return insights;
    } catch (error) {
      console.error('Failed to generate insights:', error);
      return [];
    }
  }

}

