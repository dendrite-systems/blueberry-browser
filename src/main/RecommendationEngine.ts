import { SemanticSearch } from './SemanticSearch';
import { DataManager, getLastVisit } from './DataManager';
import { CONFIG } from './config';

type CurrentState = {
  tabs: Array<{ id: string; url: string; title: string }>;
  queries?: string[]; // Recent queries from chat
};

type Recommendation = {
  contextId: string;
  contextName: string;
  score: number;
  reason: string;
  timestamp: number;
  tabCount: number;
};

export class RecommendationEngine {
  private semanticSearch: SemanticSearch;
  private dataManager: DataManager;
  private lastCheck = 0;

  constructor(semanticSearch: SemanticSearch, dataManager: DataManager) {
    this.semanticSearch = semanticSearch;
    this.dataManager = dataManager;
  }

  /**
   * Get recommendations based on current browsing state with multi-factor scoring
   */
  async getRecommendations(currentState: CurrentState): Promise<Recommendation[]> {
    const now = Date.now();
    if (now - this.lastCheck < CONFIG.RECOMMENDATIONS.CHECK_INTERVAL_MS) {
      return [];
    }
    this.lastCheck = now;

    if (currentState.tabs.length === 0) {
      return [];
    }

    try {
      // Build rich description of current state (tabs + queries)
      const currentDesc = [
        ...currentState.tabs.map(tab => `${tab.title} ${tab.url}`),
        ...(currentState.queries || []).map(q => `Query: ${q}`)
      ].join(' ');

      // Get all historical contexts
      const contexts = await this.dataManager.loadContexts({ limit: 100 });

      if (contexts.length === 0) {
        return [];
      }

      // Extract current domains for workflow matching
      const currentDomains = this.extractDomains(currentState.tabs.map(t => t.url));

      // Prepare contexts for semantic search
      const searchableContexts = contexts.map(ctx => ({
        tabId: ctx.id,
        url: '',
        title: ctx.name,
        text: [
          ctx.name,
          ...ctx.tabs.map((t: any) => {
            const visit = getLastVisit(t);
            return `${visit.title} ${visit.url}`;
          }),
          ...(ctx.queries || []).map((q: string) => `Query: ${q}`)
        ].join(' '),
      }));

      // Get semantic similarity scores
      const semanticResults = await this.semanticSearch.search(currentDesc, searchableContexts);

      // Calculate multi-factor scores for each context
      const scoredContexts = semanticResults.map(result => {
        const context = contexts.find(c => c.id === result.tabId)!;
        
        // Factor 1: Semantic similarity (0-1, weight: 0.4)
        const semanticScore = result.score * 0.4;

        // Factor 2: Tab count similarity (0-1, weight: 0.15)
        const tabCountScore = this.calculateTabCountSimilarity(
          currentState.tabs.length,
          context.tabs.length
        ) * 0.15;

        // Factor 3: Temporal relevance (0-1, weight: 0.15)
        const temporalScore = this.calculateTemporalScore(context.timestamp) * 0.15;

        // Factor 4: Query overlap (0-1, weight: 0.2)
        const queryScore = this.calculateQueryOverlap(
          currentState.queries || [],
          context.queries || []
        ) * 0.2;

        // Factor 5: Domain/workflow similarity (0-1, weight: 0.1)
        const contextDomains = this.extractDomainsFromContext(context);
        const domainScore = this.calculateDomainOverlap(currentDomains, contextDomains) * 0.1;

        const totalScore = semanticScore + tabCountScore + temporalScore + queryScore + domainScore;

        return {
          context,
          score: totalScore,
          factors: {
            semantic: result.score,
            tabCount: tabCountScore / 0.15,
            temporal: temporalScore / 0.15,
            query: queryScore / 0.2,
            domain: domainScore / 0.1,
          }
        };
      });

      const recommendations = scoredContexts
        .filter(sc => sc.score >= CONFIG.RECOMMENDATIONS.MIN_SCORE_THRESHOLD)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3)
        .map(sc => ({
          contextId: sc.context.id,
          contextName: sc.context.name,
          score: sc.score,
          reason: this.generateReason(sc.factors),
          timestamp: sc.context.timestamp,
          tabCount: sc.context.tabs.length,
        }));

      return recommendations;
    } catch (error) {
      if (error instanceof Error && error.message.includes('AZURE_EMBEDDING_DEPLOYMENT')) {
        console.warn('⚠️  Recommendations disabled: Azure embedding deployment not configured.');
        console.warn('   Add AZURE_EMBEDDING_DEPLOYMENT to your .env file to enable semantic recommendations.');
      } else {
        console.error('Failed to get recommendations:', error);
      }
      return [];
    }
  }

  /**
   * Calculate tab count similarity (prefer similar workload sizes)
   */
  private calculateTabCountSimilarity(currentCount: number, contextCount: number): number {
    if (currentCount === 0 || contextCount === 0) return 0;
    
    const ratio = Math.min(currentCount, contextCount) / Math.max(currentCount, contextCount);
    return ratio;
  }

  /**
   * Calculate temporal relevance (recent sessions more relevant)
   */
  private calculateTemporalScore(timestamp: number): number {
    const ageInDays = (Date.now() - timestamp) / (1000 * 60 * 60 * 24);
    
    // Exponential decay: recent = high score, old = low score
    if (ageInDays < 1) return 1.0;      // Today
    if (ageInDays < 7) return 0.8;      // This week
    if (ageInDays < 30) return 0.5;     // This month
    if (ageInDays < 90) return 0.3;     // Last 3 months
    return 0.1;                          // Older
  }

  /**
   * Calculate query overlap using simple word matching
   */
  private calculateQueryOverlap(currentQueries: string[], contextQueries: string[]): number {
    if (currentQueries.length === 0 || contextQueries.length === 0) return 0;

    // Extract keywords from queries (lowercase, remove common words)
    const stopWords = new Set(['what', 'how', 'when', 'where', 'why', 'who', 'the', 'is', 'are', 'can', 'do', 'does']);
    
    const extractKeywords = (queries: string[]) => {
      return queries
        .join(' ')
        .toLowerCase()
        .split(/\s+/)
        .filter(word => word.length > 3 && !stopWords.has(word));
    };

    const currentKeywords = new Set(extractKeywords(currentQueries));
    const contextKeywords = extractKeywords(contextQueries);

    if (currentKeywords.size === 0) return 0;

    // Calculate overlap
    const matches = contextKeywords.filter(word => currentKeywords.has(word)).length;
    return Math.min(1, matches / Math.sqrt(currentKeywords.size));
  }

  /**
   * Extract domains from URLs
   */
  private extractDomains(urls: string[]): Set<string> {
    const domains = new Set<string>();
    urls.forEach(url => {
      try {
        const domain = new URL(url).hostname.replace('www.', '');
        domains.add(domain);
      } catch {
        // Invalid URL, skip
      }
    });
    return domains;
  }

  /**
   * Extract domains from context tabs
   */
  private extractDomainsFromContext(context: any): Set<string> {
    const domains = new Set<string>();
    context.tabs.forEach((tab: any) => {
      const visit = getLastVisit(tab);
      try {
        const domain = new URL(visit.url).hostname.replace('www.', '');
        domains.add(domain);
      } catch {
        // Invalid URL, skip
      }
    });
    return domains;
  }

  /**
   * Calculate domain overlap (shared websites/workflows)
   */
  private calculateDomainOverlap(currentDomains: Set<string>, contextDomains: Set<string>): number {
    if (currentDomains.size === 0 || contextDomains.size === 0) return 0;

    const intersection = [...currentDomains].filter(d => contextDomains.has(d)).length;
    const union = new Set([...currentDomains, ...contextDomains]).size;

    return intersection / union; // Jaccard similarity
  }

  /**
   * Generate explanation based on which factors contributed most
   */
  private generateReason(factors: {
    semantic: number;
    tabCount: number;
    temporal: number;
    query: number;
    domain: number;
  }): string {
    // Find dominant factor(s)
    const reasons: string[] = [];

    if (factors.semantic > 0.85) {
      reasons.push('Very similar content');
    } else if (factors.semantic > 0.7) {
      reasons.push('Related content');
    }

    if (factors.query > 0.5) {
      reasons.push('Similar questions asked');
    }

    if (factors.domain > 0.5) {
      reasons.push('Similar workflow pattern');
    }

    if (factors.temporal > 0.8) {
      reasons.push('Recent session');
    }

    if (factors.tabCount > 0.8) {
      reasons.push('Similar workload size');
    }

    // Return best reason or fallback
    if (reasons.length === 0) {
      return 'Might be relevant to your current work';
    } else if (reasons.length === 1) {
      return reasons[0];
    } else {
      return reasons.slice(0, 2).join(', ');
    }
  }
}

