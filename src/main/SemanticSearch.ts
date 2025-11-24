import OpenAI from 'openai';
import { CONFIG } from './config';

interface EmbeddingCache {
  [key: string]: {
    embedding: number[];
    timestamp: number;
  };
}

interface SearchResult {
  tabId: string;
  url: string;
  title: string;
  snippet: string;
  score: number;
}

export class SemanticSearch {
  private client: OpenAI;
  private cache: EmbeddingCache = {};

  constructor() {
    const useAzure = process.env.LLM_PROVIDER === 'azure';
    
    if (useAzure) {
      // Azure OpenAI - use AzureOpenAI client
      const { AzureOpenAI } = require('openai');
      this.client = new AzureOpenAI({
        apiKey: process.env.AZURE_API_KEY,
        apiVersion: process.env.AZURE_API_VERSION || '2024-02-15-preview',
        endpoint: `https://${process.env.AZURE_RESOURCE_NAME}.openai.azure.com`,
      });
    } else {
      // Standard OpenAI configuration
      this.client = new OpenAI({
        apiKey: process.env.OPENAI_API_KEY,
      });
    }
  }

  /**
   * Search across tab contents using semantic similarity
   */
  async search(
    query: string,
    contents: Array<{ tabId: string; url: string; title: string; text: string }>
  ): Promise<SearchResult[]> {
    const queryEmbedding = await this.getEmbedding(query);
    
    const results = await Promise.all(
      contents.map(async (content) => {
        const contentEmbedding = await this.getEmbedding(content.text, content.url);
        const score = this.cosineSimilarity(queryEmbedding, contentEmbedding);
        
        return {
          tabId: content.tabId,
          url: content.url,
          title: content.title,
          snippet: this.extractSnippet(content.text, query),
          score,
        };
      })
    );

    return results.sort((a, b) => b.score - a.score);
  }

  /**
   * Get embedding with caching
   */
  private async getEmbedding(text: string, cacheKey?: string): Promise<number[]> {
    const key = cacheKey || text;
    const cached = this.cache[key];
  
    if (cached && Date.now() - cached.timestamp < CONFIG.CACHE.EMBEDDING_TTL_MS) {
      return cached.embedding;
    }
  
    const useAzure = process.env.LLM_PROVIDER === 'azure';
    
    if (useAzure && !process.env.AZURE_EMBEDDING_DEPLOYMENT) {
      throw new Error(
        'AZURE_EMBEDDING_DEPLOYMENT must be set in .env when using Azure OpenAI. ' +
        'Please configure an embedding deployment (e.g., text-embedding-ada-002) in your Azure OpenAI resource.'
      );
    }
    
    const response = await this.client.embeddings.create({
      model: useAzure 
        ? process.env.AZURE_EMBEDDING_DEPLOYMENT!
        : 'text-embedding-3-small',
      input: text.slice(0, CONFIG.CONTENT.MAX_EMBEDDING_INPUT),
    });
  
    const embedding = response.data[0].embedding;
    this.cache[key] = { embedding, timestamp: Date.now() };
    this.cleanupCache();
    
    return embedding;
  }

  private cleanupCache(): void {
    const now = Date.now();
    const entries = Object.entries(this.cache);
    
    this.cache = Object.fromEntries(
      entries
        .filter(([, v]) => now - v.timestamp < CONFIG.CACHE.EMBEDDING_TTL_MS)
        .slice(-CONFIG.CACHE.MAX_CONTENT_CACHE_SIZE)
    );
  }

  /**
   * Calculate cosine similarity between two vectors
   */
  private cosineSimilarity(a: number[], b: number[]): number {
    const dotProduct = a.reduce((sum, val, i) => sum + val * b[i], 0);
    const magnitudeA = Math.sqrt(a.reduce((sum, val) => sum + val * val, 0));
    const magnitudeB = Math.sqrt(b.reduce((sum, val) => sum + val * val, 0));
    return dotProduct / (magnitudeA * magnitudeB);
  }

  /**
   * Extract relevant snippet around query terms
   */
  private extractSnippet(text: string, query: string, length = 200): string {
    const words = query.toLowerCase().split(/\s+/);
    const lowerText = text.toLowerCase();
    
    // Find best match position
    let bestPos = 0;
    let bestScore = 0;
    
    for (let i = 0; i < text.length - length; i += 50) {
      const section = lowerText.slice(i, i + length);
      const score = words.reduce((sum, word) => 
        sum + (section.includes(word) ? 1 : 0), 0
      );
      
      if (score > bestScore) {
        bestScore = score;
        bestPos = i;
      }
    }

    return text.slice(bestPos, bestPos + length).trim() + '...';
  }
}

