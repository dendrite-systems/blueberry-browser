/**
 * App Generator Agent
 * Uses Vercel AI SDK tool calling to iteratively test selectors
 * and generate working mini-apps
 */

import { generateText, tool, stepCountIs, hasToolCall } from 'ai';
import type { LanguageModel } from 'ai';
import { z } from 'zod';
import type { Tab } from './Tab';
import { APP_GENERATOR_PROMPTS } from './prompts';

// Schema for the finalized app
const AppSchema = z.object({
  name: z.string().describe('Short, descriptive name for the app'),
  description: z.string().describe('Brief description of what the app does'),
  script: z.string().describe('JavaScript code using domBridge API'),
  ui: z.string().describe('HTML template for displaying results'),
});

export type GeneratedApp = z.infer<typeof AppSchema>;

export interface ProgressStep {
  type: 'analyzing' | 'testing' | 'creating' | 'done' | 'error';
  message: string;
  selector?: string;
  count?: number;
}

interface GenerateAppOptions {
  userRequest: string;
  pageUrl: string | null;
  pageHtml: string | null;
  tab: Tab;
  model: LanguageModel;
  maxSteps?: number;
  onProgress?: (step: ProgressStep) => void;
}

interface GenerateAppResult {
  success: boolean;
  app?: GeneratedApp;
  error?: string;
  steps: StepInfo[];
}

interface StepInfo {
  tool: string;
  input: unknown;
  output: unknown;
}

/**
 * Generate a mini-app using an agentic tool-calling loop
 * The LLM will test selectors and refine until it has a working app
 */
export async function generateApp(options: GenerateAppOptions): Promise<GenerateAppResult> {
  const {
    userRequest,
    pageUrl,
    pageHtml,
    tab,
    model,
    maxSteps = 10,
    onProgress,
  } = options;

  const steps: StepInfo[] = [];

  try {
    onProgress?.({ type: 'analyzing', message: 'Analyzing page structure...' });

    const result = await generateText({
      model,
      system: APP_GENERATOR_PROMPTS.SYSTEM,
      prompt: APP_GENERATOR_PROMPTS.USER(userRequest, pageUrl, truncateHtml(pageHtml, 8000)),
      tools: {
        testSelector: tool({
          description: APP_GENERATOR_PROMPTS.TOOLS.TEST_SELECTOR,
          inputSchema: z.object({
            selector: z.string().describe('CSS selector to test against the page'),
          }),
          execute: async ({ selector }) => {
            onProgress?.({ type: 'testing', message: `Testing selector`, selector });

            try {
              const elements = await tab.runJs(`
                (() => {
                  const els = [...document.querySelectorAll(${JSON.stringify(selector)})];
                  return {
                    count: els.length,
                    preview: els.slice(0, 5).map(el => ({
                      tagName: el.tagName,
                      text: (el.innerText || '').substring(0, 100).trim(),
                      className: el.className,
                    }))
                  };
                })()
              `) as { count: number; preview: unknown[] };

              // Emit result count
              onProgress?.({
                type: 'testing',
                message: elements.count > 0
                  ? `Found ${elements.count} elements`
                  : 'No elements found',
                selector,
                count: elements.count
              });

              steps.push({ tool: 'testSelector', input: { selector }, output: elements });
              return elements;
            } catch (error) {
              const errorMsg = error instanceof Error ? error.message : 'Unknown error';
              onProgress?.({ type: 'error', message: errorMsg, selector });
              steps.push({ tool: 'testSelector', input: { selector }, output: { error: errorMsg } });
              return { count: 0, preview: [], error: errorMsg };
            }
          },
        }),

        finalizeApp: tool({
          description: APP_GENERATOR_PROMPTS.TOOLS.FINALIZE_APP,
          inputSchema: AppSchema,
          execute: async (app) => {
            onProgress?.({ type: 'creating', message: `Creating app: ${app.name}` });
            steps.push({ tool: 'finalizeApp', input: app, output: 'success' });
            return { success: true, app };
          },
        }),
      },
      stopWhen: [stepCountIs(maxSteps), hasToolCall('finalizeApp')],
    });

    // Find the finalized app from tool calls
    const finalizeCall = result.steps
      .flatMap(step => step.toolCalls || [])
      .find(call => call.toolName === 'finalizeApp');

    if (finalizeCall && 'input' in finalizeCall) {
      return {
        success: true,
        app: finalizeCall.input as GeneratedApp,
        steps,
      };
    }

    // No app was finalized - check if we hit max steps
    return {
      success: false,
      error: 'Agent did not finalize an app. It may need more steps or the request was unclear.',
      steps,
    };

  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : 'Unknown error';
    return {
      success: false,
      error: errorMsg,
      steps,
    };
  }
}

function truncateHtml(html: string | null, maxLength: number): string | null {
  if (!html) return null;
  if (html.length <= maxLength) return html;
  return html.substring(0, maxLength) + '\n... (truncated)';
}
