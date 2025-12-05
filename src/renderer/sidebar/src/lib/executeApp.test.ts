import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { MiniApp } from './types'

// Simulates the executeApp logic from AppContainer
async function executeApp(
  app: MiniApp,
  domBridge: {
    query: (selector: string) => Promise<unknown>
    queryAll: (selector: string) => Promise<unknown[]>
    execute: (code: string) => Promise<unknown>
  },
  storage: {
    get: (key: string) => Promise<unknown>
    set: (key: string, value: unknown) => Promise<void>
  }
): Promise<unknown> {
  const wrappedScript = `
    return (async () => {
      ${app.script}
    })()
  `
  const fn = new Function('domBridge', 'storage', 'ui', wrappedScript)
  return await fn(domBridge, storage, { setOutput: () => {}, setHtml: () => {} })
}

describe('executeApp', () => {
  const mockDomBridge = {
    query: vi.fn(),
    queryAll: vi.fn(),
    execute: vi.fn(),
  }

  const mockStorage = {
    get: vi.fn(),
    set: vi.fn(),
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('should execute simple return script', async () => {
    const app: MiniApp = {
      id: 'test-1',
      name: 'Test App',
      description: 'Test',
      createdAt: Date.now(),
      script: `return 'hello world'`,
      ui: '',
      permissions: { domRead: true, domWrite: true, storage: true },
    }

    const result = await executeApp(app, mockDomBridge, mockStorage)
    expect(result).toBe('hello world')
  })

  it('should call domBridge.queryAll correctly', async () => {
    mockDomBridge.queryAll.mockResolvedValue([
      { text: 'Title 1' },
      { text: 'Title 2' },
    ])

    const app: MiniApp = {
      id: 'test-2',
      name: 'Title Extractor',
      description: 'Extracts titles',
      createdAt: Date.now(),
      script: `
        const items = await domBridge.queryAll('.title');
        return items.map(i => i.text);
      `,
      ui: '',
      permissions: { domRead: true, domWrite: true, storage: true },
    }

    const result = await executeApp(app, mockDomBridge, mockStorage)

    expect(mockDomBridge.queryAll).toHaveBeenCalledWith('.title')
    expect(result).toEqual(['Title 1', 'Title 2'])
  })

  it('should handle domBridge.query returning single element', async () => {
    mockDomBridge.query.mockResolvedValue({ text: 'Main Title', tagName: 'H1' })

    const app: MiniApp = {
      id: 'test-3',
      name: 'Single Element',
      description: 'Gets single element',
      createdAt: Date.now(),
      script: `
        const el = await domBridge.query('h1');
        return el?.text;
      `,
      ui: '',
      permissions: { domRead: true, domWrite: true, storage: true },
    }

    const result = await executeApp(app, mockDomBridge, mockStorage)

    expect(mockDomBridge.query).toHaveBeenCalledWith('h1')
    expect(result).toBe('Main Title')
  })

  it('should use storage.get and storage.set', async () => {
    mockStorage.get.mockResolvedValue({ count: 5 })
    mockStorage.set.mockResolvedValue(undefined)

    const app: MiniApp = {
      id: 'test-4',
      name: 'Storage App',
      description: 'Uses storage',
      createdAt: Date.now(),
      script: `
        const data = await storage.get('myKey');
        const newCount = (data?.count || 0) + 1;
        await storage.set('myKey', { count: newCount });
        return newCount;
      `,
      ui: '',
      permissions: { domRead: true, domWrite: true, storage: true },
    }

    const result = await executeApp(app, mockDomBridge, mockStorage)

    expect(mockStorage.get).toHaveBeenCalledWith('myKey')
    expect(mockStorage.set).toHaveBeenCalledWith('myKey', { count: 6 })
    expect(result).toBe(6)
  })

  it('should handle errors in script', async () => {
    const app: MiniApp = {
      id: 'test-5',
      name: 'Error App',
      description: 'Has error',
      createdAt: Date.now(),
      script: `
        throw new Error('Something went wrong');
      `,
      ui: '',
      permissions: { domRead: true, domWrite: true, storage: true },
    }

    await expect(executeApp(app, mockDomBridge, mockStorage)).rejects.toThrow('Something went wrong')
  })

  it('should handle empty queryAll results', async () => {
    mockDomBridge.queryAll.mockResolvedValue([])

    const app: MiniApp = {
      id: 'test-6',
      name: 'Empty Results',
      description: 'No matches',
      createdAt: Date.now(),
      script: `
        const items = await domBridge.queryAll('.nonexistent');
        return items;
      `,
      ui: '',
      permissions: { domRead: true, domWrite: true, storage: true },
    }

    const result = await executeApp(app, mockDomBridge, mockStorage)
    expect(result).toEqual([])
  })

  it('should execute HackerNews-style title extraction', async () => {
    // Simulate HN page structure
    mockDomBridge.queryAll.mockResolvedValue([
      { text: 'Show HN: My cool project', tagName: 'A', className: 'titleline' },
      { text: 'Ask HN: Best practices for X', tagName: 'A', className: 'titleline' },
      { text: 'Some tech news article', tagName: 'A', className: 'titleline' },
    ])

    const app: MiniApp = {
      id: 'test-hn',
      name: 'HN Titles',
      description: 'Extract HN titles',
      createdAt: Date.now(),
      script: `
        const items = await domBridge.queryAll('.titleline > a');
        return items.map(i => i.text);
      `,
      ui: '<h3>Titles:</h3>',
      permissions: { domRead: true, domWrite: true, storage: true },
    }

    const result = await executeApp(app, mockDomBridge, mockStorage)

    expect(mockDomBridge.queryAll).toHaveBeenCalledWith('.titleline > a')
    expect(result).toEqual([
      'Show HN: My cool project',
      'Ask HN: Best practices for X',
      'Some tech news article',
    ])
  })
})
