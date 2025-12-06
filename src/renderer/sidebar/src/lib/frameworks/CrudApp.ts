/**
 * CrudApp Framework
 *
 * A framework for generating consistent CRUD apps.
 * LLM-generated apps configure this framework instead of writing raw CRUD code.
 */

// ============================================================================
// Types
// ============================================================================

export type FieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'date'
  | 'select'
  | 'checkbox'
  | 'url'
  | 'email'

export interface FieldConfig {
  type: FieldType
  label?: string
  required?: boolean
  options?: string[] // For select type
  placeholder?: string
  defaultValue?: unknown
}

export interface CrudAppConfig {
  name: string
  schema: Record<string, FieldConfig>
  columns?: string[] // Columns to show in table (defaults to all)
  sortable?: boolean // Enable column sorting (default: true)
  searchable?: boolean // Enable search bar (default: true)
  defaultSort?: { field: string; direction: 'asc' | 'desc' }
}

export interface CrudRecord {
  _id: string
  _createdAt: number
  _updatedAt: number
  [key: string]: unknown
}

interface StorageAPI {
  get: <T = unknown>(key: string) => Promise<T | null>
  set: (key: string, value: unknown) => Promise<void>
}

interface UIApi {
  setOutput: (output: unknown) => void
  setHtml: (html: string) => void
}

interface CrudState {
  records: CrudRecord[]
  searchTerm: string
  sortField: string | null
  sortDirection: 'asc' | 'desc'
  editingRecord: CrudRecord | null
  isModalOpen: boolean
}

// ============================================================================
// CrudStorage - Wraps the app storage API for record management
// ============================================================================

export class CrudStorage {
  private storage: StorageAPI
  private storageKey = '_crud_records'

  constructor(storage: StorageAPI) {
    this.storage = storage
  }

  async getAll(): Promise<CrudRecord[]> {
    const records = await this.storage.get<CrudRecord[]>(this.storageKey)
    return records || []
  }

  async save(records: CrudRecord[]): Promise<void> {
    await this.storage.set(this.storageKey, records)
  }

  async add(data: Partial<CrudRecord>): Promise<CrudRecord> {
    const records = await this.getAll()
    const record: CrudRecord = {
      _id: this.generateId(),
      _createdAt: Date.now(),
      _updatedAt: Date.now(),
      ...data,
    }
    records.push(record)
    await this.save(records)
    return record
  }

  async update(id: string, data: Partial<CrudRecord>): Promise<CrudRecord | null> {
    const records = await this.getAll()
    const index = records.findIndex((r) => r._id === id)
    if (index === -1) return null

    records[index] = {
      ...records[index],
      ...data,
      _updatedAt: Date.now(),
    }
    await this.save(records)
    return records[index]
  }

  async delete(id: string): Promise<boolean> {
    const records = await this.getAll()
    const filtered = records.filter((r) => r._id !== id)
    if (filtered.length === records.length) return false
    await this.save(filtered)
    return true
  }

  private generateId(): string {
    return `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`
  }
}

// ============================================================================
// CrudApp - Main framework class
// ============================================================================

export class CrudApp {
  private config: CrudAppConfig
  private storage!: CrudStorage
  private ui!: UIApi
  private state: CrudState

  constructor(config: CrudAppConfig) {
    this.config = this.normalizeConfig(config)
    this.state = {
      records: [],
      searchTerm: '',
      sortField: config.defaultSort?.field || null,
      sortDirection: config.defaultSort?.direction || 'asc',
      editingRecord: null,
      isModalOpen: false,
    }
  }

  /**
   * Initialize with runtime APIs (called by framework injector in AppContainer)
   */
  _init(storage: StorageAPI, ui: UIApi): void {
    this.storage = new CrudStorage(storage)
    this.ui = ui
  }

  /**
   * Main entry point - load data and render UI
   */
  async render(): Promise<void> {
    await this.loadRecords()
    this.renderUI()
  }

  // --------------------------------------------------------------------------
  // Config normalization
  // --------------------------------------------------------------------------

  private normalizeConfig(config: CrudAppConfig): CrudAppConfig {
    // Set defaults
    const normalized: CrudAppConfig = {
      ...config,
      sortable: config.sortable !== false,
      searchable: config.searchable !== false,
      columns: config.columns || Object.keys(config.schema),
    }

    // Normalize field configs with default labels
    for (const [field, fieldConfig] of Object.entries(normalized.schema)) {
      if (!fieldConfig.label) {
        fieldConfig.label = this.capitalize(field)
      }
    }

    return normalized
  }

