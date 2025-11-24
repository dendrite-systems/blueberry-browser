import { WebContents } from "electron";
import { streamText, type LanguageModel, type CoreMessage, stepCountIs } from "ai";
import { openai } from "@ai-sdk/openai";
import { anthropic } from "@ai-sdk/anthropic";
import { azure } from "@ai-sdk/azure";
import * as dotenv from "dotenv";
import { join } from "path";
import type { Window } from "./Window";
import { createAITools } from "./AITools";
import { ContentProcessor } from "./ContentProcessor";
import { ContextMemory } from "./ContextMemory";
import { SemanticSearch } from "./SemanticSearch";
import { DataManager, getLastVisit } from "./DataManager";
import { RecommendationEngine } from "./RecommendationEngine";
import * as MarkdownExporter from "./MarkdownExporter";
import { CONFIG } from "./config";

dotenv.config({ path: join(__dirname, "../../.env") });

interface ChatRequest {
  message: string;
  messageId: string;
}

interface StreamChunk {
  content: string;
  isComplete: boolean;
}

type LLMProvider = "openai" | "anthropic" | "azure";

const DEFAULT_MODELS: Record<LLMProvider, string> = {
  openai: "gpt-4o-mini",
  anthropic: "claude-3-5-sonnet-20241022",
  azure: "gpt-4o-mini",
};


export class LLMClient {
  private readonly webContents: WebContents;
  private window: Window | null = null;
  private readonly provider: LLMProvider;
  private readonly modelName: string;
  private readonly model: LanguageModel | null;
  private messages: CoreMessage[] = [];
  private currentSynthesisDetected: boolean = false;
  
  // AI Intelligence modules
  private contentProcessor: ContentProcessor;
  private dataManager: DataManager;
  private semanticSearch: SemanticSearch;
  private contextMemory: ContextMemory;
  private recommendationEngine: RecommendationEngine;
  private tools: ReturnType<typeof createAITools> | null = null;

  constructor(webContents: WebContents) {
    this.webContents = webContents;
    this.provider = this.getProvider();
    this.modelName = this.getModelName();
    this.model = this.initializeModel();

    // Initialize AI modules
    this.contentProcessor = new ContentProcessor();
    this.dataManager = new DataManager();
    this.semanticSearch = new SemanticSearch();
    this.contextMemory = new ContextMemory(
      this.dataManager,
      this.semanticSearch
    );
    this.recommendationEngine = new RecommendationEngine(
      this.semanticSearch,
      this.dataManager
    );

    this.logInitializationStatus();
  }

  // Set the window reference after construction to avoid circular dependencies
  setWindow(window: Window): void {
    this.window = window;
    
    // Initialize tools now that we have window reference
    this.tools = createAITools(
      window,
      this.contentProcessor,
      this.contextMemory,
      this.semanticSearch
    );
  }

