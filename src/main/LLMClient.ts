import { WebContents } from "electron";
import {
  generateText,
  streamText,
  type LanguageModel,
  type CoreMessage,
} from "ai";
import { anthropic } from "@ai-sdk/anthropic";
import * as dotenv from "dotenv";
import { join } from "path";
import type { Window } from "./Window";
import type { AgentOrchestrator } from "./agent/AgentOrchestrator";
import type { ExtractedDataset, TraceRun } from "../shared/agent";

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

interface AgentEvidenceRow {
  title: string;
  price?: string;
  priceSource?: string;
  priceSearchUrl?: string;
  source?: string;
  url?: string;
  description?: string;
  explored?: string;
}

type UserContentPart =
  | {
      type: "image";
      image: string;
    }
  | {
      type: "text";
      text: string;
    };

const DEFAULT_MODEL = "claude-sonnet-4-0";
const MAX_CONTEXT_LENGTH = 4000;
const DEFAULT_TEMPERATURE = 0.7;

export class LLMClient {
  private readonly webContents: WebContents;
  private window: Window | null = null;
  private readonly modelName: string;
  private readonly model: LanguageModel | null;
  private messages: CoreMessage[] = [];
  private pilot: AgentOrchestrator | null = null;

  constructor(webContents: WebContents) {
    this.webContents = webContents;
    this.modelName = this.getModelName();
    this.model = this.initializeModel();

    this.logInitializationStatus();
  }

  // Set the window reference after construction to avoid circular dependencies
  setWindow(window: Window): void {
    this.window = window;
  }

  setPilot(pilot: AgentOrchestrator): void {
    this.pilot = pilot;
  }

  private getModelName(): string {
    return process.env.LLM_MODEL || DEFAULT_MODEL;
  }

  private initializeModel(): LanguageModel | null {
    const apiKey = this.getApiKey();
    if (!apiKey) return null;

    return anthropic(this.modelName);
  }

  private getApiKey(): string | undefined {
    return process.env.ANTHROPIC_API_KEY;
  }

  private logInitializationStatus(): void {
    if (this.model) {
      console.log(
        `LLM Client initialized with Anthropic using model: ${this.modelName}`,
      );
    } else {
      console.error(
        `LLM Client initialization failed: ANTHROPIC_API_KEY not found in environment variables.\n` +
          `Please add your API key to the .env file in the project root.`,
      );
    }
  }

