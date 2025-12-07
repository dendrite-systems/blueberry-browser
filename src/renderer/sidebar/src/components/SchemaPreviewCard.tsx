import React, { useState } from 'react'
import { Check, RefreshCw, Loader2, Type, Hash, Calendar, List, CheckSquare, Link, Mail, FileText } from 'lucide-react'
import { cn } from '@common/lib/utils'
import { Button } from '@common/components/Button'

interface FieldConfig {
  type: string
  label?: string
  required?: boolean
  options?: string[]
  placeholder?: string
  defaultValue?: string | number | boolean
}

interface SchemaPreview {
  config: {
    name: string
    description: string
    schema: Record<string, FieldConfig>
    columns?: string[]
    sortable?: boolean
    searchable?: boolean
    defaultSort?: { field: string; direction: 'asc' | 'desc' }
  }
  refinementCount: number
  /** If set, this preview is modifying an existing app */
  existingAppId?: string
}

interface SchemaPreviewCardProps {
  preview: SchemaPreview
  onApprove: () => void
  onRefine: (feedback: string) => void
  isLoading?: boolean
}

const FieldTypeIcon: React.FC<{ type: string }> = ({ type }) => {
  const iconClass = "w-3.5 h-3.5 text-muted-foreground"

  switch (type) {
    case 'text':
      return <Type className={iconClass} />
    case 'textarea':
      return <FileText className={iconClass} />
    case 'number':
      return <Hash className={iconClass} />
    case 'date':
      return <Calendar className={iconClass} />
    case 'select':
      return <List className={iconClass} />
    case 'checkbox':
      return <CheckSquare className={iconClass} />
    case 'url':
      return <Link className={iconClass} />
    case 'email':
      return <Mail className={iconClass} />
    default:
      return <Type className={iconClass} />
  }
}

const FieldRow: React.FC<{ name: string; config: FieldConfig }> = ({ name, config }) => {
  const label = config.label || name.replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase())

  return (
    <div className="flex items-center gap-2 py-1.5">
      <div className="w-5 h-5 rounded flex items-center justify-center bg-muted/50">
        <FieldTypeIcon type={config.type} />
      </div>
      <span className="text-sm text-foreground flex-1">{label}</span>
      <span className="text-xs text-muted-foreground capitalize">{config.type}</span>
      {config.required && (
        <span className="text-xs text-amber-500">required</span>
      )}
    </div>
  )
}

export const SchemaPreviewCard: React.FC<SchemaPreviewCardProps> = ({
  preview,
  onApprove,
  onRefine,
  isLoading = false,
}) => {
  const [showRefineInput, setShowRefineInput] = useState(false)
  const [feedback, setFeedback] = useState('')
  const { config, refinementCount } = preview

  const handleRefine = () => {
    console.log('[SchemaPreviewCard] handleRefine called, feedback:', feedback)
    if (feedback.trim()) {
      onRefine(feedback.trim())
      setFeedback('')
      setShowRefineInput(false)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleRefine()
    }
    if (e.key === 'Escape') {
      setShowRefineInput(false)
      setFeedback('')
    }
  }

  return (
    <div className="my-3 rounded-xl border border-border bg-card overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-border bg-muted/30">
        <div className="flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-medium text-foreground">{config.name}</h3>
              {preview.existingAppId && (
                <span className="text-xs bg-amber-500/10 text-amber-600 dark:text-amber-400 px-2 py-0.5 rounded-full">
                  Update
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">{config.description}</p>
          </div>
          {refinementCount > 0 && (
            <span className="text-xs bg-primary/10 text-primary px-2 py-0.5 rounded-full">
              v{refinementCount + 1}
            </span>
          )}
        </div>
      </div>

      {/* Fields */}
      <div className="px-4 py-3">
        <p className="text-xs text-muted-foreground uppercase tracking-wide mb-2">Fields</p>
        <div className="space-y-0.5">
          {Object.entries(config.schema).map(([name, fieldConfig]) => (
            <FieldRow key={name} name={name} config={fieldConfig} />
          ))}
        </div>

        {/* Options preview for select fields */}
        {Object.entries(config.schema)
          .filter(([, c]) => c.type === 'select' && c.options?.length)
          .map(([name, fieldConfig]) => (
            <div key={`${name}-options`} className="mt-2 pl-7">
              <p className="text-xs text-muted-foreground mb-1">
                {fieldConfig.label || name} options:
              </p>
              <div className="flex flex-wrap gap-1">
                {fieldConfig.options?.map(opt => (
                  <span key={opt} className="text-xs bg-muted px-2 py-0.5 rounded">
                    {opt}
                  </span>
                ))}
              </div>
            </div>
          ))}
      </div>

      {/* Refine Input */}
      {showRefineInput && (
        <div className="px-4 pb-3">
          <div className="flex gap-2">
            <input
              type="text"
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="e.g., Add a priority field, remove notes..."
              className="flex-1 text-sm px-3 py-2 rounded-lg border border-border bg-background
                         focus:outline-none focus:ring-1 focus:ring-primary"
              autoFocus
              disabled={isLoading}
            />
            <Button
              onClick={handleRefine}
              disabled={!feedback.trim() || isLoading}
              size="sm"
            >
              {isLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                'Apply'
              )}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground mt-1.5">
            Press Enter to apply, Escape to cancel
          </p>
        </div>
      )}

      {/* Actions */}
      <div className="px-4 py-3 border-t border-border bg-muted/20 flex gap-2">
        <Button
          onClick={onApprove}
          disabled={isLoading}
          className="flex-1"
        >
          {isLoading ? (
            <Loader2 className="w-4 h-4 animate-spin mr-2" />
          ) : (
            <Check className="w-4 h-4 mr-2" />
          )}
          {preview.existingAppId ? 'Update App' : 'Create App'}
        </Button>
        <Button
          variant="outline"
          onClick={() => setShowRefineInput(!showRefineInput)}
          disabled={isLoading}
        >
          <RefreshCw className="w-4 h-4 mr-2" />
          Refine
        </Button>
      </div>
    </div>
  )
}

// Parse schema-preview block from message content
export function parseSchemaPreviewFromMessage(content: string): SchemaPreview | null {
  const match = content.match(/```schema-preview\n([\s\S]*?)\n```/)
  if (!match) return null

  try {
    return JSON.parse(match[1]) as SchemaPreview
  } catch {
    return null
  }
}

// Check if message has schema-preview block
export function hasSchemaPreviewBlock(content: string): boolean {
  return /```schema-preview\n/.test(content)
}

// Strip schema-preview block from message
export function stripSchemaPreviewBlock(content: string): string {
  return content.replace(/```schema-preview\n[\s\S]*?\n```\n*/, '').trim()
}
