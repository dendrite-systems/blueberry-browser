import { generateText } from 'ai';
import { openai } from '@ai-sdk/openai';
import { azure } from '@ai-sdk/azure';

/**
 * ContextNamingService
 * 
 * Generates descriptive names for browsing sessions using LLM.
 * Uses gpt-4o-mini for fast, cost-effective name generation.
 */

type TabInfo = { title: string; url: string };
type NamingCache = Record<string, { name: string; timestamp: number }>;

export class ContextNamingService {
  private cache: NamingCache = {};
  private readonly CACHE_TTL = 24 * 60 * 60 * 1000; // 24 hours

  /**
   * Generate a descriptive 3-6 word name for a browsing session
   * @param tabs - Tab metadata (urls, titles)
   * @param content - Optional: actual page content for better analysis
   */
  async generateName(
    tabs: TabInfo[],
    content?: Array<{ title: string; url: string; text: string }>
  ): Promise<string> {
    if (!tabs.length) return 'Empty Session';

    // Check cache - use first 5 URLs as key
    const cacheKey = Buffer.from(tabs.slice(0, 5).map(t => t.url).sort().join('|')).toString('base64').slice(0, 32);
    const cached = this.cache[cacheKey];
    if (cached && Date.now() - cached.timestamp < this.CACHE_TTL) {
      return cached.name;
    }

    try {
      // If we have actual content, use it for richer analysis
      let tabInfo: string;
      
      if (content && content.length > 0) {
        tabInfo = content.slice(0, 3).map(c => {
          const hostname = new URL(c.url).hostname.replace('www.', '');
          // Use first 800 chars - enough to understand the topic
          const preview = c.text.slice(0, 800).replace(/\s+/g, ' ');
          return `${c.title} (${hostname})\nContent: ${preview}`;
        }).join('\n\n');
      } else {
        // Fallback to titles and URLs
        tabInfo = tabs.slice(0, 10).map(t => {
          try {
            const url = new URL(t.url);
            const hostname = url.hostname.replace('www.', '');
            
            // Extract search query if it's a search page
            const searchQuery = url.searchParams.get('q') || url.searchParams.get('search');
            if (searchQuery) {
              return `Search: "${searchQuery}" on ${hostname}`;
            }
            
            // Otherwise use title and domain
            return `${t.title} (${hostname})`;
          } catch {
            return t.title;
          }
        }).join('\n');
      }

      const useAzure = process.env.LLM_PROVIDER === 'azure';
      const model = useAzure 
        ? azure(process.env.LLM_MODEL || 'gpt-4o-mini')
        : openai('gpt-4o-mini');
      
      const result = await generateText({
        model,
        prompt: `Generate a specific 3-6 word name for this browsing session based on the actual research topic or task.

${content && content.length > 0 ? 'Page content from this session:' : 'Pages visited in this session:'}
${tabInfo}

Rules:
- Focus on the TOPIC being researched, not the platform (avoid "Google Search", "YouTube", etc.)
- Be SPECIFIC about the topic: "sourdough techniques" not "baking", "vintage makeup styles" not "beauty"
${content && content.length > 0 ? '- Use the actual page CONTENT to understand the topic, not just titles' : '- Extract intent from search queries and page titles'}
- If navigation shows a clear progression (e.g., search → articles → guides), identify the main theme
- If multiple unrelated topics, pick the most prominent or time-intensive one
- No generic terms like "Exploration", "Research", "Session"

Name:`,
        temperature: 0.3,
      });
      
      const name = result.text.trim().replace(/^["']|["']$/g, '');
      this.cache[cacheKey] = { name, timestamp: Date.now() };
      return name;
    } catch (error) {
      console.error('Failed to generate context name:', error);
      
      // Fallback: extract domain names
      const domains = [...new Set(
        tabs.map(t => {
          try {
            return new URL(t.url).hostname.replace('www.', '');
          } catch {
            return null;
          }
        }).filter(Boolean)
      )];

      return domains.length === 1 
        ? `${domains[0]} Session`
        : domains.length > 1
        ? `${domains[0]} and ${domains.length - 1} more`
        : `Session - ${tabs.length} tabs`;
    }
  }
}

