import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react'
import type { PageRecipe, RecipeResult } from '../lib/recipeTypes'
import { recipeStorage } from '../lib/recipeStorage'
import { matchesAnyPattern } from '../lib/urlMatcher'

// Track pending executions to prevent duplicates
const pendingExecutions = new Map<string, NodeJS.Timeout>();

interface RecipeContextType {
  recipes: PageRecipe[]
  isLoading: boolean
  saveRecipe: (recipe: PageRecipe) => Promise<void>
  deleteRecipe: (id: string) => Promise<void>
  refreshRecipes: () => Promise<void>
  updateRecipe: (id: string, updates: Partial<PageRecipe>) => Promise<void>
  // URL matching
  matchedRecipes: PageRecipe[]
  currentUrl: string | null
  findMatchingRecipes: (url: string) => PageRecipe[]
  // Execution results (ephemeral, not persisted)
  activeResults: RecipeResult[]
  addResult: (result: RecipeResult) => void
  clearResults: () => void
  // Trigger recipe execution
  executeRecipe: (recipeId: string, forceRefresh?: boolean) => Promise<void>
}

const RecipeContext = createContext<RecipeContextType | null>(null)

export const RecipeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [recipes, setRecipes] = useState<PageRecipe[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [matchedRecipes, setMatchedRecipes] = useState<PageRecipe[]>([])
  const [currentUrl, setCurrentUrl] = useState<string | null>(null)
  const [activeResults, setActiveResults] = useState<RecipeResult[]>([])
  const recipesRef = useRef<PageRecipe[]>([])

  const refreshRecipes = useCallback(async () => {
    try {
      const allRecipes = await recipeStorage.getAllRecipes()
      setRecipes(allRecipes.sort((a, b) => b.createdAt - a.createdAt))
    } catch (error) {
      console.error('[RecipeContext] Failed to load recipes:', error)
    } finally {
      setIsLoading(false)
    }
  }, [])

  const saveRecipe = useCallback(async (recipe: PageRecipe) => {
    await recipeStorage.saveRecipe(recipe)
    await refreshRecipes()
  }, [refreshRecipes])

  const deleteRecipe = useCallback(async (id: string) => {
    await recipeStorage.deleteRecipe(id)
    // Clear any results for this recipe
    setActiveResults(prev => prev.filter(r => r.recipeId !== id))
    await refreshRecipes()
  }, [refreshRecipes])

  const updateRecipe = useCallback(async (id: string, updates: Partial<PageRecipe>) => {
    await recipeStorage.updateRecipe(id, updates)
    await refreshRecipes()
  }, [refreshRecipes])

  // Find recipes that match a given URL
  const findMatchingRecipes = useCallback((url: string): PageRecipe[] => {
    const log = (...args: unknown[]) => window.sidebarAPI?.debugLog('[RecipeContext]', ...args)

    return recipesRef.current.filter(recipe => {
      if (!recipe.triggers?.urlPatterns?.length) {
        log('Recipe has no URL patterns:', recipe.name)
        return false
      }
      const matches = matchesAnyPattern(url, recipe.triggers.urlPatterns)
      log('Pattern match check:', {
        recipe: recipe.name,
        patterns: recipe.triggers.urlPatterns,
        url,
        matches
      })
      return matches
    })
  }, [])

  // Add a result (from recipe execution)
  const addResult = useCallback((result: RecipeResult) => {
    setActiveResults(prev => {
      // Replace existing result for same recipe+url combo
      const filtered = prev.filter(r =>
        !(r.recipeId === result.recipeId && r.url === result.url)
      )
      return [...filtered, result]
    })
  }, [])

  const clearResults = useCallback(() => {
    setActiveResults([])
  }, [])

  // Execute a recipe on the current tab
  const executeRecipe = useCallback(async (recipeId: string, forceRefresh = false) => {
    try {
      // Find the recipe by ID
      const recipe = recipesRef.current.find(r => r.id === recipeId)
      if (!recipe) {
        console.error('[RecipeContext] Recipe not found:', recipeId)
        return
      }

      // Get current URL for cache lookup
      const url = await window.sidebarAPI?.getCurrentUrl()
      if (!url) {
        console.error('[RecipeContext] No URL available')
        return
      }

      // Check cache unless forcing refresh
      let cachedData: Record<string, unknown> | null = null
      if (!forceRefresh) {
        cachedData = await recipeStorage.getCachedResult(recipeId, url)
      }

      console.log('[RecipeContext] Executing recipe:', recipe.name, cachedData ? '(cached)' : '(fresh)')
      const result = await window.sidebarAPI?.executeRecipe(recipe, cachedData ?? undefined)

      if (result && !result.success) {
        console.error('[RecipeContext] Recipe execution failed:', result.error)
      } else if (result?.result && !cachedData) {
        // Cache the new result (only if it wasn't already cached)
        await recipeStorage.cacheResult(recipeId, url, result.result.data)
      }
    } catch (error) {
      console.error('[RecipeContext] Failed to execute recipe:', error)
    }
  }, [])

  // Keep recipesRef in sync with recipes state
  useEffect(() => {
    recipesRef.current = recipes
  }, [recipes])

  // Handle navigation events - check for matching recipes
  useEffect(() => {
    const log = (...args: unknown[]) => window.sidebarAPI?.debugLog('[RecipeContext]', ...args)

    const handleNavigation = ({ url }: { url: string; tabId: string }) => {
      log('Navigation event:', url)
      log('Total recipes:', recipesRef.current.length)
      setCurrentUrl(url)
      const matched = findMatchingRecipes(url)
      log('Matched recipes:', matched.length, matched.map(r => r.name))
      setMatchedRecipes(matched)

      // Auto-execute matching recipes with autoRun enabled
      matched.forEach(recipe => {
        log('Checking autoRun for recipe:', recipe.name, recipe.triggers?.autoRun)
        if (recipe.triggers?.autoRun) {
          const delay = recipe.triggers.debounceMs || 2000
          const executionKey = `${recipe.id}:${url}`

          // Cancel any pending execution for this recipe+URL
          const existing = pendingExecutions.get(executionKey)
          if (existing) {
            log('Cancelling previous pending execution:', recipe.name)
            clearTimeout(existing)
          }

          log(`Scheduling recipe execution in ${delay}ms:`, recipe.name)
          // Debounce execution
          const timeout = setTimeout(() => {
            log('Executing recipe now:', recipe.name)
            pendingExecutions.delete(executionKey)
            executeRecipe(recipe.id)
          }, delay)
          pendingExecutions.set(executionKey, timeout)
        }
      })
    }

    window.sidebarAPI?.onTabNavigated(handleNavigation)

    return () => {
      window.sidebarAPI?.removeTabNavigatedListener()
      // Clear all pending executions on cleanup
      for (const timeout of pendingExecutions.values()) {
        clearTimeout(timeout)
      }
      pendingExecutions.clear()
    }
  }, [findMatchingRecipes, executeRecipe])

  // Handle recipe results from main process
  useEffect(() => {
    const handleResult = (result: RecipeResult) => {
      console.log('[RecipeContext] Received recipe result:', result)
      addResult(result)
    }

    window.sidebarAPI?.onRecipeResult?.(handleResult)

    return () => {
      window.sidebarAPI?.removeRecipeResultListener?.()
    }
  }, [addResult])

  // Check for matching recipes when recipes list loads or current URL is known
  // Also auto-execute recipes with autoRun enabled
  useEffect(() => {
    const log = (...args: unknown[]) => window.sidebarAPI?.debugLog('[RecipeContext]', ...args)

    if (!isLoading && recipes.length > 0) {
      window.sidebarAPI?.getCurrentUrl().then((url) => {
        if (url) {
          log('Initial URL check:', url)
          setCurrentUrl(url)
          const matched = findMatchingRecipes(url)
          log('Initial matched recipes:', matched.length, matched.map(r => r.name))
          setMatchedRecipes(matched)

          // Auto-execute matching recipes with autoRun enabled
          matched.forEach(recipe => {
            if (recipe.triggers?.autoRun) {
              const delay = recipe.triggers.debounceMs || 2000
              const executionKey = `${recipe.id}:${url}`

              // Skip if already pending
              if (pendingExecutions.has(executionKey)) {
                log('Skipping - already pending:', recipe.name)
                return
              }

              log(`Auto-executing recipe on initial load in ${delay}ms:`, recipe.name)
              const timeout = setTimeout(() => {
                pendingExecutions.delete(executionKey)
                executeRecipe(recipe.id)
              }, delay)
              pendingExecutions.set(executionKey, timeout)
            }
          })
        }
      })
    }
  }, [isLoading, recipes.length, findMatchingRecipes, executeRecipe])

  useEffect(() => {
    refreshRecipes()
  }, [refreshRecipes])

  return (
    <RecipeContext.Provider value={{
      recipes,
      isLoading,
      saveRecipe,
      deleteRecipe,
      refreshRecipes,
      updateRecipe,
      matchedRecipes,
      currentUrl,
      findMatchingRecipes,
      activeResults,
      addResult,
      clearResults,
      executeRecipe,
    }}>
      {children}
    </RecipeContext.Provider>
  )
}

export function useRecipes() {
  const ctx = useContext(RecipeContext)
  if (!ctx) {
    throw new Error('useRecipes must be used within RecipeProvider')
  }
  return ctx
}
