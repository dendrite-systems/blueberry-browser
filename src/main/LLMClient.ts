import { WebContents } from "electron";
import { streamText, generateObject, tool, type LanguageModel, type CoreMessage } from "ai";
import { z } from "zod";
import { openai } from "@ai-sdk/openai";
import { anthropic } from "@ai-sdk/anthropic";
import * as dotenv from "dotenv";
import { join } from "path";
import type { Window } from "./Window";
import {
  generateApp,
  generateSchemaPreview,
  refineSchema,
  previewToApp,
  type GeneratedApp,
  type ProgressStep,
  type SchemaPreview,
  type CrudAppConfig,
} from "./AppGeneratorAgent";
import {
  generateRecipePreview,
  refineRecipe,
  generateRecipeId,
  type RecipePreview,
  type RecipeConfig,
} from "./RecipeGeneratorAgent";
import { SYSTEM_PROMPTS, TOOL_DESCRIPTIONS, VISION_EXTRACT_PROMPT } from "./prompts";

// Load environment variables from .env file
dotenv.config({ path: join(__dirname, "../../.env") });

interface MentionedAppInfo {
  id: string;
  name: string;
  script: string;
  styles?: string;
}

interface ChatRequest {
  message: string;
  messageId: string;
  mentionedApps?: MentionedAppInfo[];
}

interface StreamChunk {
  content: string;
  isComplete: boolean;
}

type LLMProvider = "openai" | "anthropic";

const DEFAULT_MODELS: Record<LLMProvider, string> = {
  openai: "gpt-4o-mini",
  anthropic: "claude-3-5-sonnet-20241022",
};

const MAX_CONTEXT_LENGTH = 4000;
const DEFAULT_TEMPERATURE = 0.7;

export class LLMClient {
  private readonly webContents: WebContents;
  private window: Window | null = null;
  private readonly provider: LLMProvider;
  private readonly modelName: string;
  private readonly model: LanguageModel | null;
  private messages: CoreMessage[] = [];

  // Pending schema preview for iterative refinement
  private pendingPreview: SchemaPreview | null = null;
  private pendingPreviewMessageIndex: number = -1;

  // Pending recipe preview for iterative refinement
  private pendingRecipePreview: RecipePreview | null = null;
  private pendingRecipePreviewMessageIndex: number = -1;

  constructor(webContents: WebContents) {
    this.webContents = webContents;
    this.provider = this.getProvider();
    this.modelName = this.getModelName();
    this.model = this.initializeModel();

    this.logInitializationStatus();
  }

  // Set the window reference after construction to avoid circular dependencies
  setWindow(window: Window): void {
    this.window = window;
  }

  private getProvider(): LLMProvider {
    const provider = process.env.LLM_PROVIDER?.toLowerCase();
    if (provider === "anthropic") return "anthropic";
    return "openai"; // Default to OpenAI
  }

  private getModelName(): string {
    return process.env.LLM_MODEL || DEFAULT_MODELS[this.provider];
  }

  private initializeModel(): LanguageModel | null {
    const apiKey = this.getApiKey();
    if (!apiKey) return null;

    switch (this.provider) {
      case "anthropic":
        return anthropic(this.modelName);
      case "openai":
        return openai(this.modelName);
      default:
        return null;
    }
  }

  private getApiKey(): string | undefined {
    switch (this.provider) {
      case "anthropic":
        return process.env.ANTHROPIC_API_KEY;
      case "openai":
        return process.env.OPENAI_API_KEY;
      default:
        return undefined;
    }
  }

  private logInitializationStatus(): void {
    if (this.model) {
      console.log(
        `✅ LLM Client initialized with ${this.provider} provider using model: ${this.modelName}`
      );
    } else {
      const keyName =
        this.provider === "anthropic" ? "ANTHROPIC_API_KEY" : "OPENAI_API_KEY";
      console.error(
        `❌ LLM Client initialization failed: ${keyName} not found in environment variables.\n` +
          `Please add your API key to the .env file in the project root.`
      );
    }
  }

