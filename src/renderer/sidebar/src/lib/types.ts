export interface MiniApp {
  id: string
  name: string
  description: string
  createdAt: number

  script: string
  ui: string
  styles?: string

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
