import { describe, it, expect, vi, beforeEach } from 'vitest'
import { CrudStorage, CrudApp, type CrudAppConfig, type CrudRecord } from './CrudApp'

// ============================================================================
// CrudStorage Tests
// ============================================================================

describe('CrudStorage', () => {
  let mockStorage: { get: ReturnType<typeof vi.fn>; set: ReturnType<typeof vi.fn> }
  let crudStorage: CrudStorage

  beforeEach(() => {
    mockStorage = {
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn().mockResolvedValue(undefined),
    }
    crudStorage = new CrudStorage(mockStorage)
  })

  describe('getAll', () => {
    it('should return empty array when no records exist', async () => {
      const records = await crudStorage.getAll()
      expect(records).toEqual([])
    })

    it('should return existing records', async () => {
      const existingRecords = [
        { _id: '1', _createdAt: 1000, _updatedAt: 1000, name: 'Test' },
      ]
      mockStorage.get.mockResolvedValue(existingRecords)

      const records = await crudStorage.getAll()
      expect(records).toEqual(existingRecords)
    })
  })

  describe('add', () => {
    it('should add record with auto-generated _id', async () => {
      const record = await crudStorage.add({ name: 'Test Record' })

      expect(record._id).toBeDefined()
      expect(record._id).toMatch(/^\d+-[a-z0-9]+$/)
      expect(record.name).toBe('Test Record')
    })

    it('should add record with _createdAt timestamp', async () => {
      const before = Date.now()
      const record = await crudStorage.add({ name: 'Test' })
      const after = Date.now()

      expect(record._createdAt).toBeGreaterThanOrEqual(before)
      expect(record._createdAt).toBeLessThanOrEqual(after)
    })

    it('should add record with _updatedAt timestamp', async () => {
      const record = await crudStorage.add({ name: 'Test' })
      expect(record._updatedAt).toBe(record._createdAt)
    })

    it('should call storage.set with updated records array', async () => {
      await crudStorage.add({ name: 'Test' })

      expect(mockStorage.set).toHaveBeenCalledWith(
        '_crud_records',
        expect.arrayContaining([
          expect.objectContaining({ name: 'Test' }),
        ])
      )
    })

    it('should preserve existing records when adding new one', async () => {
      const existingRecords = [
        { _id: '1', _createdAt: 1000, _updatedAt: 1000, name: 'Existing' },
      ]
      mockStorage.get.mockResolvedValue(existingRecords)

      await crudStorage.add({ name: 'New' })

      expect(mockStorage.set).toHaveBeenCalledWith(
        '_crud_records',
        expect.arrayContaining([
          expect.objectContaining({ name: 'Existing' }),
          expect.objectContaining({ name: 'New' }),
        ])
      )
    })
  })

  describe('update', () => {
    it('should update existing record', async () => {
      const existingRecords: CrudRecord[] = [
        { _id: '1', _createdAt: 1000, _updatedAt: 1000, name: 'Old Name' },
      ]
      mockStorage.get.mockResolvedValue(existingRecords)

      const updated = await crudStorage.update('1', { name: 'New Name' })

      expect(updated).not.toBeNull()
      expect(updated?.name).toBe('New Name')
    })

    it('should update _updatedAt timestamp', async () => {
      const existingRecords: CrudRecord[] = [
        { _id: '1', _createdAt: 1000, _updatedAt: 1000, name: 'Test' },
      ]
      mockStorage.get.mockResolvedValue(existingRecords)

      const before = Date.now()
      const updated = await crudStorage.update('1', { name: 'Updated' })
      const after = Date.now()

      expect(updated?._updatedAt).toBeGreaterThanOrEqual(before)
      expect(updated?._updatedAt).toBeLessThanOrEqual(after)
    })

    it('should preserve _createdAt timestamp', async () => {
      const existingRecords: CrudRecord[] = [
        { _id: '1', _createdAt: 1000, _updatedAt: 1000, name: 'Test' },
      ]
      mockStorage.get.mockResolvedValue(existingRecords)

      const updated = await crudStorage.update('1', { name: 'Updated' })

      expect(updated?._createdAt).toBe(1000)
    })

    it('should return null for non-existent record', async () => {
      mockStorage.get.mockResolvedValue([])

      const result = await crudStorage.update('nonexistent', { name: 'Test' })

      expect(result).toBeNull()
    })
  })

  describe('delete', () => {
    it('should delete existing record', async () => {
      const existingRecords: CrudRecord[] = [
        { _id: '1', _createdAt: 1000, _updatedAt: 1000, name: 'To Delete' },
        { _id: '2', _createdAt: 1000, _updatedAt: 1000, name: 'To Keep' },
      ]
      mockStorage.get.mockResolvedValue(existingRecords)

      const result = await crudStorage.delete('1')

      expect(result).toBe(true)
      expect(mockStorage.set).toHaveBeenCalledWith(
        '_crud_records',
        [expect.objectContaining({ _id: '2', name: 'To Keep' })]
      )
    })

    it('should return false for non-existent record', async () => {
      mockStorage.get.mockResolvedValue([])

      const result = await crudStorage.delete('nonexistent')

      expect(result).toBe(false)
    })
  })
})