  async sendChatMessage(request: ChatRequest): Promise<void> {
    try {
      // Add user message to history
      const userMessage: CoreMessage = {
        role: "user",
        content: request.message,
      };
      this.messages.push(userMessage);
      this.sendMessagesToRenderer();

      if (!this.model) {
        this.sendErrorMessage(
          request.messageId,
          "LLM service is not configured. Please add your API key to the .env file."
        );
        return;
      }

      // Use streaming with tools - LLM decides when to create apps
      console.log('[LLMClient] Processing chat message:', request.message.substring(0, 50));
      console.log('[LLMClient] Mentioned apps:', request.mentionedApps?.map(a => `${a.name}(${a.id})`));
      const messages = await this.prepareMessagesWithContext(request);
      await this.streamResponseWithTools(messages, request);
    } catch (error) {
      console.error("[LLMClient] Error in LLM request:", error);
      this.handleStreamError(error, request.messageId);
    }
  }

  // Streaming context - set before streaming starts
  private streamContext: {
    request: ChatRequest;
    messageIndex: number;
    handled: boolean;
  } | null = null;

  /**
   * Get the tools available for the LLM
   */
  private getTools() {
    return {
      createMiniApp: tool({
        description: TOOL_DESCRIPTIONS.createMiniApp,
        inputSchema: z.object({
          userRequest: z.string().describe('Description of what the user wants the app to do'),
        }),
        execute: async ({ userRequest }) => {
          if (!this.streamContext) return { error: 'No stream context' };

          const { request, messageIndex } = this.streamContext;
          const finalRequest = userRequest || request.message;

          // Clear current message and start app generation
          this.messages.splice(messageIndex, 1);
          this.sendMessagesToRenderer();

          await this.handleAppGeneration({
            message: finalRequest,
            messageId: request.messageId,
          });

          this.streamContext.handled = true;
          return { success: true };
        },
      }),
      navigateTo: tool({
        description: TOOL_DESCRIPTIONS.navigateTo,
        inputSchema: z.object({
          url: z.string().describe('The URL to navigate to (must be a valid URL)'),
        }),
        execute: async ({ url }) => {
          if (!this.window?.activeTab) {
            return { success: false, error: 'No active tab' };
          }
          try {
            const finalUrl = url.startsWith('http') ? url : `https://${url}`;

            // Show navigation glow on webview
            await this.window.activeTab.setActivity('navigating');

            await this.window.activeTab.loadURL(finalUrl);

            // Reset activity after navigation completes
            setTimeout(() => {
              this.window?.activeTab?.setActivity('idle');
            }, 1500);

            return { success: true, url: finalUrl, message: `Navigating to ${finalUrl}` };
          } catch (error) {
            this.window?.activeTab?.setActivity('idle');
            return { success: false, error: error instanceof Error ? error.message : 'Failed to navigate' };
          }
        },
      }),
      modifyApp: tool({
        description: TOOL_DESCRIPTIONS.modifyApp,
        inputSchema: z.object({
          appId: z.string().describe('The ID of the app to modify (from the mentioned apps context)'),
          name: z.string().describe('The app name (can be the same or updated)'),
          description: z.string().describe('Updated description of what the app does'),
          config: z.object({
            name: z.string(),
            description: z.string(),
            schema: z.record(z.string(), z.object({
              type: z.enum(['text', 'textarea', 'number', 'date', 'select', 'checkbox', 'url', 'email']),
              label: z.string().optional(),
              required: z.boolean().optional(),
              options: z.array(z.string()).optional(),
              placeholder: z.string().optional(),
              defaultValue: z.union([z.string(), z.number(), z.boolean()]).optional(),
            })),
            columns: z.array(z.string()).optional(),
            sortable: z.boolean().optional(),
            searchable: z.boolean().optional(),
            defaultSort: z.object({
              field: z.string(),
              direction: z.enum(['asc', 'desc']),
            }).optional(),
          }).describe('The complete updated CrudApp config'),
        }),
        execute: async ({ appId, config }) => {
          if (!this.streamContext) return { error: 'No stream context' };

          // Show designing glow on webview
          await this.window?.activeTab?.setActivity('designing');

          const { request, messageIndex } = this.streamContext;
          const realAppId = this.resolveAppId(appId, request.mentionedApps);
          console.log('[modifyApp] appId:', appId, 'resolved to:', realAppId);

          // Create a schema preview for the modification (user can review before applying)
          const preview: SchemaPreview = {
            config: config as CrudAppConfig,
            refinementCount: 0,
            existingAppId: realAppId, // Track that this is modifying an existing app
          };
          console.log('[modifyApp] Created preview with existingAppId:', preview.existingAppId);

          // Store pending preview
          this.pendingPreview = preview;
          this.pendingPreviewMessageIndex = messageIndex;

          const previewBlock = this.formatSchemaPreviewBlock(preview);
          const responseContent = `Here's the proposed changes to your app. Review and click "Create App" to apply, or provide feedback to refine:\n\n${previewBlock}`;

          this.messages[messageIndex] = { role: "assistant", content: responseContent };
          this.sendMessagesToRenderer();
          this.sendStreamChunk(request.messageId, { content: responseContent, isComplete: true });

          // Reset glow after showing preview
          await this.window?.activeTab?.setActivity('idle');

          this.streamContext.handled = true;
          return { success: true };
        },
      }),
      createPageRecipe: tool({
        description: TOOL_DESCRIPTIONS.createPageRecipe,
        inputSchema: z.object({
          userRequest: z.string().describe('Description of what the recipe should do'),
        }),
        execute: async ({ userRequest }) => {
          if (!this.streamContext) return { error: 'No stream context' };

          const { request, messageIndex } = this.streamContext;
          const finalRequest = userRequest || request.message;

          // Clear current message and start recipe generation
          this.messages.splice(messageIndex, 1);
          this.sendMessagesToRenderer();

          await this.handleRecipeGeneration({
            message: finalRequest,
            messageId: request.messageId,
          });

          this.streamContext.handled = true;
          return { success: true };
        },
      }),
    };
  }

