/**
 * App Generator Agent
 * Generates CRUD mini-apps using the CrudApp framework
 */

import { generateText, tool } from 'ai';
import type { LanguageModel } from 'ai';
import { z } from 'zod';

// Schema for the finalized app
const AppSchema = z.object({
  name: z.string().describe('Short, descriptive name for the app'),
  description: z.string().describe('Brief description of what the app does'),
  script: z.string().describe('JavaScript code using the CrudApp framework'),
  ui: z.string().describe('HTML template (empty string for CrudApp which renders itself)'),
});

export type GeneratedApp = z.infer<typeof AppSchema>;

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

  const crudPrompt = `You MUST call the finalizeApp tool to create a CRUD app.

User wants: "${userRequest}"

The CrudApp framework provides: sortable tables, forms, IndexedDB storage, and a "Fill from Page" button that uses AI vision to extract data from the current webpage.

Call finalizeApp with these exact parameters:
- name: Short descriptive name (e.g., "Job Application Tracker")
- description: Brief description of what it tracks
- script: CrudApp code (see template below)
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

FIELD TYPES:
- text: Single line input
- textarea: Multi-line input
- number: Numeric input
- date: Date picker (use defaultValue: 'today' for current date)
- select: Dropdown (requires options array)
- checkbox: Boolean toggle
- url: URL with link formatting
- email: Email input

MORE EXAMPLES:

Expense Tracker:
schema: {
  description: { type: 'text', required: true },
  amount: { type: 'number', required: true },
  category: { type: 'select', options: ['Food', 'Transport', 'Entertainment', 'Bills', 'Other'] },
  date: { type: 'date', defaultValue: 'today' },
  notes: { type: 'textarea' }
}

Book Reading List:
schema: {
  title: { type: 'text', required: true },
  author: { type: 'text', required: true },
  status: { type: 'select', options: ['Want to Read', 'Reading', 'Finished'] },
  rating: { type: 'number', placeholder: '1-5' },
  notes: { type: 'textarea' }
}

NOW CALL finalizeApp with appropriate schema for: "${userRequest}"`;

  try {
    console.log('[AppGeneratorAgent] Starting CRUD app generation...');

    const result = await generateText({
      model,
      prompt: crudPrompt,
      tools: {
        finalizeApp: tool({
          description: 'Create the CRUD app. You MUST call this tool.',
          inputSchema: AppSchema,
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
