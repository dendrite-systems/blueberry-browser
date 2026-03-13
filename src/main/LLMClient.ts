/* eslint-disable @typescript-eslint/no-unused-vars */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { anthropic } from "@ai-sdk/anthropic";
import { openai } from "@ai-sdk/openai";
import { streamText, type CoreMessage, type LanguageModel } from "ai";
import * as dotenv from "dotenv";
import { WebContents } from "electron";
import { join } from "path";
import { z } from "zod";
import { BrowserActionRuntime } from "./llm/BrowserActionRuntime";
import {
  DEFAULT_MODELS,
  DEFAULT_TEMPERATURE,
  MAX_CONTEXT_LENGTH,
  MAX_JOB_HISTORY,
} from "./llm/constants";
import { LLMPlanner } from "./llm/LLMPlanner";
import { VISUAL_RESOLUTION_SCHEMA } from "./llm/schemas";
import type {
  AgentJob,
  AgentStep,
  AgentStepStatus,
  AgentStepType,
  ChatRequest,
  LLMProvider,
  PageContext,
  QueuedAgentJob,
  StreamChunk,
} from "./llm/types";
import type { Window } from "./Window";

export type {
  AgentJob,
  AgentStep,
  AgentStepStatus,
  AgentStepType,
} from "./llm/types";

// Load environment variables from .env file
dotenv.config({ path: join(__dirname, "../../.env") });

let stepCounter = 0;
const nextStepId = (prefix = "step"): string =>
  `${prefix}-${Date.now()}-${++stepCounter}`;

export class LLMClient {
  private readonly webContents: WebContents;
  private window: Window | null = null;
  private readonly provider: LLMProvider;
  private readonly modelName: string;
  private readonly model: LanguageModel | null;
  private readonly planner: LLMPlanner | null;
  private readonly runtime: BrowserActionRuntime;
  private messages: CoreMessage[] = [];

  // Single in-flight job
  private currentJob: QueuedAgentJob | null = null;
  private jobHistory: QueuedAgentJob[] = [];
  private pendingApprovals = new Map<string, (approved: boolean) => void>();

  constructor(webContents: WebContents) {
    this.webContents = webContents;
    this.provider = this.getProvider();
    this.modelName = this.getModelName();
    this.model = this.initializeModel();
    this.planner = this.model ? new LLMPlanner(this.model) : null;
    this.runtime = new BrowserActionRuntime(
      () => this.window,
      () => this.webContents.id,
    );

    this.logInitializationStatus();
  }

  // Set the window reference after construction to avoid circular dependencies
  setWindow(window: Window): void {
    this.window = window;
  }