  /**
   * Resolve app ID from mentioned apps (LLM might use name instead of ID)
   */
  private resolveAppId(appIdOrName: string, mentionedApps?: MentionedAppInfo[]): string {
    if (!mentionedApps?.length) return appIdOrName;

    const matchedApp = mentionedApps.find(
      app => app.id === appIdOrName || app.name === appIdOrName
    );

    if (matchedApp) {
      console.log('[LLMClient] Resolved app ID:', appIdOrName, '->', matchedApp.id);
      return matchedApp.id;
    }

    return appIdOrName;
  }

  /**
   * Stream response with tool calling capability
   */
  private async streamResponseWithTools(
    messages: CoreMessage[],
    request: ChatRequest
  ): Promise<void> {
    if (!this.model) {
      throw new Error("Model not initialized");
    }

    const messageIndex = this.messages.length;
    this.messages.push({ role: "assistant", content: "" });

    // Set context for tool execute functions
    this.streamContext = { request, messageIndex, handled: false };

    try {
      const result = await streamText({
        model: this.model,
        messages,
        temperature: DEFAULT_TEMPERATURE,
        maxRetries: 3,
        maxSteps: 3,
        tools: this.getTools(),
      });

      let accumulatedText = "";

      for await (const part of result.fullStream) {
        // Check if a tool already handled the response
        if (this.streamContext.handled) {
          return;
        }

        // Log tool calls and results
        if (part.type === 'tool-call') {
          console.log('[LLMClient] Tool call:', (part as any).toolName, (part as any).args);
        }
        if (part.type === 'tool-result') {
          console.log('[LLMClient] Tool result:', (part as any).toolName, (part as any).result);
        }

        if (part.type === 'text-delta') {
          const delta = (part as any).text ?? '';
          if (delta) {
            accumulatedText += delta;
            this.messages[messageIndex] = { role: "assistant", content: accumulatedText };
            this.sendMessagesToRenderer();
            this.sendStreamChunk(request.messageId, { content: delta, isComplete: false });
          }
        }
      }

      // Stream completed - finalize if not handled by tool
      if (!this.streamContext.handled) {
        this.messages[messageIndex] = { role: "assistant", content: accumulatedText };
        this.sendMessagesToRenderer();
        this.sendStreamChunk(request.messageId, { content: accumulatedText, isComplete: true });
      }
    } finally {
      this.streamContext = null;
    }
  }

