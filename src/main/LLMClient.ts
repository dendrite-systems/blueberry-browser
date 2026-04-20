import { WebContents } from "electron";
import {
  streamText,
  type CoreMessage,
  type LanguageModel,
} from "ai";
import { createOpenAI, openai } from "@ai-sdk/openai";
import { anthropic } from "@ai-sdk/anthropic";
import * as dotenv from "dotenv";
import { join } from "path";
import type { Window } from "./Window";
import type {
  WorkspaceArtifact,
  WorkspaceAttachment,
  WorkspaceEvent,
} from "./agentTypes";

dotenv.config({ path: join(__dirname, "../../.env") });

interface ChatRequest {
  message: string;
  messageId: string;
}

type LLMProvider = "openai" | "anthropic";

const DEFAULT_MODELS: Record<LLMProvider, string> = {
  openai: "gpt-4o-mini",
  anthropic: "claude-3-5-sonnet-20241022",
};

const MAX_PAGE_TEXT_LENGTH = 5000;

interface ChatSnapshot {
  messages: CoreMessage[];
  events: WorkspaceEvent[];
  artifacts: WorkspaceArtifact[];
  attachments: WorkspaceAttachment[];
}

interface SandboxInput {
  code: string | null;
  userRequest: string;
  pageUrl: string | null;
  pageText: string | null;
  pageHtml: string | null;
  extractedData: Record<string, unknown>;
  pastedText: string | null;
  attachments: Array<{
    name: string;
    mimeType: string;
    content: string;
    size: number;
  }>;
}

interface SandboxExecutionResult {
  logs: string[];
  result: unknown;
  error: string | null;
}

interface WorkspaceStartResponse {
  shouldRunSandbox: boolean;
  sandboxInput: SandboxInput | null;
}

interface PageAnalysis {
  url: string | null;
  text: string | null;
  html: string | null;
  links: Array<{ text: string; href: string }>;
  headings: Array<{ level: string; text: string }>;
  forms: Array<{ action: string; method: string; fieldCount: number }>;
}

export class LLMClient {
  private readonly webContents: WebContents;
  private window: Window | null = null;
  private readonly provider: LLMProvider;
  private readonly modelName: string;
  private readonly providerBaseUrl: string | null;
  private readonly model: LanguageModel | null;
  private messages: CoreMessage[] = [];
  private events: WorkspaceEvent[] = [];
  private artifacts: WorkspaceArtifact[] = [];
  private attachments: WorkspaceAttachment[] = [];
  private pendingRequest:
    | {
        userContent: string;
        pageAnalysis: PageAnalysis;
      }
    | null = null;

  constructor(webContents: WebContents) {
    this.webContents = webContents;
    this.provider = this.getProvider();
    this.modelName = this.getModelName();
    this.providerBaseUrl = this.getProviderBaseUrl();
    this.model = this.initializeModel();

    this.logInitializationStatus();
  }

  setWindow(window: Window): void {
    this.window = window;
  }