  // --------------------------------------------------------------------------
  // Data operations
  // --------------------------------------------------------------------------

  private async loadRecords(): Promise<void> {
    this.state.records = await this.storage.getAll()
  }

  getFilteredRecords(): CrudRecord[] {
    if (!this.state.searchTerm) return this.state.records

    const term = this.state.searchTerm.toLowerCase()
    const columns = this.config.columns || Object.keys(this.config.schema)

    return this.state.records.filter((record) =>
      columns.some((col) => {
        const value = record[col]
        return value != null && String(value).toLowerCase().includes(term)
      })
    )
  }

  getSortedRecords(records: CrudRecord[]): CrudRecord[] {
    if (!this.state.sortField) return records

    const field = this.state.sortField
    const dir = this.state.sortDirection

    return [...records].sort((a, b) => {
      const aVal = a[field] ?? ''
      const bVal = b[field] ?? ''

      let cmp: number
      if (typeof aVal === 'number' && typeof bVal === 'number') {
        cmp = aVal - bVal
      } else {
        cmp = String(aVal).localeCompare(String(bVal))
      }

      return dir === 'asc' ? cmp : -cmp
    })
  }

  // --------------------------------------------------------------------------
  // UI Rendering
  // --------------------------------------------------------------------------

  private renderUI(): void {
    const html = `
      <div class="crud-app">
        ${this.renderToolbar()}
        ${this.renderTable()}
        ${this.state.isModalOpen ? this.renderModal() : ''}
      </div>
    `
    this.ui.setHtml(html)
    this.attachEventListeners()
  }

  private renderToolbar(): string {
    return `
      <div class="crud-toolbar">
        <button class="crud-btn crud-btn-primary" data-action="add">
          + Add ${this.config.name}
        </button>
        ${
          this.config.searchable
            ? `
          <input
            type="text"
            class="crud-search"
            placeholder="Search..."
            value="${this.escapeHtml(this.state.searchTerm)}"
            data-action="search"
          />
        `
            : ''
        }
      </div>
    `
  }