  /**
   * Handle app generation - now generates a preview for user review
   */
  private async handleAppGeneration(request: ChatRequest): Promise<void> {
    if (!this.model) {
      this.sendErrorMessage(request.messageId, "Cannot generate app: model not available");
      return;
    }

    // Track progress steps for display
    const progressSteps: ProgressStep[] = [];

    // Send initial progress block
    const thinkingIndex = this.messages.length;
    const formatProgress = () => `\`\`\`progress\n${JSON.stringify(progressSteps)}\n\`\`\``;

    this.messages.push({
      role: "assistant",
      content: formatProgress(),
    });
    this.sendMessagesToRenderer();
    this.sendStreamChunk(request.messageId, { content: formatProgress(), isComplete: false });

    try {
      // Show designing glow on webview
      await this.window?.activeTab?.setActivity('designing');

      progressSteps.push({ type: 'analyzing', message: 'Designing data structure...' });
      this.messages[thinkingIndex] = { role: "assistant", content: formatProgress() };
      this.sendMessagesToRenderer();

      // Generate schema preview instead of full app
      const result = await generateSchemaPreview({
        userRequest: request.message,
        model: this.model,
      });

      // Reset glow when done
      await this.window?.activeTab?.setActivity('idle');

      if (result.success && result.preview) {
        progressSteps.push({ type: 'done', message: 'Schema ready for review!' });

        // Store the pending preview for later approval/refinement
        this.pendingPreview = result.preview;
        this.pendingPreviewMessageIndex = thinkingIndex;

        // Format message with progress + schema-preview block
        const previewBlock = this.formatSchemaPreviewBlock(result.preview);
        const finalContent = `${formatProgress()}\n\n${previewBlock}`;

        this.messages[thinkingIndex] = {
          role: "assistant",
          content: finalContent,
        };
        this.sendMessagesToRenderer();
        this.sendStreamChunk(request.messageId, { content: finalContent, isComplete: true });
      } else {
        progressSteps.push({ type: 'error', message: result.error || 'Unknown error' });

        const errorMsg = `${formatProgress()}\n\nI couldn't create the schema: ${result.error || 'Unknown error'}`;
        this.messages[thinkingIndex] = {
          role: "assistant",
          content: errorMsg,
        };
        this.sendMessagesToRenderer();
        this.sendStreamChunk(request.messageId, { content: errorMsg, isComplete: true });
      }
    } catch (error) {
      // Reset glow on error
      await this.window?.activeTab?.setActivity('idle');

      const errorMsg = error instanceof Error ? error.message : 'Unknown error';
      progressSteps.push({ type: 'error', message: errorMsg });

      this.messages[thinkingIndex] = {
        role: "assistant",
        content: `${formatProgress()}\n\nError generating schema: ${errorMsg}`,
      };
      this.sendMessagesToRenderer();
      this.sendStreamChunk(request.messageId, { content: `Error: ${errorMsg}`, isComplete: true });
    }
  }

  /**
   * Format schema preview as a markdown block
   */
  private formatSchemaPreviewBlock(preview: SchemaPreview): string {
    return `\`\`\`schema-preview
${JSON.stringify(preview, null, 2)}
\`\`\``;
  }

