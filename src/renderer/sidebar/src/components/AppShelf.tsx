import React, { useState } from 'react'
import { useApps } from '../contexts/AppContext'
import { useRecipes } from '../contexts/RecipeContext'
import { Sparkles, X, Globe, Settings, Zap, Play, Pause, RefreshCw, Pencil } from 'lucide-react'
import { AppSettings } from './AppSettings'
import { RecipeSettings } from './RecipeSettings'
import type { MiniApp } from '../lib/types'
import type { PageRecipe } from '../lib/recipeTypes'

export const AppShelf: React.FC = () => {
  const { apps, activeApp, setActiveApp, deleteApp, isLoading } = useApps()
  const { recipes, deleteRecipe, updateRecipe, executeRecipe, isLoading: recipesLoading } = useRecipes()
  const [settingsApp, setSettingsApp] = useState<MiniApp | null>(null)
  const [settingsRecipe, setSettingsRecipe] = useState<PageRecipe | null>(null)

  const hasContent = apps.length > 0 || recipes.length > 0
  if ((isLoading && recipesLoading) || !hasContent) {
    return null
  }

  const handleToggleAutoRun = async (recipeId: string, currentAutoRun: boolean) => {
    await updateRecipe(recipeId, {
      triggers: {
        ...recipes.find(r => r.id === recipeId)?.triggers,
        autoRun: !currentAutoRun,
      } as any,
    })
  }

  const handleRunRecipe = (recipeId: string, forceRefresh = false) => {
    executeRecipe(recipeId, forceRefresh)
  }

  return (
    <div className="border-b border-border px-3 py-2.5">
      {/* Apps Section */}
      {apps.length > 0 && (
        <>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-2">
            <Sparkles size={12} />
            <span>Your Apps</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {apps.map((app) => {
              const isActive = activeApp?.id === app.id

              return (
                <div
                  key={app.id}
                  onClick={() => setActiveApp(isActive ? null : app)}
                  className={`
                    group relative flex items-center gap-2 pl-2 pr-2 py-1.5 rounded-full text-xs
                    transition-all duration-200 cursor-pointer
                    ${isActive
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'bg-muted/50 hover:bg-muted text-foreground'
                    }
                  `}
                  title={app.description}
                >
                  {/* Favicon or default icon */}
                  {app.faviconUrl ? (
                    <img
                      src={app.faviconUrl}
                      alt=""
                      className="w-4 h-4 rounded-sm"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none'
                      }}
                    />
                  ) : (
                    <Globe size={14} className="text-muted-foreground" />
                  )}

                  <span className="max-w-[100px] truncate font-medium">{app.name}</span>

                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      setSettingsApp(app)
                    }}
                    className={`
                      p-0.5 rounded-full transition-all
                      ${isActive
                        ? 'hover:bg-primary-foreground/20 text-primary-foreground/70 hover:text-primary-foreground'
                        : 'opacity-0 group-hover:opacity-100 hover:bg-background text-muted-foreground hover:text-foreground'
                      }
                    `}
                    title="App settings"
                  >
                    <Settings size={12} />
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      deleteApp(app.id)
                    }}
                    className={`
                      p-0.5 rounded-full transition-all
                      ${isActive
                        ? 'hover:bg-primary-foreground/20 text-primary-foreground/70 hover:text-primary-foreground'
                        : 'opacity-0 group-hover:opacity-100 hover:bg-background text-muted-foreground hover:text-foreground'
                      }
                    `}
                    title="Delete app"
                  >
                    <X size={12} />
                  </button>
                </div>
              )
            })}
          </div>
        </>
      )}

      {/* Recipes Section */}
      {recipes.length > 0 && (
        <div className={apps.length > 0 ? 'mt-3' : ''}>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-2">
            <Zap size={12} />
            <span>Page Recipes</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {recipes.map((recipe) => (
              <div
                key={recipe.id}
                className="group relative flex items-center gap-2 pl-2 pr-2 py-1.5 rounded-full text-xs bg-violet-500/10 hover:bg-violet-500/20 text-foreground transition-all duration-200"
                title={`${recipe.description}\nPatterns: ${recipe.triggers?.urlPatterns?.join(', ') || 'None'}`}
              >
                <Zap size={14} className="text-violet-500" />
                <span className="max-w-[100px] truncate font-medium">{recipe.name}</span>

                {/* Auto-run toggle */}
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    handleToggleAutoRun(recipe.id, recipe.triggers?.autoRun ?? false)
                  }}
                  className={`
                    p-0.5 rounded-full transition-all
                    ${recipe.triggers?.autoRun
                      ? 'text-green-500 hover:text-green-600'
                      : 'text-muted-foreground hover:text-foreground opacity-0 group-hover:opacity-100'
                    }
                  `}
                  title={recipe.triggers?.autoRun ? 'Auto-run enabled (click to disable)' : 'Auto-run disabled (click to enable)'}
                >
                  {recipe.triggers?.autoRun ? <Play size={12} /> : <Pause size={12} />}
                </button>

                {/* Edit button */}
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    setSettingsRecipe(recipe)
                  }}
                  className="p-0.5 rounded-full transition-all opacity-0 group-hover:opacity-100 hover:bg-violet-500/20 text-muted-foreground hover:text-violet-500"
                  title="Edit recipe"
                >
                  <Pencil size={12} />
                </button>

                {/* Manual run button (uses cache) */}
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    handleRunRecipe(recipe.id, false)
                  }}
                  className="p-0.5 rounded-full transition-all opacity-0 group-hover:opacity-100 hover:bg-violet-500/20 text-muted-foreground hover:text-violet-500"
                  title="Run (cached)"
                >
                  <Zap size={12} />
                </button>

                {/* Force refresh button */}
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    handleRunRecipe(recipe.id, true)
                  }}
                  className="p-0.5 rounded-full transition-all opacity-0 group-hover:opacity-100 hover:bg-orange-500/20 text-muted-foreground hover:text-orange-500"
                  title="Refresh (skip cache)"
                >
                  <RefreshCw size={12} />
                </button>

                {/* Delete button */}
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    deleteRecipe(recipe.id)
                  }}
                  className="p-0.5 rounded-full transition-all opacity-0 group-hover:opacity-100 hover:bg-background text-muted-foreground hover:text-foreground"
                  title="Delete recipe"
                >
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* App Settings Modal */}
      {settingsApp && (
        <AppSettings app={settingsApp} onClose={() => setSettingsApp(null)} />
      )}

      {/* Recipe Settings Modal */}
      {settingsRecipe && (
        <RecipeSettings
          recipe={settingsRecipe}
          onClose={() => setSettingsRecipe(null)}
          onSave={(updates) => {
            updateRecipe(settingsRecipe.id, updates)
          }}
        />
      )}
    </div>
  )
}
