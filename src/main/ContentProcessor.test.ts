import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ContentProcessor } from './ContentProcessor';

describe('ContentProcessor', () => {
  let processor: ContentProcessor;

  beforeEach(() => {
    processor = new ContentProcessor();
  });

  describe('processMultipleTabs', () => {
    it('processes tabs in parallel', async () => {
      const mockTabs = [
        {
          id: 'tab-1',
          url: 'https://example.com',
          title: 'Example',
          getTabText: vi.fn().mockResolvedValue('Example content'),
        },
        {
          id: 'tab-2',
          url: 'https://test.com',
          title: 'Test',
          getTabText: vi.fn().mockResolvedValue('Test content'),
        },
      ];

      const results = await processor.processMultipleTabs(mockTabs as any);

      expect(results).toHaveLength(2);
      expect(results[0].tabId).toBe('tab-1');
      expect(results[0].text).toContain('Example content');
      expect(results[1].tabId).toBe('tab-2');
      expect(results[1].text).toContain('Test content');
    });

    it('filters out failed tabs', async () => {
      // Suppress expected console.error during this test
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      const mockTabs = [
        {
          id: 'tab-1',
          url: 'https://example.com',
          title: 'Example',
          getTabText: vi.fn().mockResolvedValue('Content'),
        },
        {
          id: 'tab-2',
          url: 'https://test.com',
          title: 'Test',
          getTabText: vi.fn().mockRejectedValue(new Error('Failed')),
        },
      ];

      const results = await processor.processMultipleTabs(mockTabs as any);

      expect(results).toHaveLength(1);
      expect(results[0].tabId).toBe('tab-1');

      consoleErrorSpy.mockRestore();
    });

    it('caches results by tab ID and URL', async () => {
      const mockTab = {
        id: 'tab-1',
        url: 'https://example.com',
        title: 'Example',
        getTabText: vi.fn().mockResolvedValue('Content'),
      };

      await processor.processMultipleTabs([mockTab as any]);
      await processor.processMultipleTabs([mockTab as any]);

      expect(mockTab.getTabText).toHaveBeenCalledTimes(1);
    });

    it('invalidates cache when URL changes', async () => {
      const mockTab = {
        id: 'tab-1',
        url: 'https://example.com',
        title: 'Example',
        getTabText: vi.fn().mockResolvedValue('Content 1'),
      };

      await processor.processMultipleTabs([mockTab as any]);

      mockTab.url = 'https://different.com';
      mockTab.getTabText.mockResolvedValue('Content 2');

      const results = await processor.processMultipleTabs([mockTab as any]);

      expect(mockTab.getTabText).toHaveBeenCalledTimes(2);
      expect(results[0].text).toContain('Content 2');
    });

    it('cleans text content', async () => {
      const mockTab = {
        id: 'tab-1',
        url: 'https://example.com',
        title: 'Example',
        getTabText: vi.fn().mockResolvedValue('Text   with    spaces\n\n\n\nand\n\n\nnewlines'),
      };

      const results = await processor.processMultipleTabs([mockTab as any]);

      expect(results[0].text).not.toMatch(/\s{2,}/);
      expect(results[0].text).not.toMatch(/\n{3,}/);
    });

    it('limits text length', async () => {
      const longText = 'a'.repeat(20000);
      const mockTab = {
        id: 'tab-1',
        url: 'https://example.com',
        title: 'Example',
        getTabText: vi.fn().mockResolvedValue(longText),
      };

      const results = await processor.processMultipleTabs([mockTab as any]);

      expect(results[0].text.length).toBeLessThanOrEqual(10000);
    });
  });
});

