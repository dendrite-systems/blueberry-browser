import { WebContents } from "electron";
import { streamText, tool, type LanguageModel, type CoreMessage } from "ai";
import { z } from "zod";
import { openai } from "@ai-sdk/openai";
import { anthropic } from "@ai-sdk/anthropic";
import * as dotenv from "dotenv";
import { join } from "path";
import type { Window } from "./Window";
import { generateApp, type GeneratedApp, type ProgressStep } from "./AppGeneratorAgent";

// Load environment variables from .env file
dotenv.config({ path: join(__dirname, "../../.env") });

interface MentionedAppInfo {
  id: string;
  name: string;
  script: string;
  ui: string;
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
      const messages = await this.prepareMessagesWithContext(request);
      await this.streamResponseWithTools(messages, request);
    } catch (error) {
      console.error("Error in LLM request:", error);
      this.handleStreamError(error, request.messageId);
    }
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

    try {
      const result = await streamText({
        model: this.model,
        messages,
        temperature: DEFAULT_TEMPERATURE,
        maxRetries: 3,
        maxSteps: 3, // Allow model to respond after tool use
        tools: {
          createMiniApp: tool({
            description: `Create a mini-app for one of two purposes:

1. EXTRACTION: Extract data from the current web page
   - Get titles, links, prices, or other data from the page
   - Scrape or collect information

2. CRUD/TRACKING: Manage user data with the CrudApp framework
   - Track lists of things (jobs, expenses, tasks, contacts)
   - Create data management apps with sortable tables and forms
   - Build persistent apps that store data locally

Use CRUD when user says: "track", "manage", "log", "list of", "tracker"
Use EXTRACTION when user says: "from this page", "extract", "scrape", "get from"`,
            inputSchema: z.object({
              userRequest: z.string().describe('Description of what the user wants the app to do'),
            }),
            execute: async ({ userRequest }) => {
              // Return the user request - actual handling happens in stream processing
              return { userRequest, triggered: true };
            },
          }),
          navigateTo: tool({
            description: `Navigate the browser to a specific URL.
Use this tool when the user asks to:
- Go to a specific website or URL
- Open a webpage
- Visit a site`,
            inputSchema: z.object({
              url: z.string().describe('The URL to navigate to (must be a valid URL)'),
            }),
            execute: async ({ url }) => {
              if (!this.window?.activeTab) {
                return { success: false, error: 'No active tab' };
              }
              try {
                // Ensure URL has protocol
                const finalUrl = url.startsWith('http') ? url : `https://${url}`;
                await this.window.activeTab.loadURL(finalUrl);
                return { success: true, url: finalUrl };
              } catch (error) {
                return { success: false, error: error instanceof Error ? error.message : 'Failed to navigate' };
              }
            },
          }),
          searchWeb: tool({
            description: `Search the web using Google.
Use this tool when the user asks to:
- Search for something
- Look up information
- Find something on the web`,
            inputSchema: z.object({
              query: z.string().describe('The search query'),
            }),
            execute: async ({ query }) => {
              if (!this.window?.activeTab) {
                return { success: false, error: 'No active tab' };
              }
              try {
                const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
                await this.window.activeTab.loadURL(searchUrl);
                return { success: true, query, url: searchUrl };
              } catch (error) {
                return { success: false, error: error instanceof Error ? error.message : 'Failed to search' };
              }
            },
          }),
          modifyApp: tool({
            description: `Modify an existing mini-app that the user mentioned with @.
Use this tool when the user wants to:
- Update or fix an app they mentioned
- Add new features to an existing app
- Change how an app works
The app's current code is provided in the system context.

IMPORTANT for scripts:
- domBridge.query/queryAll return DATA OBJECTS (not live DOM elements)
- To MODIFY the page, use: await domBridge.execute(\`...JS code...\`)
- Example: await domBridge.execute(\`document.querySelector('#el').style.color = 'red';\`)`,
            inputSchema: z.object({
              appId: z.string().describe('The ID of the app to modify (from the mentioned apps context)'),
              name: z.string().describe('The app name (can be the same or updated)'),
              description: z.string().describe('Updated description of what the app does'),
              script: z.string().describe('The complete updated JavaScript code for the app'),
              ui: z.string().describe('The complete updated HTML template for the app UI'),
              styles: z.string().optional().describe('Optional updated CSS styles for the app'),
            }),
            execute: async ({ appId, name, description, script, ui, styles }) => {
              // Return the modified app - it will be output as an app block
              return { appId, name, description, script, ui, styles, isModification: true };
            },
          }),
        },
      });

      // Process the stream
      let accumulatedText = "";
      const messageIndex = this.messages.length;
      this.messages.push({ role: "assistant", content: "" });

      for await (const part of result.fullStream) {
        if (part.type === 'text-delta') {
          // AI SDK v5 uses 'text' property, not 'textDelta'
          const delta = (part as any).text ?? '';
          if (delta) {
            accumulatedText += delta;
            this.messages[messageIndex] = { role: "assistant", content: accumulatedText };
            this.sendMessagesToRenderer();
            this.sendStreamChunk(request.messageId, { content: delta, isComplete: false });
          }
        } else if (part.type === 'tool-call' && part.toolName === 'createMiniApp') {
          // Tool was called - trigger app generation
          console.log('[LLMClient] createMiniApp tool called, part:', JSON.stringify(part, null, 2));
          const toolInput = (part as any).args as { userRequest: string } | undefined;

          // Get the user request - use tool args or fallback to original message
          const userRequest = toolInput?.userRequest || request.message;
          console.log('[LLMClient] Using request:', userRequest);

          // Clear current message and start app generation
          this.messages.splice(messageIndex, 1);
          this.sendMessagesToRenderer();

          // Run app generation with the user's request
          await this.handleAppGeneration({
            message: userRequest,
            messageId: request.messageId,
          });
          return;
        } else if (part.type === 'tool-call' && part.toolName === 'modifyApp') {
          // modifyApp tool was called - output the modified app as an app block
          console.log('[LLMClient] modifyApp tool called, part:', JSON.stringify(part, null, 2));

          // Try to get args from different possible locations (AI SDK version differences)
          const partAny = part as any;
          const toolInput = (partAny.args || partAny.toolCall?.args || partAny.input) as {
            appId: string;
            name: string;
            description: string;
            script: string;
            ui: string;
            styles?: string;
          } | undefined;

          // Validate tool input (ui can be empty for CrudApp-style apps)
          if (!toolInput?.appId || !toolInput?.name || !toolInput?.script) {
            console.error('[LLMClient] modifyApp called with invalid args:', toolInput);
            console.error('[LLMClient] Available properties on part:', Object.keys(partAny));
            continue;
          }

          // LLM might use app name instead of ID - look up the real ID from mentioned apps
          let realAppId = toolInput.appId;
          console.log('[LLMClient] Looking up app ID. mentionedApps:',
            request.mentionedApps?.map(a => ({ id: a.id, name: a.name })));

          if (request.mentionedApps && request.mentionedApps.length > 0) {
            // Try to find the app by ID first, then by name
            const matchedApp = request.mentionedApps.find(
              app => app.id === toolInput.appId || app.name === toolInput.appId
            );
            if (matchedApp) {
              realAppId = matchedApp.id;
              console.log('[LLMClient] Resolved app ID:', toolInput.appId, '->', realAppId);
            } else {
              console.log('[LLMClient] No matching app found for:', toolInput.appId);
            }
          } else {
            console.log('[LLMClient] No mentionedApps in request');
          }

          // Create the modified app object (preserving the original ID)
          const modifiedApp: GeneratedApp = {
            id: realAppId, // Keep the same ID so it updates the existing app
            name: toolInput.name,
            description: toolInput.description || '',
            script: toolInput.script,
            ui: toolInput.ui || '', // CrudApp-style apps may have empty UI
            styles: toolInput.styles,
            permissions: {
              domRead: true,
              domWrite: true,
              storage: true,
            },
          };

          // Format as app block and send
          const appBlock = this.formatAppBlock(modifiedApp);
          const responseContent = `I've updated the app. Here's the modified version:\n\n${appBlock}`;

          this.messages[messageIndex] = { role: "assistant", content: responseContent };
          this.sendMessagesToRenderer();
          this.sendStreamChunk(request.messageId, { content: responseContent, isComplete: true });
          return;
        }
      }

      // Stream completed without tool call
      this.messages[messageIndex] = { role: "assistant", content: accumulatedText };
      this.sendMessagesToRenderer();
      this.sendStreamChunk(request.messageId, { content: accumulatedText, isComplete: true });

    } catch (error) {
      throw error;
    }
  }

  /**
   * Handle app generation using the agent with tool calling
   */
  private async handleAppGeneration(request: ChatRequest): Promise<void> {
    if (!this.model || !this.window) {
      this.sendErrorMessage(request.messageId, "Cannot generate app: window not available");
      return;
    }

    const activeTab = this.window.activeTab;
    if (!activeTab) {
      this.sendErrorMessage(request.messageId, "Cannot generate app: no active tab");
      return;
    }

    // Get page context
    let pageUrl: string | null = activeTab.url;
    let pageHtml: string | null = null;
    try {
      pageHtml = await activeTab.getTabHtml();
    } catch (error) {
      console.error("Failed to get page HTML:", error);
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
      // Use the agent to generate the app
      const result = await generateApp({
        userRequest: request.message,
        pageUrl,
        pageHtml,
        tab: activeTab,
        model: this.model,
        maxSteps: 10,
        onProgress: (step) => {
          progressSteps.push(step);
          // Update the message with progress steps
          this.messages[thinkingIndex] = {
            role: "assistant",
            content: formatProgress(),
          };
          this.sendMessagesToRenderer();
          this.sendStreamChunk(request.messageId, { content: formatProgress(), isComplete: false });
        },
      });

      if (result.success && result.app) {
        // Add done step
        progressSteps.push({ type: 'done', message: 'App created successfully!' });

        // Format final message with progress + app block
        const appBlock = this.formatAppBlock(result.app);
        const finalContent = `${formatProgress()}\n\n${appBlock}`;

        this.messages[thinkingIndex] = {
          role: "assistant",
          content: finalContent,
        };
        this.sendMessagesToRenderer();
        this.sendStreamChunk(request.messageId, { content: finalContent, isComplete: true });
      } else {
        // Agent failed - show error
        progressSteps.push({ type: 'error', message: result.error || 'Unknown error' });

        const errorMsg = `${formatProgress()}\n\nI couldn't create the app: ${result.error || 'Unknown error'}`;
        this.messages[thinkingIndex] = {
          role: "assistant",
          content: errorMsg,
        };
        this.sendMessagesToRenderer();
        this.sendStreamChunk(request.messageId, { content: errorMsg, isComplete: true });
      }
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : 'Unknown error';
      progressSteps.push({ type: 'error', message: errorMsg });

      this.messages[thinkingIndex] = {
        role: "assistant",
        content: `${formatProgress()}\n\nError generating app: ${errorMsg}`,
      };
      this.sendMessagesToRenderer();
      this.sendStreamChunk(request.messageId, { content: `Error: ${errorMsg}`, isComplete: true });
    }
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
    const parts: string[] = [
      "You are a helpful AI assistant integrated into a web browser.",
      "You can analyze and discuss web pages with the user.",
      "The user's messages may include screenshots of the current page as the first image.",
    ];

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

    // Include mentioned apps context
    if (mentionedApps && mentionedApps.length > 0) {
      parts.push("\n## Mentioned Apps (user is asking about these)");
      for (const app of mentionedApps) {
        parts.push(`\n### @${app.name} (id: ${app.id})`);
        parts.push(`Script:\n\`\`\`javascript\n${app.script}\n\`\`\``);
        parts.push(`UI:\n\`\`\`html\n${app.ui}\n\`\`\``);
        if (app.styles) {
          parts.push(`Styles:\n\`\`\`css\n${app.styles}\n\`\`\``);
        }
      }
      parts.push("\nThe user has mentioned these apps with @. They may want to modify, improve, or ask questions about them.");
      parts.push("If the user wants to modify an app, use the modifyApp tool with the app's id and the updated code.");
    }

    parts.push(
      "\nPlease provide helpful, accurate, and contextual responses about the current webpage.",
      "If the user asks about specific content, refer to the page content and/or screenshot provided."
    );

    parts.push(this.getToolInstructions());

    return parts.join("\n");
  }

  private getToolInstructions(): string {
    return `
## Available Tools

You have access to the following tools:

### createMiniApp
Creates interactive mini-apps to extract data or interact with the current web page.
Use when the user asks to:
- Extract specific data (titles, links, prices, products, etc.)
- Collect or scrape information from the page
- Create a reusable tool for the site
- Build any feature that needs to read or interact with page content

### modifyApp
Modifies an existing mini-app that the user mentioned with @.
Use when the user:
- Mentions an app with @ and asks to change it
- Wants to fix a bug in an existing app
- Requests new features for an existing app
The app's current code will be provided in the context when mentioned.

### navigateTo
Navigates the browser to a specific URL.
Use when the user asks to:
- Go to a website (e.g., "take me to github.com")
- Open a specific page

### searchWeb
Searches the web using Google.
Use when the user asks to:
- Search for something (e.g., "search for React tutorials")
- Look up information on the web

For normal questions and conversations, respond directly without using tools.`;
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
