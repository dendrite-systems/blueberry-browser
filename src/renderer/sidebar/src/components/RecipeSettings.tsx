import React, { useState } from 'react'
import { X, Globe, Zap, Save } from 'lucide-react'
import { Button } from '@common/components/Button'
import type { PageRecipe } from '../lib/recipeTypes'

interface RecipeSettingsProps {
  recipe: PageRecipe
  onClose: () => void
  onSave: (updates: Partial<PageRecipe>) => void
}

export const RecipeSettings: React.FC<RecipeSettingsProps> = ({
  recipe,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState(recipe.name)
  const [description, setDescription] = useState(recipe.description)
  const [prompt, setPrompt] = useState(recipe.extraction?.prompt || '')
  const [urlPatterns, setUrlPatterns] = useState(
    recipe.triggers?.urlPatterns?.join('\n') || ''
  )
  const [autoRun, setAutoRun] = useState(recipe.triggers?.autoRun ?? true)
  const [isSaving, setIsSaving] = useState(false)

  const handleSave = async () => {
    setIsSaving(true)
    try {
      const patterns = urlPatterns
        .split('\n')
        .map(p => p.trim())
        .filter(p => p.length > 0)

      onSave({
        name,
        description,
        extraction: {
          ...recipe.extraction,
          prompt,
        },
        triggers: {
          ...recipe.triggers,
          urlPatterns: patterns,
          autoRun,
        },
      })
      onClose()
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div className="bg-background rounded-xl shadow-xl w-full max-w-md max-h-[80vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <div className="flex items-center gap-2">
            <Zap size={18} className="text-violet-500" />
            <h2 className="font-semibold text-foreground">Recipe Settings</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Name */}
          <div>
            <label className="block text-sm font-medium text-foreground mb-1">
              Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-border bg-background text-foreground
                         focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          {/* Description */}
          <div>
            <label className="block text-sm font-medium text-foreground mb-1">
              Description
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-border bg-background text-foreground
                         focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          {/* URL Patterns */}
          <div>
            <label className="block text-sm font-medium text-foreground mb-1">
              <div className="flex items-center gap-1.5">
                <Globe size={14} />
                <span>URL Patterns</span>
              </div>
            </label>
            <textarea
              value={urlPatterns}
              onChange={(e) => setUrlPatterns(e.target.value)}
              placeholder="*://example.com/*&#10;*://another.com/path/*"
              rows={3}
              className="w-full px-3 py-2 rounded-lg border border-border bg-background text-foreground
                         focus:outline-none focus:ring-1 focus:ring-primary font-mono text-sm resize-none"
            />
            <p className="text-xs text-muted-foreground mt-1">
              One pattern per line. Use * for wildcards.
            </p>
          </div>

          {/* Analysis Prompt */}
          <div>
            <label className="block text-sm font-medium text-foreground mb-1">
              Analysis Prompt
            </label>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Tell the AI what to analyze and extract from the page..."
              rows={6}
              className="w-full px-3 py-2 rounded-lg border border-border bg-background text-foreground
                         focus:outline-none focus:ring-1 focus:ring-primary text-sm resize-none"
            />
            <p className="text-xs text-muted-foreground mt-1">
              This prompt tells the AI what to look for and how to format the results.
            </p>
          </div>

          {/* Auto-run toggle */}
          <div className="flex items-center justify-between">
            <div>
              <label className="text-sm font-medium text-foreground">
                Auto-run
              </label>
              <p className="text-xs text-muted-foreground">
                Automatically run when visiting matching URLs
              </p>
            </div>
            <button
              onClick={() => setAutoRun(!autoRun)}
              className={`
                relative w-11 h-6 rounded-full transition-colors
                ${autoRun ? 'bg-green-500' : 'bg-muted'}
              `}
            >
              <span
                className={`
                  absolute top-1 w-4 h-4 rounded-full bg-white shadow transition-transform
                  ${autoRun ? 'translate-x-6' : 'translate-x-1'}
                `}
              />
            </button>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-border flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={isSaving}>
            <Save size={14} className="mr-1.5" />
            Save Changes
          </Button>
        </div>
      </div>
    </div>
  )
}
