import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ContextMemory } from './ContextMemory';
import { DataManager } from './DataManager';
import { SemanticSearch } from './SemanticSearch';
import { PatternAnalyzer } from './PatternAnalyzer';

vi.mock('./DataManager');
vi.mock('./SemanticSearch');
vi.mock('./PatternAnalyzer');

describe('ContextMemory', () => {
  let contextMemory: ContextMemory;
  let mockDataManager: any;
  let mockSemanticSearch: any;

  beforeEach(() => {
    mockDataManager = {
      loadContexts: vi.fn(),
      getContext: vi.fn(),
    };

    mockSemanticSearch = {
      search: vi.fn(),
    };

    // Mock PatternAnalyzer's analyzePatterns method
    vi.mocked(PatternAnalyzer).mockImplementation(() => ({
      analyzePatterns: vi.fn().mockResolvedValue([]),
    } as any));

    contextMemory = new ContextMemory(mockDataManager, mockSemanticSearch);
  });

  describe('listRecentContexts', () => {
    it('returns formatted context list', async () => {
      const mockContexts = [
        {
          id: 'ctx-1',
          name: 'React Research',
          tabs: [{ id: 't1', visits: [] }, { id: 't2', visits: [] }],
          timestamp: Date.now(),
          duration: 60000,
        },
        {
          id: 'ctx-2',
          name: 'TypeScript Docs',
          tabs: [{ id: 't3', visits: [] }],
          timestamp: Date.now() - 86400000,
          duration: 30000,
        },
      ];

      mockDataManager.loadContexts.mockResolvedValue(mockContexts);

      const result = await contextMemory.listRecentContexts(10);

      expect(result).toHaveLength(2);
      expect(result[0].name).toBe('React Research');
      expect(result[0].tabCount).toBe(2);
      expect(result[1].name).toBe('TypeScript Docs');
      expect(result[1].tabCount).toBe(1);
    });

    it('limits results', async () => {
      const mockContexts = Array(20).fill(0).map((_, i) => ({
        id: `ctx-${i}`,
        name: `Context ${i}`,
        tabs: [],
        timestamp: Date.now(),
        duration: 0,
      }));

      mockDataManager.loadContexts.mockResolvedValue(mockContexts);

      await contextMemory.listRecentContexts(5);

      expect(mockDataManager.loadContexts).toHaveBeenCalledWith({ limit: 5 });
    });
  });

  describe('getContext', () => {
    it('retrieves context by ID', async () => {
      const mockContext = {
        id: 'ctx-1',
        name: 'Test',
        tabs: [],
        timestamp: Date.now(),
      };

      mockDataManager.getContext.mockResolvedValue(mockContext);

      const result = await contextMemory.getContext('ctx-1');

      expect(result).toEqual(mockContext);
      expect(mockDataManager.getContext).toHaveBeenCalledWith('ctx-1');
    });

    it('handles missing context', async () => {
      mockDataManager.getContext.mockResolvedValue(null);

      const result = await contextMemory.getContext('nonexistent');

      expect(result).toBeNull();
    });
  });

  describe('recallContexts', () => {
    it('returns empty array when no contexts exist', async () => {
      mockDataManager.loadContexts.mockResolvedValue([]);

      const result = await contextMemory.recallContexts('test query');

      expect(result).toEqual([]);
      expect(mockSemanticSearch.search).not.toHaveBeenCalled();
    });

    it('filters by date when provided', async () => {
      const afterDate = new Date('2024-01-01');
      mockDataManager.loadContexts.mockResolvedValue([]);

      await contextMemory.recallContexts('test', { afterDate });

      expect(mockDataManager.loadContexts).toHaveBeenCalledWith(
        expect.objectContaining({
          afterDate: afterDate.getTime(),
        })
      );
    });

    it('limits results when specified', async () => {
      mockDataManager.loadContexts.mockResolvedValue([]);

      await contextMemory.recallContexts('test', { limit: 20 });

      expect(mockDataManager.loadContexts).toHaveBeenCalledWith(
        expect.objectContaining({
          limit: 20,
        })
      );
    });
  });

  describe('getInsights', () => {
    it('returns cached insights within TTL', async () => {
      const insights = await contextMemory.getInsights();
      const insights2 = await contextMemory.getInsights();

      expect(insights).toStrictEqual(insights2);
      expect(Array.isArray(insights)).toBe(true);
    });

    it('refreshes insights when forced', async () => {
      const insights1 = await contextMemory.getInsights(false);
      const insights2 = await contextMemory.getInsights(true);
      
      expect(Array.isArray(insights1)).toBe(true);
      expect(Array.isArray(insights2)).toBe(true);
    });
  });
});

