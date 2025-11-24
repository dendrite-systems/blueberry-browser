/**
 * AI Tools Index
 * 
 * Centralized export for all AI function calling tools.
 * Tools are organized by category for better maintainability.
 */

import type { Window } from '../Window';
import { ContentProcessor } from '../ContentProcessor';
import { ContextMemory } from '../ContextMemory';
import { SemanticSearch } from '../SemanticSearch';

import { createSynthesisTools } from './synthesisTools';
import { createContextTools } from './contextTools';
import { createTabTools } from './tabTools';
import { createGroupTools } from './groupTools';

/**
 * Create all AI tools with dependencies injected
 */
export function createAITools(
  window: Window,
  contentProcessor: ContentProcessor,
  contextMemory: ContextMemory,
  semanticSearch: SemanticSearch
) {
  return {
    // Synthesis and search tools (3 tools)
    ...createSynthesisTools(window, contentProcessor, semanticSearch),
    
    // Context memory tools (5 tools)
    ...createContextTools(window, contextMemory),
    
    // Tab management tools (3 tools)
    ...createTabTools(window),
    
    // Tab group tools (2 tools)
    ...createGroupTools(window),
  };
}

// Re-export helpers for external use
export * from './toolHelpers';

