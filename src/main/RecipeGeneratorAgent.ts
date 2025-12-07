/**
 * Recipe Generator Agent
 * Generates Page Recipes that analyze pages and inject summary widgets
 */

import { generateObject } from 'ai';
import type { LanguageModel } from 'ai';
import { z } from 'zod';
import { RECIPE_GENERATOR_SYSTEM_PROMPT } from './prompts';

// =============================================================================
// Zod Schema for PageRecipe Config (Simplified - prompt-based)
// =============================================================================

const RecipeConfigSchema = z.object({
  name: z.string().describe('Short name (e.g., "JD Red Flag Detector")'),
  description: z.string().describe('What this recipe does in one sentence'),
  triggers: z.object({
    urlPatterns: z.array(z.string()).describe('URL patterns to match (e.g., "*://linkedin.com/jobs/**")'),
    autoRun: z.boolean().default(true).describe('Auto-run when visiting matching pages'),
    debounceMs: z.number().default(2000).describe('Wait time for page load in ms'),
  }),
  extraction: z.object({
    prompt: z.string().describe('A well-crafted analysis prompt that tells the LLM what to extract and how to format the output'),
  }),
  display: z.object({
    position: z.literal('bottom-right').default('bottom-right').describe('Widget position (always bottom-right)'),
  }),
});

export type RecipeConfig = z.infer<typeof RecipeConfigSchema>;

// =============================================================================
// Types
// =============================================================================

export interface RecipePreview {
  config: RecipeConfig;
  refinementCount: number;
  existingRecipeId?: string;
}

interface GeneratePreviewOptions {
  userRequest: string;
  currentUrl?: string;
  model: LanguageModel;
}

interface RefineRecipeOptions {
  currentConfig: RecipeConfig;
  feedback: string;
  model: LanguageModel;
}

interface PreviewResult {
  success: boolean;
  preview?: RecipePreview;
  error?: string;
}

// =============================================================================
// Main Functions
// =============================================================================

/**
 * Generate a recipe preview based on user request
 */
export async function generateRecipePreview(options: GeneratePreviewOptions): Promise<PreviewResult> {
  const { userRequest, currentUrl, model } = options;

  try {
    console.log('[RecipeGeneratorAgent] Generating recipe preview...');

    const contextHint = currentUrl
      ? `\n\nThe user is currently on: ${currentUrl}\nUse this to infer appropriate URL patterns.`
      : '';

    const result = await generateObject({
      model,
      schema: RecipeConfigSchema,
      system: RECIPE_GENERATOR_SYSTEM_PROMPT,
      prompt: `Create a Page Recipe for: "${userRequest}"${contextHint}`,
    });

    const config = result.object;
    console.log('[RecipeGeneratorAgent] Preview generated:', config.name);

    return {
      success: true,
      preview: {
        config,
        refinementCount: 0,
      },
    };
  } catch (error) {
    console.error('[RecipeGeneratorAgent] Preview error:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

/**
 * Refine an existing recipe based on user feedback
 */
export async function refineRecipe(options: RefineRecipeOptions): Promise<PreviewResult> {
  const { currentConfig, feedback, model } = options;

  try {
    console.log('[RecipeGeneratorAgent] Refining recipe with feedback:', feedback);

    const result = await generateObject({
      model,
      schema: RecipeConfigSchema,
      system: RECIPE_GENERATOR_SYSTEM_PROMPT,
      prompt: `Here is an existing Page Recipe configuration:

\`\`\`json
${JSON.stringify(currentConfig, null, 2)}
\`\`\`

The user wants to modify it with this feedback: "${feedback}"

Generate an updated configuration that incorporates this feedback while preserving the overall structure and any settings not mentioned in the feedback.`,
    });

    const config = result.object;
    console.log('[RecipeGeneratorAgent] Recipe refined:', config.name);

    return {
      success: true,
      preview: {
        config,
        refinementCount: (currentConfig as unknown as { _refinementCount?: number })._refinementCount ?? 0 + 1,
      },
    };
  } catch (error) {
    console.error('[RecipeGeneratorAgent] Refine error:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

/**
 * Generate a unique ID for a new recipe
 */
export function generateRecipeId(): string {
  return `recipe_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}
