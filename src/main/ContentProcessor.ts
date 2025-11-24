import { Tab } from './Tab';
import { CONFIG } from './config';

interface ProcessedContent {
  tabId: string;
  url: string;
  title: string;
  text: string;
  timestamp: number;
}

interface ContentCache {
  [tabId: string]: {
    content: ProcessedContent;
    urlHash: string;
  };
}

export class ContentProcessor {
  private cache: ContentCache = {};

  async processMultipleTabs(tabs: Tab[]): Promise<ProcessedContent[]> {
    const results = await Promise.all(
      tabs.map(tab => this.processTab(tab))
    );
    return results.filter(Boolean) as ProcessedContent[];
  }

  private async processTab(tab: Tab): Promise<ProcessedContent | null> {
    try {
      const urlHash = this.hashUrl(tab.url);
      const cached = this.cache[tab.id];

      if (cached && cached.urlHash === urlHash) {
        return cached.content;
      }

      const text = await tab.getTabText();
      const content: ProcessedContent = {
        tabId: tab.id,
        url: tab.url,
        title: tab.title,
        text: this.cleanText(text),
        timestamp: Date.now(),
      };

      this.cache[tab.id] = { content, urlHash };
      this.cleanupCache();
      return content;
    } catch (error) {
      console.error(`Failed to process tab ${tab.id}:`, error);
      return null;
    }
  }

  private cleanupCache(): void {
    const entries = Object.entries(this.cache);
    if (entries.length > CONFIG.CACHE.MAX_CONTENT_CACHE_SIZE) {
      const sorted = entries.sort((a, b) => 
        b[1].content.timestamp - a[1].content.timestamp
      );
      this.cache = Object.fromEntries(
        sorted.slice(0, CONFIG.CACHE.MAX_CONTENT_CACHE_SIZE)
      );
    }
  }

  /**
   * Clean extracted text by removing excessive whitespace
   */
  private cleanText(text: string): string {
    return text
      .replace(/\s+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .slice(0, CONFIG.CONTENT.MAX_TEXT_LENGTH);
  }

  /**
   * Simple URL hash for cache comparison
   */
  private hashUrl(url: string): string {
    return Buffer.from(url).toString('base64').slice(0, 20);
  }
}