// ============================================================================
// CrudApp Tests
// ============================================================================

describe('CrudApp', () => {
  let mockStorage: { get: ReturnType<typeof vi.fn>; set: ReturnType<typeof vi.fn> }
  let mockUi: { setOutput: ReturnType<typeof vi.fn>; setHtml: ReturnType<typeof vi.fn> }

  beforeEach(() => {
    mockStorage = {
      get: vi.fn().mockResolvedValue([]),
      set: vi.fn().mockResolvedValue(undefined),
    }
    mockUi = {
      setOutput: vi.fn(),
      setHtml: vi.fn(),
    }
  })

  function createApp(config: Partial<CrudAppConfig> = {}): CrudApp {
    const fullConfig: CrudAppConfig = {
      name: 'Test App',
      schema: {
        name: { type: 'text', required: true },
        status: { type: 'select', options: ['Active', 'Done'] },
      },
      ...config,
    }
    const app = new CrudApp(fullConfig)
    app._init(mockStorage, mockUi)
    return app
  }

  describe('config normalization', () => {
    it('should default sortable to true', () => {
      const app = createApp({})
      // Access private config via type assertion for testing
      expect((app as unknown as { config: CrudAppConfig }).config.sortable).toBe(true)
    })

    it('should default searchable to true', () => {
      const app = createApp({})
      expect((app as unknown as { config: CrudAppConfig }).config.searchable).toBe(true)
    })

    it('should respect sortable: false', () => {
      const app = createApp({ sortable: false })
      expect((app as unknown as { config: CrudAppConfig }).config.sortable).toBe(false)
    })

    it('should default columns to all schema fields', () => {
      const app = createApp({
        schema: {
          field1: { type: 'text' },
          field2: { type: 'number' },
        },
      })
      expect((app as unknown as { config: CrudAppConfig }).config.columns).toEqual(['field1', 'field2'])
    })

    it('should create default labels from field names', () => {
      const app = createApp({
        schema: {
          firstName: { type: 'text' },
          dateApplied: { type: 'date' },
        },
      })
      const config = (app as unknown as { config: CrudAppConfig }).config
      expect(config.schema.firstName.label).toBe('First Name')
      expect(config.schema.dateApplied.label).toBe('Date Applied')
    })
  })

  describe('filtering', () => {
    it('should return all records when no search term', async () => {
      const records: CrudRecord[] = [
        { _id: '1', _createdAt: 1000, _updatedAt: 1000, name: 'Alice' },
        { _id: '2', _createdAt: 1000, _updatedAt: 1000, name: 'Bob' },
      ]
      mockStorage.get.mockResolvedValue(records)

      const app = createApp({ columns: ['name'] })
      await app.render()

      const filtered = app.getFilteredRecords()
      expect(filtered).toHaveLength(2)
    })

    it('should filter records by search term', async () => {
      const records: CrudRecord[] = [
        { _id: '1', _createdAt: 1000, _updatedAt: 1000, name: 'Alice' },
        { _id: '2', _createdAt: 1000, _updatedAt: 1000, name: 'Bob' },
      ]
      mockStorage.get.mockResolvedValue(records)

      const app = createApp({ columns: ['name'] })
      await app.render()

      // Set search term via state manipulation for testing
      const state = (app as unknown as { state: { searchTerm: string } }).state
      state.searchTerm = 'ali'

      const filtered = app.getFilteredRecords()
      expect(filtered).toHaveLength(1)
      expect(filtered[0].name).toBe('Alice')
    })

    it('should filter case-insensitively', async () => {
      const records: CrudRecord[] = [
        { _id: '1', _createdAt: 1000, _updatedAt: 1000, name: 'UPPERCASE' },
      ]
      mockStorage.get.mockResolvedValue(records)

      const app = createApp({ columns: ['name'] })
      await app.render()

      const state = (app as unknown as { state: { searchTerm: string } }).state
      state.searchTerm = 'upper'

      const filtered = app.getFilteredRecords()
      expect(filtered).toHaveLength(1)
    })
  })

  describe('sorting', () => {
    it('should sort records by field ascending', async () => {
      const records: CrudRecord[] = [
        { _id: '1', _createdAt: 1000, _updatedAt: 1000, name: 'Zoe' },
        { _id: '2', _createdAt: 1000, _updatedAt: 1000, name: 'Alice' },
        { _id: '3', _createdAt: 1000, _updatedAt: 1000, name: 'Mike' },
      ]

      const app = createApp({})
      const state = (app as unknown as { state: { sortField: string; sortDirection: string; records: CrudRecord[] } }).state
      state.records = records
      state.sortField = 'name'
      state.sortDirection = 'asc'

      const sorted = app.getSortedRecords(records)
      expect(sorted.map((r) => r.name)).toEqual(['Alice', 'Mike', 'Zoe'])
    })

    it('should sort records by field descending', async () => {
      const records: CrudRecord[] = [
        { _id: '1', _createdAt: 1000, _updatedAt: 1000, name: 'Alice' },
        { _id: '2', _createdAt: 1000, _updatedAt: 1000, name: 'Zoe' },
      ]

      const app = createApp({})
      const state = (app as unknown as { state: { sortField: string; sortDirection: string; records: CrudRecord[] } }).state
      state.records = records
      state.sortField = 'name'
      state.sortDirection = 'desc'

      const sorted = app.getSortedRecords(records)
      expect(sorted.map((r) => r.name)).toEqual(['Zoe', 'Alice'])
    })

    it('should sort numbers correctly', async () => {
      const records: CrudRecord[] = [
        { _id: '1', _createdAt: 1000, _updatedAt: 1000, amount: 100 },
        { _id: '2', _createdAt: 1000, _updatedAt: 1000, amount: 5 },
        { _id: '3', _createdAt: 1000, _updatedAt: 1000, amount: 50 },
      ]

      const app = createApp({ schema: { amount: { type: 'number' } } })
      const state = (app as unknown as { state: { sortField: string; sortDirection: string; records: CrudRecord[] } }).state
      state.records = records
      state.sortField = 'amount'
      state.sortDirection = 'asc'

      const sorted = app.getSortedRecords(records)
      expect(sorted.map((r) => r.amount)).toEqual([5, 50, 100])
    })

    it('should return unsorted when no sortField', async () => {
      const records: CrudRecord[] = [
        { _id: '1', _createdAt: 1000, _updatedAt: 1000, name: 'Zoe' },
        { _id: '2', _createdAt: 1000, _updatedAt: 1000, name: 'Alice' },
      ]

      const app = createApp({})
      const state = (app as unknown as { state: { sortField: string | null } }).state
      state.sortField = null

      const sorted = app.getSortedRecords(records)
      expect(sorted.map((r) => r.name)).toEqual(['Zoe', 'Alice'])
    })
  })

  describe('render', () => {
    it('should call ui.setHtml when rendering', async () => {
      const app = createApp({})
      await app.render()

      expect(mockUi.setHtml).toHaveBeenCalled()
    })

    it('should render empty state when no records', async () => {
      const app = createApp({})
      await app.render()

      const html = mockUi.setHtml.mock.calls[0][0]
      expect(html).toContain('No records yet')
    })

    it('should render table with records', async () => {
      const records: CrudRecord[] = [
        { _id: '1', _createdAt: 1000, _updatedAt: 1000, name: 'Test Record' },
      ]
      mockStorage.get.mockResolvedValue(records)

      const app = createApp({ columns: ['name'] })
      await app.render()

      const html = mockUi.setHtml.mock.calls[0][0]
      expect(html).toContain('crud-table')
      expect(html).toContain('Test Record')
    })

    it('should render add button with app name', async () => {
      const app = createApp({ name: 'Job Application' })
      await app.render()

      const html = mockUi.setHtml.mock.calls[0][0]
      expect(html).toContain('+ Add Job Application')
    })

    it('should render search input when searchable', async () => {
      const app = createApp({ searchable: true })
      await app.render()

      const html = mockUi.setHtml.mock.calls[0][0]
      expect(html).toContain('crud-search')
    })

    it('should not render search input when searchable is false', async () => {
      const app = createApp({ searchable: false })
      await app.render()

      const html = mockUi.setHtml.mock.calls[0][0]
      expect(html).not.toContain('crud-search')
    })

    it('should render sortable columns with data-sort attribute', async () => {
      const records: CrudRecord[] = [
        { _id: '1', _createdAt: 1000, _updatedAt: 1000, name: 'Test' },
      ]
      mockStorage.get.mockResolvedValue(records)

      const app = createApp({ sortable: true, columns: ['name'] })
      await app.render()

      const html = mockUi.setHtml.mock.calls[0][0]
      expect(html).toContain('data-sort="name"')
      expect(html).toContain('crud-sortable')
    })

    it('should render record count in footer', async () => {
      const records: CrudRecord[] = [
        { _id: '1', _createdAt: 1000, _updatedAt: 1000, name: 'One' },
        { _id: '2', _createdAt: 1000, _updatedAt: 1000, name: 'Two' },
        { _id: '3', _createdAt: 1000, _updatedAt: 1000, name: 'Three' },
      ]
      mockStorage.get.mockResolvedValue(records)

      const app = createApp({ columns: ['name'] })
      await app.render()

      const html = mockUi.setHtml.mock.calls[0][0]
      expect(html).toContain('3 records')
    })
  })

  describe('form field rendering', () => {
    it('should handle date field with today default', async () => {
      const app = createApp({
        schema: {
          dateApplied: { type: 'date', defaultValue: 'today' },
        },
      })

      // Access private method for testing
      const renderFormField = (app as unknown as { renderFormField: (field: string, config: unknown, value: unknown) => string }).renderFormField.bind(app)
      const html = renderFormField('dateApplied', { type: 'date', defaultValue: 'today' }, undefined)

      const today = new Date().toISOString().split('T')[0]
      expect(html).toContain(`value="${today}"`)
    })

    it('should render select field with options', async () => {
      const app = createApp({
        schema: {
          status: { type: 'select', options: ['Active', 'Done', 'Pending'] },
        },
      })

      const renderFormField = (app as unknown as { renderFormField: (field: string, config: unknown, value: unknown) => string }).renderFormField.bind(app)
      const html = renderFormField('status', { type: 'select', options: ['Active', 'Done', 'Pending'] }, 'Done')

      expect(html).toContain('<select')
      expect(html).toContain('<option value="Active"')
      expect(html).toContain('<option value="Done" selected')
      expect(html).toContain('<option value="Pending"')
    })

    it('should render checkbox field', async () => {
      const app = createApp({
        schema: {
          completed: { type: 'checkbox' },
        },
      })

      const renderFormField = (app as unknown as { renderFormField: (field: string, config: unknown, value: unknown) => string }).renderFormField.bind(app)
      const html = renderFormField('completed', { type: 'checkbox' }, true)

      expect(html).toContain('type="checkbox"')
      expect(html).toContain('checked')
    })

    it('should render textarea field', async () => {
      const app = createApp({
        schema: {
          notes: { type: 'textarea' },
        },
      })

      const renderFormField = (app as unknown as { renderFormField: (field: string, config: unknown, value: unknown) => string }).renderFormField.bind(app)
      const html = renderFormField('notes', { type: 'textarea' }, 'Some notes')

      expect(html).toContain('<textarea')
      expect(html).toContain('Some notes')
    })

    it('should mark required fields', async () => {
      const app = createApp({
        schema: {
          name: { type: 'text', required: true },
        },
      })

      const renderFormField = (app as unknown as { renderFormField: (field: string, config: unknown, value: unknown) => string }).renderFormField.bind(app)
      const html = renderFormField('name', { type: 'text', required: true }, '')

      expect(html).toContain('required')
      expect(html).toContain('*')
    })
  })

  describe('value formatting', () => {
    it('should format checkbox values as checkmarks', async () => {
      const records: CrudRecord[] = [
        { _id: '1', _createdAt: 1000, _updatedAt: 1000, completed: true },
        { _id: '2', _createdAt: 1000, _updatedAt: 1000, completed: false },
      ]
      mockStorage.get.mockResolvedValue(records)

      const app = createApp({
        schema: { completed: { type: 'checkbox' } },
        columns: ['completed'],
      })
      await app.render()

      const html = mockUi.setHtml.mock.calls[0][0]
      expect(html).toContain('✓')
      expect(html).toContain('✗')
    })

    it('should format date values as localized strings', async () => {
      const records: CrudRecord[] = [
        { _id: '1', _createdAt: 1000, _updatedAt: 1000, date: '2024-01-15' },
      ]
      mockStorage.get.mockResolvedValue(records)

      const app = createApp({
        schema: { date: { type: 'date' } },
        columns: ['date'],
      })
      await app.render()

      const html = mockUi.setHtml.mock.calls[0][0]
      // Should contain formatted date (locale-dependent)
      expect(html).toContain('2024') // At minimum should contain the year
    })

    it('should format URL values as links', async () => {
      const records: CrudRecord[] = [
        { _id: '1', _createdAt: 1000, _updatedAt: 1000, url: 'https://example.com' },
      ]
      mockStorage.get.mockResolvedValue(records)

      const app = createApp({
        schema: { url: { type: 'url' } },
        columns: ['url'],
      })
      await app.render()

      const html = mockUi.setHtml.mock.calls[0][0]
      expect(html).toContain('href="https://example.com"')
      expect(html).toContain('target="_blank"')
    })

    it('should show dash for null/empty values', async () => {
      const records: CrudRecord[] = [
        { _id: '1', _createdAt: 1000, _updatedAt: 1000, name: null },
      ]
      mockStorage.get.mockResolvedValue(records)

      const app = createApp({
        schema: { name: { type: 'text' } },
        columns: ['name'],
      })
      await app.render()

      const html = mockUi.setHtml.mock.calls[0][0]
      expect(html).toContain('>-<')
    })
  })
})
