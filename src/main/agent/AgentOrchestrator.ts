import { dialog, WebContents } from "electron";
import { generateText, type CoreMessage, type LanguageModel } from "ai";
import { anthropic } from "@ai-sdk/anthropic";
import * as dotenv from "dotenv";
import { writeFileSync } from "fs";
import { join } from "path";
import type {
  ActionResult,
  AgentAction,
  AgentActionKind,
  AgentMilestone,
  ApprovalRequest,
  ExtractedDataset,
  PageState,
  PilotExportRequest,
  PilotExportResult,
  TraceRun,
} from "../../shared/agent";
import type { Window } from "../Window";
import { ActionRuntime } from "./ActionRuntime";
import { AutomationCompiler } from "./AutomationCompiler";
import { createId, nowIso } from "./ids";
import { PageWorldModel } from "./PageWorldModel";
import { TraceStore } from "./TraceStore";

dotenv.config({ path: join(__dirname, "../../.env") });

interface PilotDecision {
  status: string;
  thought: string;
  plan: string[];
  milestones: AgentMilestone[];
  action: Omit<AgentAction, "id" | "safetyLevel"> & {
    id?: string;
    safetyLevel?: AgentAction["safetyLevel"];
  };
}

type ApprovalResolution = "approved" | "rejected";
type RunUpdateListener = (run: TraceRun) => void;

const DEFAULT_MODEL = "claude-sonnet-4-0";
const MAX_STEPS = 15;
const MAX_RUN_MS = 3 * 60 * 1000;
const OBSERVE_TIMEOUT_MS = 12_000;
const DECISION_TIMEOUT_MS = 45_000;
const ACTION_TIMEOUT_MS = 25_000;
const REPEATED_ACTION_LIMIT = 3;
const RECENT_HISTORY_LIMIT = 8;
const ALLOWED_ACTION_KINDS = new Set<AgentActionKind>([
  "navigate",
  "click",
  "type",
  "select",
  "press",
  "scroll",
  "wait",
  "extract",
  "download",
  "upload",
  "openTab",
  "switchTab",
  "inspectElement",
  "runPageScript",
  "askUser",
  "confirmRiskyAction",
  "finish",
]);

export class AgentOrchestrator {
  private readonly worldModel = new PageWorldModel();
  private readonly traceStore = new TraceStore();
  private readonly runtime: ActionRuntime;
  private readonly compiler = new AutomationCompiler();
  private readonly model: LanguageModel | null;
  private abortController: AbortController | null = null;
  private paused = false;
  private approvalResolver: ((resolution: ApprovalResolution) => void) | null =
    null;
  private activeApproval: ApprovalRequest | null = null;
  private runCompletionResolver: ((run: TraceRun | null) => void) | null = null;
  private runUpdateListener: RunUpdateListener | null = null;

  constructor(
    private readonly mainWindow: Window,
    private readonly sidebarContents: WebContents,
  ) {
    this.runtime = new ActionRuntime(mainWindow);
    this.model = this.initializeModel();
  }

  startRun(goal: string): TraceRun {
    if (this.abortController) {
      this.stopRun();
    }

    const run = this.traceStore.startRun(goal);
    this.abortController = new AbortController();
    this.paused = false;
    this.emitRun();

    void this.runLoop(goal, this.abortController.signal);
    return run;
  }

  async startRunAndWait(
    goal: string,
    onUpdate?: RunUpdateListener,
  ): Promise<TraceRun | null> {
    const run = this.startRun(goal);
    this.runUpdateListener = onUpdate ?? null;
    onUpdate?.(run);

    return await new Promise<TraceRun | null>((resolve) => {
      this.runCompletionResolver = resolve;

      const currentRun = this.traceStore.getCurrentRun();
      if (
        currentRun?.id === run.id &&
        ["completed", "failed", "stopped"].includes(currentRun.status)
      ) {
        this.resolveRunCompletion(currentRun);
      }
    });
  }

  pauseRun(): TraceRun | null {
    this.paused = true;
    const run = this.traceStore.setStatus("paused", "Paused");
    this.emitRun();
    return run;
  }

