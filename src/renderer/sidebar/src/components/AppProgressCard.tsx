import React from 'react'
import { Search, Check, Loader2, AlertCircle, Sparkles, Code } from 'lucide-react'
import { cn } from '@common/lib/utils'

interface ProgressStep {
  type: 'analyzing' | 'testing' | 'creating' | 'done' | 'error'
  message: string
  selector?: string
  count?: number
}

interface AppProgressCardProps {
  steps: ProgressStep[]
  isComplete: boolean
}

const StepIcon: React.FC<{ type: ProgressStep['type']; isLatest: boolean }> = ({ type, isLatest }) => {
  const baseClass = "w-4 h-4"

  if (type === 'done') {
    return <Check className={cn(baseClass, "text-green-500")} />
  }
  if (type === 'error') {
    return <AlertCircle className={cn(baseClass, "text-red-500")} />
  }
  if (isLatest) {
    return <Loader2 className={cn(baseClass, "text-primary animate-spin")} />
  }

  // Completed step
  switch (type) {
    case 'analyzing':
      return <Search className={cn(baseClass, "text-muted-foreground")} />
    case 'testing':
      return <Code className={cn(baseClass, "text-muted-foreground")} />
    case 'creating':
      return <Sparkles className={cn(baseClass, "text-muted-foreground")} />
    default:
      return <Check className={cn(baseClass, "text-muted-foreground")} />
  }
}

export const AppProgressCard: React.FC<AppProgressCardProps> = ({ steps, isComplete }) => {
  // Group testing steps by selector to avoid too many repeated entries
  const displaySteps = steps.reduce<ProgressStep[]>((acc, step, _index) => {
    // For testing steps, only keep the last one per selector (with count)
    if (step.type === 'testing' && step.selector) {
      const existingIndex = acc.findIndex(
        s => s.type === 'testing' && s.selector === step.selector
      )
      if (existingIndex >= 0) {
        // Update existing step with newer info (which has count)
        acc[existingIndex] = step
        return acc
      }
    }
    acc.push(step)
    return acc
  }, [])

  return (
    <div className="my-3 p-4 rounded-xl border border-border bg-muted/30">
      <div className="space-y-3">
        {displaySteps.map((step, index) => {
          const isLatest = index === displaySteps.length - 1 && !isComplete

          return (
            <div key={index} className="flex items-start gap-3">
              <div className={cn(
                "w-6 h-6 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5",
                step.type === 'done' ? "bg-green-500/10" :
                step.type === 'error' ? "bg-red-500/10" :
                isLatest ? "bg-primary/10" :
                "bg-muted/50"
              )}>
                <StepIcon type={step.type} isLatest={isLatest} />
              </div>

              <div className="flex-1 min-w-0">
                <p className={cn(
                  "text-sm",
                  step.type === 'error' ? "text-red-500" :
                  step.type === 'done' ? "text-green-600 dark:text-green-400" :
                  isLatest ? "text-foreground" :
                  "text-muted-foreground"
                )}>
                  {step.message}
                </p>

                {step.selector && (
                  <code className="text-xs bg-muted/50 px-1.5 py-0.5 rounded mt-1 inline-block font-mono text-muted-foreground">
                    {step.selector}
                  </code>
                )}

                {step.count !== undefined && step.count > 0 && (
                  <span className="text-xs text-green-600 dark:text-green-400 ml-2">
                    {step.count} found
                  </span>
                )}
              </div>
            </div>
          )
        })}

        {/* Show loading indicator if no steps yet */}
        {steps.length === 0 && (
          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded-lg bg-primary/10 flex items-center justify-center">
              <Loader2 className="w-4 h-4 text-primary animate-spin" />
            </div>
            <p className="text-sm text-muted-foreground">Starting...</p>
          </div>
        )}
      </div>
    </div>
  )
}

// Parse progress block from message content
export function parseProgressFromMessage(content: string): ProgressStep[] | null {
  const progressMatch = content.match(/```progress\n([\s\S]*?)\n```/)
  if (!progressMatch) return null

  try {
    return JSON.parse(progressMatch[1]) as ProgressStep[]
  } catch {
    return null
  }
}

// Check if message has progress block
export function hasProgressBlock(content: string): boolean {
  return /```progress\n/.test(content)
}

// Strip progress block from message
export function stripProgressBlock(content: string): string {
  return content.replace(/```progress\n[\s\S]*?\n```\n*/, '').trim()
}
