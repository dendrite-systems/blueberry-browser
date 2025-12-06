/**
 * CrudApp Framework Types
 *
 * Type definitions for the CrudApp framework.
 * The runtime implementation is in CrudAppRuntime.ts, which gets compiled
 * to JavaScript at build time via the vite-plugin-crud-runtime plugin.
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
  description?: string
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