  resumeRun(): TraceRun | null {
    this.paused = false;
    const run = this.traceStore.setStatus("running", "Resuming Pilot");
    this.emitRun();
    return run;
  }

  stopRun(): TraceRun | null {
    this.abortController?.abort();
    this.abortController = null;
    this.approvalResolver?.("rejected");
    this.approvalResolver = null;
    this.activeApproval = null;
    const run = this.traceStore.setStatus("stopped", "Stopped");
    this.emitRun();
    this.resolveRunCompletion(run);
    return run;
  }

  approveAction(): TraceRun | null {
    this.traceStore.addEvent({
      type: "approval-resolved",
      title: "Action approved",
      detail: this.activeApproval?.action.label || "Approved",
      action: this.activeApproval?.action,
    });
    this.approvalResolver?.("approved");
    this.approvalResolver = null;
    this.activeApproval = null;
    const run = this.traceStore.setStatus("running", "Continuing");
    this.emitRun();
    return run;
  }

  rejectAction(): TraceRun | null {
    this.traceStore.addEvent({
      type: "approval-resolved",
      title: "Action rejected",
      detail: this.activeApproval?.action.label || "Rejected",
      action: this.activeApproval?.action,
    });
    this.approvalResolver?.("rejected");
    this.approvalResolver = null;
    this.activeApproval = null;
    const run = this.traceStore.setStatus("running", "Choosing another route");
    this.emitRun();
    return run;
  }

  getCurrentRun(): TraceRun | null {
    return this.traceStore.getCurrentRun();
  }

  async exportArtifact(
    request: PilotExportRequest,
  ): Promise<PilotExportResult> {
    const run = this.traceStore.getCurrentRun();
    if (!run) {
      return { ok: false, filePath: null, message: "No Pilot run to export." };
    }

    const artifacts =
      run.artifacts.length > 0 ? run.artifacts : this.compiler.compile(run);
    const artifact =
      artifacts.find((item) => item.id === request.artifactId) ??
      artifacts.find((item) => item.kind === request.kind) ??
      artifacts[0];

    if (!artifact) {
      return {
        ok: false,
        filePath: null,
        message: "No artifact is available.",
      };
    }

    const result = await dialog.showSaveDialog({
      title: `Export ${artifact.title}`,
      defaultPath: artifact.filename,
      filters: [
        {
          name: artifact.title,
          extensions: [artifact.filename.split(".").pop() || "txt"],
        },
      ],
    });

    if (result.canceled || !result.filePath) {
      return { ok: false, filePath: null, message: "Export canceled." };
    }

    writeFileSync(result.filePath, artifact.content, "utf-8");
    return {
      ok: true,
      filePath: result.filePath,
      message: `Exported ${artifact.title}.`,
    };
  }

