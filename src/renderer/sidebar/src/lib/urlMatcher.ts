// URL Pattern Matcher
// Supports glob-like patterns for matching URLs
//
// Pattern examples:
// - "*://linkedin.com/in/*" - Any LinkedIn profile
// - "https://news.ycombinator.com/*" - Any HN page
// - "*://github.com/*/*" - Any GitHub repo
// - "*.amazon.com/dp/*" - Any Amazon product page

// Convert a glob-like URL pattern to a RegExp
// Supports: single asterisk for any chars (except /), double asterisk for any chars (including /)
export function patternToRegex(pattern: string): RegExp {
  const DOUBLE_STAR_PLACEHOLDER = '\x00DOUBLESTAR\x00'

  let regexStr = pattern
    // Replace ** with placeholder first (before escaping)
    .replace(/\*\*/g, DOUBLE_STAR_PLACEHOLDER)
    // Escape special regex characters except * and ?
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    // Replace remaining * (matches anything except /)
    .replace(/\*/g, '[^/]*')
    // Replace ? with single character match
    .replace(/\?/g, '.')
    // Restore ** placeholder to .* (matches anything including /)
    .replace(new RegExp(DOUBLE_STAR_PLACEHOLDER, 'g'), '.*')

  return new RegExp(`^${regexStr}$`, 'i')
}

/**
 * Check if a URL matches a pattern
 */
export function matchesPattern(url: string, pattern: string): boolean {
  try {
    const regex = patternToRegex(pattern)
    return regex.test(url)
  } catch {
    return false
  }
}

/**
 * Check if a URL matches any of the given patterns
 */
export function matchesAnyPattern(url: string, patterns: string[]): boolean {
  return patterns.some(pattern => matchesPattern(url, pattern))
}

/**
 * Generate a suggested URL pattern from an origin URL
 * Makes it easy to create patterns for similar pages
 */
export function suggestPattern(url: string): string {
  try {
    const parsed = new URL(url)
    const hostname = parsed.hostname
    const pathname = parsed.pathname

    // For common patterns, suggest smart defaults
    if (hostname.includes('linkedin.com') && pathname.startsWith('/in/')) {
      return `*://linkedin.com/in/*`
    }
    if (hostname.includes('github.com')) {
      const parts = pathname.split('/').filter(Boolean)
      if (parts.length >= 2) {
        return `*://github.com/*/*` // Any repo
      }
    }
    if (hostname.includes('amazon')) {
      if (pathname.includes('/dp/')) {
        return `*://*.amazon.*/dp/*` // Product pages
      }
    }
    if (hostname === 'news.ycombinator.com') {
      if (pathname.startsWith('/item')) {
        return `*://news.ycombinator.com/item*` // HN items
      }
      return `*://news.ycombinator.com/*`
    }

    // Default: match the same hostname with any path
    return `*://${hostname}/**`
  } catch {
    return url
  }
}

/**
 * Validate a URL pattern
 */
export function isValidPattern(pattern: string): boolean {
  try {
    patternToRegex(pattern)
    return true
  } catch {
    return false
  }
}
