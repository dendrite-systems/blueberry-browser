/**
 * App Generator Agent
 * Generates CRUD mini-apps using the CrudApp framework
 */

import { generateText, tool } from 'ai';
import type { LanguageModel } from 'ai';
import { z } from 'zod';
import { CRUD_APP_PROMPT } from './prompts';

/** App data returned by generation/modification */
export interface GeneratedApp {
  id?: string;
  name: string;
  description: string;
  script: string;
  styles?: string;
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

/**
 * Generate a CRUD mini-app based on user request
 */
export async function generateApp(options: GenerateAppOptions): Promise<GenerateAppResult> {
  const { userRequest, model, onProgress } = options;

  onProgress?.({ type: 'analyzing', message: 'Designing data structure...' });

  try {
    console.log('[AppGeneratorAgent] Starting CRUD app generation...');

    const result = await generateText({
      model,
      prompt: CRUD_APP_PROMPT(userRequest),
      tools: {
        finalizeApp: tool({
          description: 'Create the CRUD app. You MUST call this tool.',
          inputSchema: z.object({
            name: z.string().describe('Short, descriptive name for the app'),
            description: z.string().describe('Brief description of what the app does'),
            script: z.string().describe('JavaScript code using the CrudApp framework'),
          }),
          execute: async (app) => {
            console.log('[AppGeneratorAgent] finalizeApp called with:', app.name);
            onProgress?.({ type: 'creating', message: `Creating app: ${app.name}` });
            return { success: true, app };
          },
        }),
      },
      toolChoice: 'required',
      maxSteps: 3,
    });

    console.log('[AppGeneratorAgent] Result steps:', result.steps.length);

    // Find the finalized app
    const finalizeCall = result.steps
      .flatMap(step => step.toolCalls || [])
      .find(call => call.toolName === 'finalizeApp');

    if (finalizeCall) {
      // AI SDK may use 'args' or 'input' depending on version
      const appData = (finalizeCall as any).args || (finalizeCall as any).input;
      if (appData) {
        console.log('[AppGeneratorAgent] App created:', appData.name);
        onProgress?.({ type: 'done', message: 'App created!' });
        return {
          success: true,
          app: appData as GeneratedApp,
        };
      }
    }

    console.log('[AppGeneratorAgent] No finalized app found in steps');
    return {
      success: false,
      error: 'Failed to generate app configuration.',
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
