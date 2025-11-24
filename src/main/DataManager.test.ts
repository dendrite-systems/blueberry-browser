import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DataManager } from './DataManager';
import * as fs from 'fs';
import * as path from 'path';

vi.mock('electron', () => ({
  app: {
    getPath: () => '/tmp/blueberry-test'
  }
}));

describe('DataManager', () => {
  let dataManager: DataManager;
  const testDataPath = '/tmp/blueberry-test/blueberry-contexts';
  const testStorePath = path.join(testDataPath, 'store.json');

  beforeEach(() => {
    if (fs.existsSync(testDataPath)) {
      fs.rmSync(testDataPath, { recursive: true });
    }
    dataManager = new DataManager();
  });

  afterEach(() => {
    if (fs.existsSync(testDataPath)) {
      fs.rmSync(testDataPath, { recursive: true });
    }
  });

  it('creates data directory on initialization', () => {
    expect(fs.existsSync(testDataPath)).toBe(true);
  });

  it('saves and loads contexts', async () => {
    const context = {
      id: 'test-1',
      name: 'Test Session',
      tabs: [{
        id: 'tab-1',
        visits: [{ url: 'https://example.com', title: 'Example', timestamp: Date.now() }]
      }],
      timestamp: Date.now(),
      duration: 60000,
    };

    await dataManager.saveContext(context);
    const loaded = await dataManager.getContext('test-1');

    expect(loaded).toBeDefined();
    expect(loaded?.name).toBe('Test Session');
    expect(loaded?.tabs.length).toBe(1);
  });

  it('loads contexts with filters', async () => {
    const oldContext = {
      id: 'old',
      name: 'Old',
      tabs: [],
      timestamp: Date.now() - 100 * 24 * 60 * 60 * 1000,
    };

    const newContext = {
      id: 'new',
      name: 'New',
      tabs: [],
      timestamp: Date.now(),
    };

    await dataManager.saveContext(oldContext);
    await dataManager.saveContext(newContext);

    const recent = await dataManager.loadContexts({
      afterDate: Date.now() - 7 * 24 * 60 * 60 * 1000,
    });

    expect(recent.length).toBe(1);
    expect(recent[0].id).toBe('new');
  });

  it('updates existing contexts', async () => {
    const context = {
      id: 'test-1',
      name: 'Original',
      tabs: [],
      timestamp: Date.now(),
    };

    await dataManager.saveContext(context);

    const updated = { ...context, name: 'Updated' };
    await dataManager.saveContext(updated);

    const loaded = await dataManager.getContext('test-1');
    expect(loaded?.name).toBe('Updated');
  });

  it('cleans up old contexts', async () => {
    const old = {
      id: 'old',
      name: 'Old',
      tabs: [],
      timestamp: Date.now() - 100 * 24 * 60 * 60 * 1000,
    };

    const recent = {
      id: 'recent',
      name: 'Recent',
      tabs: [],
      timestamp: Date.now(),
    };

    await dataManager.saveContext(old);
    await dataManager.saveContext(recent);

    const deleted = await dataManager.cleanup(90);
    expect(deleted).toBe(1);

    const contexts = await dataManager.loadContexts({});
    expect(contexts.length).toBe(1);
    expect(contexts[0].id).toBe('recent');
  });

  it('handles missing contexts gracefully', async () => {
    const result = await dataManager.getContext('nonexistent');
    expect(result).toBeNull();
  });

  it('exports data in JSON format', async () => {
    const context = {
      id: 'test',
      name: 'Test',
      tabs: [],
      timestamp: Date.now(),
    };

    await dataManager.saveContext(context);
    const exported = await dataManager.exportData();

    expect(exported).toContain('"test"');
    expect(exported).toContain('"Test"');
    expect(() => JSON.parse(exported)).not.toThrow();
  });
});

