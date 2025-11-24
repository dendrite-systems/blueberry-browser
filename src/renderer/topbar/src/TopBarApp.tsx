import React from 'react'
import { BrowserProvider } from './contexts/BrowserContext'
import { TabBar } from './components/TabBar'
import { AddressBar } from './components/AddressBar'
import { ErrorBoundary } from '@common/components/ErrorBoundary'

export const TopBarApp: React.FC = () => {
    return (
        <ErrorBoundary>
            <BrowserProvider>
                <div className="flex flex-col bg-background select-none bg-red-500">
                    <div className="w-full h-10 pr-2 flex items-center app-region-drag bg-muted dark:bg-muted">
                        <TabBar />
                    </div>

                    <div className="flex items-center px-2 py-1 gap-2 app-region-drag bg-background shadow-subtle z-10 dark:shadow-[0_0_6px_rgba(0,0,0,0.2)]">
                        <AddressBar />
                    </div>
                </div>
            </BrowserProvider>
        </ErrorBoundary>
    )
}

