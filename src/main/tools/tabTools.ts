import { tool } from 'ai';
import { z } from 'zod';
import type { Window } from '../Window';
import { formatTabData, normalizeUrl, extractDomain } from './toolHelpers';

/**
 * Tab Management Tools
 * 
 * Tools for creating, closing, and organizing browser tabs.
 */

export function createTabTools(window: Window) {
  return {
    /**
     * Close one or more browser tabs
     */
    close_tabs: tool({
      description: 'Close browser tabs by ID or by matching criteria (URL pattern, title keywords). Supports bulk operations with safety guards.',
      inputSchema: z.object({
        tabIds: z.array(z.string()).optional().describe('Specific tab IDs to close'),
        urlPattern: z.string().optional().describe('Close tabs matching URL pattern (e.g., "linkedin.com")'),
        titlePattern: z.string().optional().describe('Close tabs with titles matching keywords'),
      }),
      execute: async ({ tabIds, urlPattern, titlePattern }) => {
        const allTabs = window.allTabs;
        
        // Safety: Prevent closing all tabs
        if (allTabs.length === 1) {
          return { 
            error: 'Cannot close the last tab',
            message: 'At least one tab must remain open'
          };
        }

        let tabsToClose: string[] = [];
        
        if (tabIds) {
          tabsToClose = tabIds.filter(id => window.getTab(id) !== null);
        } else if (urlPattern || titlePattern) {
          tabsToClose = allTabs
            .filter(t => {
              const urlMatch = urlPattern && t.url.toLowerCase().includes(urlPattern.toLowerCase());
              const titleMatch = titlePattern && t.title.toLowerCase().includes(titlePattern.toLowerCase());
              return urlMatch || titleMatch;
            })
            .map(t => t.id);
        } else {
          return { 
            error: 'Must provide either tabIds, urlPattern, or titlePattern',
            message: 'Specify which tabs to close'
          };
        }

        // Safety: Prevent closing all tabs
        if (tabsToClose.length >= allTabs.length) {
          return { 
            error: 'Cannot close all tabs',
            message: `Attempted to close ${tabsToClose.length} of ${allTabs.length} tabs. At least one must remain.`,
            matchedTabs: allTabs.filter(t => tabsToClose.includes(t.id)).map(formatTabData),
          };
        }

        // Safety: Confirmation for bulk operations
        if (tabsToClose.length > 3) {
          const tabDetails = allTabs
            .filter(t => tabsToClose.includes(t.id))
            .map(formatTabData);
          
          return {
            requiresConfirmation: true,
            message: `About to close ${tabsToClose.length} tabs. This will close:\n${tabDetails.map(t => `- ${t.title}`).slice(0, 5).join('\n')}${tabDetails.length > 5 ? `\n...and ${tabDetails.length - 5} more` : ''}`,
            tabsToClose,
            hint: 'User should confirm this action. If confirmed, call again with the same parameters.',
          };
        }

        // Execute closures
        const closedTabs: Array<{ id: string; title: string; url: string }> = [];
        const failedTabs: string[] = [];

        for (const tabId of tabsToClose) {
          const tab = window.getTab(tabId);
          if (tab) {
            closedTabs.push(formatTabData(tab));
            const success = window.closeTab(tabId);
            if (!success) {
              failedTabs.push(tabId);
            }
          }
        }

        return {
          success: true,
          closedCount: closedTabs.length - failedTabs.length,
          closedTabs: closedTabs.filter(t => !failedTabs.includes(t.id)),
          failedCount: failedTabs.length,
          remainingTabs: window.allTabs.length,
        };
      },
    }),

    /**
     * Create new browser tabs
     */
    create_tabs: tool({
      description: 'Create one or more new browser tabs with specified URLs. Returns the tab IDs which can be used with create_tab_group. ALWAYS call this BEFORE create_tab_group if grouping new tabs. IMPORTANT: Always provide FULL URLs (e.g., "https://aws.amazon.com", not just "AWS"). Convert keywords to actual URLs. Examples: "AWS"→"https://aws.amazon.com", "Google Cloud"→"https://cloud.google.com", "React docs"→"https://react.dev"',
      inputSchema: z.object({
        urls: z.array(z.string()).describe('FULL URLs to open (must include domain, e.g., "https://aws.amazon.com", "cloud.google.com"). Convert keywords like "AWS" to actual URLs.'),
        switchToLast: z.boolean().optional().describe('Switch to the last created tab (default: true)'),
      }),
      execute: async ({ urls, switchToLast = true }) => {
        const validUrls: string[] = [];
        const invalidUrls: string[] = [];

        for (const url of urls) {
          const { valid, url: normalizedUrl } = normalizeUrl(url);
          if (valid) {
            validUrls.push(normalizedUrl);
          } else {
            invalidUrls.push(url);
          }
        }

        if (validUrls.length === 0) {
          return {
            error: 'No valid URLs provided',
            invalidUrls,
            message: `All URLs were invalid: ${invalidUrls.join(', ')}. URLs must be fully qualified (e.g., "https://aws.amazon.com", not just "AWS").`,
            hint: 'Convert keywords to actual URLs: AWS→https://aws.amazon.com, Google Cloud→https://cloud.google.com, React→https://react.dev',
          };
        }

        // Create tabs
        const createdTabs: Array<{ id: string; url: string }> = [];
        let lastTabId: string | null = null;

        for (const url of validUrls) {
          try {
            const tab = window.createTab(url);
            createdTabs.push({ id: tab.id, url: tab.url });
            lastTabId = tab.id;
          } catch (error) {
            console.error(`Failed to create tab for ${url}:`, error);
          }
        }

        // Switch to last tab if requested
        if (switchToLast && lastTabId) {
          window.switchActiveTab(lastTabId);
        }

        const result: any = {
          success: true,
          createdCount: createdTabs.length,
          tabs: createdTabs,
          totalTabs: window.allTabs.length,
        };

        // Report invalid URLs if any
        if (invalidUrls.length > 0) {
          result.warning = `${invalidUrls.length} invalid URL(s) skipped: ${invalidUrls.join(', ')}`;
          result.invalidUrls = invalidUrls;
          result.hint = 'Use full URLs like https://aws.amazon.com instead of just "AWS"';
        }

        return result;
      },
    }),

    /**
     * Analyze and suggest tab organization
     */
    organize_tabs: tool({
      description: 'Analyze open tabs and suggest logical groupings based on domain, topic, or content similarity. Does not modify tabs, only provides organization suggestions.',
      inputSchema: z.object({
        strategy: z.enum(['domain', 'topic', 'auto']).optional().describe('Organization strategy: domain (group by website), topic (semantic grouping), auto (intelligent detection). Default: auto'),
      }),
      execute: async ({ strategy = 'auto' }) => {
        const tabs = window.allTabs;
        
        if (tabs.length < 2) {
          return {
            message: 'Need at least 2 tabs to organize',
            tabCount: tabs.length,
          };
        }

        // Collect tab metadata
        const tabData = tabs.map(t => ({
          ...formatTabData(t),
          domain: extractDomain(t.url),
        }));

        // Strategy: Domain-based grouping
        if (strategy === 'domain') {
          return organizeBydomain(tabData);
        }

        // Strategy: Topic-based (semantic) - return data for AI analysis
        if (strategy === 'topic') {
          return {
            strategy: 'topic',
            tabs: tabData,
            instruction: 'Analyze these tab titles and URLs to identify thematic groups. Group related content together (e.g., all React docs, all shopping sites, all news articles).',
          };
        }

        // Strategy: Auto - intelligent detection
        const domainResult = organizeBydomain(tabData);
        
        if (domainResult.groupCount > 0) {
          return {
            ...domainResult,
            strategy: 'auto (domain-based)',
          };
        }

        // Fallback to topic analysis
        return {
          strategy: 'auto (topic-based)',
          tabs: tabData,
          instruction: 'No obvious domain groups. Analyze tab titles and URLs to suggest thematic groupings based on content similarity.',
        };
      },
    }),
  };
}

/**
 * Helper: Organize tabs by domain
 */
function organizeBydomain(tabData: any[]) {
  const domainGroups = new Map<string, any[]>();
  
  tabData.forEach(tab => {
    const group = domainGroups.get(tab.domain) || [];
    group.push(tab);
    domainGroups.set(tab.domain, group);
  });

  const groups = Array.from(domainGroups.entries())
    .filter(([_, tabs]) => tabs.length > 1) // Only multi-tab groups
    .map(([domain, tabs]) => ({
      name: domain,
      type: 'domain' as const,
      reason: `${tabs.length} tabs from ${domain}`,
      tabCount: tabs.length,
      tabIds: tabs.map(t => t.id),
      tabs: tabs.map(t => ({ id: t.id, title: t.title })),
    }));

  const ungroupedCount = tabData.length - groups.reduce((sum, g) => sum + g.tabCount, 0);

  return {
    strategy: 'domain',
    groupCount: groups.length,
    groups,
    ungroupedCount,
    instruction: groups.length > 0 
      ? 'These tabs could be grouped by domain. Use create_tab_group to organize them.'
      : 'No domain-based groups found.',
  };
}