  async beginChatMessage(request: ChatRequest): Promise<WorkspaceStartResponse> {
    const userContent = request.message.trim();
    const userMessage: CoreMessage = {
      role: "user",
      content: userContent,
    };

    this.messages.push(userMessage);
    this.resetWorkspaceState();
    this.pushEvent("status", "Workspace started", "Preparing workspace inputs.");
    this.sendSnapshot();

    const requestedCode = this.extractCodeBlock(userContent);
    const attachmentFocused = this.shouldFocusAttachments(userContent);
    const wantsLinks = this.matchesAny(userContent, [
      "link",
      "url",
      "href",
    ]);
    const wantsHeadings = this.matchesAny(userContent, [
      "heading",
      "title",
      "outline",
    ]);
    const wantsForms = this.matchesAny(userContent, [
      "form",
      "input",
      "field",
    ]);
    const wantsSandbox =
      requestedCode !== null ||
      this.matchesAny(userContent, [
        "csv",
        "json",
        "analy",
        "transform",
        "summarize",
        "count",
        "table",
        "dataset",
        "script",
        "file",
        "attachment",
        "document",
        "markdown",
      ]);
    const shouldUsePageTool =
      !attachmentFocused ||
      wantsLinks ||
      wantsHeadings ||
      wantsForms ||
      this.matchesAny(userContent, [
        "page",
        "webpage",
        "website",
        "site",
        "tab",
        "current page",
      ]);

    const pageAnalysis = shouldUsePageTool
      ? await this.collectPageAnalysis()
      : this.createEmptyPageAnalysis();

    if (shouldUsePageTool) {
      this.pushEvent(
        "tool_result",
        "Page snapshot ready",
        this.describePageAnalysis(pageAnalysis)
      );
    } else {
      this.pushEvent(
        "tool_result",
        "Attachment-focused request",
        "Skipping page tool because the request is centered on attached files."
      );
    }

    const extractedData: Record<string, unknown> = {};

    if (wantsLinks && pageAnalysis.links.length > 0) {
      extractedData.links = pageAnalysis.links;
      this.pushArtifact("json", "Detected links", pageAnalysis.links);
      this.pushEvent(
        "tool_result",
        "Link extraction",
        `Captured ${pageAnalysis.links.length} links from the active tab.`
      );
    }

    if (wantsHeadings && pageAnalysis.headings.length > 0) {
      extractedData.headings = pageAnalysis.headings;
      this.pushArtifact("json", "Detected headings", pageAnalysis.headings);
      this.pushEvent(
        "tool_result",
        "Heading extraction",
        `Captured ${pageAnalysis.headings.length} headings from the active tab.`
      );
    }

    if (wantsForms && pageAnalysis.forms.length > 0) {
      extractedData.forms = pageAnalysis.forms;
      this.pushArtifact("json", "Detected forms", pageAnalysis.forms);
      this.pushEvent(
        "tool_result",
        "Form extraction",
        `Captured ${pageAnalysis.forms.length} form summaries from the active tab.`
      );
    }

    this.pendingRequest = {
      userContent,
      pageAnalysis,
    };

    if (!wantsSandbox) {
      return {
        shouldRunSandbox: false,
        sandboxInput: null,
      };
    }

    this.pushEvent(
      "tool_start",
      "Sandbox execution",
      requestedCode
        ? "Running user-provided JavaScript against explicit workspace inputs."
        : "Running the built-in browser sandbox analyzer."
    );

    return {
      shouldRunSandbox: true,
      sandboxInput: {
        code: requestedCode,
        userRequest: userContent,
        pageUrl: pageAnalysis.url,
        pageText: pageAnalysis.text,
        pageHtml: pageAnalysis.html,
        extractedData,
        pastedText: this.extractPastedText(userContent),
        attachments: this.attachments.map((file) => ({
          name: file.name,
          mimeType: file.mimeType,
          content: file.content,
          size: file.size,
        })),
      },
    };
  }

  applySandboxResult(sandboxResult: SandboxExecutionResult): void {
    if (sandboxResult.error) {
      this.pushEvent("error", "Sandbox execution failed", sandboxResult.error);
      return;
    }

    this.pushEvent(
      "tool_result",
      "Sandbox execution complete",
      this.describeSandboxResult(sandboxResult.result, sandboxResult.logs)
    );

    this.addSandboxArtifacts(sandboxResult.result, sandboxResult.logs);
  }

  async completeChatMessage(messageId: string): Promise<void> {
    if (!this.pendingRequest) {
      this.sendErrorMessage(messageId, "Workspace state is missing.");
      return;
    }

    const { userContent, pageAnalysis } = this.pendingRequest;

    try {
      const assistantReply = this.model
        ? await this.generateModelReply(userContent, pageAnalysis)
        : this.buildFallbackReply(userContent, pageAnalysis);

      await this.streamAssistantReply(assistantReply, messageId);
      this.pushEvent("final", "Workspace complete", "Final response is ready.");
      this.sendSnapshot();
    } catch (error) {
      const detail =
        error instanceof Error ? error.message : "Unexpected workspace error.";
      this.pushEvent("error", "Workspace failed", detail);
      this.sendErrorMessage(messageId, `Workspace failed: ${detail}`);
      this.sendSnapshot();
    } finally {
      this.pendingRequest = null;
    }
  }

  clearMessages(): void {
    this.messages = [];
    this.events = [];
    this.artifacts = [];
    this.attachments = [];
    this.pendingRequest = null;
    this.sendSnapshot();
  }

  getSnapshot(): ChatSnapshot {
    return {
      messages: this.messages,
      events: this.events,
      artifacts: this.artifacts,
      attachments: this.attachments,
    };
  }

