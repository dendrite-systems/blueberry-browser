// CrudApp configuration type (matches Zod schema in AppGeneratorAgent)
export type FieldType = 'text' | 'textarea' | 'number' | 'date' | 'select' | 'checkbox' | 'url' | 'email'

export interface FieldConfig {
  type: FieldType
  label?: string
  required?: boolean
  options?: string[]
  placeholder?: string
  defaultValue?: string | number | boolean
}

export interface CrudAppConfig {
  name: string
  description: string
  schema: Record<string, FieldConfig>
  columns?: string[]
  sortable?: boolean
  searchable?: boolean
  defaultSort?: {
    field: string
    direction: 'asc' | 'desc'
  }
}

export interface MiniApp {
  id: string
  name: string
  description: string
  createdAt: number

  // Structured config for CRUD apps
  config: CrudAppConfig

  // Site the app was created on - used for favicon display and filtering
  originUrl?: string
  faviconUrl?: string

  triggers?: {
    urlPatterns: string[]
    autoRun: boolean
  }

  permissions: {
    domRead: boolean
    domWrite: boolean
    storage: boolean
  }
}

export interface AppData {
  key: string
  value: unknown
}
