/**
 * CrudApp Runtime
 *
 * This file is imported as a raw string and injected into iframes.
 * Keep it browser-compatible (no Node.js APIs, no TypeScript).
 */

// ============================================================================
// CrudStorage - Wraps the storage API for record management
// ============================================================================

class CrudStorage {
  constructor(storage) {
    this.storage = storage
    this.storageKey = '_crud_records'
  }

  async getAll() {
    const records = await this.storage.get(this.storageKey)
    return records || []
  }

  async save(records) {
    await this.storage.set(this.storageKey, records)
  }

  async add(data) {
    const records = await this.getAll()
    const record = {
      _id: this.generateId(),
      _createdAt: Date.now(),
      _updatedAt: Date.now(),
      ...data,
    }
    records.push(record)
    await this.save(records)
    return record
  }

  async update(id, data) {
    const records = await this.getAll()
    const index = records.findIndex((r) => r._id === id)
    if (index === -1) return null
    records[index] = { ...records[index], ...data, _updatedAt: Date.now() }
    await this.save(records)
    return records[index]
  }

  async delete(id) {
    const records = await this.getAll()
    const filtered = records.filter((r) => r._id !== id)
    if (filtered.length === records.length) return false
    await this.save(filtered)
    return true
  }

  generateId() {
    return Date.now() + '-' + Math.random().toString(36).substring(2, 9)
  }
}

// ============================================================================
// CrudApp - Main framework class
// ============================================================================

