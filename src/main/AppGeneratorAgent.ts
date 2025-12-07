/**
 * App Generator Agent
 * Generates CRUD mini-apps using structured JSON config (not JS code)
 */

import { generateObject } from 'ai';
import type { LanguageModel } from 'ai';
import { z } from 'zod';
import { CRUD_CONFIG_SYSTEM_PROMPT } from './prompts';

// =============================================================================
// Zod Schema for CrudAppConfig
// This defines the structure that the LLM will generate
// =============================================================================

const FieldTypeSchema = z.enum([
  'text',
  'textarea',
  'number',
  'date',
  'select',
  'checkbox',
  'url',
  'email',
]);

const FieldConfigSchema = z.object({
  type: FieldTypeSchema,
  label: z.string().optional().describe('Display label for the field'),
  required: z.boolean().optional().describe('Whether this field is required'),
  options: z.array(z.string()).optional().describe('Options for select type'),
  placeholder: z.string().optional().describe('Placeholder text'),
  defaultValue: z.union([z.string(), z.number(), z.boolean()]).optional()
    .describe('Default value. Use "today" for date fields to auto-fill current date'),
});

const CrudAppConfigSchema = z.object({
  name: z.string().describe('Short, descriptive name (e.g., "Job Tracker", "Expense Log")'),
  description: z.string().describe('Brief description of what the app tracks'),
  schema: z.record(z.string(), FieldConfigSchema)
    .describe('Fields to track. Keys are field names (camelCase), values define field config'),
  columns: z.array(z.string()).optional()
    .describe('Which fields to show in table view. Defaults to all fields'),
  sortable: z.boolean().optional().default(true)
    .describe('Enable column sorting'),
  searchable: z.boolean().optional().default(true)
    .describe('Enable search bar'),
  defaultSort: z.object({
    field: z.string(),
    direction: z.enum(['asc', 'desc']),
  }).optional().describe('Default sort order'),
});

export type CrudAppConfig = z.infer<typeof CrudAppConfigSchema>;

// =============================================================================
// Types
// =============================================================================

/** App data returned by generation */
export interface GeneratedApp {
  id?: string;
  name: string;
  description: string;
  config: CrudAppConfig;
  permissions?: {
    domRead: boolean;
    domWrite: boolean;
    storage: boolean;
  };
}

export interface ProgressStep {
  type: 'analyzing' | 'creating' | 'done' | 'error';
  message: string;
}

interface GenerateAppOptions {
  userRequest: string;
  model: LanguageModel;
  onProgress?: (step: ProgressStep) => void;
}

interface GenerateAppResult {
  success: boolean;
  app?: GeneratedApp;
  error?: string;
}

// =============================================================================
// Main function
// =============================================================================

/**
 * Generate a CRUD mini-app config based on user request
 */
export async function generateApp(options: GenerateAppOptions): Promise<GenerateAppResult> {
  const { userRequest, model, onProgress } = options;

  onProgress?.({ type: 'analyzing', message: 'Designing data structure...' });

  try {
    console.log('[AppGeneratorAgent] Starting CRUD config generation...');

    const result = await generateObject({
      model,
      schema: CrudAppConfigSchema,
      system: CRUD_CONFIG_SYSTEM_PROMPT,
      prompt: `Create a CRUD app configuration for: "${userRequest}"`,
    });

    const config = result.object;
    console.log('[AppGeneratorAgent] Config generated:', config.name);

    onProgress?.({ type: 'creating', message: `Creating app: ${config.name}` });
    onProgress?.({ type: 'done', message: 'App created!' });

    return {
      success: true,
      app: {
        name: config.name,
        description: config.description,
        config,
      },
    };
  } catch (error) {
    console.error('[AppGeneratorAgent] Error:', error);
    const errorMsg = error instanceof Error ? error.message : 'Unknown error';
    onProgress?.({ type: 'error', message: errorMsg });
    return {
      success: false,
      error: errorMsg,
    };
  }
}
