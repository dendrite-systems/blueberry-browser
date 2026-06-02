import { app, shell, WebContents } from "electron";
import {
  stepCountIs,
  tool,
  ToolLoopAgent,
  type LanguageModel,
  type ModelMessage,
  type ToolSet,
} from "ai";
import { anthropic } from "@ai-sdk/anthropic";
import * as dotenv from "dotenv";
import { basename, join } from "path";
import { mkdir, writeFile } from "fs/promises";
import { pathToFileURL } from "url";
import { z } from "zod";
import { BrowserAutomationController } from "./BrowserAutomationController";
import type { Window } from "./Window";
import type {
  AgentActionBlocked,
  AgentEvent,
  ResearchAgentResult,
  ResearchAgentsResult,
} from "../shared/agent";
import type {
  ArtifactType,
  ChatArtifact,
  CreateArtifactResult,
} from "../shared/artifact";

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

interface ResearchMemoryItem {
  query: string;
  results: ResearchAgentResult[];
  createdAt: number;
}

interface CreateArtifactInput {
  title: string;
  type: ArtifactType;
  fileName?: string;
  summary?: string;
  content: string;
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
const MAX_MODEL_HISTORY_MESSAGES = 6;
const MAX_MODEL_MESSAGE_TEXT_LENGTH = 12000;
const MAX_MODEL_TOOL_OUTPUT_LENGTH = 12000;
const MAX_MODEL_ARRAY_ITEMS = 12;
const MAX_RESEARCH_MEMORY_ITEMS = 4;
const MAX_RESEARCH_MEMORY_TEXT_LENGTH = 8000;
const MAX_ARTIFACT_CONTENT_LENGTH = 60_000;
const ARTIFACT_PREVIEW_LENGTH = 1200;
const TOOL_EVENT_STRING_PREVIEW_LENGTH = 1000;
const DEFAULT_TEMPERATURE = 0.7;
const MAX_AGENT_STEPS = 20;
const DEFAULT_RESEARCH_AGENT_COUNT = 3;

const ARTIFACT_FORMATS: Record<
  ArtifactType,
  { extension: string; mimeType: string }
> = {
  markdown: { extension: "md", mimeType: "text/markdown" },
  html: { extension: "html", mimeType: "text/html" },
  json: { extension: "json", mimeType: "application/json" },
  text: { extension: "txt", mimeType: "text/plain" },
  csv: { extension: "csv", mimeType: "text/csv" },
};

const makeId = (prefix: string): string =>
  `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const summarizeInput = (input: unknown): unknown => {
  if (typeof input === "string") {
    return input.length > TOOL_EVENT_STRING_PREVIEW_LENGTH
      ? `${input.slice(0, TOOL_EVENT_STRING_PREVIEW_LENGTH)}... [truncated ${input.length} chars]`
      : input;
  }

  if (Array.isArray(input)) {
    return input.map((item) => summarizeInput(item));
  }

  if (!input || typeof input !== "object") return input;

  return Object.fromEntries(
    Object.entries(input).map(([key, value]) => {
      if (key === "content" && typeof value === "string") {
        return [
          key,
          `[artifact content omitted from activity log: ${value.length} chars]`,
        ];
      }

      return [key, summarizeInput(value)];
    }),
  );
};

export class LLMClient {
  private readonly webContents: WebContents;
  private window: Window | null = null;
  private readonly modelName: string;
  private readonly model: LanguageModel | null;
  private messages: ModelMessage[] = [];
  private researchMemory: ResearchMemoryItem[] = [];
  private artifacts: ChatArtifact[] = [];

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
      const message = request.message.trim();
      if (!message) {
        this.sendErrorMessage(request.messageId, "Please enter a message.");
        return;
      }

      this.messages = this.getModelMessagesForRequest();
      const includePageContext = this.shouldIncludePageContext(message);
      const userMessage = await this.createUserMessage(
        message,
        includePageContext,
      );
      this.messages.push(userMessage);
      this.sendMessagesToRenderer();

      const memoryAnswer = this.answerFollowUpFromResearchMemory(message);
      if (memoryAnswer) {
        await this.sendAssistantTextResponse(request.messageId, memoryAnswer);
        return;
      }

      if (!this.model) {
        this.sendErrorMessage(
          request.messageId,
          "LLM service is not configured. Please add your API key to the .env file.",
        );
        return;
      }

      if (!this.window) {
        this.sendErrorMessage(
          request.messageId,
          "Browser automation is not ready yet. Please try again.",
        );
        return;
      }

      await this.streamAgentResponse(
        request.messageId,
        message,
        includePageContext,
      );
    } catch (error) {
      console.error("Error in LLM request:", error);
      this.handleStreamError(error, request.messageId);
    }
  }

  clearMessages(): void {
    this.messages = [];
    this.researchMemory = [];
    this.artifacts = [];
    this.webContents.send("agent-events-cleared");
    this.webContents.send("artifacts-cleared");
    this.sendMessagesToRenderer();
  }

  getMessages(): ModelMessage[] {
    return this.messages;
  }

  getArtifacts(): ChatArtifact[] {
    return this.artifacts;
  }

  openArtifact(artifactId: string): boolean {
    const artifact = this.artifacts.find((item) => item.id === artifactId);
    if (!artifact) return false;

    if (artifact.type === "html" && this.window) {
      this.window.createTab(artifact.url);
      return true;
    }

    void shell.openPath(artifact.filePath);
    return true;
  }

  revealArtifact(artifactId: string): boolean {
    const artifact = this.artifacts.find((item) => item.id === artifactId);
    if (!artifact) return false;

    shell.showItemInFolder(artifact.filePath);
    return true;
  }

  private answerFollowUpFromResearchMemory(message: string): string | null {
    if (this.researchMemory.length === 0) return null;

    const isSourceRequest =
      /\b(link|links|url|urls|source|sources|where|buy|stores?|retailers?)\b/i.test(
        message,
      );
    const isFollowUp =
      /\b(those|that|these|them|above|previous|from before|for each)\b/i.test(
        message,
      );

    if (!isSourceRequest || !isFollowUp) return null;

    const latestResearch = this.researchMemory[this.researchMemory.length - 1];
    const rows = latestResearch.results
      .flatMap((result) => {
        const sources = Array.from(
          new Set([result.url, ...result.evidence].filter(Boolean)),
        ).slice(0, 6);

        return [
          `**${result.title}**`,
          ...sources.map((source) => `- ${source}`),
        ].join("\n");
      })
      .join("\n\n");

    if (!rows) return null;

    return `Here are the links I have from the previous research on **${latestResearch.query}**:\n\n${rows}`;
  }

  private shouldIncludePageContext(message: string): boolean {
    if (this.isLikelyResearchMemoryFollowUp(message)) return false;

    return /\b(current page|this page|this site|this screen|what am i looking at|what is on|visible|on screen|fill|form|click|type|select|scroll|button|field|input|here|this)\b/i.test(
      message,
    );
  }

  private isLikelyResearchMemoryFollowUp(message: string): boolean {
    if (this.researchMemory.length === 0) return false;

    const refersToPriorResearch =
      /\b(those|these|that|them|above|previous|from before|last research|for each|the list|the options|the results)\b/i.test(
        message,
      );
    const asksAboutPriorResearch =
      /\b(link|links|url|urls|source|sources|where|buy|stores?|retailers?|which|best|cheapest|compare|rank|recommend|pick|why|details|summarize)\b/i.test(
        message,
      );
    const asksCurrentPageAction =
      /\b(current page|this page|this site|what am i looking at|fill|form|click|type|select|scroll|button|field|input)\b/i.test(
        message,
      );

    return (
      refersToPriorResearch && asksAboutPriorResearch && !asksCurrentPageAction
    );
  }

  private async createUserMessage(
    message: string,
    includePageContext: boolean,
  ): Promise<ModelMessage> {
    let screenshot: string | null = null;
    if (includePageContext && this.window?.activeTab) {
      try {
        const image = await this.window.activeTab.screenshot();
        screenshot = image.toDataURL();
      } catch (error) {
        console.error("Failed to capture screenshot:", error);
      }
    }

    const userContent: UserContentPart[] = [];
    if (screenshot) {
      userContent.push({
        type: "image",
        image: screenshot,
      });
    }

    userContent.push({
      type: "text",
      text: message,
    });

    return {
      role: "user",
      content: userContent.length === 1 ? message : userContent,
    };
  }

  private sendMessagesToRenderer(): void {
    this.webContents.send("chat-messages-updated", this.messages);
  }

  private async buildInstructions(
    currentUserMessage: string,
    includePageContext: boolean,
  ): Promise<string> {
    let pageUrl: string | null = null;
    let pageText: string | null = null;

    if (includePageContext && this.window?.activeTab) {
      pageUrl = this.window.activeTab.url;
      try {
        pageText = await this.window.activeTab.getTabText();
      } catch (error) {
        console.error("Failed to get page text:", error);
      }
    }

    const parts: string[] = [
      [
        "You are Blueberry's browser-native AI assistant.",
        "You help from inside the user's real browser, so be useful, direct, and careful with the page they are viewing.",
      ].join("\n"),
      [
        "Decision priorities:",
        "1. If the user asks a follow-up about prior research, answer from previous research memory first. Do not inspect or manipulate the active page unless the memory lacks the needed facts.",
        "2. If the user asks about or wants action on the current page, inspect the page before acting and keep actions scoped to the active task.",
        "3. If the user asks for research, shopping, comparison, lookup, or multi-source discovery, call runResearchAgents with parallel focused tasks. Do not browse the user's current tab one page at a time for those requests.",
        "4. If the user asks a general question that does not need browser state, answer directly without tools.",
      ].join("\n"),
      [
        "Browser tool policy:",
        "Use observePage or extractPageInfo before clicking or typing when page state matters.",
        "Navigation, inspection, scrolling, non-sensitive clicking, and non-sensitive typing are allowed when they advance the user's request.",
        "Prefer temporary visible agent tabs for open-ended research. Preserve the user's active tab whenever possible.",
        "Never enter or request credentials, payment details, one-time codes, private identity data, or secrets.",
        "Never complete payment, checkout, destructive, download, upload, account-creation, permission-prompt, or external-app-launch actions. If blocked, state the action and the reason.",
      ].join("\n"),
      [
        "Answer policy:",
        "Keep progress and final answers concise.",
        "Cite URLs or page titles when claims depend on web pages.",
        "Do not invent links, prices, availability, or source names. If evidence is incomplete, say what is missing.",
        "For product or research answers, organize results so the user can act on them without extra back-and-forth.",
      ].join("\n"),
      [
        "Artifact policy:",
        "If the user asks to create, generate, save, export, or produce a file, report, markdown document, HTML dashboard, JSON, CSV, or similar artifact, use createArtifact.",
        "Artifacts must be complete files, not snippets. Markdown artifacts should be useful standalone documents.",
        "HTML artifacts must be self-contained, accessible, and runnable from a local file without a dev server. Do not include remote scripts, remote stylesheets, credential capture, tracking, or exfiltration code.",
        "Keep artifact contents focused and under the createArtifact size limit. If the user asks for something too large, create the most useful complete version and say what was scoped.",
        "After creating an artifact, briefly tell the user what was created and what it contains.",
      ].join("\n"),
      `Current user request: ${this.truncateText(currentUserMessage, 1000)}`,
    ];

    if (includePageContext) {
      parts.push(
        "The user's message may include a screenshot of the current page as the first image.",
      );
    } else {
      parts.push(
        "No current-page screenshot or page text was included because this request appears independent of the active page or is a prior-research follow-up.",
      );
    }

    const researchMemory = this.formatResearchMemoryForPrompt();
    if (researchMemory) {
      parts.push(`\nPrevious research memory:\n${researchMemory}`);
    }

    if (pageUrl) {
      parts.push(`\nCurrent page URL: ${pageUrl}`);
    }

    if (pageText) {
      const truncatedText = this.truncateText(pageText, MAX_CONTEXT_LENGTH);
      parts.push(`\nCurrent page text:\n${truncatedText}`);
    }

    return parts.join("\n");
  }

  private truncateText(text: string, maxLength: number): string {
    if (text.length <= maxLength) return text;
    return text.substring(0, maxLength) + "...";
  }

  private getModelMessagesForRequest(): ModelMessage[] {
    const sanitizedMessages = this.messages
      .map((message) => this.sanitizeModelMessage(message))
      .filter((message): message is ModelMessage => message !== null);
    const recentMessages = sanitizedMessages.slice(-MAX_MODEL_HISTORY_MESSAGES);
    const lastImageMessageIndex = this.findLastImageMessageIndex(recentMessages);

    return recentMessages
      .map((message, index) =>
        index === lastImageMessageIndex
          ? message
          : this.stripImagesFromMessage(message),
      )
      .filter((message): message is ModelMessage => message !== null);
  }

  private sanitizeModelMessage(message: ModelMessage): ModelMessage | null {
    if (typeof message.content === "string") {
      const content = this.truncateText(
        message.content.trim(),
        MAX_MODEL_MESSAGE_TEXT_LENGTH,
      );
      if (!content) return null;
      return { ...message, content } as ModelMessage;
    }

    if (!Array.isArray(message.content)) {
      return message;
    }

    const content = message.content.filter((part) => {
      if (!part || typeof part !== "object" || !("type" in part)) {
        return true;
      }

      if (part.type === "text") {
        return (
          "text" in part &&
          typeof part.text === "string" &&
          part.text.trim().length > 0
        );
      }

      if (part.type === "image") {
        return "image" in part && Boolean(part.image);
      }

      return true;
    }).map((part) => {
      if (
        part &&
        typeof part === "object" &&
        "type" in part &&
        part.type === "text" &&
        "text" in part &&
        typeof part.text === "string"
      ) {
        return {
          ...part,
          text: this.truncateText(part.text.trim(), MAX_MODEL_MESSAGE_TEXT_LENGTH),
        };
      }

      return part;
    });

    if (content.length === 0) return null;

    return {
      ...message,
      content,
    } as ModelMessage;
  }

  private findLastImageMessageIndex(messages: ModelMessage[]): number {
    for (let index = messages.length - 1; index >= 0; index--) {
      const content = messages[index].content;
      if (
        Array.isArray(content) &&
        content.some(
          (part) =>
            part &&
            typeof part === "object" &&
            "type" in part &&
            part.type === "image",
        )
      ) {
        return index;
      }
    }

    return -1;
  }

  private stripImagesFromMessage(message: ModelMessage): ModelMessage | null {
    if (!Array.isArray(message.content)) return message;

    const content = message.content.filter(
      (part) =>
        !(
          part &&
          typeof part === "object" &&
          "type" in part &&
          part.type === "image"
        ),
    );

    if (content.length === 0) return null;

    return {
      ...message,
      content,
    } as ModelMessage;
  }

  private sanitizeToolOutputForModel(output: unknown): unknown {
    return this.sanitizeUnknownForModel(output, MAX_MODEL_TOOL_OUTPUT_LENGTH);
  }

  private rememberResearch(result: ResearchAgentsResult): void {
    this.researchMemory = [
      ...this.researchMemory,
      {
        query: result.query,
        results: result.results.map((item) => ({
          ...item,
          summary: this.truncateText(item.summary, MAX_RESEARCH_MEMORY_TEXT_LENGTH),
          evidence: item.evidence
            .flatMap((entry) => this.extractSources(entry))
            .slice(0, 12),
        })),
        createdAt: Date.now(),
      },
    ].slice(-MAX_RESEARCH_MEMORY_ITEMS);
  }

  private formatResearchMemoryForPrompt(): string {
    if (this.researchMemory.length === 0) return "";

    return this.researchMemory
      .map((memory, memoryIndex) => {
        const results = memory.results
          .map((result, index) => {
            const sources = Array.from(
              new Set([result.url, ...result.evidence].filter(Boolean)),
            )
              .slice(0, 8)
              .join("\n    - ");

            return [
              `${index + 1}. ${result.title}`,
              `   URL: ${result.url}`,
              `   Summary: ${this.truncateText(result.summary, 1000)}`,
              sources ? `   Sources:\n    - ${sources}` : "",
            ]
              .filter(Boolean)
              .join("\n");
          })
          .join("\n");

        return `Research ${memoryIndex + 1}: ${memory.query}\n${results}`;
      })
      .join("\n\n");
  }

  private extractSources(text: string): string[] {
    const urlMatches =
      text.match(/https?:\/\/[^\s)"'<>{}\]]+/g)?.map((url) =>
        url.replace(/[.,;:!?]+$/, ""),
      ) ?? [];

    return Array.from(new Set(urlMatches));
  }

  private sanitizeUnknownForModel(value: unknown, maxLength: number): unknown {
    if (typeof value === "string") {
      if (value.startsWith("data:image/")) {
        return "[screenshot omitted from model context]";
      }

      return this.truncateText(value, maxLength);
    }

    if (Array.isArray(value)) {
      return value
        .slice(0, MAX_MODEL_ARRAY_ITEMS)
        .map((item) => this.sanitizeUnknownForModel(item, maxLength));
    }

    if (!value || typeof value !== "object") {
      return value;
    }

    const sanitized: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (/screenshot|image|base64|dataUrl/i.test(key)) {
        sanitized[key] = "[omitted from model context]";
        continue;
      }

      sanitized[key] = this.sanitizeUnknownForModel(entry, maxLength);
    }

    return sanitized;
  }

  private async streamAgentResponse(
    messageId: string,
    currentUserMessage: string,
    includePageContext: boolean,
  ): Promise<void> {
    if (!this.model || !this.window) {
      throw new Error("Model or window not initialized");
    }

    const controller = new BrowserAutomationController(
      this.window,
      (event) => this.sendAgentEvent(event),
      (event) => this.sendBlockedAction(event),
    );
    const tools = this.createBrowserTools(controller);
    const agent = new ToolLoopAgent({
      model: this.model,
      instructions: await this.buildInstructions(
        currentUserMessage,
        includePageContext,
      ),
      tools,
      stopWhen: stepCountIs(MAX_AGENT_STEPS),
      temperature: DEFAULT_TEMPERATURE,
      maxRetries: 3,
      onStepFinish: (step) => {
        this.sendAgentEvent({
          id: makeId("step"),
          type: "step",
          status: "completed",
          title: `Completed agent step ${step.stepNumber + 1}`,
          output: {
            finishReason: step.finishReason,
            toolCalls: step.toolCalls.map((call) => call.toolName),
          },
          timestamp: Date.now(),
        });
      },
    });

    const requestMessages = this.getModelMessagesForRequest();
    const result = await agent.stream({
      messages: requestMessages,
    });

    await this.processStream(result.textStream, messageId);
  }

  private createBrowserTools(
    controller: BrowserAutomationController,
    boundTabId?: string,
    parentId?: string,
    includeArtifactTools = true,
  ): ToolSet {
    const resolveTabId = (tabId?: string | null): string | null | undefined =>
      tabId ?? boundTabId ?? undefined;

    const tools: ToolSet = {
      observePage: this.instrumentTool(
        "observePage",
        "Inspect a browser page, including screenshot, text, and visible interactive controls. Use this before acting on the current page or an assigned agent tab.",
        z.object({
          tabId: z.string().optional().describe("Specific tab id to inspect."),
        }),
        async ({ tabId }) => controller.observePage(resolveTabId(tabId)),
        parentId,
      ),
      navigate: this.instrumentTool(
        "navigate",
        "Navigate a tab to a URL or search query. Use assigned agent tabs for research; avoid navigating the user's active tab unless the user asked for page navigation.",
        z.object({
          urlOrQuery: z
            .string()
            .describe("URL, domain, or search query to navigate to."),
          tabId: z.string().optional().describe("Specific tab id to navigate."),
        }),
        async ({ urlOrQuery, tabId }) =>
          controller.navigate(urlOrQuery, resolveTabId(tabId)),
        parentId,
      ),
      click: this.instrumentTool(
        "click",
        "Click a non-sensitive, non-destructive page element by selector, visible text, or observed element index after inspecting the page.",
        z.object({
          selector: z.string().optional(),
          text: z.string().optional(),
          index: z.number().int().optional(),
          tabId: z.string().optional(),
        }),
        async (input) =>
          controller.click({
            ...input,
            tabId: resolveTabId(input.tabId),
          }),
        parentId,
      ),
      typeText: this.instrumentTool(
        "typeText",
        "Type into a non-sensitive text field after inspecting the page. Do not use for passwords, payment details, identity data, security codes, or secrets.",
        z.object({
          text: z.string().describe("Text to type."),
          selector: z.string().optional(),
          label: z.string().optional(),
          placeholder: z.string().optional(),
          name: z.string().optional(),
          tabId: z.string().optional(),
        }),
        async (input) =>
          controller.typeText({
            ...input,
            tabId: resolveTabId(input.tabId),
          }),
        parentId,
      ),
      selectOption: this.instrumentTool(
        "selectOption",
        "Select an option in a non-sensitive select control.",
        z.object({
          value: z.string().describe("Option value to select."),
          selector: z.string().optional(),
          label: z.string().optional(),
          tabId: z.string().optional(),
        }),
        async (input) =>
          controller.selectOption({
            ...input,
            tabId: resolveTabId(input.tabId),
          }),
        parentId,
      ),
      scroll: this.instrumentTool(
        "scroll",
        "Scroll the current page.",
        z.object({
          direction: z.enum(["up", "down", "left", "right"]).optional(),
          amount: z.number().int().positive().max(3000).optional(),
          tabId: z.string().optional(),
        }),
        async (input) =>
          controller.scroll({
            ...input,
            tabId: resolveTabId(input.tabId),
          }),
        parentId,
      ),
      waitForPage: this.instrumentTool(
        "waitForPage",
        "Wait for the page to load or update, then inspect it again.",
        z.object({
          milliseconds: z.number().int().min(250).max(10000).default(1000),
          tabId: z.string().optional(),
        }),
        async ({ milliseconds, tabId }) =>
          controller.waitForPage(milliseconds, resolveTabId(tabId)),
        parentId,
      ),
      extractPageInfo: this.instrumentTool(
        "extractPageInfo",
        "Extract readable page title, URL, text, visible controls, and screenshot.",
        z.object({
          tabId: z.string().optional(),
        }),
        async ({ tabId }) => controller.extractPageInfo(resolveTabId(tabId)),
        parentId,
      ),
      runResearchAgents: this.instrumentTool(
        "runResearchAgents",
        "Delegate research, shopping, comparison, lookup, or multi-source discovery to visible browser-use subagents. Use this before manual browsing for open-ended discovery; subagents run in parallel and their temporary tabs are closed after results are captured.",
        z.object({
          query: z.string().describe("The research question or objective."),
          tasks: z
            .array(z.string())
            .optional()
            .describe("Optional focused tasks for subagents."),
          maxAgents: z
            .number()
            .int()
            .min(1)
            .max(DEFAULT_RESEARCH_AGENT_COUNT)
            .optional(),
        }),
        async ({ query, tasks, maxAgents }) =>
          this.runResearchAgents(controller, query, tasks, maxAgents),
        parentId,
      ),
    };

    if (includeArtifactTools) {
      tools.createArtifact = this.instrumentTool(
        "createArtifact",
        "Create a local artifact file such as a markdown report, self-contained HTML dashboard, JSON, text, or CSV. Use when the user asks for a file, dashboard, report, export, or saved artifact.",
        z.object({
          title: z.string().min(1).max(120).describe("Human-readable title."),
          type: z
            .enum(["markdown", "html", "json", "text", "csv"])
            .describe("Artifact file type."),
          fileName: z
            .string()
            .min(1)
            .max(120)
            .optional()
            .describe("Optional filename. Extension is normalized."),
          summary: z
            .string()
            .max(500)
            .optional()
            .describe("Short description of the artifact."),
          content: z
            .string()
            .min(1)
            .max(MAX_ARTIFACT_CONTENT_LENGTH)
            .describe(
              "Complete artifact file contents. HTML must be self-contained.",
            ),
        }),
        async (input) => this.createArtifact(input as CreateArtifactInput),
        parentId,
      );
    }

    return tools;
  }

  private instrumentTool(
    name: string,
    description: string,
    inputSchema: z.ZodType,
    execute: (input: any) => Promise<unknown>,
    parentId?: string,
  ) {
    return tool({
      description,
      inputSchema: inputSchema as any,
      onInputAvailable: ({ toolCallId, input }) => {
        this.sendAgentEvent({
          id: toolCallId,
          parentId,
          type: "tool",
          status: "pending",
          title: `${name} requested`,
          toolName: name,
          input: summarizeInput(input),
          timestamp: Date.now(),
        });
      },
      execute: async (input, { toolCallId }) => {
        this.sendAgentEvent({
          id: toolCallId,
          parentId,
          type: "tool",
          status: "running",
          title: `${name} running`,
          toolName: name,
          input: summarizeInput(input),
          timestamp: Date.now(),
        });

        try {
          const output = await execute(input);
          const modelOutput = this.sanitizeToolOutputForModel(output);
          this.sendAgentEvent({
            id: toolCallId,
            parentId,
            type: "tool",
            status: "completed",
            title: `${name} completed`,
            toolName: name,
            input: summarizeInput(input),
            output: modelOutput,
            timestamp: Date.now(),
          });
          return modelOutput;
        } catch (error) {
          const errorMessage =
            error instanceof Error ? error.message : "Tool execution failed.";
          this.sendAgentEvent({
            id: toolCallId,
            parentId,
            type: "tool",
            status: "error",
            title: `${name} failed`,
            toolName: name,
            input: summarizeInput(input),
            error: errorMessage,
            timestamp: Date.now(),
          });
          throw error;
        }
      },
    } as any);
  }

  private async runResearchAgents(
    controller: BrowserAutomationController,
    query: string,
    tasks?: string[],
    maxAgents?: number,
  ): Promise<ResearchAgentsResult> {
    if (!this.model) {
      throw new Error("Model not initialized");
    }

    const parentId = makeId("research");
    const agentCount = Math.min(
      Math.max(maxAgents ?? DEFAULT_RESEARCH_AGENT_COUNT, 1),
      DEFAULT_RESEARCH_AGENT_COUNT,
    );
    const assignedTasks = this.buildResearchTasks(query, tasks, agentCount);
    const originalTabId = controller.getActiveTabId();

    this.sendAgentEvent({
      id: parentId,
      type: "research",
      status: "running",
      title: `Researching: ${query}`,
      input: { query, tasks: assignedTasks },
      timestamp: Date.now(),
    });

    let results: ResearchAgentResult[];
    try {
      results = await Promise.all(
        assignedTasks.map((task, index) =>
          this.runSingleResearchAgent(controller, query, task, index, parentId),
        ),
      );
    } finally {
      controller.switchToTab(originalTabId);
    }

    const output: ResearchAgentsResult = {
      query,
      results,
      notes: `Completed ${results.length} visible research agent${results.length === 1 ? "" : "s"}.`,
    };
    this.rememberResearch(output);

    this.sendAgentEvent({
      id: parentId,
      type: "research",
      status: "completed",
      title: `Research complete: ${query}`,
      output,
      timestamp: Date.now(),
    });

    return output;
  }

  private async createArtifact(
    input: CreateArtifactInput,
  ): Promise<CreateArtifactResult> {
    const format = ARTIFACT_FORMATS[input.type];
    if (!format) {
      return {
        ok: false,
        error: `Unsupported artifact type: ${input.type}`,
      };
    }

    const sanitizedContent = this.normalizeArtifactContent(
      input.type,
      input.content,
    );
    const fileName = this.buildArtifactFileName(
      input.fileName ?? input.title,
      format.extension,
    );
    const artifactsDir = join(app.getPath("userData"), "chat-artifacts");
    await mkdir(artifactsDir, { recursive: true });

    const filePath = join(artifactsDir, `${Date.now()}-${fileName}`);
    await writeFile(filePath, sanitizedContent, "utf8");

    const artifact: ChatArtifact = {
      id: makeId("artifact"),
      title: input.title.trim(),
      type: input.type,
      fileName: basename(filePath),
      filePath,
      url: pathToFileURL(filePath).toString(),
      mimeType: format.mimeType,
      summary: input.summary?.trim(),
      preview: this.truncateText(sanitizedContent, ARTIFACT_PREVIEW_LENGTH),
      createdAt: Date.now(),
    };

    this.artifacts = [...this.artifacts, artifact];
    this.webContents.send("artifact-created", artifact);

    return {
      ok: true,
      artifact,
    };
  }

  private normalizeArtifactContent(
    artifactType: ArtifactType,
    content: string,
  ): string {
    const trimmedContent = content.trim();
    if (artifactType !== "html") return trimmedContent;

    if (/<!doctype html/i.test(trimmedContent)) return trimmedContent;

    return [
      "<!doctype html>",
      '<html lang="en">',
      "<head>",
      '<meta charset="utf-8" />',
      '<meta name="viewport" content="width=device-width, initial-scale=1" />',
      "<title>Blueberry Artifact</title>",
      "</head>",
      "<body>",
      trimmedContent,
      "</body>",
      "</html>",
    ].join("\n");
  }

  private buildArtifactFileName(name: string, extension: string): string {
    const baseName =
      name
        .trim()
        .toLowerCase()
        .replace(/\.[a-z0-9]+$/i, "")
        .replace(/[^a-z0-9-_]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 80) || "artifact";

    return `${baseName}.${extension}`;
  }

  private buildResearchTasks(
    query: string,
    tasks: string[] | undefined,
    agentCount: number,
  ): string[] {
    const providedTasks = tasks?.filter((task) => task.trim().length > 0) ?? [];
    if (providedTasks.length > 0) {
      return providedTasks.slice(0, agentCount);
    }

    return [
      `Find high-quality web results for: ${query}`,
      `Find pricing, comparisons, or primary details relevant to: ${query}`,
      `Cross-check details and gather corroborating sources for: ${query}`,
    ].slice(0, agentCount);
  }

  private async runSingleResearchAgent(
    controller: BrowserAutomationController,
    query: string,
    task: string,
    index: number,
    parentId: string,
  ): Promise<ResearchAgentResult> {
    if (!this.model) {
      throw new Error("Model not initialized");
    }

    const tab = controller.createAgentTab(task, parentId);
    try {
      const tools = this.createBrowserTools(controller, tab.id, parentId, false);
      const agent = new ToolLoopAgent({
        model: this.model,
        instructions: [
          "You are a focused browser research subagent working inside one visible temporary tab.",
          "Your job is to complete only the assigned research lane, not the whole main query.",
          "Search, inspect pages, follow safe relevant links, scroll when needed, and extract concrete evidence.",
          "Prefer primary sources, retailer/product pages, official pages, reputable reviews, or corroborating independent sources depending on the task.",
          "Do not use the user's original active tab. Do not ask the main assistant for help.",
          "Do not type credentials, payment data, security codes, private identity data, or perform payment/destructive/download/upload/account-creation actions.",
          "Final response format: concise findings, evidence URLs or page titles, and any uncertainty or missing information.",
          "Do not invent facts, prices, availability, quotes, or URLs.",
        ].join("\n"),
        tools,
        stopWhen: stepCountIs(MAX_AGENT_STEPS),
        temperature: DEFAULT_TEMPERATURE,
        maxRetries: 3,
        onStepFinish: (step) => {
          this.sendAgentEvent({
            id: makeId("subagent-step"),
            parentId,
            type: "step",
            status: "completed",
            title: `Research agent ${index + 1} completed step ${step.stepNumber + 1}`,
            tabId: tab.id,
            url: tab.url,
            output: {
              finishReason: step.finishReason,
              toolCalls: step.toolCalls.map((call) => call.toolName),
            },
            timestamp: Date.now(),
          });
        },
      });

      this.sendAgentEvent({
        id: makeId("subagent"),
        parentId,
        type: "agent",
        status: "running",
        title: `Research agent ${index + 1}: ${task}`,
        tabId: tab.id,
        url: tab.url,
        timestamp: Date.now(),
      });

      const result = await agent.generate({
        prompt: [
          `Main query: ${query}`,
          `Your focused task: ${task}`,
          "",
          "Work independently in your assigned visible tab.",
          "Start with search or a relevant direct navigation, inspect the most useful pages, and gather evidence that helps the main assistant answer.",
          "If the task is about products, include names, prices when visible, seller/source pages, and tradeoffs.",
          "If the task is about a person, organization, or factual lookup, prefer authoritative and corroborated sources.",
          "Return only the result of your assigned lane with evidence.",
        ].join("\n"),
      });
      const finalObservation = await controller.extractPageInfo(tab.id);

      return {
        title: tab.title || `Research agent ${index + 1}`,
        url: tab.url,
        summary: this.truncateText(result.text, MAX_MODEL_TOOL_OUTPUT_LENGTH),
        evidence: [
          tab.url,
          finalObservation.title ?? "",
          this.truncateText(
            finalObservation.summary ?? "",
            MAX_MODEL_TOOL_OUTPUT_LENGTH,
          ),
        ].filter((item) => item.trim().length > 0),
      };
    } finally {
      controller.closeAgentTab(tab.id, parentId);
    }
  }

  private async processStream(
    textStream: AsyncIterable<string>,
    messageId: string,
  ): Promise<void> {
    let accumulatedText = "";

    const assistantMessage: ModelMessage = {
      role: "assistant",
      content: "",
    };

    const messageIndex = this.messages.length;
    this.messages.push(assistantMessage);

    try {
      for await (const chunk of textStream) {
        accumulatedText += chunk;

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
    } catch (error) {
      if (!accumulatedText.trim()) {
        this.messages.splice(messageIndex, 1);
        this.sendMessagesToRenderer();
      }
      throw error;
    }

    this.messages[messageIndex] = {
      role: "assistant",
      content: accumulatedText,
    };
    this.sendMessagesToRenderer();

    this.sendStreamChunk(messageId, {
      content: accumulatedText,
      isComplete: true,
    });
  }

  private async sendAssistantTextResponse(
    messageId: string,
    content: string,
  ): Promise<void> {
    this.messages.push({
      role: "assistant",
      content,
    });
    this.sendMessagesToRenderer();
    this.sendStreamChunk(messageId, {
      content,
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

  private sendAgentEvent(event: AgentEvent): void {
    this.webContents.send("agent-event", event);
  }

  private sendBlockedAction(event: AgentActionBlocked): void {
    this.webContents.send("agent-action-blocked", event);
  }
}
