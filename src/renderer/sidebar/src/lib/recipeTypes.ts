/**
 * Page Recipe Types
 *
 * Page Recipes are LLM-powered actions that automatically analyze pages
 * and inject summary widgets directly into the page DOM.
 */

export interface RecipeOutputField {
  type: 'string' | 'number' | 'boolean' | 'array'
  description: string
}

export interface PageRecipe {
  id: string
  name: string
  description: string
  createdAt: number

  triggers: {
    /** URL patterns to match (supports * wildcard) */
    urlPatterns: string[]
    /** Whether to auto-run when navigating to matching URLs */
    autoRun: boolean
    /** Debounce time in ms to wait for page load (default: 2000) */
    debounceMs: number
  }

  /** What to extract - LLM parses page text */
  extraction: {
    /**
     * The analysis prompt - a well-crafted prompt that tells the LLM
     * exactly what to extract/analyze from the page (e.g., "Find red flags in this job description")
     */
    prompt: string
    /**
     * @deprecated Use prompt-based extraction instead
     * Schema defining expected output fields (legacy support)
     */
    outputSchema?: Record<string, RecipeOutputField>
  }

  /** How to display the results */
  display: {
    /** Position is always bottom-right for consistency */
    position: 'top' | 'top-right' | 'bottom-right' | 'bottom-left'
    /** @deprecated Template no longer used - we display the raw LLM output */
    template?: string
  }
}

export interface RecipePreview {
  config: Omit<PageRecipe, 'id' | 'createdAt'>
  refinementCount: number
  /** If set, this preview is modifying an existing recipe */
  existingRecipeId?: string
}

export interface RecipeResult {
  recipeId: string
  url: string
  data: Record<string, unknown>
  timestamp: number
}

/** Recipe config without id/createdAt for generation */
export type RecipeConfig = Omit<PageRecipe, 'id' | 'createdAt'>