  setAttachments(attachments: WorkspaceAttachment[]): void {
    this.attachments = attachments;
    this.pushEvent(
      "status",
      "Attachments updated",
      attachments.length > 0
        ? `${attachments.length} file(s) attached to this workspace.`
        : "No files attached."
    );
  }

  private getProvider(): LLMProvider {
    const provider = process.env.LLM_PROVIDER?.toLowerCase();
    if (provider === "anthropic") return "anthropic";
    return "openai";
  }

  private getModelName(): string {
    return process.env.LLM_MODEL || DEFAULT_MODELS[this.provider];
  }

  private getProviderBaseUrl(): string | null {
    if (this.provider !== "openai") {
      return null;
    }

    return (
      process.env.OPENAI_BASE_URL ||
      process.env.OPENAI_API_BASE_URL ||
      process.env.LLM_BASE_URL ||
      null
    );
  }

  private initializeModel(): LanguageModel | null {
    const apiKey = this.getApiKey();
    if (!apiKey) return null;

    switch (this.provider) {
      case "anthropic":
        return anthropic(this.modelName);
      case "openai":
        if (this.providerBaseUrl) {
          const provider = createOpenAI({
            baseURL: this.providerBaseUrl,
            apiKey: apiKey || "not-needed",
            name: process.env.OPENAI_PROVIDER_NAME || "openai-compatible",
          });
          return provider.chat(this.modelName);
        }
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
        `✅ Workspace client initialized with ${this.provider} provider using model: ${this.modelName}` +
          (this.providerBaseUrl ? ` via ${this.providerBaseUrl}` : "")
      );
    } else {
      const keyName =
        this.provider === "anthropic" ? "ANTHROPIC_API_KEY" : "OPENAI_API_KEY";
      console.error(
        `❌ Workspace client initialization failed: ${keyName} not found in environment variables.\n` +
          `The live workspace will use a local fallback response until an API key is added.`
      );
    }
  }

  private resetWorkspaceState(): void {
    this.events = [];
    this.artifacts = [];
  }

  private sendSnapshot(): void {
    this.webContents.send("chat-state-updated", this.getSnapshot());
  }

  private pushEvent(
    type: WorkspaceEvent["type"],
    label: string,
    detail?: string
  ): void {
    this.events.push({
      id: `event-${Date.now()}-${this.events.length}`,
      type,
      label,
      detail,
      timestamp: Date.now(),
    });
    this.sendSnapshot();
  }

  private pushArtifact(
    kind: WorkspaceArtifact["kind"],
    title: string,
    value: unknown
  ): void {
    const content =
      typeof value === "string" ? value : JSON.stringify(value, null, 2);

    this.artifacts.push({
      id: `artifact-${Date.now()}-${this.artifacts.length}`,
      kind,
      title,
      content,
    });
    this.events.push({
      id: `event-${Date.now()}-${this.events.length}`,
      type: "artifact",
      label: `Artifact ready: ${title}`,
      detail: `${kind.toUpperCase()} output added to the workspace.`,
      timestamp: Date.now(),
    });
    this.sendSnapshot();
  }

  private async collectPageAnalysis(): Promise<PageAnalysis> {
    const activeTab = this.window?.activeTab;
    if (!activeTab) {
      return this.createEmptyPageAnalysis();
    }

    this.pushEvent("tool_start", "Read active tab", activeTab.url);

    const [text, html, links, headings, forms] = await Promise.all([
      activeTab.getTabText().catch(() => null),
      activeTab.getTabHtml().catch(() => null),
      activeTab.getLinks().catch(() => []),
      activeTab.getHeadings().catch(() => []),
      activeTab.getForms().catch(() => []),
    ]);

    return {
      url: activeTab.url,
      text,
      html,
      links,
      headings,
      forms,
    };
  }

  private createEmptyPageAnalysis(): PageAnalysis {
    return {
      url: null,
      text: null,
      html: null,
      links: [],
      headings: [],
      forms: [],
    };
  }

  private describePageAnalysis(pageAnalysis: PageAnalysis): string {
    const textPreview = pageAnalysis.text
      ? this.truncateText(pageAnalysis.text, 180)
      : "No page text available.";

    return [
      pageAnalysis.url ? `URL: ${pageAnalysis.url}` : "No active tab URL.",
      `Links: ${pageAnalysis.links.length}`,
      `Headings: ${pageAnalysis.headings.length}`,
      `Forms: ${pageAnalysis.forms.length}`,
      `Preview: ${textPreview}`,
    ].join("\n");
  }

  private extractCodeBlock(message: string): string | null {
    const match = message.match(/```(?:js|javascript)?\n([\s\S]*?)```/i);
    return match?.[1]?.trim() || null;
  }

  private extractPastedText(message: string): string | null {
    const withoutCode = message.replace(/```[\s\S]*?```/g, "").trim();
    const lines = withoutCode
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);

    if (lines.length <= 1) {
      return null;
    }

    return lines.slice(1).join("\n");
  }

  private matchesAny(message: string, patterns: string[]): boolean {
    const normalized = message.toLowerCase();
    return patterns.some((pattern) => normalized.includes(pattern));
  }

  private describeSandboxResult(result: unknown, logs: string[]): string {
    const parts: string[] = [];

    if (result && typeof result === "object" && "summary" in result) {
      const summary = (result as { summary?: unknown }).summary;
      if (typeof summary === "string" && summary.trim()) {
        parts.push(summary.trim());
      }
    }

    if (logs.length > 0) {
      parts.push(`Logs: ${logs.join(" | ")}`);
    }

    if (parts.length === 0) {
      parts.push("Sandbox returned a result without summary text.");
    }

    return parts.join("\n");
  }

  private addSandboxArtifacts(result: unknown, logs: string[]): void {
    if (!result || typeof result !== "object") {
      if (result !== null && result !== undefined) {
        this.pushArtifact("text", "Sandbox result", String(result));
      }
      return;
    }

    const typedResult = result as {
      summary?: unknown;
      text?: unknown;
      json?: unknown;
      csv?: unknown;
    };

    if (typeof typedResult.summary === "string" && typedResult.summary.trim()) {
      this.pushArtifact("text", "Sandbox summary", typedResult.summary);
    }

    if (typeof typedResult.text === "string" && typedResult.text.trim()) {
      this.pushArtifact("text", "Sandbox text output", typedResult.text);
    }

    if (typedResult.json !== undefined) {
      this.pushArtifact("json", "Sandbox JSON output", typedResult.json);
    }

    if (typeof typedResult.csv === "string" && typedResult.csv.trim()) {
      this.pushArtifact("csv", "Sandbox CSV output", typedResult.csv);
    }

    if (logs.length > 0) {
      this.pushArtifact("text", "Sandbox logs", logs.join("\n"));
    }
  }

  private async generateModelReply(
    userMessage: string,
    pageAnalysis: PageAnalysis
  ): Promise<string> {
    if (!this.model) {
      return this.buildFallbackReply(userMessage, pageAnalysis);
    }

    this.pushEvent(
      "tool_start",
      "Model synthesis",
      "Preparing the final answer from workspace context."
    );

    const attachmentFocused = this.shouldFocusAttachments(userMessage);
    const screenshot = attachmentFocused ? null : await this.captureScreenshot();
    const prompt = this.buildAssistantPrompt(userMessage, pageAnalysis);
    const userContent = screenshot
      ? [
          { type: "image" as const, image: screenshot },
          { type: "text" as const, text: prompt },
        ]
      : prompt;

    const messages: CoreMessage[] = [
      {
        role: "system",
        content: [
          "You are Blueberry Workspace, a concise browser-native agent.",
          "Use the supplied tool outputs and artifacts to answer directly.",
          "When artifacts exist, mention the most useful ones and what they contain.",
          "If attached files are present and the user asks about a file, document, markdown, csv, json, or attachment, prioritize attached file contents over the current webpage.",
          "Do not say a file is not visible in the screenshot if file contents are provided in the prompt.",
          "Keep responses brief and practical.",
        ].join("\n"),
      },
      ...this.messages.slice(-6),
      {
        role: "user",
        content: userContent,
      },
    ];

    const result = await streamText({
      model: this.model,
      messages,
      temperature: 0.2,
      maxRetries: 2,
    });

    let reply = "";
    for await (const chunk of result.textStream) {
      reply += chunk;
    }

    return reply.trim() || this.buildFallbackReply(userMessage, pageAnalysis);
  }

  private buildAssistantPrompt(
    userMessage: string,
    pageAnalysis: PageAnalysis
  ): string {
    const attachmentFocused = this.shouldFocusAttachments(userMessage);
    const attachmentSummary =
      this.attachments.length > 0
        ? this.attachments
            .map(
              (file) =>
                `${file.name} (${file.mimeType}, ${file.size} bytes)\n${this.truncateText(
                  file.content,
                  1200
                )}`
            )
            .join("\n\n")
        : "No attached files.";

    const artifactSummary =
      this.artifacts.length > 0
        ? this.artifacts
            .map(
              (artifact) =>
                `${artifact.title} (${artifact.kind}): ${this.truncateText(
                  artifact.content,
                  500
                )}`
            )
            .join("\n\n")
        : "No artifacts were produced.";

    const eventSummary = this.events
      .map((event) =>
        [event.label, event.detail].filter(Boolean).join(": ")
      )
      .join("\n");

    return [
      `User request:\n${userMessage}`,
      attachmentFocused
        ? "\nPrimary source to answer from:\nAttached file contents first. Use webpage context only as secondary context."
        : "\nPrimary source to answer from:\nCurrent webpage first, then attached files if relevant.",
      pageAnalysis.url ? `\nCurrent page URL:\n${pageAnalysis.url}` : "",
      `\nCurrent page text:\n${this.truncateText(
        pageAnalysis.text || "No page text available.",
        MAX_PAGE_TEXT_LENGTH
      )}`,
      `\nAttached files:\n${attachmentSummary}`,
      `\nWorkspace events:\n${eventSummary || "No workspace events."}`,
      `\nArtifacts:\n${artifactSummary}`,
    ].join("\n");
  }

  private shouldFocusAttachments(message: string): boolean {
    if (this.attachments.length === 0) {
      return false;
    }

    return this.matchesAny(message, [
      "file",
      "document",
      "attachment",
      ".md",
      ".txt",
      ".json",
      ".csv",
      "markdown",
      "summarize",
      "summary",
      "analy",
      "guideline",
      "uploaded",
    ]);
  }

  private buildFallbackReply(
    userMessage: string,
    pageAnalysis: PageAnalysis
  ): string {
    const lines = [
      "Workspace run finished without a configured model.",
      `Request: ${userMessage}`,
    ];

    if (pageAnalysis.url) {
      lines.push(`Active page: ${pageAnalysis.url}`);
    }

    if (pageAnalysis.links.length > 0) {
      lines.push(`Captured ${pageAnalysis.links.length} links.`);
    }

    if (pageAnalysis.headings.length > 0) {
      lines.push(`Captured ${pageAnalysis.headings.length} headings.`);
    }

    if (this.artifacts.length > 0) {
      lines.push(
        `Generated artifacts: ${this.artifacts
          .map((artifact) => artifact.title)
          .join(", ")}`
      );
    }

    if (this.attachments.length > 0) {
      lines.push(
        `Attached files: ${this.attachments
          .map((attachment) => attachment.name)
          .join(", ")}`
      );
    }

    lines.push(
      "Add an OpenAI or Anthropic API key to `.env` for a synthesized final answer."
    );

    return lines.join("\n");
  }

  private async captureScreenshot(): Promise<string | null> {
    const activeTab = this.window?.activeTab;
    if (!activeTab) {
      return null;
    }

    try {
      return (await activeTab.screenshot()).toDataURL();
    } catch {
      return null;
    }
  }

  private async streamAssistantReply(
    reply: string,
    messageId: string
  ): Promise<void> {
    const assistantMessage: CoreMessage = {
      role: "assistant",
      content: "",
    };

    const messageIndex = this.messages.length;
    this.messages.push(assistantMessage);
    this.sendSnapshot();

    let accumulatedText = "";
    for (const char of reply || "No response generated.") {
      accumulatedText += char;
      this.messages[messageIndex] = {
        role: "assistant",
        content: accumulatedText,
      };
      this.sendSnapshot();
      this.sendStreamChunk(messageId, char, false);
      await this.delay(4);
    }

    this.messages[messageIndex] = {
      role: "assistant",
      content: accumulatedText,
    };
    this.sendSnapshot();
    this.sendStreamChunk(messageId, accumulatedText, true);
  }

  private sendErrorMessage(messageId: string, errorMessage: string): void {
    this.sendStreamChunk(messageId, errorMessage, true);
  }

  private sendStreamChunk(
    messageId: string,
    content: string,
    isComplete: boolean
  ): void {
    this.webContents.send("chat-response", {
      messageId,
      content,
      isComplete,
    });
  }

  private truncateText(text: string, maxLength: number): string {
    if (text.length <= maxLength) {
      return text;
    }

    return `${text.slice(0, maxLength)}...`;
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