  /**
   * Approve the pending schema preview and create the app
   */
  async approveSchemaPreview(): Promise<GeneratedApp | null> {
    if (!this.pendingPreview) {
      console.error('[LLMClient] No pending preview to approve');
      return null;
    }

    console.log('[LLMClient] Approving preview, existingAppId:', this.pendingPreview.existingAppId);
    const app = previewToApp(this.pendingPreview);
    console.log('[LLMClient] Created app with id:', app.id);

    // Update the message to show the final app instead of preview
    if (this.pendingPreviewMessageIndex >= 0 && this.pendingPreviewMessageIndex < this.messages.length) {
      const currentContent = this.messages[this.pendingPreviewMessageIndex].content as string;
      // Replace schema-preview block with app block
      const updatedContent = currentContent.replace(
        /```schema-preview[\s\S]*?```/,
        this.formatAppBlock(app)
      );
      this.messages[this.pendingPreviewMessageIndex] = {
        role: "assistant",
        content: updatedContent,
      };
      this.sendMessagesToRenderer();
    }

    // Clear pending state
    this.pendingPreview = null;
    this.pendingPreviewMessageIndex = -1;

    return app;
  }

  /**
   * Refine the pending schema preview with user feedback
   */
  async refineSchemaPreview(feedback: string): Promise<SchemaPreview | null> {
    if (!this.pendingPreview || !this.model) {
      console.error('[LLMClient] No pending preview or model not available');
      return null;
    }

    try {
      // Show designing glow during refinement
      await this.window?.activeTab?.setActivity('designing');

      const result = await refineSchema({
        currentConfig: this.pendingPreview.config,
        feedback,
        model: this.model,
      });

      // Reset glow when done
      await this.window?.activeTab?.setActivity('idle');

      if (result.success && result.preview) {
        // Preserve the existingAppId if we're modifying an app
        if (this.pendingPreview?.existingAppId) {
          result.preview.existingAppId = this.pendingPreview.existingAppId;
        }
        this.pendingPreview = result.preview;

        // Update the message with new preview
        if (this.pendingPreviewMessageIndex >= 0) {
          const currentContent = this.messages[this.pendingPreviewMessageIndex].content as string;
          const updatedContent = currentContent.replace(
            /```schema-preview[\s\S]*?```/,
            this.formatSchemaPreviewBlock(result.preview)
          );
          this.messages[this.pendingPreviewMessageIndex] = {
            role: "assistant",
            content: updatedContent,
          };
          this.sendMessagesToRenderer();
        }

        return result.preview;
      }
    } catch (error) {
      // Reset glow on error
      await this.window?.activeTab?.setActivity('idle');
      console.error('[LLMClient] Error refining schema:', error);
    }

    return null;
  }

  /**
   * Get the current pending preview (if any)
   */
  getPendingPreview(): SchemaPreview | null {
    return this.pendingPreview;
  }

  // ==========================================================================
  // Recipe Preview Methods
  // ==========================================================================

  /**
   * Handle recipe generation - generates a preview for user review
   */
  private async handleRecipeGeneration(request: ChatRequest): Promise<void> {
    if (!this.model) {
      this.sendErrorMessage(request.messageId, "Cannot generate recipe: model not available");
      return;
    }

    const progressSteps: ProgressStep[] = [];
    const thinkingIndex = this.messages.length;
    const formatProgress = () => `\`\`\`progress\n${JSON.stringify(progressSteps)}\n\`\`\``;

    this.messages.push({
      role: "assistant",
      content: formatProgress(),
    });
    this.sendMessagesToRenderer();
    this.sendStreamChunk(request.messageId, { content: formatProgress(), isComplete: false });

    try {
      await this.window?.activeTab?.setActivity('designing');

      progressSteps.push({ type: 'analyzing', message: 'Designing page recipe...' });
      this.messages[thinkingIndex] = { role: "assistant", content: formatProgress() };
      this.sendMessagesToRenderer();

      // Get current URL for context
      const currentUrl = this.window?.activeTab?.url;

      const result = await generateRecipePreview({
        userRequest: request.message,
        currentUrl,
        model: this.model,
      });

      await this.window?.activeTab?.setActivity('idle');

      if (result.success && result.preview) {
        progressSteps.push({ type: 'done', message: 'Recipe ready for review!' });

        this.pendingRecipePreview = result.preview;
        this.pendingRecipePreviewMessageIndex = thinkingIndex;

        const previewBlock = this.formatRecipePreviewBlock(result.preview);
        const finalContent = `${formatProgress()}\n\n${previewBlock}`;

        this.messages[thinkingIndex] = {
          role: "assistant",
          content: finalContent,
        };
        this.sendMessagesToRenderer();
        this.sendStreamChunk(request.messageId, { content: finalContent, isComplete: true });
      } else {
        progressSteps.push({ type: 'error', message: result.error || 'Unknown error' });

        const errorMsg = `${formatProgress()}\n\nI couldn't create the recipe: ${result.error || 'Unknown error'}`;
        this.messages[thinkingIndex] = {
          role: "assistant",
          content: errorMsg,
        };
        this.sendMessagesToRenderer();
        this.sendStreamChunk(request.messageId, { content: errorMsg, isComplete: true });
      }
    } catch (error) {
      await this.window?.activeTab?.setActivity('idle');

      const errorMsg = error instanceof Error ? error.message : 'Unknown error';
      progressSteps.push({ type: 'error', message: errorMsg });

      this.messages[thinkingIndex] = {
        role: "assistant",
        content: `${formatProgress()}\n\nError generating recipe: ${errorMsg}`,
      };
      this.sendMessagesToRenderer();
      this.sendStreamChunk(request.messageId, { content: `Error: ${errorMsg}`, isComplete: true });
    }
  }

