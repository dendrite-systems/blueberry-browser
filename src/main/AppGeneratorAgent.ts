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
  script: z.string().describe('JavaScript code - for CRUD apps use CrudApp framework, for extraction use domBridge API'),
  ui: z.string().describe('HTML template for displaying results (can be empty for CrudApp which renders itself)'),
});

// Keywords that indicate a CRUD/tracking app vs extraction app
const CRUD_KEYWORDS = ['track', 'tracker', 'manage', 'log', 'list of', 'save my', 'keep record', 'organize'];
const EXTRACTION_KEYWORDS = ['from this page', 'extract', 'scrape', 'get from', 'parse', 'find on page', 'collect from'];

function detectAppType(request: string): 'crud' | 'extraction' | 'unknown' {
  const lower = request.toLowerCase();
  const hasCrudKeyword = CRUD_KEYWORDS.some(kw => lower.includes(kw));
  const hasExtractionKeyword = EXTRACTION_KEYWORDS.some(kw => lower.includes(kw));

  if (hasCrudKeyword && !hasExtractionKeyword) return 'crud';
  if (hasExtractionKeyword && !hasCrudKeyword) return 'extraction';
  // If both or neither, check for page-related words
  if (lower.includes('page') || lower.includes('website') || lower.includes('site')) return 'extraction';
  return 'crud'; // Default to CRUD for ambiguous requests
}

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
  const appType = detectAppType(userRequest);

  console.log(`[AppGeneratorAgent] Detected app type: ${appType} for request: "${userRequest}"`);

  try {
    // For CRUD apps, skip page analysis and generate directly
    if (appType === 'crud') {
      return await generateCrudApp({ userRequest, model, onProgress, steps });
    }

    // For extraction apps, use the full selector-testing workflow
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

    if (finalizeCall && 'args' in finalizeCall) {
      return {
        success: true,
        app: finalizeCall.args as GeneratedApp,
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

/**
 * Generate a CRUD app directly without selector testing
 */
async function generateCrudApp(options: {
  userRequest: string;
  model: LanguageModel;
  onProgress?: (step: ProgressStep) => void;
  steps: StepInfo[];
}): Promise<GenerateAppResult> {
  const { userRequest, model, onProgress, steps } = options;

  onProgress?.({ type: 'analyzing', message: 'Designing data structure...' });

  const crudPrompt = `You MUST call the finalizeApp tool to create a CRUD app.

User wants: "${userRequest}"

The CrudApp framework provides: sortable tables, forms, IndexedDB storage.

Call finalizeApp with these exact parameters:
- name: "Job Application Tracker" (or similar)
- description: Brief description
- script: CrudApp code (example below)
- ui: "" (empty string - CrudApp renders itself)

SCRIPT TEMPLATE - customize the schema for the user's request:
const app = new CrudApp({
  name: 'Job Application Tracker',
  schema: {
    company: { type: 'text', required: true, placeholder: 'Company name' },
    position: { type: 'text', required: true, placeholder: 'Job title' },
    status: { type: 'select', options: ['Applied', 'Phone Screen', 'Interview', 'Offer', 'Rejected'], defaultValue: 'Applied' },
    dateApplied: { type: 'date', defaultValue: 'today' },
    salary: { type: 'text', placeholder: 'Salary range' },
    url: { type: 'url', label: 'Job Posting URL' },
    notes: { type: 'textarea', placeholder: 'Notes...' }
  },
  columns: ['company', 'position', 'status', 'dateApplied'],
  sortable: true,
  searchable: true,
  defaultSort: { field: 'dateApplied', direction: 'desc' }
});
app._init(storage, ui);  // Initialize with bridge APIs (required!)
app.render();

Field types: text, textarea, number, date, select (needs options array), checkbox, url, email

NOW CALL finalizeApp with appropriate values for: "${userRequest}"`;

  try {
    console.log('[generateCrudApp] Starting CRUD app generation...');

    const result = await generateText({
      model,
      prompt: crudPrompt,
      tools: {
        finalizeApp: tool({
          description: 'Create the CRUD app. You MUST call this tool.',
          inputSchema: AppSchema,
          execute: async (app) => {
            console.log('[generateCrudApp] finalizeApp called with:', app.name);
            onProgress?.({ type: 'creating', message: `Creating app: ${app.name}` });
            steps.push({ tool: 'finalizeApp', input: app, output: 'success' });
            return { success: true, app };
          },
        }),
      },
      toolChoice: 'required', // Force the model to use a tool
      maxSteps: 3,
    });

    console.log('[generateCrudApp] Result steps:', result.steps.length);

    // Find the finalized app - check both 'args' and 'input' for compatibility
    const finalizeCall = result.steps
      .flatMap(step => step.toolCalls || [])
      .find(call => call.toolName === 'finalizeApp');

    console.log('[generateCrudApp] finalizeCall:', finalizeCall ? 'found' : 'not found');

    if (finalizeCall) {
      // AI SDK may use 'args' or 'input' depending on version
      const appData = (finalizeCall as any).args || (finalizeCall as any).input;
      if (appData) {
        console.log('[generateCrudApp] App data found:', appData.name);
        return {
          success: true,
          app: appData as GeneratedApp,
          steps,
        };
      }
    }

    console.log('[generateCrudApp] No finalized app found in steps');
    return {
      success: false,
      error: 'Failed to generate CRUD app configuration.',
      steps,
    };
  } catch (error) {
    console.error('[generateCrudApp] Error:', error);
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
