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
 * Normalize URL for matching - strips www. prefix and query strings for cleaner matching
 */
function normalizeUrlForMatching(url: string): string {
  try {
    const parsed = new URL(url)
    // Remove www. prefix for more flexible matching
    const hostname = parsed.hostname.replace(/^www\./, '')
    // Keep the full path but optionally match with or without query string
    return `${parsed.protocol}//${hostname}${parsed.pathname}`
  } catch {
    return url
  }
}

/**
 * Normalize pattern - expand to handle www. variants
 */
function normalizePattern(pattern: string): string {
  // If pattern has explicit hostname (not starting with *://), add flexibility
  // e.g., "*://linkedin.com/*" should also match "www.linkedin.com"
  return pattern.replace(/\*:\/\/([^/]+)/, (match, host) => {
    // If host doesn't start with * or www., make it match both
    if (!host.startsWith('*') && !host.startsWith('www.')) {
      return `*://(www\\.)?${host}`
    }
    return match
  })
}

/**
 * Check if a URL matches a pattern
 * Handles www. prefix automatically and supports query string matching
 */
export function matchesPattern(url: string, pattern: string): boolean {
  try {
    // Normalize URL - remove www. and use just the path
    const normalizedUrl = normalizeUrlForMatching(url)

    // Also try with the full URL including query string
    const fullUrl = url

    // Build regex from pattern
    const regex = patternToRegex(pattern)

    // Build regex with www. flexibility
    const patternWithWww = pattern.replace(
      /\*:\/\/([a-zA-Z0-9][a-zA-Z0-9.-]*)/,
      (_, host) => {
        if (!host.startsWith('www.')) {
          return `*://(www\\.)?${host}`
        }
        return `*://${host}`
      }
    )
    const regexWithWww = patternToRegex(patternWithWww)

    // Match against both normalized (no query string) and full URL
    // Also try with www. variant
    return regex.test(normalizedUrl) ||
           regex.test(fullUrl) ||
           regexWithWww.test(normalizedUrl) ||
           regexWithWww.test(fullUrl)
  } catch (e) {
    console.warn('[urlMatcher] Pattern match error:', e)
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