  private getProvider(): LLMProvider {
    const provider = process.env.LLM_PROVIDER?.toLowerCase();
    if (provider === "anthropic") return "anthropic";
    if (provider === "azure") return "azure";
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
      case "azure":
        return azure(this.modelName);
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
      case "azure":
        return process.env.AZURE_API_KEY;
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
        this.provider === "anthropic" 
        ? "ANTHROPIC_API_KEY" 
        :this.provider === "azure" 
        ? "AZURE_API_KEY" 
        : "OPENAI_API_KEY";
      console.error(
        `LLM Client initialization failed: ${keyName} not found in environment variables.\n` +
          `Please add your API key to the .env file in the project root.`
      );
    }
  }

  async sendChatMessage(request: ChatRequest): Promise<void> {
    try {
      // Only take screenshots for visual questions (not tab management)
      const needsScreenshot = !this.isTabManagementCommand(request.message);
      
      let screenshot: string | null = null;
      if (needsScreenshot && this.window) {
        const activeTab = this.window.activeTab;
        if (activeTab) {
          try {
            const image = await activeTab.screenshot();
            screenshot = image.toDataURL();
          } catch (error) {
            console.error("Failed to capture screenshot:", error);
          }
        }
      }

      // Build user message content with screenshot first, then text
      const userContent: any[] = [];
      
      // Add screenshot as the first part if available
      if (screenshot) {
        userContent.push({
          type: "image",
          image: screenshot,
        });
      }
      
      // Add text content
      userContent.push({
        type: "text",
        text: request.message,
      });

      // Create user message in CoreMessage format
      const userMessage: CoreMessage = {
        role: "user",
        content: userContent.length === 1 ? request.message : userContent,
      };
      
      this.messages.push(userMessage);

      // Send updated messages to renderer
      this.sendMessagesToRenderer();

      if (!this.model) {
        this.sendErrorMessage(
          request.messageId,
          "LLM service is not configured. Please add your API key to the .env file."
        );
        return;
      }

      const messages = await this.prepareMessagesWithContext(request);
      await this.streamResponse(messages, request.messageId);
    } catch (error) {
      console.error("Error in LLM request:", error);
      this.handleStreamError(error, request.messageId);
    }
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
    // Get page context from active tab (skip for tab management for speed)
    let pageUrl: string | null = null;
    let pageText: string | null = null;
    
    const needsPageContext = !this.isTabManagementCommand(request.message);
    
    if (needsPageContext && this.window) {
      const activeTab = this.window.activeTab;
      if (activeTab) {
        pageUrl = activeTab.url;
        try {
          pageText = await activeTab.getTabText();
        } catch (error) {
          console.error("Failed to get page text:", error);
        }
      }
    }

    // Build system message
    const systemMessage: CoreMessage = {
      role: "system",
      content: this.buildSystemPrompt(pageUrl, pageText),
    };

    // Include all messages in history (system + conversation)
    return [systemMessage, ...this.messages];
  }

  private buildSystemPrompt(url: string | null, pageText: string | null): string {
    const parts: string[] = [
      "You are an intelligent AI assistant integrated into Blueberry Browser.",
      "You have powerful capabilities to understand and synthesize information across multiple tabs.",
      "The user's messages may include screenshots of the current page as the first image.",
      "",
      "CAPABILITIES:",
      "- Synthesize information across multiple tabs",
      "- Search tab contents semantically",
      "- Recall and restore past browsing sessions",
      "- Analyze and compare information from different sources",
      "- Create, close, and organize tabs and tab groups",
      "",
      "Use your tools proactively and efficiently.",
      "For tab management, follow the correct order:",
      "- 'open X' -> create_tabs with FULL URLs (e.g., 'open AWS' -> ['https://aws.amazon.com'])",
      "  IMPORTANT: Always convert names/keywords to actual URLs (AWS→aws.amazon.com, Google Cloud→cloud.google.com, React→react.dev)",
      "- 'close X tabs' -> close_tabs with matching criteria",
      "- 'create group with X tabs' (existing) -> get_workspace_info then create_tab_group",
      "- 'create group with new tabs Y' -> create_tabs FIRST, get_workspace_info, then create_tab_group with new tab IDs",
      "- 'organize tabs' -> organize_tabs, then create_tab_group for each suggested group",
      "",
      "For context memory:",
      "- 'do you remember X?' / 'what did I read about X?' -> recall_context (ONLY shows info, does NOT open tabs)",
      "- 'open/restore my latest session' -> restore_latest_session (opens tabs)",
      "- 'open/restore the session about TypeScript' -> recall_context, then restore_context if user confirms",
      "- 'summarize all my tabs' -> synthesize_tabs",
      "",
      "IMPORTANT: Do NOT automatically restore sessions unless user explicitly asks to OPEN or RESTORE tabs.",
      "Asking 'do you remember' or 'what was I reading' means they want INFORMATION, not to open tabs.",
      "",
      "When presenting recalled contexts, be specific:",
      "- Include timestamps (e.g., '2 days ago', 'yesterday')",
      "- Show relevance scores (e.g., 'Relevance: 94%')",
      "- Mention tab counts and previews when available",
    ];

    if (url) {
      parts.push(`\nCurrent page URL: ${url}`);
    }

    if (pageText) {
      const truncatedText = this.truncateText(pageText, CONFIG.LLM.MAX_CONTEXT_LENGTH);
      parts.push(`\nPage content (text):\n${truncatedText}`);
    }

    parts.push(
      "\nProvide helpful, accurate responses and use your tools when appropriate."
    );

    return parts.join("\n");
  }

  private truncateText(text: string, maxLength: number): string {
    if (text.length <= maxLength) return text;
    return text.substring(0, maxLength) + "...";
  }

  private isTabManagementCommand(message: string): boolean {
    const lower = message.toLowerCase();
    const tabKeywords = [
      'close tab', 'open tab', 'create tab', 'group', 'organize tab',
      'open ', 'close ', 'restore', 'session', 'tabs'
    ];
    return tabKeywords.some(keyword => lower.includes(keyword));
  }

  private async streamResponse(
    messages: CoreMessage[],
    messageId: string
  ): Promise<void> {
    if (!this.model) {
      throw new Error("Model not initialized");
    }

    // Reset synthesis flag
    this.currentSynthesisDetected = false;

    try {
      const result = await streamText({
        model: this.model,
        messages,
        tools: this.tools || undefined,
        stopWhen: stepCountIs(CONFIG.LLM.MAX_TOOL_STEPS),
        temperature: CONFIG.LLM.DEFAULT_TEMPERATURE,
        maxRetries: CONFIG.LLM.MAX_RETRIES,
        abortSignal: undefined,
        onStepFinish: async ({ toolResults }) => {
          if (toolResults.length > 0) {
            const hasSynthesis = toolResults.some((r: any) => 
              r.toolName === 'synthesize_tabs'
            );
            if (hasSynthesis) {
              this.currentSynthesisDetected = true;
            }
          }
        },
      });

      // Wait for streaming to complete
      await this.processStream(result.textStream, messageId);
    } catch (error) {
      throw error; // Re-throw to be handled by the caller
    } finally {
      // Reset flag after processing
      this.currentSynthesisDetected = false;
    }
  }

  private async processStream(
    textStream: AsyncIterable<string>,
    messageId: string
  ): Promise<void> {
    let accumulatedText = "";

    // Create a placeholder assistant message
    const assistantMessage: any = {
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

    const finalMessage: any = {
      role: "assistant",
      content: accumulatedText,
    };
    
    if (this.currentSynthesisDetected) {
      const tabs = this.window?.allTabs || [];
      finalMessage.synthesisData = {
        type: 'synthesis',
        title: 'Tab Synthesis',
        content: accumulatedText,
        sources: tabs.map(tab => ({
          id: tab.id,
          title: tab.title,
          url: tab.url
        }))
      };
    }
    
    this.messages[messageIndex] = finalMessage;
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

  /**
   * Get recommendations based on current browsing state (including recent queries)
   */
  async getRecommendations(): Promise<any[]> {
    if (!this.window) {
      return [];
    }

    // Extract recent user queries from conversation history (last 5)
    const recentQueries = this.messages
      .filter(m => m.role === 'user')
      .slice(-5)
      .map(m => typeof m.content === 'string' ? m.content : '')
      .filter(Boolean);

    const currentState = {
      tabs: this.window.allTabs.map(tab => ({
        id: tab.id,
        url: tab.url,
        title: tab.title,
      })),
      queries: recentQueries,
    };

    return this.recommendationEngine.getRecommendations(currentState);
  }

  /**
   * Get insights about browsing patterns
   */
  async getInsights(forceRefresh = false): Promise<any[]> {
    return this.contextMemory.getInsights(forceRefresh);
  }

  /**
   * List recent browsing contexts
   */
  async listRecentContexts(limit?: number): Promise<any[]> {
    return this.contextMemory.listRecentContexts(limit);
  }

  /**
   * Export synthesis to markdown
   */
  async exportMarkdown(data: any, saveToFile: boolean): Promise<boolean> {
    const markdown = MarkdownExporter.formatSynthesis(data);
    
    if (saveToFile) {
      return MarkdownExporter.saveToFile(
        markdown,
        MarkdownExporter.sanitizeFilename(data.title)
      );
    } else {
      return MarkdownExporter.copyToClipboard(markdown);
    }
  }

  /**
   * Restore a context by ID
   */
  async restoreContext(contextId: string): Promise<any> {
    if (!this.window) {
      return { error: 'Window not initialized' };
    }

    const context = await this.contextMemory.getContext(contextId);

    if (!context) {
      return { error: 'Context not found', contextId };
    }

    // Restore tabs
    const restoredTabs: Array<{ id: string; url: string; title: string }> = [];
    for (const tab of context.tabs) {
      try {
        const visit = getLastVisit(tab);
        const newTab = this.window.createTab(visit.url);
        restoredTabs.push({
          id: newTab.id,
          url: visit.url,
          title: visit.title,
        });
      } catch (error) {
        const visit = getLastVisit(tab);
        console.error(`Failed to restore tab: ${visit.url}`, error);
      }
    }

    return {
      contextId,
      contextName: context.name,
      restoredCount: restoredTabs.length,
      restoredTabs,
    };
  }
}
