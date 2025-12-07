import type { PageRecipe, RecipeResult } from './recipeTypes'

const DB_NAME = 'blueberry-recipes'
const DB_VERSION = 2 // Bump version to add cache store
const RECIPES_STORE = 'recipes'
const CACHE_STORE = 'recipe-cache'

// Cache entry with TTL
interface CacheEntry {
  key: string // recipeId:normalizedUrl
  recipeId: string
  url: string
  data: Record<string, unknown>
  timestamp: number
  expiresAt: number
}

// Default cache TTL: 1 hour
const DEFAULT_CACHE_TTL_MS = 60 * 60 * 1000

let dbInstance: IDBDatabase | null = null

async function getDB(): Promise<IDBDatabase> {
  if (dbInstance) return dbInstance

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)

    request.onerror = () => reject(request.error)

    request.onsuccess = () => {
      dbInstance = request.result
      resolve(dbInstance)
    }

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result

      if (!db.objectStoreNames.contains(RECIPES_STORE)) {
        db.createObjectStore(RECIPES_STORE, { keyPath: 'id' })
      }

      if (!db.objectStoreNames.contains(CACHE_STORE)) {
        const cacheStore = db.createObjectStore(CACHE_STORE, { keyPath: 'key' })
        cacheStore.createIndex('recipeId', 'recipeId', { unique: false })
        cacheStore.createIndex('expiresAt', 'expiresAt', { unique: false })
      }
    }
  })
}

/**
 * Normalize URL for cache key - remove query params that change frequently
 */
function normalizeUrlForCache(url: string): string {
  try {
    const parsed = new URL(url)
    // Keep specific query params that identify the content (like currentJobId)
    const importantParams = ['currentJobId', 'id', 'jobId', 'postId']
    const params = new URLSearchParams()
    for (const param of importantParams) {
      const value = parsed.searchParams.get(param)
      if (value) params.set(param, value)
    }
    const queryStr = params.toString()
    return `${parsed.origin}${parsed.pathname}${queryStr ? '?' + queryStr : ''}`
  } catch {
    return url
  }
}

export const recipeStorage = {
  async saveRecipe(recipe: PageRecipe): Promise<void> {
    const db = await getDB()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(RECIPES_STORE, 'readwrite')
      tx.objectStore(RECIPES_STORE).put(recipe)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  },

  async getRecipe(id: string): Promise<PageRecipe | null> {
    const db = await getDB()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(RECIPES_STORE, 'readonly')
      const request = tx.objectStore(RECIPES_STORE).get(id)
      request.onsuccess = () => resolve(request.result || null)
      request.onerror = () => reject(request.error)
    })
  },

  async getAllRecipes(): Promise<PageRecipe[]> {
    const db = await getDB()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(RECIPES_STORE, 'readonly')
      const request = tx.objectStore(RECIPES_STORE).getAll()
      request.onsuccess = () => resolve(request.result || [])
      request.onerror = () => reject(request.error)
    })
  },

  async deleteRecipe(id: string): Promise<void> {
    const db = await getDB()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(RECIPES_STORE, 'readwrite')
      tx.objectStore(RECIPES_STORE).delete(id)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  },

  async updateRecipe(id: string, updates: Partial<PageRecipe>): Promise<void> {
    const existing = await this.getRecipe(id)
    if (!existing) throw new Error(`Recipe ${id} not found`)
    await this.saveRecipe({ ...existing, ...updates })
  },

  // ============ Cache methods ============

  /**
   * Get cached result for a recipe + URL combination
   */
  async getCachedResult(recipeId: string, url: string): Promise<Record<string, unknown> | null> {
    const db = await getDB()
    const normalizedUrl = normalizeUrlForCache(url)
    const key = `${recipeId}:${normalizedUrl}`

    return new Promise((resolve, reject) => {
      const tx = db.transaction(CACHE_STORE, 'readonly')
      const request = tx.objectStore(CACHE_STORE).get(key)

      request.onsuccess = () => {
        const entry = request.result as CacheEntry | undefined
        if (!entry) {
          resolve(null)
          return
        }

        // Check if expired
        if (Date.now() > entry.expiresAt) {
          // Clean up expired entry
          this.deleteCachedResult(recipeId, url).catch(() => {})
          resolve(null)
          return
        }

        console.log('[recipeStorage] Cache hit for', key)
        resolve(entry.data)
      }
      request.onerror = () => reject(request.error)
    })
  },

  /**
   * Cache a result for a recipe + URL combination
   */
  async cacheResult(
    recipeId: string,
    url: string,
    data: Record<string, unknown>,
    ttlMs: number = DEFAULT_CACHE_TTL_MS
  ): Promise<void> {
    const db = await getDB()
    const normalizedUrl = normalizeUrlForCache(url)
    const key = `${recipeId}:${normalizedUrl}`
    const now = Date.now()

    const entry: CacheEntry = {
      key,
      recipeId,
      url: normalizedUrl,
      data,
      timestamp: now,
      expiresAt: now + ttlMs,
    }

    return new Promise((resolve, reject) => {
      const tx = db.transaction(CACHE_STORE, 'readwrite')
      tx.objectStore(CACHE_STORE).put(entry)
      tx.oncomplete = () => {
        console.log('[recipeStorage] Cached result for', key)
        resolve()
      }
      tx.onerror = () => reject(tx.error)
    })
  },

  /**
   * Delete cached result
   */
  async deleteCachedResult(recipeId: string, url: string): Promise<void> {
    const db = await getDB()
    const normalizedUrl = normalizeUrlForCache(url)
    const key = `${recipeId}:${normalizedUrl}`

    return new Promise((resolve, reject) => {
      const tx = db.transaction(CACHE_STORE, 'readwrite')
      tx.objectStore(CACHE_STORE).delete(key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  },

  /**
   * Clear all cached results for a recipe
   */
  async clearRecipeCache(recipeId: string): Promise<void> {
    const db = await getDB()

    return new Promise((resolve, reject) => {
      const tx = db.transaction(CACHE_STORE, 'readwrite')
      const store = tx.objectStore(CACHE_STORE)
      const index = store.index('recipeId')
      const request = index.openCursor(IDBKeyRange.only(recipeId))

      request.onsuccess = (event) => {
        const cursor = (event.target as IDBRequest<IDBCursorWithValue>).result
        if (cursor) {
          cursor.delete()
          cursor.continue()
        }
      }

      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  },

  /**
   * Clean up expired cache entries
   */
  async cleanupExpiredCache(): Promise<number> {
    const db = await getDB()
    const now = Date.now()
    let deletedCount = 0

    return new Promise((resolve, reject) => {
      const tx = db.transaction(CACHE_STORE, 'readwrite')
      const store = tx.objectStore(CACHE_STORE)
      const index = store.index('expiresAt')
      const request = index.openCursor(IDBKeyRange.upperBound(now))

      request.onsuccess = (event) => {
        const cursor = (event.target as IDBRequest<IDBCursorWithValue>).result
        if (cursor) {
          cursor.delete()
          deletedCount++
          cursor.continue()
        }
      }

      tx.oncomplete = () => {
        if (deletedCount > 0) {
          console.log('[recipeStorage] Cleaned up', deletedCount, 'expired cache entries')
        }
        resolve(deletedCount)
      }
      tx.onerror = () => reject(tx.error)
    })
  },
}