  private async runLoop(goal: string, signal: AbortSignal): Promise<void> {
    let lastResult: ActionResult | null = null;
    const runStartedAt = Date.now();
    const recentActionSignatures: string[] = [];

    try {
      if (!this.model) {
        throw new Error(
          "Pilot needs ANTHROPIC_API_KEY in .env before it can run.",
        );
      }

      for (let step = 0; step < MAX_STEPS; step += 1) {
        if (signal.aborted) return;
        await this.waitWhilePaused(signal);
        if (Date.now() - runStartedAt > MAX_RUN_MS) {
          this.finishRun(
            "Stopped after the run time limit. I saved the trace and generated automation artifacts.",
          );
          return;
        }

        const tab = this.mainWindow.activeTab;
        if (!tab) throw new Error("No active tab is available.");

        const pageState = await this.withTimeout(
          this.worldModel.observe(tab, lastResult),
          OBSERVE_TIMEOUT_MS,
          "Timed out while observing the page.",
          signal,
        );
        this.traceStore.addPageState(pageState);
        this.emitRun();

        const decision = await this.decide(goal, step, pageState, signal);
        this.traceStore.updatePlan(decision.plan, decision.milestones);
        this.emitRun();

        const proposedAction = this.toAction(decision.action, decision.thought);
        const action = this.runtime.enrichAction(proposedAction, pageState);
        const repetitionMessage = this.detectRepetition(
          action,
          pageState,
          recentActionSignatures,
        );
        if (repetitionMessage) {
          const finishAction = this.toAction(
            {
              kind: "finish",
              label: "Finish: repeated action detected",
              why: repetitionMessage,
            },
            repetitionMessage,
          );
          this.traceStore.addAction(finishAction);
          const result = await this.runtime.execute(finishAction, pageState);
          this.traceStore.addResult(result);
          this.finishRun(repetitionMessage);
          return;
        }

        this.traceStore.addAction(action);
        this.emitRun();

        if (action.kind === "finish") {
          const result = await this.runtime.execute(action, pageState);
          this.traceStore.addResult(result);
          this.finishRun();
          return;
        }

        if (this.runtime.needsApproval(action)) {
          const approved = await this.requestApproval(action, signal);
          if (!approved) {
            lastResult = {
              actionId: action.id,
              ok: false,
              message: "User rejected the action.",
              completedAt: nowIso(),
              safetyLevel: action.safetyLevel,
              error: "Rejected by user",
            };
            this.traceStore.addResult(lastResult);
            this.rememberActionSignature(
              recentActionSignatures,
              action,
              pageState,
            );
            this.emitRun();
            continue;
          }
        }

        const result = await this.withTimeout(
          this.runtime.execute(action, pageState),
          ACTION_TIMEOUT_MS,
          `Action timed out: ${action.label}`,
          signal,
        );
        lastResult = result;
        this.traceStore.addResult(result);
        this.rememberActionSignature(recentActionSignatures, action, pageState);

        if (this.isExtractedDataset(result.data)) {
          const quality = this.evaluateExtractedDataset(goal, result.data);
          if (quality.acceptable) {
            this.traceStore.addExtractedData(result.data);
            this.emitRun();
            this.finishRun(
              `Extracted ${result.data.rows.length} useful results for the current goal.`,
            );
            return;
          }

          const insufficientEvidenceResult: ActionResult = {
            ...result,
            ok: false,
            data: undefined,
            message: quality.message,
            error: quality.message,
          };
          lastResult = insufficientEvidenceResult;
          this.traceStore.addResult(insufficientEvidenceResult);
        }

        this.emitRun();
      }

      this.finishRun(
        "Reached the step limit. I saved the trace and generated automation artifacts.",
      );
    } catch (error) {
      if (signal.aborted) return;
      this.traceStore.setError(
        error instanceof Error ? error.message : "Pilot failed.",
      );
      this.emitRun();
      this.resolveRunCompletion(this.traceStore.getCurrentRun());
    } finally {
      this.abortController = null;
    }
  }

