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

interface ChatRequest {
  message: string;
  messageId: string;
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
        tools: {
          createMiniApp: tool({
            description: `Create a mini-app to extract data or interact with the current web page.
Use this tool when the user wants to:
- Extract specific data from the page (titles, links, prices, etc.)
- Create a reusable tool for the current site
- Scrape or collect information from the page
- Build any interactive feature that works with page content`,
            inputSchema: z.object({
              userRequest: z.string().describe('Description of what the user wants the app to do'),
            }),
            execute: async ({ userRequest }) => {
              // Return the user request - actual handling happens in stream processing
              return { userRequest, triggered: true };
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
          const toolInput = part.input as { userRequest: string };

          // Clear current message and start app generation
          this.messages.splice(messageIndex, 1);
          this.sendMessagesToRenderer();

          // Run app generation with the user's request
          await this.handleAppGeneration({
            message: toolInput.userRequest,
            messageId: request.messageId,
          });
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

  private async prepareMessagesWithContext(_request: ChatRequest): Promise<CoreMessage[]> {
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

    // Build system message
    const systemMessage: CoreMessage = {
      role: "system",
      content: this.buildSystemPrompt(pageUrl, pageText, pageHtml),
    };

    // Include all messages in history (system + conversation)
    return [systemMessage, ...this.messages];
  }

  private buildSystemPrompt(url: string | null, pageText: string | null, pageHtml: string | null): string {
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

You have access to a \`createMiniApp\` tool that creates interactive mini-apps to extract data or interact with the current web page.

Use this tool when the user asks to:
- Extract specific data (titles, links, prices, products, etc.)
- Collect or scrape information from the page
- Create a reusable tool for the site
- Build any feature that needs to read or interact with page content

For normal questions and conversations, respond directly without using the tool.`;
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
