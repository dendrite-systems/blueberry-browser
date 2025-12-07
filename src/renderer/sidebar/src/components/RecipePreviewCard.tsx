import React, { useState } from 'react'
import { Check, RefreshCw, Loader2, Globe, Zap, MapPin, FileText } from 'lucide-react'
import { cn } from '@common/lib/utils'
import { Button } from '@common/components/Button'

interface RecipeConfig {
  name: string
  description: string
  triggers: {
    urlPatterns: string[]
    autoRun: boolean
    debounceMs: number
  }
  extraction: {
    prompt: string
  }
  display: {
    position: 'top' | 'top-right' | 'bottom-right' | 'bottom-left'
  }
}

interface RecipePreview {
  config: RecipeConfig
  refinementCount: number
  existingRecipeId?: string
}

interface RecipePreviewCardProps {
  preview: RecipePreview
  onApprove: () => void
  onRefine: (feedback: string) => void
  isLoading?: boolean
}

const PositionBadge: React.FC<{ position: string }> = ({ position }) => {
  const positionLabels: Record<string, string> = {
    'top': 'Top Banner',
    'top-right': 'Top Right',
    'bottom-right': 'Bottom Right',
    'bottom-left': 'Bottom Left',
  }

  return (
    <span className="text-xs bg-muted px-2 py-0.5 rounded flex items-center gap-1">
      <MapPin className="w-3 h-3" />
      {positionLabels[position] || position}
    </span>
  )
}

export const RecipePreviewCard: React.FC<RecipePreviewCardProps> = ({
  preview,
  onApprove,
  onRefine,
  isLoading = false,
}) => {
  const [showRefineInput, setShowRefineInput] = useState(false)
  const [feedback, setFeedback] = useState('')
  const { config, refinementCount } = preview

  const handleRefine = () => {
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
              {preview.existingRecipeId && (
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

      {/* Triggers */}
      <div className="px-4 py-3 border-b border-border">
        <div className="flex items-center gap-2 mb-2">
          <Globe className="w-4 h-4 text-muted-foreground" />
          <p className="text-xs text-muted-foreground uppercase tracking-wide">URL Patterns</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {config.triggers.urlPatterns.map((pattern, i) => (
            <code key={i} className="text-xs bg-muted px-2 py-1 rounded font-mono">
              {pattern}
            </code>
          ))}
        </div>
        <div className="flex items-center gap-3 mt-2 text-xs text-muted-foreground">
          <span className="flex items-center gap-1">
            <Zap className={cn("w-3 h-3", config.triggers.autoRun ? "text-green-500" : "text-muted-foreground")} />
            Auto-run: {config.triggers.autoRun ? 'Yes' : 'No'}
          </span>
          <PositionBadge position={config.display.position} />
        </div>
      </div>

      {/* Analysis Prompt */}
      <div className="px-4 py-3">
        <div className="flex items-center gap-2 mb-2">
          <FileText className="w-4 h-4 text-muted-foreground" />
          <p className="text-xs text-muted-foreground uppercase tracking-wide">Analysis Prompt</p>
        </div>
        <div className="bg-muted/50 rounded-lg p-3 text-sm text-foreground whitespace-pre-wrap max-h-32 overflow-y-auto">
          {config.extraction.prompt}
        </div>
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
              placeholder="e.g., Also look for salary info, be more concise..."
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
          {preview.existingRecipeId ? 'Update Recipe' : 'Create Recipe'}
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

// Parse recipe-preview block from message content
export function parseRecipePreviewFromMessage(content: string): RecipePreview | null {
  const match = content.match(/```recipe-preview\n([\s\S]*?)\n```/)
  if (!match) return null

  try {
    return JSON.parse(match[1]) as RecipePreview
  } catch {
    return null
  }
}

// Check if message has recipe-preview block
export function hasRecipePreviewBlock(content: string): boolean {
  return /```recipe-preview\n/.test(content)
}

// Strip recipe-preview block from message
export function stripRecipePreviewBlock(content: string): string {
  return content.replace(/```recipe-preview\n[\s\S]*?\n```\n*/, '').trim()
}

// Check if message has recipe-created block
export function hasRecipeCreatedBlock(content: string): boolean {
  return /```recipe-created\n/.test(content)
}

// Parse recipe-created block from message content
export function parseRecipeCreatedFromMessage(content: string): { id: string; name: string } | null {
  const match = content.match(/```recipe-created\n([\s\S]*?)\n```/)
  if (!match) return null

  try {
    return JSON.parse(match[1]) as { id: string; name: string }
  } catch {
    return null
  }
}

// Strip recipe-created block from message
export function stripRecipeCreatedBlock(content: string): string {
  return content.replace(/```recipe-created\n[\s\S]*?\n```\n*/, '').trim()
}