  private async decide(
    goal: string,
    step: number,
    pageState: PageState,
    signal: AbortSignal,
  ): Promise<PilotDecision> {
    const run = this.traceStore.getCurrentRun();
    const recentHistory = this.recentHistory(run);
    const messages: CoreMessage[] = [
      {
        role: "system",
        content: [
          "You are Blueberry Pilot, a guarded browser agent.",
          "Return only compact JSON. Do not wrap it in markdown.",
          "Choose exactly one next action from the provided action contract.",
          "Prefer extract when the page visibly contains the information needed by the goal.",
          "Use finish when the goal is complete or blocked.",
          "Do not repeat the same action on the same target after it already succeeded unless the page visibly changed.",
          "If two attempts at the same action fail, choose a different action, ask the user, or finish as blocked.",
          "Sensitive or dangerous actions may be proposed, but the browser will ask the user first.",
        ].join("\n"),
      },
      {
        role: "user",
        content: JSON.stringify({
          goal,
          step,
          page: {
            url: pageState.url,
            title: pageState.title,
            text: pageState.visibleTextSummary.slice(0, 3500),
            elements: pageState.elements.slice(0, 80).map((element) => ({
              id: element.id,
              role: element.role,
              tagName: element.tagName,
              name: element.name,
              text: element.text,
              placeholder: element.placeholder,
              selector: element.selector,
              safetyLevel: element.safetyLevel,
            })),
            tables: pageState.tables,
            loginHints: pageState.loginHints,
            lastActionResult: pageState.lastActionResult,
          },
          recentHistory,
          guardrails: {
            repeatedActionLimit: REPEATED_ACTION_LIMIT,
            guidance:
              "Avoid loops. If recentHistory shows repeated successful actions with no progress, extract available data or finish with a blocked reason.",
          },
          responseShape: {
            status: "short visible status",
            thought: "why this action is next",
            plan: ["3 to 5 short steps"],
            milestones: [
              {
                id: "m1",
                label: "Find the relevant data",
                status: "running|pending|completed|failed",
                evidence: "optional",
              },
            ],
            action: {
              kind: "navigate|click|type|press|scroll|wait|extract|openTab|switchTab|inspectElement|runPageScript|askUser|confirmRiskyAction|finish",
              label: "short user-visible action label",
              why: "why this action helps",
              targetElementId: "element id when acting on an element",
              selector: "selector when available",
              url: "for navigate/openTab",
              text: "for type",
              key: "for press, e.g. Enter",
              direction: "up|down|left|right",
              amount: "number for wait ms or scroll px",
              extractionGoal: "for extract",
              safetyLevel: "safe|medium|sensitive|dangerous",
            },
          },
        }),
      },
    ];

    const decisionSignal = this.timeoutSignal(signal, DECISION_TIMEOUT_MS);
    try {
      const result = await generateText({
        model: this.model as LanguageModel,
        messages,
        temperature: 0.1,
        maxRetries: 1,
        abortSignal: decisionSignal.signal,
      });

      return this.parseDecision(result.text);
    } finally {
      decisionSignal.dispose();
    }
  }

  private parseDecision(text: string): PilotDecision {
    const trimmed = text.trim();
    const jsonText = trimmed.startsWith("```")
      ? trimmed
          .replace(/^```(?:json)?/i, "")
          .replace(/```$/i, "")
          .trim()
      : trimmed;
    const parsed = JSON.parse(jsonText) as Partial<PilotDecision>;

    return {
      status: parsed.status || "Working",
      thought: parsed.thought || "Continue toward the goal.",
      plan: Array.isArray(parsed.plan)
        ? parsed.plan.slice(0, 5)
        : ["Observe", "Act", "Verify"],
      milestones: Array.isArray(parsed.milestones)
        ? parsed.milestones.slice(0, 6)
        : [],
      action: parsed.action || {
        kind: "finish",
        label: "Finish",
        why: "No next action was provided.",
      },
    };
  }

  private toAction(
    action: PilotDecision["action"],
    fallbackWhy: string,
  ): AgentAction {
    const kind = this.isActionKind(action.kind) ? action.kind : "finish";
    const amount =
      typeof action.amount === "number"
        ? action.amount
        : typeof action.amount === "string"
          ? Number(action.amount)
          : undefined;

    return {
      id: action.id || createId("action"),
      kind,
      label: action.label || kind,
      why:
        kind === action.kind
          ? action.why || fallbackWhy
          : `Invalid action kind "${String(action.kind)}". Finishing instead.`,
      targetElementId: action.targetElementId,
      selector: action.selector,
      url: action.url,
      text: action.text,
      key: action.key,
      direction: action.direction,
      amount: Number.isFinite(amount) ? amount : undefined,
      tabId: action.tabId,
      script: action.script,
      extractionGoal: action.extractionGoal,
      safetyLevel: action.safetyLevel || "safe",
    };
  }

  private async requestApproval(
    action: AgentAction,
    signal: AbortSignal,
  ): Promise<boolean> {
    const run = this.traceStore.getCurrentRun();
    if (!run) return false;

    const approval: ApprovalRequest = {
      id: createId("approval"),
      runId: run.id,
      action,
      reason: `${action.label} is classified as ${action.safetyLevel}.`,
      createdAt: nowIso(),
    };

    this.activeApproval = approval;
    this.traceStore.setStatus("awaitingApproval", "Waiting for approval");
    this.traceStore.addApproval(approval);
    this.traceStore.addEvent({
      type: "approval-requested",
      title: "Approval required",
      detail: approval.reason,
      action,
    });
    this.sidebarContents.send("pilot-approval-requested", approval);
    this.emitRun();

    const resolution = await new Promise<ApprovalResolution>((resolve) => {
      this.approvalResolver = resolve;
      signal.addEventListener(
        "abort",
        () => {
          resolve("rejected");
        },
        { once: true },
      );
    });

    return resolution === "approved";
  }

