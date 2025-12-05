import { describe, it, expect } from 'vitest'
import {
  matchesPattern,
  matchesAnyPattern,
  suggestPattern,
  isValidPattern,
} from './urlMatcher'

describe('urlMatcher', () => {
  describe('matchesPattern', () => {
    it('matches exact URLs', () => {
      expect(matchesPattern('https://example.com/', 'https://example.com/')).toBe(true)
      expect(matchesPattern('https://example.com/page', 'https://example.com/page')).toBe(true)
    })

    it('matches wildcard protocol (*://)', () => {
      expect(matchesPattern('https://linkedin.com/in/john', '*://linkedin.com/in/*')).toBe(true)
      expect(matchesPattern('http://linkedin.com/in/john', '*://linkedin.com/in/*')).toBe(true)
    })

    it('matches wildcard path segments', () => {
      expect(matchesPattern('https://github.com/user/repo', '*://github.com/*/*')).toBe(true)
      expect(matchesPattern('https://github.com/anthropic/claude', '*://github.com/*/*')).toBe(true)
    })

    it('matches wildcard subdomains', () => {
      expect(matchesPattern('https://www.amazon.com/dp/123', '*://*.amazon.com/dp/*')).toBe(true)
      expect(matchesPattern('https://smile.amazon.com/dp/456', '*://*.amazon.com/dp/*')).toBe(true)
    })

    it('does not match incorrect URLs', () => {
      expect(matchesPattern('https://twitter.com/user', '*://linkedin.com/*')).toBe(false)
      expect(matchesPattern('https://github.com/user', '*://github.com/*/*')).toBe(false)
    })

    it('is case insensitive', () => {
      expect(matchesPattern('https://LINKEDIN.COM/in/john', '*://linkedin.com/in/*')).toBe(true)
    })
  })

  describe('matchesAnyPattern', () => {
    it('returns true if any pattern matches', () => {
      // Use ** for multi-segment paths
      const patterns = ['*://linkedin.com/**', '*://github.com/**']
      expect(matchesAnyPattern('https://linkedin.com/in/user', patterns)).toBe(true)
      expect(matchesAnyPattern('https://github.com/org/repo', patterns)).toBe(true)
    })

    it('returns false if no patterns match', () => {
      const patterns = ['*://linkedin.com/**', '*://github.com/**']
      expect(matchesAnyPattern('https://twitter.com/user', patterns)).toBe(false)
    })

    it('handles empty patterns array', () => {
      expect(matchesAnyPattern('https://example.com', [])).toBe(false)
    })
  })

  describe('suggestPattern', () => {
    it('suggests LinkedIn profile pattern', () => {
      expect(suggestPattern('https://linkedin.com/in/johndoe')).toBe('*://linkedin.com/in/*')
    })

    it('suggests GitHub repo pattern', () => {
      expect(suggestPattern('https://github.com/anthropic/claude')).toBe('*://github.com/*/*')
    })

    it('suggests HN item pattern', () => {
      expect(suggestPattern('https://news.ycombinator.com/item?id=123')).toBe('*://news.ycombinator.com/item*')
    })

    it('falls back to hostname pattern for unknown sites', () => {
      expect(suggestPattern('https://example.com/some/path')).toBe('*://example.com/**')
    })
  })

  describe('isValidPattern', () => {
    it('validates correct patterns', () => {
      expect(isValidPattern('*://example.com/*')).toBe(true)
      expect(isValidPattern('https://exact.url/path')).toBe(true)
    })

    it('validates patterns with special characters', () => {
      expect(isValidPattern('*://site.com/path?query=*')).toBe(true)
    })
  })
})
