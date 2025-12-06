import type { MiniApp } from './types'

interface ParsedApp {
  id?: string  // Optional - preserve existing ID for modifications
  name: string
  description: string
  script: string
  ui: string
  styles?: string
}

export function parseAppFromMessage(content: string): MiniApp | null {
  const match = content.match(/```app\n([\s\S]*?)\n```/)
  if (!match) return null

  try {
    const parsed: ParsedApp = JSON.parse(match[1])

    if (!parsed.name || !parsed.script) {
      return null
    }

    // Use existing ID if present (for modifications), otherwise generate new
    const id = parsed.id || `app-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`

    return {
      id,
      name: parsed.name,
      description: parsed.description || '',
      createdAt: Date.now(),
      script: parsed.script,
      ui: parsed.ui || '',
      styles: parsed.styles,
      permissions: {
        domRead: true,
        domWrite: true,
        storage: true,
      },
    }
  } catch {
    return null
  }
}

export function hasAppBlock(content: string): boolean {
  return /```app\n[\s\S]*?\n```/.test(content)
}

// Check if an app block is still being streamed (incomplete)
export function hasIncompleteAppBlock(content: string): boolean {
  const hasStart = content.includes('```app\n')
  const hasEnd = /```app\n[\s\S]*?\n```/.test(content)
  return hasStart && !hasEnd
}

// Remove app block from content for display
export function stripAppBlock(content: string): string {
  return content.replace(/```app\n[\s\S]*?\n```/g, '').trim()
}
