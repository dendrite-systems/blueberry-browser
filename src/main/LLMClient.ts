import { WebContents } from "electron";
import { streamText, type LanguageModel, type CoreMessage } from "ai";
import { openai } from "@ai-sdk/openai";
import { anthropic } from "@ai-sdk/anthropic";
import * as dotenv from "dotenv";
import { join } from "path";
import type { Window } from "./Window";
import { generateApp, type GeneratedApp } from "./AppGeneratorAgent";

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

      // Check if this is an app generation request
      if (this.isAppRequest(request.message)) {
        await this.handleAppGeneration(request);
      } else {
        // Regular chat - use streaming
        const messages = await this.prepareMessagesWithContext(request);
        await this.streamResponse(messages, request.messageId);
      }
    } catch (error) {
      console.error("Error in LLM request:", error);
      this.handleStreamError(error, request.messageId);
    }
  }

  /**
   * Detect if user is asking to create an app/extractor
   */
  private isAppRequest(message: string): boolean {
    const lowerMessage = message.toLowerCase();
    const appKeywords = [
      'create an app',
      'make an app',
      'build an app',
      'write an app',
      'create app',
      'make app',
      'extract',
      'scrape',
      'get all the',
      'get the list',
      'list all',
      'find all',
      'collect all',
    ];
    return appKeywords.some(keyword => lowerMessage.includes(keyword));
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

    // Send initial "thinking" message
    const thinkingIndex = this.messages.length;
    this.messages.push({
      role: "assistant",
      content: "Creating app...",
    });
    this.sendMessagesToRenderer();
    this.sendStreamChunk(request.messageId, { content: "Creating app...", isComplete: false });

    try {
      // Use the agent to generate the app
      const result = await generateApp({
        userRequest: request.message,
        pageUrl,
        pageHtml,
        tab: activeTab,
        model: this.model,
        maxSteps: 10,
        onProgress: (message) => {
          // Update the thinking message with progress
          this.messages[thinkingIndex] = {
            role: "assistant",
            content: message,
          };
          this.sendMessagesToRenderer();
          this.sendStreamChunk(request.messageId, { content: message, isComplete: false });
        },
      });

      if (result.success && result.app) {
        // Format as app block for the renderer to parse
        const appBlock = this.formatAppBlock(result.app);
        this.messages[thinkingIndex] = {
          role: "assistant",
          content: appBlock,
        };
        this.sendMessagesToRenderer();
        this.sendStreamChunk(request.messageId, { content: appBlock, isComplete: true });
      } else {
        // Agent failed - show error
        const errorMsg = `I couldn't create the app: ${result.error || 'Unknown error'}\n\nSteps taken:\n${result.steps.map(s => `- ${s.tool}: ${JSON.stringify(s.input)}`).join('\n')}`;
        this.messages[thinkingIndex] = {
          role: "assistant",
          content: errorMsg,
        };
        this.sendMessagesToRenderer();
        this.sendStreamChunk(request.messageId, { content: errorMsg, isComplete: true });
      }
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : 'Unknown error';
      this.messages[thinkingIndex] = {
        role: "assistant",
        content: `Error generating app: ${errorMsg}`,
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

    parts.push(this.getAppGenerationPrompt());

    return parts.join("\n");
  }

  private getAppGenerationPrompt(): string {
    return `
## Mini-App Generation

You can create mini-apps when the user asks. Respond with a JSON block in this format:

\`\`\`app
{
  "name": "App Name",
  "description": "Brief description",
  "script": "// JavaScript code - use the APIs below",
  "ui": "<div>HTML for display</div>"
}
\`\`\`

### Available APIs in script:

**DOM Access (reads from the current webpage):**
- \`await domBridge.query(selector)\` - Get first matching element: {tagName, text, html, attributes}
- \`await domBridge.queryAll(selector)\` - Get all matching elements as array
- \`await domBridge.click(selector)\` - Click an element
- \`await domBridge.fill(selector, value)\` - Fill an input field
- \`await domBridge.getAttribute(selector, attr)\` - Get attribute value
- \`await domBridge.execute(code)\` - Run arbitrary JS in page context

**Persistent Storage:**
- \`await storage.get(key)\` - Retrieve saved data
- \`await storage.set(key, value)\` - Save data

**Return Value:**
- Return data from script to display it as output (arrays show as lists, objects as JSON)

### IMPORTANT: Use the HTML structure provided above to find correct CSS selectors!

### Example - Title Extractor:
\`\`\`app
{
  "name": "Title Extractor",
  "description": "Extracts titles from the page",
  "script": "const items = await domBridge.queryAll('.titleline > a'); return items.map(i => i.text);",
  "ui": "<h3>Extracted Titles:</h3>"
}
\`\`\`

Only generate apps when explicitly asked. For normal questions, respond conversationally.`;
  }

  private truncateText(text: string, maxLength: number): string {
    if (text.length <= maxLength) return text;
    return text.substring(0, maxLength) + "...";
  }

  private async streamResponse(
    messages: CoreMessage[],
    messageId: string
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
        abortSignal: undefined, // Could add abort controller for cancellation
      });

      await this.processStream(result.textStream, messageId);
    } catch (error) {
      throw error; // Re-throw to be handled by the caller
    }
  }

  private async processStream(
    textStream: AsyncIterable<string>,
    messageId: string
  ): Promise<void> {
    let accumulatedText = "";

    // Create a placeholder assistant message
    const assistantMessage: CoreMessage = {
      role: "assistant",
      content: "",
    };
    
    // Keep track of the index for updates
    const messageIndex = this.messages.length;
    this.messages.push(assistantMessage);

    for await (const chunk of textStream) {
      accumulatedText += chunk;

      // Update assistant message content
      this.messages[messageIndex] = {
        role: "assistant",
        content: accumulatedText,
      };
      this.sendMessagesToRenderer();

      this.sendStreamChunk(messageId, {
        content: chunk,
        isComplete: false,
      });
    }

    // Final update with complete content
    this.messages[messageIndex] = {
      role: "assistant",
      content: accumulatedText,
    };
    this.sendMessagesToRenderer();

    // Send the final complete signal
    this.sendStreamChunk(messageId, {
      content: accumulatedText,
      isComplete: true,
    });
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