  async sendChatMessage(request: ChatRequest): Promise<void> {
    if (this.currentJob) {
      const msg =
        "A browser task is already in progress. Please wait until it finishes or decline the current plan.";
      this.messages.push({ role: "assistant", content: msg });
      this.sendMessagesToRenderer();
      this.sendStreamChunk(request.messageId, {
        content: msg,
        isComplete: true,
      });
      return;
    }

    return new Promise((resolve, reject) => {
      const job: QueuedAgentJob = {
        id: `job-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        messageId: request.messageId,
        goal: request.message,
        status: "queued",
        createdAt: Date.now(),
        steps: [],
        resolve,
        reject,
      };

      this.currentJob = job;
      this.jobHistory = [job, ...this.jobHistory].slice(0, MAX_JOB_HISTORY);
      this.broadcastJobs();

      void this.processCurrentJob(job);
    });
  }

  private async processCurrentJob(job: QueuedAgentJob): Promise<void> {
    if (this.currentJob?.id !== job.id) return;

    job.status = "planning";
    this.broadcastJobs();

    try {
      await this.runJob(job);
      job.status = "completed";
      job.resolve();
    } catch (error) {
      console.error("Job failed:", error);
      const isDeclinedError =
        error instanceof Error && error.message.startsWith("DECLINED:");
      const isWarningError =
        error instanceof Error && error.message.startsWith("WARNING:");

      if (isDeclinedError) {
        job.status = "declined";
        job.resolve();
      } else {
        job.status = "failed";
        job.reject(error);
      }

      if (!isWarningError && !isDeclinedError) {
        this.handleStreamError(error, job.messageId);
      }
    } finally {
      this.pendingApprovals.delete(job.id);
      if (this.currentJob?.id === job.id) {
        this.currentJob = null;
      }
      this.broadcastJobs();
      this.clearTaskContext();
    }
  }

  private broadcastJobs(): void {
    this.webContents.send(
      "agent-jobs-updated",
      this.jobHistory.map(
        ({ resolve: _resolve, reject: _reject, ...job }) => job,
      ),
    );
  }

  private broadcastSteps(job: AgentJob): void {
    this.webContents.send("agent-plan", job.steps);
    this.broadcastJobs();
  }

  private async runJob(job: AgentJob): Promise<void> {
    if (!this.model) {
      this.sendErrorMessage(
        job.messageId,
        "LLM service is not configured. Please add your API key to the .env file.",
      );
      return;
    }

    // Push user message
    const initialCtx = await this.captureInitialContextForPlanning();
    if (!initialCtx.screenshot) {
      throw new Error(
        "Could not capture the initial browser screenshot required for action planning.",
      );
    }
    this.messages.push({
      role: "user",
      content: [
        ...(initialCtx.screenshot
          ? [{ type: "image" as const, image: initialCtx.screenshot }]
          : []),
        { type: "text" as const, text: job.goal },
      ],
    });
    this.sendMessagesToRenderer();

    // Check if action is needed
    const needsAction = await this.shouldRunAgent(job.goal, initialCtx);

    if (!needsAction) {
      const msgs = await this.prepareMessagesWithContext({
        message: job.goal,
        messageId: job.messageId,
      });
      await this.streamResponse(msgs, job.messageId);
      return;
    }

    // Build initial plan
    const plan = await this.buildInitialPlan(job.goal, initialCtx);
    if (!plan.length) {
      const msgs = await this.prepareMessagesWithContext({
        message: job.goal,
        messageId: job.messageId,
      });
      await this.streamResponse(msgs, job.messageId);
      return;
    }
    job.steps = plan;
    this.broadcastSteps(job);

    const planPreview = [
      `Proposed browser action plan for: **${job.goal}**`,
      "",
      ...plan.map(
        (step, index) => `${index + 1}. ${step.title} (${step.type})`,
      ),
      "",
      "Approve this plan to execute browser actions, or decline to skip.",
    ].join("\n");

    this.messages.push({ role: "assistant", content: planPreview });
    this.sendMessagesToRenderer();

    job.status = "awaiting_approval";
    this.broadcastJobs();

    const approved = await this.waitForJobApproval(job.id);
    if (!approved) {
      job.status = "declined";
      this.broadcastJobs();

      const declinedSummary = `Plan declined for task: **${job.goal}**`;
      this.messages.push({ role: "assistant", content: declinedSummary });
      this.sendMessagesToRenderer();
      this.sendStreamChunk(job.messageId, {
        content: declinedSummary,
        isComplete: true,
      });
      throw new Error("DECLINED:Plan execution declined by user");
    }

    job.status = "running";
    this.broadcastJobs();

    this.messages.push({
      role: "assistant",
      content: `Planning complete. Starting task: ${job.goal}`,
    });
    this.sendMessagesToRenderer();

    const updateProgress = (currentStep?: AgentStep, note?: string): void => {
      const completedCount = job.steps.filter(
        (s) => s.status === "completed",
      ).length;
      const failedCount = job.steps.filter((s) => s.status === "failed").length;
      const totalCount = job.steps.length;
      const lines = [
        `Running task: ${job.goal}`,
        `Progress: ${completedCount}/${totalCount} completed${failedCount ? `, ${failedCount} failed` : ""}`,
      ];

      if (currentStep) {
        lines.push(
          `Current step: ${currentStep.title} (${currentStep.status})`,
        );
      }

      if (note) {
        lines.push(`Note: ${note}`);
      }

      this.messages.push({
        role: "assistant",
        content: lines.join("\n"),
      });
      this.sendMessagesToRenderer();
    };

    let jobWarningReason: string | undefined;
    let automationTabId = this.window?.activeTab?.id ?? null;
    // Carry the post-step context into the next iteration so we re-use the
    // freshly-captured screenshot from right after the previous step settled,
    // rather than triggering a redundant capture at the top of the next loop.
    let carriedCtx: PageContext | null = null;

    for (const step of plan) {
      automationTabId = this.ensureAutomationTabSelected(automationTabId);

      step.status = "in-progress";
      this.setStepStatus(job, step.id, "in-progress");
      updateProgress(step);

      // Use the screenshot captured right after the previous step settled,
      // or take a fresh one if this is the first step.
      const ctx = carriedCtx ?? (await this.capturePageContext());
      carriedCtx = null;
      let resolvedStep = step;

      if (this.requiresVisualResolution(step) && ctx.screenshot) {
        try {
          const resolution = await this.resolveStepVisually(
            { ...step, type: "click_coordinates" },
            job.goal,
            ctx,
            true,
          );

          if (
            typeof resolution.x === "number" &&
            typeof resolution.y === "number"
          ) {
            resolvedStep = {
              ...step,
              type: "click_coordinates",
              x: resolution.x,
              y: resolution.y,
              selector: undefined,
            };
          }
        } catch (err) {
          console.error("Visual resolution failed:", err);
        }
      }

      try {
        // executeStepWithRetry will verify the page reacted to the action and
        // re-resolve click coordinates via a fresh screenshot if it did not.
        const result = await this.executeStepWithRetry(resolvedStep, job.goal);
        step.status = "completed";
        step.result = result;
        step.error = undefined;
        this.setStepStatus(job, step.id, "completed", result);
        updateProgress(step, result);
        // Capture page state now while the step has settled so the next
        // iteration passes this fresh screenshot to every LLM call immediately.
        carriedCtx = await this.capturePageContext();
        automationTabId = this.window?.activeTab?.id ?? automationTabId;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        step.status = "failed";
        step.error = msg;
        step.result = undefined;
        this.setStepStatus(job, step.id, "failed", undefined, msg);
        updateProgress(step, msg);

        jobWarningReason = `Step failed: ${step.title}`;
        updateProgress(step, `Warning: ${jobWarningReason}`);
        break;
      }

      if (step.type === "done") {
        break;
      }
    }

    // Final summary message
    const completedSteps = job.steps.filter((s) => s.status === "completed");
    const failedSteps = job.steps.filter((s) => s.status === "failed");

    const summary = [
      jobWarningReason
        ? `⚠️ Task stopped with warning: **${job.goal}**`
        : `✅ Task complete: **${job.goal}**`,
      "",
      ...(jobWarningReason ? [`Warning: ${jobWarningReason}`, ""] : []),
      completedSteps.map((s) => `- ✓ ${s.title}: ${s.result ?? ""}`).join("\n"),
      failedSteps.length
        ? `\n**Failed steps:**\n${failedSteps.map((s) => `- ✕ ${s.title}: ${s.error ?? ""}`).join("\n")}`
        : "",
    ]
      .join("\n")
      .trim();

    this.messages.push({ role: "assistant", content: summary });
    this.sendMessagesToRenderer();
    this.sendStreamChunk(job.messageId, { content: summary, isComplete: true });

    if (jobWarningReason) {
      throw new Error(`WARNING:${jobWarningReason}`);
    }
  }

  private async shouldRunAgent(
    goal: string,
    ctx: PageContext,
  ): Promise<boolean> {
    if (!this.planner) return true;
    return this.planner.shouldRunAgent(goal, ctx);
  }

  private async buildInitialPlan(
    goal: string,
    ctx: PageContext,
  ): Promise<AgentStep[]> {
    if (!this.planner) return [];
    return this.planner.buildInitialPlan(goal, ctx, nextStepId);
  }

  private requiresVisualResolution(step: AgentStep): boolean {
    return ["click_coordinates", "click_selector"].includes(step.type);
  }

  private async resolveStepVisually(
    step: AgentStep,
    goal: string,
    ctx: PageContext,
    preferCoordinates?: boolean,
  ): Promise<z.infer<typeof VISUAL_RESOLUTION_SCHEMA>> {
    if (!this.planner) {
      return {
        type: step.type === "type" ? "type" : "click_coordinates",
        x: step.x,
        y: step.y,
        selector: step.selector,
        text: step.text,
        key: step.key,
        targetMatched: false,
        confidence: "low",
        reasoning: "Planner unavailable.",
      };
    }
    return this.planner.resolveStepVisually(step, goal, ctx, preferCoordinates);
  }

  private async executeStep(step: AgentStep): Promise<string> {
    return this.runtime.executeStep(step);
  }

  /**
   * Executes an interactive step and verifies that the page actually reacted.
   * If nothing changes after the click/press/navigate, it takes a fresh screenshot,
   * re-resolves the target visually, and retries up to `maxRetries` times.
   */
  private async executeStepWithRetry(
    step: AgentStep,
    goal: string,
    maxRetries = 1,
  ): Promise<string> {
    const INTERACTIVE_TYPES: AgentStepType[] = [
      "click_coordinates",
      "click_selector",
      "press",
      "open_new_tab",
      "navigate",
    ];
    const isInteractive = INTERACTIVE_TYPES.includes(step.type);

    if (!isInteractive) {
      return this.executeStep(step);
    }

    // Capture baseline page state before action
    const snapshot = await this.runtime.capturePageSnapshot();
    const result = await this.executeStep(step);

    // Wait and check if something changed
    const change = await this.runtime.waitForPageChange(snapshot, {
      timeoutMs: 5000,
    });
    if (change.changed) {
      return `${result} (${change.reason})`;
    }

    if (!["click_coordinates", "click_selector"].includes(step.type)) {
      return result;
    }

    // One simple retry path for click actions: re-resolve coordinates from a fresh screenshot.
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      console.warn(
        `[Click Retry ${attempt}/${maxRetries}] No page change after "${step.title}" — re-resolving via screenshot`,
      );

      // Progressive backoff
      await this.runtime.sleep(700 * attempt);

      // Check again after extended wait (maybe it was just slow)
      const laterChange = await this.runtime.waitForPageChange(snapshot, {
        timeoutMs: 2000,
      });
      if (laterChange.changed) {
        return `${result} (${laterChange.reason}, after extended wait)`;
      }

      if (!this.planner) {
        return result;
      }

      const freshCtx = await this.capturePageContext();
      if (!freshCtx.screenshot) {
        return result;
      }

      try {
        const resolution = await this.resolveStepVisually(
          { ...step, type: "click_coordinates" },
          goal,
          freshCtx,
          true,
        );
        if (
          typeof resolution.x === "number" &&
          typeof resolution.y === "number"
        ) {
          const newSnapshot = await this.runtime.capturePageSnapshot();
          const retryStep: AgentStep = {
            ...step,
            type: "click_coordinates",
            x: resolution.x,
            y: resolution.y,
          };
          const retryResult = await this.executeStep(retryStep);
          const retryChange = await this.runtime.waitForPageChange(
            newSnapshot,
            { timeoutMs: 5000 },
          );
          if (retryChange.changed) {
            return `${retryResult} (${retryChange.reason}, retry)`;
          }
          return retryResult;
        }
      } catch (err) {
        console.warn(`Visual retry failed:`, err);
      }
    }

    return result;
  }

  private setStepStatus(
    job: AgentJob,
    stepId: string,
    status: AgentStepStatus,
    result?: string,
    error?: string,
  ): void {
    job.steps = job.steps.map((s) =>
      s.id === stepId ? { ...s, status, result, error } : s,
    );
    const updated =
      job.steps.find((s) => s.id === stepId) ??
      ({ id: stepId, status, result, error } as any);
    this.webContents.send("agent-step-update", updated);
    this.broadcastSteps(job);
  }

  private async capturePageContext(): Promise<PageContext> {
    return this.runtime.capturePageContext();
  }

  private async captureInitialContextForPlanning(): Promise<PageContext> {
    let context = await this.capturePageContext();
    for (let attempt = 0; attempt < 3 && !context.screenshot; attempt++) {
      await this.sleep(250);
      context = await this.capturePageContext();
    }
    return context;
  }

  private sleep(ms: number): Promise<void> {
    return this.runtime.sleep(ms);
  }

  private clearTaskContext(): void {
    this.webContents.send("agent-plan", []);
  }

  private ensureAutomationTabSelected(tabId: string | null): string | null {
    if (!this.window) return tabId;

    const current = this.window.activeTab;
    if (!current) {
      throw new Error("No active browser tab available for automation.");
    }

    if (!tabId) return current.id;

    if (current.id !== tabId) {
      const switched = this.window.switchActiveTab(tabId);
      if (!switched) {
        // If the original tab no longer exists (e.g. closed or replaced by
        // user action), continue in the currently active tab.
        return current.id;
      }
      return tabId;
    }

    return tabId;
  }

  private truncateText(text: string, maxLength: number): string {
    return text.length <= maxLength
      ? text
      : text.substring(0, maxLength) + "...";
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
        `✅ LLM Client initialized with ${this.provider} provider using model: ${this.modelName}`,
      );
    } else {
      const keyName =
        this.provider === "anthropic" ? "ANTHROPIC_API_KEY" : "OPENAI_API_KEY";
      console.error(
        `❌ LLM Client initialization failed: ${keyName} not found in environment variables.\n` +
          `Please add your API key to the .env file in the project root.`,
      );
    }
  }

  clearMessages(): void {
    const allJobs = this.currentJob
      ? [
          this.currentJob,
          ...this.jobHistory.filter((job) => job.id !== this.currentJob?.id),
        ]
      : [...this.jobHistory];
    for (const job of allJobs) {
      try {
        job.reject(new Error("Chat cleared"));
      } catch {
        // no-op
      }
    }

    for (const resolveApproval of this.pendingApprovals.values()) {
      try {
        resolveApproval(false);
      } catch {
        // no-op
      }
    }
    this.pendingApprovals.clear();

    this.messages = [];
    this.currentJob = null;
    this.jobHistory = [];
    this.sendMessagesToRenderer();
    this.broadcastJobs();
  }

  getMessages(): CoreMessage[] {
    return this.messages;
  }

  getAgentRuns(): AgentJob[] {
    return this.jobHistory.map(
      ({ resolve: _resolve, reject: _reject, ...job }) => job,
    );
  }

  approveJob(jobId: string): boolean {
    const resolver = this.pendingApprovals.get(jobId);
    if (!resolver) return false;
    this.pendingApprovals.delete(jobId);
    resolver(true);
    return true;
  }

  declineJob(jobId: string): boolean {
    const resolver = this.pendingApprovals.get(jobId);
    if (!resolver) return false;
    this.pendingApprovals.delete(jobId);
    resolver(false);
    return true;
  }

  private waitForJobApproval(jobId: string): Promise<boolean> {
    return new Promise((resolve) => {
      this.pendingApprovals.set(jobId, resolve);
    });
  }

  private sendMessagesToRenderer(): void {
    this.webContents.send("chat-messages-updated", this.messages);
  }

  private async prepareMessagesWithContext(
    request: ChatRequest,
  ): Promise<CoreMessage[]> {
    let pageUrl: string | null = null;
    let pageText: string | null = null;
    if (this.window?.activeTab) {
      pageUrl = this.window.activeTab.url;
      try {
        pageText = await this.window.activeTab.getTabText();
      } catch (error: unknown) {
        console.error("Error capturing page text:", error);
      }
    }
    const systemMessage: CoreMessage = {
      role: "system",
      content: this.buildSystemPrompt(pageUrl, pageText),
    };

    const userMessage: CoreMessage = {
      role: "user",
      content: request.message,
    };

    return [systemMessage, userMessage];
  }

  private buildSystemPrompt(
    url: string | null,
    pageText: string | null,
  ): string {
    const parts = [
      "You are a helpful AI assistant integrated into a web browser.",
      "You can analyze and discuss web pages with the user.",
    ];
    if (url) parts.push(`\nCurrent page URL: ${url}`);
    if (pageText)
      parts.push(
        `\nPage content:\n${this.truncateText(pageText, MAX_CONTEXT_LENGTH)}`,
      );
    return parts.join("\n");
  }

  private async streamResponse(
    messages: CoreMessage[],
    messageId: string,
  ): Promise<void> {
    const result = await streamText({
      model: this.model!,
      messages,
      temperature: DEFAULT_TEMPERATURE,
      maxRetries: 3,
    });
    await this.processStream(result.textStream, messageId);
  }

  private async processStream(
    stream: AsyncIterable<any>,
    messageId: string,
  ): Promise<void> {
    let accumulated = "";
    let idx = -1;

    for await (const part of stream) {
      const delta = typeof part === "string" ? part : (part?.textDelta ?? "");
      if (!delta) continue;
      if (idx === -1) {
        idx = this.messages.length;
        this.messages.push({ role: "assistant", content: "" });
      }
      accumulated += delta;
      this.messages[idx] = { role: "assistant", content: accumulated };
      this.sendMessagesToRenderer();
      this.sendStreamChunk(messageId, { content: delta, isComplete: false });
    }

    if (idx !== -1) {
      this.messages[idx] = { role: "assistant", content: accumulated };
      this.sendMessagesToRenderer();
    }

    this.sendStreamChunk(messageId, { content: accumulated, isComplete: true });
  }

  private handleStreamError(error: unknown, messageId: string): void {
    console.error("LLM error:", error);
    this.sendErrorMessage(messageId, this.getErrorMessage(error));
  }

  private getErrorMessage(error: unknown): string {
    if (!(error instanceof Error)) return "An unexpected error occurred.";
    const m = error.message.toLowerCase();
    if (m.includes("401") || m.includes("unauthorized"))
      return "Authentication error: check your API key.";
    if (m.includes("429") || m.includes("rate limit"))
      return "Rate limit exceeded. Try again shortly.";
    if (
      m.includes("network") ||
      m.includes("fetch") ||
      m.includes("econnrefused")
    )
      return "Network error: check your connection.";
    if (m.includes("timeout")) return "Request timeout. Please try again.";
    return "Sorry, I encountered an error. Please try again.";
  }

  private sendErrorMessage(messageId: string, msg: string): void {
    this.sendStreamChunk(messageId, { content: msg, isComplete: true });
  }

  private sendStreamChunk(messageId: string, chunk: StreamChunk): void {
    this.webContents.send("chat-response", {
      messageId,
      content: chunk.content,
      isComplete: chunk.isComplete,
    });
  }
}
