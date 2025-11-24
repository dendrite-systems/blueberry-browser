/**
 * Application Configuration
 */

export const CONFIG = {
  // LLM Settings
  LLM: {
    MAX_CONTEXT_LENGTH: 4000,
    DEFAULT_TEMPERATURE: 0.7,
    MAX_RETRIES: 3,
    MAX_TOOL_STEPS: 4,
  },

  // Session Tracking
  SESSION: {
    TIMEOUT_MS: 30 * 60 * 1000, // 30 minutes
    AUTO_SAVE_INTERVAL_MS: 60 * 1000, // 1 minute
  },

  // Caching
  CACHE: {
    EMBEDDING_TTL_MS: 60 * 60 * 1000, // 1 hour
    INSIGHTS_TTL_MS: 5 * 60 * 1000, // 5 minutes
    PATTERN_TTL_MS: 2 * 60 * 1000, // 2 minutes
    MAX_CONTENT_CACHE_SIZE: 100,
  },

  // Content Processing
  CONTENT: {
    MAX_TEXT_LENGTH: 10000,
    MAX_EMBEDDING_INPUT: 8000,
    SNIPPET_LENGTH: 200,
  },

  // Recommendations
  RECOMMENDATIONS: {
    CHECK_INTERVAL_MS: 5 * 60 * 1000, // 5 minutes
    MIN_SCORE_THRESHOLD: 0.5,
    MIN_SESSIONS_FOR_PATTERNS: 5,
  },

  // Data Retention
  DATA: {
    RETENTION_DAYS: 90,
    VERSION: '1.0.0',
  },
} as const;