  private renderTable(): string {
    const columns = this.config.columns || Object.keys(this.config.schema)
    const filtered = this.getFilteredRecords()
    const sorted = this.getSortedRecords(filtered)

    if (sorted.length === 0) {
      return `
        <div class="crud-empty">
          <p>No records yet</p>
          <p class="crud-empty-hint">Click "+ Add ${this.config.name}" to create one</p>
        </div>
      `
    }

    return `
      <table class="crud-table">
        <thead>
          <tr>
            ${columns
              .map((col) => {
                const sortable = this.config.sortable
                const isSorted = this.state.sortField === col
                const sortIcon = isSorted ? (this.state.sortDirection === 'asc' ? ' ▲' : ' ▼') : ''
                return `
                <th
                  class="${sortable ? 'crud-sortable' : ''} ${isSorted ? 'sorted' : ''}"
                  data-sort="${col}"
                >
                  ${this.getFieldLabel(col)}${sortIcon}
                </th>
              `
              })
              .join('')}
            <th class="crud-actions-col">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${sorted
            .map(
              (record) => `
            <tr data-id="${record._id}">
              ${columns.map((col) => `<td>${this.formatValue(record[col], col)}</td>`).join('')}
              <td class="crud-actions">
                <button class="crud-btn-icon" data-action="edit" data-id="${record._id}" title="Edit">
                  ✏️
                </button>
                <button class="crud-btn-icon" data-action="delete" data-id="${record._id}" title="Delete">
                  🗑️
                </button>
              </td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
      <div class="crud-footer">
        ${sorted.length} record${sorted.length !== 1 ? 's' : ''}
        ${filtered.length !== this.state.records.length ? ` (filtered from ${this.state.records.length})` : ''}
      </div>
    `
  }

  private renderModal(): string {
    const isEdit = this.state.editingRecord !== null
    const record = this.state.editingRecord || {}

    return `
      <div class="crud-modal-overlay" data-action="close-modal">
        <div class="crud-modal" onclick="event.stopPropagation()">
          <div class="crud-modal-header">
            <h3>${isEdit ? 'Edit' : 'Add'} ${this.config.name}</h3>
            <button class="crud-btn-icon" data-action="close-modal">✕</button>
          </div>
          <form class="crud-form" data-action="save">
            ${Object.entries(this.config.schema)
              .map(([field, config]) => this.renderFormField(field, config, record[field]))
              .join('')}
            <div class="crud-form-actions">
              <button type="button" class="crud-btn" data-action="close-modal">Cancel</button>
              <button type="submit" class="crud-btn crud-btn-primary">
                ${isEdit ? 'Save Changes' : 'Create'}
              </button>
            </div>
          </form>
        </div>
      </div>
    `
  }

  private renderFormField(field: string, config: FieldConfig, value: unknown): string {
    const label = config.label || this.capitalize(field)
    const required = config.required ? 'required' : ''
    let currentValue = value ?? config.defaultValue ?? ''

    // Handle 'today' special value for date fields
    if (config.type === 'date' && currentValue === 'today') {
      currentValue = new Date().toISOString().split('T')[0]
    }

    switch (config.type) {
      case 'textarea':
        return `
          <div class="crud-field">
            <label>${label}${config.required ? ' *' : ''}</label>
            <textarea
              name="${field}"
              ${required}
              placeholder="${config.placeholder || ''}"
            >${this.escapeHtml(String(currentValue))}</textarea>
          </div>
        `

      case 'select':
        return `
          <div class="crud-field">
            <label>${label}${config.required ? ' *' : ''}</label>
            <select name="${field}" ${required}>
              <option value="">Select...</option>
              ${(config.options || [])
                .map(
                  (opt) =>
                    `<option value="${this.escapeHtml(opt)}" ${currentValue === opt ? 'selected' : ''}>${this.escapeHtml(opt)}</option>`
                )
                .join('')}
            </select>
          </div>
        `

      case 'checkbox':
        return `
          <div class="crud-field crud-field-checkbox">
            <label>
              <input
                type="checkbox"
                name="${field}"
                ${currentValue ? 'checked' : ''}
              />
              ${label}
            </label>
          </div>
        `

      default:
        return `
          <div class="crud-field">
            <label>${label}${config.required ? ' *' : ''}</label>
            <input
              type="${this.getInputType(config.type)}"
              name="${field}"
              value="${this.escapeHtml(String(currentValue))}"
              ${required}
              placeholder="${config.placeholder || ''}"
            />
          </div>
        `
    }
  }

  // --------------------------------------------------------------------------
  // Event handling
  // --------------------------------------------------------------------------

  private attachEventListeners(): void {
    // Use setTimeout to ensure DOM is ready
    setTimeout(() => {
      const container = document.querySelector('.crud-app')
      if (!container) return

      // Delegate click events
      container.addEventListener('click', async (e) => {
        const target = e.target as HTMLElement
        const actionEl = target.closest('[data-action]') as HTMLElement | null
        if (!actionEl) return

        const action = actionEl.dataset.action
        const id = actionEl.dataset.id

        switch (action) {
          case 'add':
            this.openModal()
            break
          case 'edit':
            if (id) this.openModal(id)
            break
          case 'delete':
            if (id && confirm('Delete this record?')) {
              await this.storage.delete(id)
              await this.loadRecords()
              this.renderUI()
            }
            break
          case 'close-modal':
            this.closeModal()
            break
        }
      })

      // Sort handler
      if (this.config.sortable) {
        container.querySelectorAll('[data-sort]').forEach((th) => {
          th.addEventListener('click', () => {
            const field = (th as HTMLElement).dataset.sort!
            if (this.state.sortField === field) {
              this.state.sortDirection = this.state.sortDirection === 'asc' ? 'desc' : 'asc'
            } else {
              this.state.sortField = field
              this.state.sortDirection = 'asc'
            }
            this.renderUI()
          })
        })
      }

      // Search handler
      const searchInput = container.querySelector('.crud-search') as HTMLInputElement | null
      if (searchInput) {
        searchInput.addEventListener('input', (e) => {
          this.state.searchTerm = (e.target as HTMLInputElement).value
          this.renderUI()
          // Re-focus the search input after render
          setTimeout(() => {
            const newInput = document.querySelector('.crud-search') as HTMLInputElement
            if (newInput) {
              newInput.focus()
              newInput.setSelectionRange(newInput.value.length, newInput.value.length)
            }
          }, 0)
        })
      }

      // Form submit handler
      const form = container.querySelector('.crud-form') as HTMLFormElement | null
      if (form) {
        form.addEventListener('submit', async (e) => {
          e.preventDefault()
          await this.handleSave(form)
        })
      }
    }, 0)
  }

  private openModal(id?: string): void {
    if (id) {
      this.state.editingRecord = this.state.records.find((r) => r._id === id) || null
    } else {
      this.state.editingRecord = null
    }
    this.state.isModalOpen = true
    this.renderUI()
  }

  private closeModal(): void {
    this.state.isModalOpen = false
    this.state.editingRecord = null
    this.renderUI()
  }

  private async handleSave(form: HTMLFormElement): Promise<void> {
    const formData = new FormData(form)
    const data: Record<string, unknown> = {}

    for (const [field, config] of Object.entries(this.config.schema)) {
      if (config.type === 'checkbox') {
        data[field] = formData.has(field)
      } else if (config.type === 'number') {
        const val = formData.get(field)
        data[field] = val ? Number(val) : null
      } else {
        data[field] = formData.get(field) || ''
      }
    }

    if (this.state.editingRecord) {
      await this.storage.update(this.state.editingRecord._id, data)
    } else {
      await this.storage.add(data)
    }

    await this.loadRecords()
    this.closeModal()
  }

  // --------------------------------------------------------------------------
  // Helpers
  // --------------------------------------------------------------------------

  private getFieldLabel(field: string): string {
    return this.config.schema[field]?.label || this.capitalize(field)
  }

  private formatValue(value: unknown, field: string): string {
    if (value == null || value === '') return '-'

    const config = this.config.schema[field]
    if (!config) return this.escapeHtml(String(value))

    if (config.type === 'checkbox') {
      return value ? '✓' : '✗'
    }

    if (config.type === 'date' && typeof value === 'string') {
      try {
        return new Date(value).toLocaleDateString()
      } catch {
        return value
      }
    }

    if (config.type === 'url' && typeof value === 'string') {
      return `<a href="${this.escapeHtml(value)}" target="_blank" class="crud-link">🔗 Link</a>`
    }

    return this.escapeHtml(String(value))
  }

  private getInputType(type: FieldType): string {
    switch (type) {
      case 'number':
        return 'number'
      case 'date':
        return 'date'
      case 'email':
        return 'email'
      case 'url':
        return 'url'
      default:
        return 'text'
    }
  }

  private capitalize(str: string): string {
    // Convert camelCase to Title Case
    return str
      .replace(/([A-Z])/g, ' $1')
      .replace(/^./, (s) => s.toUpperCase())
      .trim()
  }

  private escapeHtml(str: string): string {
    const div = document.createElement('div')
    div.textContent = str
    return div.innerHTML
  }
}

// ============================================================================
// Export framework code as string for injection
// ============================================================================

export function getCrudAppFrameworkCode(): string {
  // This returns the CrudStorage and CrudApp classes as a string
  // that can be injected into the app runtime
  return `
// CrudStorage class
class CrudStorage {
  constructor(storage) {
    this.storage = storage;
    this.storageKey = '_crud_records';
  }

  async getAll() {
    const records = await this.storage.get(this.storageKey);
    return records || [];
  }

  async save(records) {
    await this.storage.set(this.storageKey, records);
  }

  async add(data) {
    const records = await this.getAll();
    const record = {
      _id: this.generateId(),
      _createdAt: Date.now(),
      _updatedAt: Date.now(),
      ...data,
    };
    records.push(record);
    await this.save(records);
    return record;
  }

  async update(id, data) {
    const records = await this.getAll();
    const index = records.findIndex((r) => r._id === id);
    if (index === -1) return null;
    records[index] = { ...records[index], ...data, _updatedAt: Date.now() };
    await this.save(records);
    return records[index];
  }

  async delete(id) {
    const records = await this.getAll();
    const filtered = records.filter((r) => r._id !== id);
    if (filtered.length === records.length) return false;
    await this.save(filtered);
    return true;
  }

  generateId() {
    return Date.now() + '-' + Math.random().toString(36).substring(2, 9);
  }
}

// CrudApp class
class CrudApp {
  constructor(config) {
    this.config = this.normalizeConfig(config);
    this.state = {
      records: [],
      searchTerm: '',
      sortField: config.defaultSort?.field || null,
      sortDirection: config.defaultSort?.direction || 'asc',
      editingRecord: null,
      isModalOpen: false,
    };
  }

  _init(storageApi, uiApi) {
    this.storage = new CrudStorage(storageApi);
    this.ui = uiApi;
  }

  async render() {
    await this.loadRecords();
    this.renderUI();
  }

  normalizeConfig(config) {
    const normalized = {
      ...config,
      sortable: config.sortable !== false,
      searchable: config.searchable !== false,
      columns: config.columns || Object.keys(config.schema),
    };
    for (const [field, fieldConfig] of Object.entries(normalized.schema)) {
      if (!fieldConfig.label) {
        fieldConfig.label = this.capitalize(field);
      }
    }
    return normalized;
  }

  async loadRecords() {
    this.state.records = await this.storage.getAll();
  }

  getFilteredRecords() {
    if (!this.state.searchTerm) return this.state.records;
    const term = this.state.searchTerm.toLowerCase();
    const columns = this.config.columns || Object.keys(this.config.schema);
    return this.state.records.filter((record) =>
      columns.some((col) => {
        const value = record[col];
        return value != null && String(value).toLowerCase().includes(term);
      })
    );
  }

  getSortedRecords(records) {
    if (!this.state.sortField) return records;
    const field = this.state.sortField;
    const dir = this.state.sortDirection;
    return [...records].sort((a, b) => {
      const aVal = a[field] ?? '';
      const bVal = b[field] ?? '';
      let cmp;
      if (typeof aVal === 'number' && typeof bVal === 'number') {
        cmp = aVal - bVal;
      } else {
        cmp = String(aVal).localeCompare(String(bVal));
      }
      return dir === 'asc' ? cmp : -cmp;
    });
  }

  renderUI() {
    console.log('[CrudApp] renderUI called');
    const html = \`
      <div class="crud-app text-sm">
        \${this.renderToolbar()}
        \${this.renderTable()}
        \${this.state.isModalOpen ? this.renderModal() : ''}
      </div>
    \`;
    console.log('[CrudApp] Setting HTML, length:', html.length);
    this.ui.setHtml(html);
    console.log('[CrudApp] HTML set, calling attachEventListeners');
    this.attachEventListeners();
  }

  renderToolbar() {
    return \`
      <div class="flex gap-3 mb-4 flex-wrap">
        <button class="px-4 py-2 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 text-sm font-medium" data-action="add">
          + Add \${this.config.name}
        </button>
        \${this.config.searchable ? \`
          <input
            type="text"
            class="crud-search flex-1 min-w-[150px] px-3 py-2 border border-border rounded-lg bg-background text-foreground text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
            placeholder="Search..."
            value="\${this.escapeHtml(this.state.searchTerm)}"
            data-action="search"
          />
        \` : ''}
      </div>
    \`;
  }

  renderTable() {
    const columns = this.config.columns || Object.keys(this.config.schema);
    const filtered = this.getFilteredRecords();
    const sorted = this.getSortedRecords(filtered);

    if (sorted.length === 0) {
      return \`
        <div class="text-center py-12 text-muted-foreground">
          <p>No records yet</p>
          <p class="text-xs mt-2 opacity-70">Click "+ Add \${this.config.name}" to create one</p>
        </div>
      \`;
    }

    return \`
      <div class="overflow-x-auto">
        <table class="w-full border-collapse">
          <thead>
            <tr>
              \${columns.map((col) => {
                const sortable = this.config.sortable;
                const isSorted = this.state.sortField === col;
                const sortIcon = isSorted ? (this.state.sortDirection === 'asc' ? ' ▲' : ' ▼') : '';
                return \`
                  <th class="px-3 py-2 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider bg-muted/50 border-b border-border \${sortable ? 'cursor-pointer hover:bg-muted select-none' : ''} \${isSorted ? 'text-primary' : ''}" data-sort="\${col}">
                    \${this.getFieldLabel(col)}\${sortIcon}
                  </th>
                \`;
              }).join('')}
              <th class="px-3 py-2 text-center text-xs font-medium text-muted-foreground uppercase tracking-wider bg-muted/50 border-b border-border w-24">Actions</th>
            </tr>
          </thead>
          <tbody>
            \${sorted.map((record) => \`
              <tr class="hover:bg-muted/30 border-b border-border" data-id="\${record._id}">
                \${columns.map((col) => \`<td class="px-3 py-2">\${this.formatValue(record[col], col)}</td>\`).join('')}
                <td class="px-3 py-2 text-center whitespace-nowrap">
                  <button class="p-1 rounded hover:bg-muted" data-action="edit" data-id="\${record._id}" title="Edit">✏️</button>
                  <button class="p-1 rounded hover:bg-muted" data-action="delete" data-id="\${record._id}" title="Delete">🗑️</button>
                </td>
              </tr>
            \`).join('')}
          </tbody>
        </table>
      </div>
      <div class="text-xs text-muted-foreground text-right mt-3">
        \${sorted.length} record\${sorted.length !== 1 ? 's' : ''}
        \${filtered.length !== this.state.records.length ? \` (filtered from \${this.state.records.length})\` : ''}
      </div>
    \`;
  }

  renderModal() {
    const isEdit = this.state.editingRecord !== null;
    const record = this.state.editingRecord || {};

    return \`
      <div class="fixed inset-0 bg-black/50 flex items-center justify-center z-50 crud-modal-overlay">
        <div class="bg-background rounded-xl shadow-xl w-[90%] max-w-md max-h-[90vh] overflow-y-auto crud-modal-content">
          <div class="flex items-center justify-between px-5 py-4 border-b border-border">
            <h3 class="text-lg font-semibold">\${isEdit ? 'Edit' : 'Add'} \${this.config.name}</h3>
            <div class="flex items-center gap-2">
              <button type="button" class="px-2 py-1 text-xs border border-border rounded hover:bg-muted flex items-center gap-1" data-action="fill-from-page" title="Extract data from the current page using AI vision">
                <span class="fill-btn-icon">📷</span>
                <span class="fill-btn-text">Fill from Page</span>
              </button>
              <button type="button" class="p-1 rounded hover:bg-muted" data-action="close-modal">✕</button>
            </div>
          </div>
          <form class="crud-form p-5">
            \${Object.entries(this.config.schema).map(([field, config]) =>
              this.renderFormField(field, config, record[field])
            ).join('')}
            <div class="flex justify-end gap-3 mt-6 pt-4 border-t border-border">
              <button type="button" class="px-4 py-2 border border-border rounded-lg hover:bg-muted text-sm" data-action="close-modal">Cancel</button>
              <button type="button" class="px-4 py-2 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 text-sm font-medium" data-action="submit-form">
                \${isEdit ? 'Save Changes' : 'Create'}
              </button>
            </div>
          </form>
        </div>
      </div>
    \`;
  }

  renderFormField(field, config, value) {
    const label = config.label || this.capitalize(field);
    const required = config.required ? 'required' : '';
    let currentValue = value ?? config.defaultValue ?? '';

    if (config.type === 'date' && currentValue === 'today') {
      currentValue = new Date().toISOString().split('T')[0];
    }

    const inputClasses = 'w-full px-3 py-2 border border-border rounded-lg bg-background text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary/20';

    switch (config.type) {
      case 'textarea':
        return \`
          <div class="mb-4">
            <label class="block mb-1.5 text-sm font-medium">\${label}\${config.required ? ' *' : ''}</label>
            <textarea name="\${field}" \${required} placeholder="\${config.placeholder || ''}" class="\${inputClasses} min-h-[100px] resize-y">\${this.escapeHtml(String(currentValue))}</textarea>
          </div>
        \`;
      case 'select':
        return \`
          <div class="mb-4">
            <label class="block mb-1.5 text-sm font-medium">\${label}\${config.required ? ' *' : ''}</label>
            <select name="\${field}" \${required} class="\${inputClasses}">
              <option value="">Select...</option>
              \${(config.options || []).map((opt) =>
                \`<option value="\${this.escapeHtml(opt)}" \${currentValue === opt ? 'selected' : ''}>\${this.escapeHtml(opt)}</option>\`
              ).join('')}
            </select>
          </div>
        \`;
      case 'checkbox':
        return \`
          <div class="mb-4">
            <label class="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" name="\${field}" \${currentValue ? 'checked' : ''} class="w-4 h-4 rounded border-border" />
              <span class="text-sm font-medium">\${label}</span>
            </label>
          </div>
        \`;
      default:
        return \`
          <div class="mb-4">
            <label class="block mb-1.5 text-sm font-medium">\${label}\${config.required ? ' *' : ''}</label>
            <input
              type="\${this.getInputType(config.type)}"
              name="\${field}"
              value="\${this.escapeHtml(String(currentValue))}"
              \${required}
              placeholder="\${config.placeholder || ''}"
              class="\${inputClasses}"
            />
          </div>
        \`;
    }
  }

  attachEventListeners() {
    const self = this;
    setTimeout(() => {
      const container = document.querySelector('.crud-app');
      console.log('[CrudApp] attachEventListeners - container:', container);
      if (!container) {
        console.error('[CrudApp] Container .crud-app not found!');
        return;
      }

      // Note: DOM is replaced each render, so listeners need to be attached fresh each time
      console.log('[CrudApp] Attaching click event listener to container');
      container.addEventListener('click', async (e) => {
        console.log('[CrudApp] Click detected, target:', e.target);
        const target = e.target;

        // Check if click is on the modal overlay (background) to close
        if (target.classList && target.classList.contains('crud-modal-overlay')) {
          console.log('[CrudApp] Click on modal overlay - closing');
          self.closeModal();
          return;
        }

        const actionEl = target.closest('[data-action]');
        console.log('[CrudApp] actionEl:', actionEl);
        if (!actionEl) return;

        const action = actionEl.dataset.action;
        console.log('[CrudApp] Action:', action);
        const id = actionEl.dataset.id;

        switch (action) {
          case 'add':
            self.openModal();
            break;
          case 'edit':
            if (id) self.openModal(id);
            break;
          case 'delete':
            if (id && confirm('Delete this record?')) {
              await self.storage.delete(id);
              await self.loadRecords();
              self.renderUI();
            }
            break;
          case 'close-modal':
            self.closeModal();
            break;
          case 'submit-form':
            console.log('[CrudApp] Submit form action triggered');
            const formEl = document.querySelector('.crud-form');
            if (formEl) {
              await self.handleSave(formEl);
            }
            break;
          case 'fill-from-page':
            console.log('[CrudApp] Fill from page action triggered');
            await self.fillFromPage();
            break;
        }
      });

      if (self.config.sortable) {
        container.querySelectorAll('[data-sort]').forEach((th) => {
          th.addEventListener('click', () => {
            const field = th.dataset.sort;
            if (self.state.sortField === field) {
              self.state.sortDirection = self.state.sortDirection === 'asc' ? 'desc' : 'asc';
            } else {
              self.state.sortField = field;
              self.state.sortDirection = 'asc';
            }
            self.renderUI();
          });
        });
      }

      const searchInput = container.querySelector('.crud-search');
      if (searchInput) {
        searchInput.addEventListener('input', (e) => {
          self.state.searchTerm = e.target.value;
          self.renderUI();
          setTimeout(() => {
            const newInput = document.querySelector('.crud-search');
            if (newInput) {
              newInput.focus();
              newInput.setSelectionRange(newInput.value.length, newInput.value.length);
            }
          }, 0);
        });
      }

      const form = container.querySelector('.crud-form');
      console.log('[CrudApp] Form element:', form);
      if (form) {
        console.log('[CrudApp] Attaching form submit handler');
        form.addEventListener('submit', async (e) => {
          console.log('[CrudApp] Form submit triggered!');
          e.preventDefault();
          await self.handleSave(form);
        });
      } else {
        console.log('[CrudApp] No form found (modal not open)');
      }
    }, 0);
  }

  openModal(id) {
    if (id) {
      this.state.editingRecord = this.state.records.find((r) => r._id === id) || null;
    } else {
      this.state.editingRecord = null;
    }
    this.state.isModalOpen = true;
    this.renderUI();
  }

  closeModal() {
    this.state.isModalOpen = false;
    this.state.editingRecord = null;
    this.renderUI();
  }

  async handleSave(form) {
    console.log('[CrudApp] handleSave called, form:', form);
    const formData = new FormData(form);
    const data = {};
    console.log('[CrudApp] Schema fields:', Object.keys(this.config.schema));
    for (const [field, config] of Object.entries(this.config.schema)) {
      if (config.type === 'checkbox') {
        data[field] = formData.has(field);
      } else if (config.type === 'number') {
        const val = formData.get(field);
        data[field] = val ? Number(val) : null;
      } else {
        data[field] = formData.get(field) || '';
      }
    }

    if (this.state.editingRecord) {
      await this.storage.update(this.state.editingRecord._id, data);
    } else {
      await this.storage.add(data);
    }

    await this.loadRecords();
    this.closeModal();
  }

  async fillFromPage() {
    console.log('[CrudApp] fillFromPage - starting vision extraction');

    // Show loading state on button
    const fillBtn = document.querySelector('[data-action="fill-from-page"]');
    if (fillBtn) {
      fillBtn.disabled = true;
      const iconEl = fillBtn.querySelector('.fill-btn-icon');
      const textEl = fillBtn.querySelector('.fill-btn-text');
      if (iconEl) iconEl.textContent = '⏳';
      if (textEl) textEl.textContent = 'Extracting...';
    }

    try {
      // Build extraction schema from config
      const extractionSchema = {};
      for (const [field, config] of Object.entries(this.config.schema)) {
        extractionSchema[field] = {
          type: config.type,
          description: config.label || this.capitalize(field),
        };
      }

      console.log('[CrudApp] Calling vision.extract with schema:', extractionSchema);

      // Call vision extraction API
      const result = await window.vision.extract(extractionSchema);
      console.log('[CrudApp] Vision extraction result:', result);

      if (result.success && result.data) {
        // Fill form fields with extracted data
        const form = document.querySelector('.crud-form');
        if (form) {
          for (const [field, value] of Object.entries(result.data)) {
            if (value == null) continue;

            const input = form.querySelector(\`[name="\${field}"]\`);
            if (!input) continue;

            const config = this.config.schema[field];
            if (config?.type === 'checkbox') {
              input.checked = Boolean(value);
            } else if (config?.type === 'select') {
              // Try to match select option
              const options = Array.from(input.options);
              const match = options.find(opt =>
                opt.value.toLowerCase() === String(value).toLowerCase() ||
                opt.text.toLowerCase() === String(value).toLowerCase()
              );
              if (match) {
                input.value = match.value;
              }
            } else {
              input.value = String(value);
            }

            // Dispatch input event to trigger any listeners
            input.dispatchEvent(new Event('input', { bubbles: true }));
          }
          console.log('[CrudApp] Form fields filled from page');
        }
      } else if (result.error) {
        console.error('[CrudApp] Vision extraction error:', result.error);
        alert('Failed to extract data: ' + result.error);
      }
    } catch (error) {
      console.error('[CrudApp] fillFromPage error:', error);
      alert('Failed to extract data from page: ' + error.message);
    } finally {
      // Reset button state
      if (fillBtn) {
        fillBtn.disabled = false;
        const iconEl = fillBtn.querySelector('.fill-btn-icon');
        const textEl = fillBtn.querySelector('.fill-btn-text');
        if (iconEl) iconEl.textContent = '📷';
        if (textEl) textEl.textContent = 'Fill from Page';
      }
    }
  }

  getFieldLabel(field) {
    return this.config.schema[field]?.label || this.capitalize(field);
  }

  formatValue(value, field) {
    if (value == null || value === '') return '-';
    const config = this.config.schema[field];
    if (!config) return this.escapeHtml(String(value));

    if (config.type === 'checkbox') {
      return value ? '✓' : '✗';
    }
    if (config.type === 'date' && typeof value === 'string') {
      try {
        return new Date(value).toLocaleDateString();
      } catch {
        return value;
      }
    }
    if (config.type === 'url' && typeof value === 'string') {
      return \`<a href="\${this.escapeHtml(value)}" target="_blank" class="text-primary hover:underline">🔗 Link</a>\`;
    }
    return this.escapeHtml(String(value));
  }

  getInputType(type) {
    switch (type) {
      case 'number': return 'number';
      case 'date': return 'date';
      case 'email': return 'email';
      case 'url': return 'text'; // Use text to avoid harsh browser URL validation
      default: return 'text';
    }
  }

  capitalize(str) {
    return str.replace(/([A-Z])/g, ' $1').replace(/^./, (s) => s.toUpperCase()).trim();
  }

  escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }
}
`
}