class CrudApp {
  constructor(config) {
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

  _init(storageApi, uiApi) {
    this.storage = new CrudStorage(storageApi)
    this.ui = uiApi
  }

  async render() {
    await this.loadRecords()
    this.renderUI()
  }

  normalizeConfig(config) {
    const normalized = {
      ...config,
      sortable: config.sortable !== false,
      searchable: config.searchable !== false,
      columns: config.columns || Object.keys(config.schema),
    }
    for (const [field, fieldConfig] of Object.entries(normalized.schema)) {
      if (!fieldConfig.label) {
        fieldConfig.label = this.capitalize(field)
      }
    }
    return normalized
  }

  async loadRecords() {
    this.state.records = await this.storage.getAll()
  }

  getFilteredRecords() {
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

  getSortedRecords(records) {
    if (!this.state.sortField) return records
    const field = this.state.sortField
    const dir = this.state.sortDirection
    return [...records].sort((a, b) => {
      const aVal = a[field] ?? ''
      const bVal = b[field] ?? ''
      let cmp
      if (typeof aVal === 'number' && typeof bVal === 'number') {
        cmp = aVal - bVal
      } else {
        cmp = String(aVal).localeCompare(String(bVal))
      }
      return dir === 'asc' ? cmp : -cmp
    })
  }

  renderUI() {
    const html = `
      <div class="crud-app text-sm">
        ${this.renderToolbar()}
        ${this.renderTable()}
        ${this.state.isModalOpen ? this.renderModal() : ''}
      </div>
    `
    this.ui.setHtml(html)
    this.attachEventListeners()
  }

  renderToolbar() {
    return `
      <div class="flex gap-2 mb-4 flex-wrap">
        <button class="px-4 py-2.5 bg-primary text-primary-foreground rounded-xl hover:bg-primary/90 text-sm font-medium shadow-sm active:scale-[0.98] transition-transform" data-action="add">
          + Add ${this.config.name}
        </button>
        ${this.config.searchable ? `
          <input
            type="text"
            class="crud-search flex-1 min-w-[120px] px-3 py-2.5 border border-border rounded-xl bg-muted/30 text-foreground text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:bg-background transition-colors"
            placeholder="Search..."
            value="${this.escapeHtml(this.state.searchTerm)}"
            data-action="search"
          />
        ` : ''}
      </div>
    `
  }

  renderTable() {
    const columns = this.config.columns || Object.keys(this.config.schema)
    const filtered = this.getFilteredRecords()
    const sorted = this.getSortedRecords(filtered)

    if (sorted.length === 0) {
      return `
        <div class="text-center py-12 text-muted-foreground bg-muted/20 rounded-2xl">
          <div class="text-3xl mb-2 opacity-50">📝</div>
          <p class="font-medium">No records yet</p>
          <p class="text-xs mt-1 opacity-70">Tap "+ Add ${this.config.name}" to create one</p>
        </div>
      `
    }

    return `
      <div class="overflow-x-auto rounded-xl border border-border bg-card shadow-sm">
        <table class="w-full border-collapse">
          <thead>
            <tr>
              ${columns.map((col) => {
                const sortable = this.config.sortable
                const isSorted = this.state.sortField === col
                const sortIcon = isSorted ? (this.state.sortDirection === 'asc' ? ' ▲' : ' ▼') : ''
                return `
                  <th class="px-3 py-2.5 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider bg-muted/30 first:rounded-tl-xl ${sortable ? 'cursor-pointer hover:bg-muted/50 select-none' : ''} ${isSorted ? 'text-primary' : ''}" data-sort="${col}">
                    ${this.getFieldLabel(col)}${sortIcon}
                  </th>
                `
              }).join('')}
              <th class="px-3 py-2.5 text-center text-xs font-semibold text-muted-foreground uppercase tracking-wider bg-muted/30 last:rounded-tr-xl w-20">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${sorted.map((record, idx) => `
              <tr class="hover:bg-muted/20 transition-colors ${idx < sorted.length - 1 ? 'border-b border-border/50' : ''}" data-id="${record._id}">
                ${columns.map((col) => `<td class="px-3 py-3 text-sm">${this.formatValue(record[col], col)}</td>`).join('')}
                <td class="px-2 py-3 text-center whitespace-nowrap">
                  <button class="p-1.5 rounded-lg hover:bg-muted active:scale-95 transition-transform" data-action="edit" data-id="${record._id}" title="Edit">✏️</button>
                  <button class="p-1.5 rounded-lg hover:bg-muted active:scale-95 transition-transform" data-action="delete" data-id="${record._id}" title="Delete">🗑️</button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
      <div class="text-xs text-muted-foreground text-right mt-3 px-1">
        ${sorted.length} record${sorted.length !== 1 ? 's' : ''}
        ${filtered.length !== this.state.records.length ? ` (filtered from ${this.state.records.length})` : ''}
      </div>
    `
  }

  renderModal() {
    const isEdit = this.state.editingRecord !== null
    const record = this.state.editingRecord || {}

    return `
      <div class="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center z-50 crud-modal-overlay">
        <div class="bg-background rounded-t-2xl sm:rounded-2xl shadow-2xl w-full sm:w-[90%] sm:max-w-md max-h-[85vh] overflow-hidden crud-modal-content animate-slide-up">
          <div class="flex items-center justify-between px-5 py-4 border-b border-border bg-muted/20">
            <h3 class="text-lg font-semibold">${isEdit ? 'Edit' : 'Add'} ${this.config.name}</h3>
            <div class="flex items-center gap-2">
              <button type="button" class="px-2.5 py-1.5 text-xs bg-muted/50 border border-border rounded-lg hover:bg-muted flex items-center gap-1.5 transition-colors" data-action="fill-from-page" title="Extract data from the current page using AI vision">
                <span class="fill-btn-icon">📷</span>
                <span class="fill-btn-text">Fill from Page</span>
              </button>
              <button type="button" class="p-2 rounded-lg hover:bg-muted transition-colors" data-action="close-modal">✕</button>
            </div>
          </div>
          <form class="crud-form p-5 overflow-y-auto" style="max-height: calc(85vh - 140px);">
            ${Object.entries(this.config.schema).map(([field, config]) =>
              this.renderFormField(field, config, record[field])
            ).join('')}
          </form>
          <div class="flex gap-3 p-4 border-t border-border bg-muted/10">
            <button type="button" class="flex-1 px-4 py-3 border border-border rounded-xl hover:bg-muted text-sm font-medium transition-colors" data-action="close-modal">Cancel</button>
            <button type="button" class="flex-1 px-4 py-3 bg-primary text-primary-foreground rounded-xl hover:bg-primary/90 text-sm font-semibold shadow-sm active:scale-[0.98] transition-transform" data-action="submit-form">
              ${isEdit ? 'Save' : 'Create'}
            </button>
          </div>
        </div>
      </div>
    `
  }

  renderFormField(field, config, value) {
    const label = config.label || this.capitalize(field)
    const required = config.required ? 'required' : ''
    let currentValue = value ?? config.defaultValue ?? ''

    if (config.type === 'date' && currentValue === 'today') {
      currentValue = new Date().toISOString().split('T')[0]
    }

    const inputClasses = 'w-full px-4 py-3 border border-border rounded-xl bg-muted/30 text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:bg-background focus:border-primary/50 transition-all'

    switch (config.type) {
      case 'textarea':
        return `
          <div class="mb-4">
            <label class="block mb-2 text-sm font-medium text-foreground/80">${label}${config.required ? ' <span class="text-destructive">*</span>' : ''}</label>
            <textarea name="${field}" ${required} placeholder="${config.placeholder || ''}" class="${inputClasses} min-h-[100px] resize-y">${this.escapeHtml(String(currentValue))}</textarea>
          </div>
        `
      case 'select':
        return `
          <div class="mb-4">
            <label class="block mb-2 text-sm font-medium text-foreground/80">${label}${config.required ? ' <span class="text-destructive">*</span>' : ''}</label>
            <select name="${field}" ${required} class="${inputClasses} appearance-none cursor-pointer">
              <option value="">Select...</option>
              ${(config.options || []).map((opt) =>
                `<option value="${this.escapeHtml(opt)}" ${currentValue === opt ? 'selected' : ''}>${this.escapeHtml(opt)}</option>`
              ).join('')}
            </select>
          </div>
        `
      case 'checkbox':
        return `
          <div class="mb-4">
            <label class="flex items-center gap-3 cursor-pointer p-3 rounded-xl bg-muted/30 hover:bg-muted/50 transition-colors">
              <input type="checkbox" name="${field}" ${currentValue ? 'checked' : ''} class="w-5 h-5 rounded-md border-border accent-primary" />
              <span class="text-sm font-medium">${label}</span>
            </label>
          </div>
        `
      default:
        return `
          <div class="mb-4">
            <label class="block mb-2 text-sm font-medium text-foreground/80">${label}${config.required ? ' <span class="text-destructive">*</span>' : ''}</label>
            <input
              type="${this.getInputType(config.type)}"
              name="${field}"
              value="${this.escapeHtml(String(currentValue))}"
              ${required}
              placeholder="${config.placeholder || ''}"
              class="${inputClasses}"
            />
          </div>
        `
    }
  }

  attachEventListeners() {
    const self = this
    setTimeout(() => {
      const container = document.querySelector('.crud-app')
      if (!container) return

      container.addEventListener('click', async (e) => {
        const target = e.target

        if (target.classList?.contains('crud-modal-overlay')) {
          self.closeModal()
          return
        }

        const actionEl = target.closest('[data-action]')
        if (!actionEl) return

        const action = actionEl.dataset.action
        const id = actionEl.dataset.id

        switch (action) {
          case 'add':
            self.openModal()
            break
          case 'edit':
            if (id) self.openModal(id)
            break
          case 'delete':
            if (id && confirm('Delete this record?')) {
              await self.storage.delete(id)
              await self.loadRecords()
              self.renderUI()
            }
            break
          case 'close-modal':
            self.closeModal()
            break
          case 'submit-form':
            const formEl = document.querySelector('.crud-form')
            if (formEl) {
              await self.handleSave(formEl)
            }
            break
          case 'fill-from-page':
            await self.fillFromPage()
            break
        }
      })

      if (self.config.sortable) {
        container.querySelectorAll('[data-sort]').forEach((th) => {
          th.addEventListener('click', () => {
            const field = th.dataset.sort
            if (self.state.sortField === field) {
              self.state.sortDirection = self.state.sortDirection === 'asc' ? 'desc' : 'asc'
            } else {
              self.state.sortField = field
              self.state.sortDirection = 'asc'
            }
            self.renderUI()
          })
        })
      }

      const searchInput = container.querySelector('.crud-search')
      if (searchInput) {
        searchInput.addEventListener('input', (e) => {
          self.state.searchTerm = e.target.value
          self.renderUI()
          setTimeout(() => {
            const newInput = document.querySelector('.crud-search')
            if (newInput) {
              newInput.focus()
              newInput.setSelectionRange(newInput.value.length, newInput.value.length)
            }
          }, 0)
        })
      }

      const form = container.querySelector('.crud-form')
      if (form) {
        form.addEventListener('submit', async (e) => {
          e.preventDefault()
          await self.handleSave(form)
        })
      }
    }, 0)
  }

  openModal(id) {
    if (id) {
      this.state.editingRecord = this.state.records.find((r) => r._id === id) || null
    } else {
      this.state.editingRecord = null
    }
    this.state.isModalOpen = true
    this.renderUI()
  }

  closeModal() {
    this.state.isModalOpen = false
    this.state.editingRecord = null
    this.renderUI()
  }

  async handleSave(form) {
    const formData = new FormData(form)
    const data = {}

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

  async fillFromPage() {
    const fillBtn = document.querySelector('[data-action="fill-from-page"]')
    if (fillBtn) {
      fillBtn.disabled = true
      const iconEl = fillBtn.querySelector('.fill-btn-icon')
      const textEl = fillBtn.querySelector('.fill-btn-text')
      if (iconEl) iconEl.textContent = '⏳'
      if (textEl) textEl.textContent = 'Extracting...'
    }

    try {
      const extractionSchema = {}
      for (const [field, config] of Object.entries(this.config.schema)) {
        extractionSchema[field] = {
          type: config.type,
          description: config.label || this.capitalize(field),
        }
      }

      const result = await window.vision.extract(extractionSchema)

      if (result.success && result.data) {
        const form = document.querySelector('.crud-form')
        if (form) {
          for (const [field, value] of Object.entries(result.data)) {
            if (value == null) continue

            const input = form.querySelector(`[name="${field}"]`)
            if (!input) continue

            const config = this.config.schema[field]
            if (config?.type === 'checkbox') {
              input.checked = Boolean(value)
            } else if (config?.type === 'select') {
              const options = Array.from(input.options)
              const match = options.find(opt =>
                opt.value.toLowerCase() === String(value).toLowerCase() ||
                opt.text.toLowerCase() === String(value).toLowerCase()
              )
              if (match) {
                input.value = match.value
              }
            } else {
              input.value = String(value)
            }

            input.dispatchEvent(new Event('input', { bubbles: true }))
          }
        }
      } else if (result.error) {
        alert('Failed to extract data: ' + result.error)
      }
    } catch (error) {
      alert('Failed to extract data from page: ' + error.message)
    } finally {
      if (fillBtn) {
        fillBtn.disabled = false
        const iconEl = fillBtn.querySelector('.fill-btn-icon')
        const textEl = fillBtn.querySelector('.fill-btn-text')
        if (iconEl) iconEl.textContent = '📷'
        if (textEl) textEl.textContent = 'Fill from Page'
      }
    }
  }

  getFieldLabel(field) {
    return this.config.schema[field]?.label || this.capitalize(field)
  }

  formatValue(value, field) {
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
      return `<a href="${this.escapeHtml(value)}" target="_blank" class="text-primary hover:underline">🔗 Link</a>`
    }
    return this.escapeHtml(String(value))
  }

  getInputType(type) {
    switch (type) {
      case 'number': return 'number'
      case 'date': return 'date'
      case 'email': return 'email'
      case 'url': return 'text'
      default: return 'text'
    }
  }

  capitalize(str) {
    return str.replace(/([A-Z])/g, ' $1').replace(/^./, (s) => s.toUpperCase()).trim()
  }

  escapeHtml(str) {
    const div = document.createElement('div')
    div.textContent = str
    return div.innerHTML
  }
}
