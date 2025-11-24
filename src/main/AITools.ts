/**
 * AITools (Legacy Entry Point)
 * 
 * This file now serves as a simple re-export of the modularized tools.
 * Tools are reorganized into separate modules for better maintainability:

 * See tools/index.ts for the main export.
 */

export { createAITools } from './tools/index';

// For backward compatibility, also export helpers
export * from './tools/toolHelpers';
