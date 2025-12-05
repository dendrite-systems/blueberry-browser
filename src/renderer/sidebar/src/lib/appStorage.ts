import type { MiniApp } from './types'

const DB_NAME = 'blueberry-apps'
const DB_VERSION = 1
const APPS_STORE = 'apps'
const DATA_STORE = 'app-data'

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
      if (!db.objectStoreNames.contains(APPS_STORE)) {
        db.createObjectStore(APPS_STORE, { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains(DATA_STORE)) {
        db.createObjectStore(DATA_STORE, { keyPath: 'key' })
      }
    }
  })
}

export const appStorage = {
  async saveApp(app: MiniApp): Promise<void> {
    const db = await getDB()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(APPS_STORE, 'readwrite')
      tx.objectStore(APPS_STORE).put(app)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  },

  async getApp(id: string): Promise<MiniApp | null> {
    const db = await getDB()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(APPS_STORE, 'readonly')
      const request = tx.objectStore(APPS_STORE).get(id)
      request.onsuccess = () => resolve(request.result || null)
      request.onerror = () => reject(request.error)
    })
  },

  async getAllApps(): Promise<MiniApp[]> {
    const db = await getDB()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(APPS_STORE, 'readonly')
      const request = tx.objectStore(APPS_STORE).getAll()
      request.onsuccess = () => resolve(request.result || [])
      request.onerror = () => reject(request.error)
    })
  },

  async deleteApp(id: string): Promise<void> {
    const db = await getDB()
    return new Promise((resolve, reject) => {
      const tx = db.transaction([APPS_STORE, DATA_STORE], 'readwrite')

      tx.objectStore(APPS_STORE).delete(id)

      // Also delete all data for this app
      const dataStore = tx.objectStore(DATA_STORE)
      const cursorRequest = dataStore.openCursor()
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result
        if (cursor) {
          if ((cursor.key as string).startsWith(`${id}:`)) {
            cursor.delete()
          }
          cursor.continue()
        }
      }

      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  },

  async setData(appId: string, key: string, value: unknown): Promise<void> {
    const db = await getDB()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(DATA_STORE, 'readwrite')
      tx.objectStore(DATA_STORE).put({ key: `${appId}:${key}`, value })
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  },

  async getData<T = unknown>(appId: string, key: string): Promise<T | null> {
    const db = await getDB()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(DATA_STORE, 'readonly')
      const request = tx.objectStore(DATA_STORE).get(`${appId}:${key}`)
      request.onsuccess = () => resolve(request.result?.value ?? null)
      request.onerror = () => reject(request.error)
    })
  },
}