  /**
   * Format recipe preview as a markdown block
   */
  private formatRecipePreviewBlock(preview: RecipePreview): string {
    return `\`\`\`recipe-preview
${JSON.stringify(preview, null, 2)}
\`\`\``;
  }

  /**
   * Approve the pending recipe preview and return the recipe config
   */
  async approveRecipePreview(): Promise<{ id: string; config: RecipeConfig } | null> {
    if (!this.pendingRecipePreview) {
      console.error('[LLMClient] No pending recipe preview to approve');
      return null;
    }

    const id = this.pendingRecipePreview.existingRecipeId || generateRecipeId();
    const config = this.pendingRecipePreview.config;

    console.log('[LLMClient] Approving recipe preview, id:', id);

    // Update the message to show success
    if (this.pendingRecipePreviewMessageIndex >= 0 && this.pendingRecipePreviewMessageIndex < this.messages.length) {
      const currentContent = this.messages[this.pendingRecipePreviewMessageIndex].content as string;
      const updatedContent = currentContent.replace(
        /```recipe-preview[\s\S]*?```/,
        `\`\`\`recipe-created\n${JSON.stringify({ id, name: config.name }, null, 2)}\n\`\`\``
      );
      this.messages[this.pendingRecipePreviewMessageIndex] = {
        role: "assistant",
        content: updatedContent,
      };
      this.sendMessagesToRenderer();
    }

    // Clear pending state
    this.pendingRecipePreview = null;
    this.pendingRecipePreviewMessageIndex = -1;

    return { id, config };
  }

  /**
   * Refine the pending recipe preview with user feedback
   */
  async refineRecipePreview(feedback: string): Promise<RecipePreview | null> {
    if (!this.pendingRecipePreview || !this.model) {
      console.error('[LLMClient] No pending recipe preview or model not available');
      return null;
    }

    try {
      await this.window?.activeTab?.setActivity('designing');

      const result = await refineRecipe({
        currentConfig: this.pendingRecipePreview.config,
        feedback,
        model: this.model,
      });

      await this.window?.activeTab?.setActivity('idle');

      if (result.success && result.preview) {
        // Preserve the existingRecipeId if we're modifying a recipe
        if (this.pendingRecipePreview?.existingRecipeId) {
          result.preview.existingRecipeId = this.pendingRecipePreview.existingRecipeId;
        }
        this.pendingRecipePreview = result.preview;

        // Update the message with new preview
        if (this.pendingRecipePreviewMessageIndex >= 0) {
          const currentContent = this.messages[this.pendingRecipePreviewMessageIndex].content as string;
          const updatedContent = currentContent.replace(
            /```recipe-preview[\s\S]*?```/,
            this.formatRecipePreviewBlock(result.preview)
          );
          this.messages[this.pendingRecipePreviewMessageIndex] = {
            role: "assistant",
            content: updatedContent,
          };
          this.sendMessagesToRenderer();
        }

        return result.preview;
      }
    } catch (error) {
      await this.window?.activeTab?.setActivity('idle');
      console.error('[LLMClient] Error refining recipe:', error);
    }

    return null;
  }