  async sendChatMessage(request: ChatRequest): Promise<void> {
    try {
      // Get screenshot from active tab if available
      let screenshot: string | null = null;
      if (this.window) {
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
      const userContent: UserContentPart[] = [];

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

      if (this.shouldUseBrowserAgent(request.message)) {
        await this.runBrowserAgentFromChat(request);
        return;
      }

      if (!this.model) {
        this.sendErrorMessage(
          request.messageId,
          "LLM service is not configured. Please add your API key to the .env file.",
        );
        return;
      }

      const messages = await this.prepareMessagesWithContext();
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

  private async prepareMessagesWithContext(): Promise<CoreMessage[]> {
    // Get page context from active tab
    let pageUrl: string | null = null;
    let pageText: string | null = null;

    if (this.window) {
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

  private buildSystemPrompt(
    url: string | null,
    pageText: string | null,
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

    parts.push(
      "\nPlease provide helpful, accurate, and contextual responses about the current webpage.",
      "If the user asks about specific content, refer to the page content and/or screenshot provided.",
    );

    return parts.join("\n");
  }

  private truncateText(text: string, maxLength: number): string {
    if (text.length <= maxLength) return text;
    return text.substring(0, maxLength) + "...";
  }

  private async streamResponse(
    messages: CoreMessage[],
    messageId: string,
  ): Promise<void> {
    if (!this.model) {
      throw new Error("Model not initialized");
    }

    const result = await streamText({
      model: this.model,
      messages,
      temperature: DEFAULT_TEMPERATURE,
      maxRetries: 3,
      abortSignal: undefined, // Could add abort controller for cancellation
    });

    await this.processStream(result.textStream, messageId);
  }

  private shouldUseBrowserAgent(message: string): boolean {
    const normalized = message.toLowerCase();
    return /\b(agent|browse|browser|search|find|look up|research|compare|shop|buy|cheap|price|prices|open|click|extract|scrape|visit|go to|navigate)\b/.test(
      normalized,
    );
  }

  private async runBrowserAgentFromChat(request: ChatRequest): Promise<void> {
    if (!this.pilot) {
      this.sendErrorMessage(
        request.messageId,
        "Browser agent is not available in this window.",
      );
      return;
    }

    const assistantIndex = this.messages.length;
    this.messages.push({
      role: "assistant",
      content: this.agentProgressMessage("Starting browser agent", []),
    });
    this.sendMessagesToRenderer();
    this.sendStreamChunk(request.messageId, {
      content: "Starting browser agent",
      isComplete: false,
    });

    try {
      const goal = this.buildAgentGoal(request.message);
      const run = await this.pilot.startRunAndWait(goal, (updatedRun) => {
        this.updateAssistantMessage(
          assistantIndex,
          this.agentProgressMessage(
            updatedRun.currentStatus,
            this.recentRunProgress(updatedRun),
          ),
        );
      });
      this.updateAssistantMessage(
        assistantIndex,
        this.agentProgressMessage("Structuring the answer", [
          "Browser run finished",
          "Passing gathered evidence back to Ask",
        ]),
      );
      const answer = await this.answerFromRun(run, request.message);

      this.updateAssistantMessage(assistantIndex, answer);
      this.sendStreamChunk(request.messageId, {
        content: answer,
        isComplete: true,
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Browser agent failed while processing the request.";
      this.updateAssistantMessage(assistantIndex, message);
      this.sendStreamChunk(request.messageId, {
        content: message,
        isComplete: true,
      });
    }
  }

  private buildAgentGoal(message: string): string {
    const recentConversation = this.messages
      .slice(-8)
      .map((item) => {
        const role = item.role === "user" ? "User" : "Assistant";
        return `${role}: ${this.messageText(item.content)}`;
      })
      .join("\n");

    return [
      message,
      "",
      "Use the current chat context when resolving follow-up references.",
      "Do not rely on ready-made tables only. Open relevant pages in background tabs when useful, inspect them, and synthesize the result.",
      "Return useful findings for the user, including source URLs when available.",
      "",
      "Recent chat context:",
      recentConversation,
    ].join("\n");
  }

  private async answerFromRun(
    run: TraceRun | null,
    originalMessage: string,
  ): Promise<string> {
    if (!run) {
      return "I could not start a browser run for that request.";
    }

    if (run.error) {
      return `I tried to use the browser, but the run failed: ${run.error}`;
    }

    if (!this.model) {
      return this.fallbackAnswerFromRun(run, originalMessage);
    }

    const evidence = this.runEvidence(run);
    const result = await generateText({
      model: this.model,
      messages: [
        {
          role: "system",
          content: [
            "You are Ask, a browser assistant. The browser-use agent already gathered evidence.",
            "Use that evidence to answer the user's request clearly.",
            "Do not paste raw page text. Do not invent prices, rankings, or details not present in evidence.",
            "For shopping/product searches, return a short summary and a markdown table with product/result, price if known, source, and notes.",
            "Use markdown links for sources when URLs are available.",
            "If evidence is weak, say what was found and what is missing.",
          ].join("\n"),
        },
        ...this.messages.slice(-8),
        {
          role: "user",
          content: JSON.stringify({
            originalRequest: originalMessage,
            agentStatus: run.status,
            runSummary: run.currentStatus,
            evidence,
          }),
        },
      ],
      temperature: 0.2,
      maxRetries: 1,
    });

    return (
      result.text.trim() || this.fallbackAnswerFromRun(run, originalMessage)
    );
  }

  private fallbackAnswerFromRun(
    run: TraceRun,
    originalMessage: string,
  ): string {
    const dataset = run.extractedData.at(-1);
    if (!dataset) {
      const latestResult = run.results.at(-1);
      const latestMessage = latestResult?.message || run.currentStatus;
      return [
        "I used the browser but did not find extractable results yet.",
        latestMessage ? `Latest status: ${latestMessage}` : "",
        "You can keep asking in this chat and I’ll use the existing context.",
      ]
        .filter(Boolean)
        .join("\n\n");
    }

    const rows = dataset.rows.slice(0, 8);
    const lines = [
      `I found ${dataset.rows.length} result${dataset.rows.length === 1 ? "" : "s"} for: ${originalMessage}`,
      "",
      ...rows.map((row, index) => {
        const title =
          row.title || row.name || row[dataset.columns[0]] || "Result";
        const price = row.price || "Price not shown";
        const source = row.url
          ? `[${row.source || "source"}](${row.url})`
          : row.source || "source unknown";
        const description = row.description
          ? this.truncateText(row.description, 160)
          : "";
        return `${index + 1}. **${title}** — ${price} — ${source}${description ? `\n   ${description}` : ""}`;
      }),
    ];

    return lines.join("\n");
  }

  private runEvidence(run: TraceRun): {
    status: TraceRun["status"];
    currentStatus: string;
    pagesVisited: Array<{ url: string; title: string }>;
    extractedData: Array<{
      label: string;
      sourceUrl: string;
      rows: AgentEvidenceRow[];
    }>;
    recentActions: Array<{
      kind: string;
      label: string;
      result?: string;
      ok?: boolean;
    }>;
  } {
    return {
      status: run.status,
      currentStatus: run.currentStatus,
      pagesVisited: run.pageStates.slice(-8).map((state) => ({
        url: state.url,
        title: state.title,
      })),
      extractedData: run.extractedData.slice(-3).map((dataset) => ({
        label: dataset.label,
        sourceUrl: dataset.sourceUrl,
        rows: this.evidenceRows(dataset),
      })),
      recentActions: run.actions.slice(-8).map((action) => {
        const result = run.results.find((item) => item.actionId === action.id);
        return {
          kind: action.kind,
          label: action.label,
          result: result?.message,
          ok: result?.ok,
        };
      }),
    };
  }

  private evidenceRows(dataset: ExtractedDataset): AgentEvidenceRow[] {
    return dataset.rows.slice(0, 12).map((row) => ({
      title: row.title || row.name || row[dataset.columns[0]] || "Untitled",
      price: row.price || undefined,
      priceSource: row.priceSource || undefined,
      priceSearchUrl: row.priceSearchUrl || undefined,
      source: row.source || undefined,
      url: row.url || undefined,
      description: row.description
        ? this.truncateText(row.description, 450)
        : undefined,
      explored: row.explored || undefined,
    }));
  }

  private recentRunProgress(run: TraceRun): string[] {
    return run.events
      .slice(-5)
      .map((event) => {
        if (event.type === "action-result") {
          return event.actionResult?.message || event.title;
        }
        return event.title;
      })
      .filter(Boolean);
  }

  private agentProgressMessage(status: string, steps: string[]): string {
    const uniqueSteps = Array.from(new Set(steps)).slice(-5);
    return [
      "### Browser agent is working",
      "",
      `**Now:** ${status}`,
      "",
      uniqueSteps.length > 0
        ? uniqueSteps.map((step) => `- ${step}`).join("\n")
        : "- Preparing the browser run",
      "",
      "I’ll use the gathered evidence to write the final answer here.",
    ].join("\n");
  }

  private updateAssistantMessage(index: number, content: string): void {
    this.messages[index] = {
      role: "assistant",
      content,
    };
    this.sendMessagesToRenderer();
  }

  private messageText(content: CoreMessage["content"]): string {
    if (typeof content === "string") return content;
    if (!Array.isArray(content)) return "";

    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (
          typeof part === "object" &&
          part !== null &&
          "type" in part &&
          part.type === "text" &&
          "text" in part &&
          typeof part.text === "string"
        ) {
          return part.text;
        }
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }

  private async processStream(
    textStream: AsyncIterable<string>,
    messageId: string,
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
