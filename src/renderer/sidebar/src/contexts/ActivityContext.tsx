import React, { createContext, useContext, useState, useCallback } from 'react'

export type ActivityType = 'idle' | 'designing' | 'navigating'

interface ActivityContextType {
  activity: ActivityType
  setActivity: (activity: ActivityType) => void
  startDesigning: () => void
  startNavigating: () => void
  stopActivity: () => void
}

const ActivityContext = createContext<ActivityContextType | null>(null)

export const ActivityProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activity, setActivity] = useState<ActivityType>('idle')

  const startDesigning = useCallback(() => setActivity('designing'), [])
  const startNavigating = useCallback(() => setActivity('navigating'), [])
  const stopActivity = useCallback(() => setActivity('idle'), [])

  return (
    <ActivityContext.Provider value={{
      activity,
      setActivity,
      startDesigning,
      startNavigating,
      stopActivity,
    }}>
      {children}
    </ActivityContext.Provider>
  )
}

export function useActivity() {
  const ctx = useContext(ActivityContext)
  if (!ctx) {
    throw new Error('useActivity must be used within ActivityProvider')
  }
  return ctx
}
