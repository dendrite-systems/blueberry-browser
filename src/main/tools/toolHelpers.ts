import { tool } from 'ai';
import { z, ZodTypeAny } from 'zod';

/**
 * Tool Helpers
 * 
 * Common utilities and patterns for creating AI tools with less repetition.
 */

/**
 * Creates a simple tool with standard error handling
 */
export function createTool<TInput extends Record<string, ZodTypeAny>>(config: {
  description: string;
  inputSchema: z.ZodObject<TInput>;
  execute: (input: z.infer<z.ZodObject<TInput>>) => Promise<any>;
}) {
  return tool({
    description: config.description,
    inputSchema: config.inputSchema,
    execute: async (input) => {
      try {
        return await config.execute(input);
      } catch (error) {
        console.error(`Tool execution error: ${config.description}`, error);
        return {
          error: 'Tool execution failed',
          message: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    },
  });
}

/**
 * Standard error response for missing required parameters
 */
export function missingParamError(paramName: string, action: string) {
  return {
    error: `${paramName} is required for ${action}`,
    hint: `Please provide ${paramName}`,
  };
}

/**
 * Standard error response for not found resources
 */
export function notFoundError(resourceType: string, id: string) {
  return {
    error: `${resourceType} not found`,
    id,
  };
}

/**
 * Format tab data consistently
 */
export function formatTabData(tab: any) {
  return {
    id: tab.id,
    title: tab.title,
    url: tab.url,
  };
}

/**
 * Format tab data with active state
 */
export function formatTabWithState(tab: any, isActive: boolean) {
  return {
    ...formatTabData(tab),
    isActive,
  };
}

/**
 * Format date consistently
 */
export function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleString();
}

/**
 * Validate and normalize URL
 */
export function normalizeUrl(url: string): { valid: boolean; url: string } {
  try {
    let validUrl = url;
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      validUrl = 'https://' + url;
    }
    new URL(validUrl); // Throws if invalid
    return { valid: true, url: validUrl };
  } catch {
    return { valid: false, url };
  }
}

/**
 * Extract domain from URL
 */
export function extractDomain(url: string): string {
  try {
    return new URL(url).hostname.replace('www.', '');
  } catch {
    return 'unknown';
  }
}