  private finishRun(message = "Pilot finished the run."): void {
    const run = this.traceStore.setStatus("completed", message);
    if (!run) return;

    const artifacts = this.compiler.compile(run);
    for (const artifact of artifacts) {
      this.traceStore.addArtifact(artifact);
      this.sidebarContents.send("pilot-artifact-generated", artifact);
    }

    this.traceStore.addEvent({
      type: "run-finished",
      title: "Run finished",
      detail: message,
    });
    this.emitRun();
    this.resolveRunCompletion(this.traceStore.getCurrentRun());
  }

  private resolveRunCompletion(run: TraceRun | null): void {
    this.runCompletionResolver?.(run);
    this.runCompletionResolver = null;
    this.runUpdateListener = null;
  }

  private async waitWhilePaused(signal: AbortSignal): Promise<void> {
    while (this.paused && !signal.aborted) {
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }

  private initializeModel(): LanguageModel | null {
    if (!process.env.ANTHROPIC_API_KEY) {
      console.error(
        "Pilot initialization failed: ANTHROPIC_API_KEY is missing.",
      );
      return null;
    }

    return anthropic(process.env.LLM_MODEL || DEFAULT_MODEL);
  }

  private emitRun(): void {
    const run = this.traceStore.getCurrentRun();
    if (run && !this.sidebarContents.isDestroyed()) {
      this.sidebarContents.send("pilot-run-updated", run);
    }
    if (run) {
      this.runUpdateListener?.(run);
    }
  }

  private isExtractedDataset(value: unknown): value is ExtractedDataset {
    return (
      typeof value === "object" &&
      value !== null &&
      "rows" in value &&
      "columns" in value &&
      Array.isArray((value as ExtractedDataset).rows)
    );
  }

  private evaluateExtractedDataset(
    goal: string,
    dataset: ExtractedDataset,
  ): { acceptable: boolean; message: string } {
    if (dataset.rows.length === 0) {
      return {
        acceptable: false,
        message: "Extraction produced no useful rows. Continue browsing.",
      };
    }

    const requirements = this.inferEvidenceRequirements(goal);
    const rowsWithUrl = dataset.rows.filter((row) => Boolean(row.url)).length;
    const rowsWithDescription = dataset.rows.filter((row) =>
      Boolean(row.description),
    ).length;

    if (requirements.needsSpecificSources && rowsWithUrl < 2) {
      return {
        acceptable: false,
        message:
          "Extracted rows do not include enough source URLs. Open result pages or better sources before answering.",
      };
    }

    if (requirements.needsPrices) {
      const rowsWithPrice = dataset.rows.filter((row) =>
        this.hasPriceEvidence(row),
      ).length;
      if (rowsWithPrice < Math.min(3, dataset.rows.length)) {
        return {
          acceptable: false,
          message:
            "Extracted product evidence is missing prices. Search retailer, shopping, deal, or product pages and extract current prices before answering.",
        };
      }
    }

    if (requirements.needsComparison && rowsWithDescription < 2) {
      return {
        acceptable: false,
        message:
          "Extracted evidence is too thin for comparison. Open result pages and gather distinguishing details before answering.",
      };
    }

    return {
      acceptable: true,
      message: "Extracted evidence is sufficient for the current goal.",
    };
  }

  private inferEvidenceRequirements(goal: string): {
    needsPrices: boolean;
    needsComparison: boolean;
    needsSpecificSources: boolean;
  } {
    const normalized = goal.toLowerCase();
    return {
      needsPrices:
        /\b(cheap|cheapest|price|prices|cost|deal|deals|sale|buy|shop|shopping|under \$|under €|budget)\b/.test(
          normalized,
        ),
      needsComparison:
        /\b(compare|comparison|best|top|which|recommend|recommendation|options|alternatives)\b/.test(
          normalized,
        ),
      needsSpecificSources:
        /\b(find|search|look up|research|buy|shop|price|prices|deal|deals|source|sources)\b/.test(
          normalized,
        ),
    };
  }

  private hasPriceEvidence(row: Record<string, string>): boolean {
    const joined = Object.values(row).join(" ");
    return /(?:[$€£]\s?[\d,.]+|[\d,.]+\s?(?:€|EUR|USD|GBP|\$))/i.test(joined);
  }

  private detectRepetition(
    action: AgentAction,
    pageState: PageState,
    recentActionSignatures: string[],
  ): string | null {
    const signature = this.actionSignature(action, pageState);
    const repeatCount =
      recentActionSignatures.filter((item) => item === signature).length + 1;
    if (repeatCount < REPEATED_ACTION_LIMIT) return null;

    return `Stopped because Pilot proposed "${action.label}" ${repeatCount} times without making progress.`;
  }

  private rememberActionSignature(
    recentActionSignatures: string[],
    action: AgentAction,
    pageState: PageState,
  ): void {
    recentActionSignatures.push(this.actionSignature(action, pageState));
    recentActionSignatures.splice(
      0,
      Math.max(0, recentActionSignatures.length - RECENT_HISTORY_LIMIT),
    );
  }

  private actionSignature(action: AgentAction, pageState: PageState): string {
    return JSON.stringify({
      pageUrl: pageState.url,
      kind: action.kind,
      targetElementId: action.targetElementId ?? null,
      selector: action.selector ?? null,
      url: action.url ?? null,
      text: action.kind === "type" ? (action.text ?? null) : null,
      key: action.key ?? null,
      direction: action.direction ?? null,
    });
  }

  private recentHistory(run: TraceRun | null): Array<Record<string, unknown>> {
    if (!run) return [];

    return run.actions.slice(-RECENT_HISTORY_LIMIT).map((action) => {
      const result = run.results
        .slice()
        .reverse()
        .find((item) => item.actionId === action.id);
      return {
        action: {
          kind: action.kind,
          label: action.label,
          selector: action.selector,
          targetElementId: action.targetElementId,
          url: action.url,
          text: action.kind === "type" ? action.text : undefined,
          key: action.key,
          direction: action.direction,
        },
        result: result
          ? {
              ok: result.ok,
              message: result.message,
              error: result.error,
            }
          : null,
      };
    });
  }

  private isActionKind(value: unknown): value is AgentActionKind {
    return (
      typeof value === "string" &&
      ALLOWED_ACTION_KINDS.has(value as AgentActionKind)
    );
  }

  private async withTimeout<T>(
    promise: Promise<T>,
    timeoutMs: number,
    message: string,
    signal: AbortSignal,
  ): Promise<T> {
    if (signal.aborted) {
      throw new Error("Pilot run was stopped.");
    }

    return await new Promise<T>((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        cleanup();
        reject(new Error(message));
      }, timeoutMs);
      const onAbort = (): void => {
        cleanup();
        reject(new Error("Pilot run was stopped."));
      };
      const cleanup = (): void => {
        clearTimeout(timeoutId);
        signal.removeEventListener("abort", onAbort);
      };

      signal.addEventListener("abort", onAbort, { once: true });
      promise.then(
        (value) => {
          cleanup();
          resolve(value);
        },
        (error: unknown) => {
          cleanup();
          reject(error);
        },
      );
    });
  }

  private timeoutSignal(
    parentSignal: AbortSignal,
    timeoutMs: number,
  ): { signal: AbortSignal; dispose: () => void } {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    const onAbort = (): void => controller.abort();

    parentSignal.addEventListener("abort", onAbort, { once: true });

    return {
      signal: controller.signal,
      dispose: () => {
        clearTimeout(timeoutId);
        parentSignal.removeEventListener("abort", onAbort);
      },
    };
  }
}
