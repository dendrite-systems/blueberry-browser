import { tool } from 'ai';
import { z } from 'zod';
import type { Window } from '../Window';
import { ContextMemory } from '../ContextMemory';
import { getLastVisit } from '../DataManager';
import { formatDate, formatTabData, notFoundError } from './toolHelpers';

/**
 * Context Memory Tools
 * 
 * Tools for recalling, restoring, and managing browsing contexts.
 */

export function createContextTools(
  window: Window,
  contextMemory: ContextMemory
) {
  /**
   * Helper to restore tabs from a context
   */
  async function restoreTabs(context: any) {
    const restoredTabs: Array<{ id: string; url: string; title: string }> = [];
    
    for (const tab of context.tabs) {
      try {
        const visit = getLastVisit(tab);
        
        // Skip empty/placeholder tabs
        if (
          visit.title === 'New Tab' || 
          visit.url === 'about:blank' ||
          visit.url.includes('google.com/') && visit.url.split('/').length <= 4 // Just google.com homepage
        ) {
          continue;
        }
        
        const newTab = window.createTab(visit.url);
        restoredTabs.push(formatTabData({ ...newTab, title: visit.title }));
      } catch (error) {
        const visit = getLastVisit(tab);
        console.error(`Failed to restore tab: ${visit.url}`, error);
      }
    }
    
    return restoredTabs;
  }

  return {
    /**
     * Recall past browsing contexts
     */
    recall_context: tool({
      description: 'Search through past browsing sessions to SHOW INFORMATION about what the user read/researched before. Use when user asks "do you remember", "what did I read about", "recall", etc. This ONLY shows information, it does NOT open any tabs. To actually open tabs, use restore_context separately (but only if user explicitly asks to open/restore).',
      inputSchema: z.object({
        query: z.string().describe('What context to recall (e.g., "authentication research yesterday")'),
        daysAgo: z.number().optional().describe('Limit search to N days ago'),
      }),
      execute: async ({ query, daysAgo }) => {
        const afterDate = daysAgo 
          ? new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000)
          : undefined;

        const contexts = await contextMemory.recallContexts(query, { 
          afterDate,
          limit: 10 
        });

        return {
          query,
          found: contexts.length,
          contexts: contexts.map(c => ({
            contextId: c.id,
            name: c.name,
            when: formatDate(c.timestamp),
            tabCount: c.tabCount,
            relevanceScore: Math.round(c.score * 100),
            preview: c.preview,
          })),
          instruction: 'Present results with format: "Title - from [when] - Relevance: X%". Include preview if available. Make responses informative and specific.',
        };
      },
    }),

    /**
     * Restore the most recent browsing session
     */
    restore_latest_session: tool({
      description: 'OPEN/RESTORE all tabs from the most recent browsing session. IMPORTANT: Only use when user EXPLICITLY asks to "open", "restore", or "load" their latest/recent session. Do NOT use for questions like "what was I working on" - use recall_context instead.',
      inputSchema: z.object({}),
      execute: async () => {
        const contexts = await contextMemory.listRecentContexts(1);
        
        if (contexts.length === 0) {
          return { error: 'No sessions found' };
        }

        const latestContext = contexts[0];
        const context = await contextMemory.getContext(latestContext.id);
        
        if (!context) {
          return { error: 'Failed to load context', contextId: latestContext.id };
        }

        const restoredTabs = await restoreTabs(context);
        
        return {
          contextId: context.id,
          contextName: context.name,
          restoredCount: restoredTabs.length,
          tabs: restoredTabs,
        };
      },
    }),

    /**
     * Restore a specific previous context by ID
     */
    restore_context: tool({
      description: 'OPEN/RESTORE all tabs from a previous browsing session. IMPORTANT: Only use this when user EXPLICITLY asks to "open", "restore", "load" or "bring back" tabs. Do NOT use this when user only asks to "remember" or "recall" information. Use recall_context first to show information, then only restore if user confirms they want to open the tabs.',
      inputSchema: z.object({
        contextId: z.string().describe('The context ID to restore'),
      }),
      execute: async ({ contextId }) => {
        const context = await contextMemory.getContext(contextId);
        
        if (!context) {
          return { 
            ...notFoundError('Context', contextId),
            hint: 'Use list_contexts or recall_context first to get valid context IDs'
          };
        }

        const restoredTabs = await restoreTabs(context);
        
        if (restoredTabs.length === 0) {
          return {
            error: 'No valid tabs to restore',
            contextId,
            contextName: context.name,
            hint: 'This session may have been saved before navigation tracking was implemented. Try browsing and saving a new session.',
          };
        }
        
        return {
          contextId,
          contextName: context.name,
          restoredCount: restoredTabs.length,
          tabs: restoredTabs,
        };
      },
    }),

    /**
     * List recent contexts
     */
    list_contexts: tool({
      description: 'List recent browsing sessions. Shows last 10 sessions by default. Returns context IDs that can be used with restore_context.',
      inputSchema: z.object({
        limit: z.number().optional().describe('Number of sessions to return (default 10)'),
      }),
      execute: async ({ limit = 10 }) => {
        const contexts = await contextMemory.listRecentContexts(limit);
        
        return {
          count: contexts.length,
          sessions: contexts.map(c => ({
            contextId: c.id,
            name: c.name,
            when: formatDate(c.timestamp),
            tabCount: c.tabCount,
            duration: `${Math.round(c.duration / 60000)} min`,
          })),
          instruction: 'To restore a session, use restore_context with the contextId',
        };
      },
    }),

    /**
     * Inspect a context's details including all URLs
     */
    inspect_context: tool({
      description: 'Get detailed information about a specific browsing context, including all URLs visited. Useful for debugging restore issues.',
      inputSchema: z.object({
        contextId: z.string().describe('The context ID to inspect'),
      }),
      execute: async ({ contextId }) => {
        const context = await contextMemory.getContext(contextId);
        
        if (!context) {
          return notFoundError('Context', contextId);
        }

        const tabDetails = context.tabs.map((tab: any, index: number) => {
          const visits = tab.visits || [];
          return {
            tabIndex: index,
            visitCount: visits.length,
            urls: visits.map((v: any) => ({
              url: v.url,
              title: v.title,
              timestamp: formatDate(v.timestamp),
            })),
            lastVisit: visits.length > 0 ? visits[visits.length - 1] : null,
          };
        });

        return {
          contextId: context.id,
          name: context.name,
          timestamp: formatDate(context.timestamp),
          duration: `${Math.round((context.duration || 0) / 60000)} min`,
          tabCount: context.tabs.length,
          tabs: tabDetails,
        };
      },
    }),
  };
}

