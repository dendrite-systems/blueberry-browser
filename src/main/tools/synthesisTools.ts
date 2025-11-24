import { tool } from 'ai';
import { z } from 'zod';
import type { Window } from '../Window';
import { ContentProcessor } from '../ContentProcessor';
import { SemanticSearch } from '../SemanticSearch';
import { formatTabData } from './toolHelpers';

/**
 * Synthesis and Search Tools
 * 
 * Tools for analyzing, synthesizing, and searching across tab contents.
 */

export function createSynthesisTools(
  window: Window,
  contentProcessor: ContentProcessor,
  semanticSearch: SemanticSearch
) {
  return {
    /**
     * Synthesize information across multiple tabs
     */
    synthesize_tabs: tool({
      description: 'Analyze and synthesize information from multiple browser tabs. Use this to summarize, compare, or extract insights from open tabs.',
      inputSchema: z.object({
        query: z.string().describe('What to synthesize or analyze'),
        tabIds: z.array(z.string()).optional().describe('Specific tab IDs, or omit for all tabs'),
      }),
      execute: async ({ query, tabIds }) => {
        const tabs = tabIds 
          ? tabIds.map(id => window.getTab(id)).filter(Boolean) as any[]
          : window.allTabs;

        const contents = await contentProcessor.processMultipleTabs(tabs);
        
        return {
          query,
          tabCount: contents.length,
          tabs: contents.map(c => ({
            ...formatTabData({ id: c.tabId, title: c.title, url: c.url }),
            excerpt: c.text.slice(0, 500),
          })),
          instruction: 'Use the tab contents to answer the query. Cite sources by tab title.',
        };
      },
    }),

    /**
     * Search across tab contents semantically
     */
    search_tabs: tool({
      description: 'Search across all open tab contents using semantic similarity. Finds tabs relevant to a query.',
      inputSchema: z.object({
        query: z.string().describe('What to search for'),
      }),
      execute: async ({ query }) => {
        try {
          const tabs = window.allTabs;
          const contents = await contentProcessor.processMultipleTabs(tabs);
          const results = await semanticSearch.search(query, contents);
          
          return {
            query,
            results: results.slice(0, 5).map(r => ({
              ...formatTabData({ id: r.tabId, title: r.title, url: r.url }),
              relevance: Math.round(r.score * 100),
              snippet: r.snippet,
            })),
          };
        } catch (error) {
          if (error instanceof Error && error.message.includes('AZURE_EMBEDDING_DEPLOYMENT')) {
            return {
              error: 'Semantic search requires AZURE_EMBEDDING_DEPLOYMENT to be configured in .env',
              query,
              results: [],
            };
          }
          throw error;
        }
      },
    }),

    /**
     * Get current workspace info
     */
    get_workspace_info: tool({
      description: 'Get information about current open tabs and workspace state.',
      inputSchema: z.object({}),
      execute: async () => {
        const tabs = window.allTabs;
        
        return {
          tabCount: tabs.length,
          tabs: tabs.map(t => ({
            ...formatTabData(t),
            isActive: t.isVisible,
          })),
          activeTabId: window.activeTab?.id || null,
        };
      },
    }),
  };
}