  /**
   * Get the current pending recipe preview (if any)
   */
  getPendingRecipePreview(): RecipePreview | null {
    return this.pendingRecipePreview;
  }

  /**
   * Format a generated app as a markdown code block
   */
  private formatAppBlock(app: GeneratedApp): string {
    return `\`\`\`app
${JSON.stringify(app, null, 2)}
\`\`\``;
  }

  clearMessages(): void {
    this.messages = [];
    this.sendMessagesToRenderer();
  }

  getMessages(): CoreMessage[] {
    return this.messages;
  }

  /**
   * Get the underlying model for direct use (e.g., by AppGeneratorAgent)
   */
  getModel(): LanguageModel | null {
    return this.model;
  }

  /**
   * Extract structured data from an image using vision
   */
  async visionExtract(
    imageDataUrl: string,
    pageUrl: string,
    schema: Record<string, { type: string; description?: string }>,
    maxRetries = 3
  ): Promise<{ success?: boolean; data?: Record<string, unknown>; error?: string }> {
    if (!this.model) {
      return { error: "LLM service not configured" };
    }

    const zodSchema = this.buildZodSchema(schema);
    const schemaDescription = Object.entries(schema)
      .map(([key, val]) => `- ${key}: ${val.description || val.type}`)
      .join("\n");

    const messages: CoreMessage[] = [
      {
        role: "user",
        content: [
          { type: "image", image: imageDataUrl },
          { type: "text", text: VISION_EXTRACT_PROMPT(pageUrl, schemaDescription) },
        ],
      },
    ];

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const result = await generateObject({
          model: this.model,
          schema: zodSchema,
          messages,
        });
        return { success: true, data: result.object as Record<string, unknown> };
      } catch (error) {
        if (error instanceof z.ZodError && attempt < maxRetries) {
          console.error("[visionExtract] Zod validation error, retrying:", error.errors);
          messages.push({
            role: "user",
            content: `The extracted data did not match the expected format. Errors: ${error.errors.map(e => e.message).join("; ")}. Please ensure the response adheres to the schema.`,
          });
          continue;
        }

        console.error("[visionExtract] Error:", error);
        if (error instanceof z.ZodError) {
          return { error: "Validation error: " + error.errors.map(e => e.message).join("; ") };
        }
        return { error: error instanceof Error ? error.message : "Unknown error" };
      }
    }

    return { error: "Max retries exceeded" };
  }

  /**
   * Build a Zod schema from a simple schema definition.
   * Uses preprocessing to coerce LLM responses (e.g., arrays to comma-separated strings).
   */
  private buildZodSchema(schema: Record<string, { type: string; description?: string }>): z.ZodObject<Record<string, z.ZodTypeAny>> {
    const shape: Record<string, z.ZodTypeAny> = {};

    for (const [key, { type, description }] of Object.entries(schema)) {
      let field: z.ZodTypeAny;

      switch (type) {
        case "number":
          field = z.number().nullable();
          break;
        case "boolean":
          field = z.boolean().nullable();
          break;
        case "array":
          field = z.array(z.string()).nullable();
          break;
        default:
          // For string types, preprocess to handle LLM returning arrays
          // (e.g., tags: ["a", "b"] → "a, b")
          field = z.preprocess(
            (val) => {
              if (Array.isArray(val)) {
                return val.join(", ");
              }
              return val;
            },
            z.string().nullable()
          );
      }

      if (description) {
        field = field.describe(description);
      }

      shape[key] = field;
    }

    return z.object(shape);
  }

  private sendMessagesToRenderer(): void {
    this.webContents.send("chat-messages-updated", this.messages);
  }

  private async prepareMessagesWithContext(request: ChatRequest): Promise<CoreMessage[]> {
    // Get page context from active tab
    let pageUrl: string | null = null;
    let pageText: string | null = null;
    let pageHtml: string | null = null;

    if (this.window) {
      const activeTab = this.window.activeTab;
      if (activeTab) {
        pageUrl = activeTab.url;
        try {
          pageText = await activeTab.getTabText();
        } catch (error) {
          console.error("Failed to get page text:", error);
        }
        try {
          pageHtml = await activeTab.getTabHtml();
        } catch (error) {
          console.error("Failed to get page HTML:", error);
        }
      }
    }

    // Build system message with mentioned apps context
    const systemMessage: CoreMessage = {
      role: "system",
      content: this.buildSystemPrompt(pageUrl, pageText, pageHtml, request.mentionedApps),
    };

    // Include all messages in history (system + conversation)
    return [systemMessage, ...this.messages];
  }

  private buildSystemPrompt(
    url: string | null,
    pageText: string | null,
    pageHtml: string | null,
    mentionedApps?: MentionedAppInfo[]
  ): string {
    const parts: string[] = [SYSTEM_PROMPTS.BASE];

    if (url) {
      parts.push(`\nCurrent page URL: ${url}`);
    }

    if (pageText) {
      const truncatedText = this.truncateText(pageText, MAX_CONTEXT_LENGTH);
      parts.push(`\nPage content (text):\n${truncatedText}`);
    }

    if (pageHtml) {
      const truncatedHtml = this.truncateText(pageHtml, MAX_CONTEXT_LENGTH);
      parts.push(`\nPage HTML structure (use this to write accurate CSS selectors):\n${truncatedHtml}`);
    }

    if (mentionedApps && mentionedApps.length > 0) {
      parts.push("\n## Mentioned Apps (user is asking about these)");
      for (const app of mentionedApps) {
        parts.push(`\n### @${app.name} (id: ${app.id})`);
        parts.push(`Config:\n\`\`\`json\n${JSON.stringify(app.config, null, 2)}\n\`\`\``);
      }
      parts.push("\nThe user has mentioned these apps with @. They may want to modify, improve, or ask questions about them.");
      parts.push("If the user wants to modify an app, use the modifyApp tool with the app's id and the updated config.");
    }

    parts.push(SYSTEM_PROMPTS.TOOL_INSTRUCTIONS);

    return parts.join("\n");
  }

  private truncateText(text: string, maxLength: number): string {
    if (text.length <= maxLength) return text;
    return text.substring(0, maxLength) + "...";
  }

  private handleStreamError(error: unknown, messageId: string): void {
    console.error("Error streaming from LLM:", error);

    const errorMessage = this.getErrorMessage(error);
    this.sendErrorMessage(messageId, errorMessage);
  }

  private getErrorMessage(error: unknown): string {
    if (!(error instanceof Error)) {
      return "An unexpected error occurred. Please try again.";
    }

    const message = error.message.toLowerCase();

    if (message.includes("401") || message.includes("unauthorized")) {
      return "Authentication error: Please check your API key in the .env file.";
    }

    if (message.includes("429") || message.includes("rate limit")) {
      return "Rate limit exceeded. Please try again in a few moments.";
    }

    if (
      message.includes("network") ||
      message.includes("fetch") ||
      message.includes("econnrefused")
    ) {
      return "Network error: Please check your internet connection.";
    }

    if (message.includes("timeout")) {
      return "Request timeout: The service took too long to respond. Please try again.";
    }

    return "Sorry, I encountered an error while processing your request. Please try again.";
  }

  private sendErrorMessage(messageId: string, errorMessage: string): void {
    this.sendStreamChunk(messageId, {
      content: errorMessage,
      isComplete: true,
    });
  }

  private sendStreamChunk(messageId: string, chunk: StreamChunk): void {
    this.webContents.send("chat-response", {
      messageId,
      content: chunk.content,
      isComplete: chunk.isComplete,
    });
  }
}
