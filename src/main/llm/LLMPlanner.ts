/* eslint-disable @typescript-eslint/no-explicit-any */
import { generateObject, type LanguageModel } from "ai";
import { z } from "zod";
import {
  INITIAL_PLAN_SCHEMA,
  LOOSE_PLAN_SCHEMA,
  NEEDS_ACTION_SCHEMA,
  VISUAL_RESOLUTION_SCHEMA,
} from "./schemas";
import {
  createAgentStepFromRaw,
  normalizeStepType,
  repairPlanFromError,
} from "./planHelpers";
import type { AgentStep, PageContext } from "./types";

export class LLMPlanner {
  constructor(private readonly model: LanguageModel) {}

  async shouldRunAgent(goal: string, ctx: PageContext): Promise<boolean> {
    try {
      const { object } = await generateObject({
        model: this.model,
        schema: NEEDS_ACTION_SCHEMA,
        mode: "json",
        maxRetries: 2,
        temperature: 0,
        messages: [
          {
            role: "system",
            content: 'Return only JSON object: {"needsAction": boolean}.',
          },
          {
            role: "user",
            content: [
              ...(ctx.screenshot
                ? [{ type: "image" as const, image: ctx.screenshot }]
                : []),
              { type: "text" as const, text: `User request: ${goal}` },
            ],
          },
        ],
      } as any);

      return (object as any)?.needsAction ?? true;
    } catch (error) {
      console.warn("shouldRunAgent fallback:", error);
      return true;
    }
  }

  async buildInitialPlan(
    goal: string,
    ctx: PageContext,
    nextStepId: (prefix?: string) => string,
  ): Promise<AgentStep[]> {
    const planningMessages = [
      {
        role: "system" as const,
        content: [
          "You are a browser planning agent.",
          "Convert the user request into concrete, executable browser steps.",
          "Only target webpage content in the active browser tab (never app/sidebar/chrome UI).",
          "Use open_new_tab only when user explicitly asks for a new/another tab.",
          "If a step opens a new tab, continue all subsequent steps in that new active tab.",
          "Prefer click_coordinates for visible interactions resolved from screenshot context.",
          "Use run_js only when standard actions are insufficient; script must be valid browser JavaScript.",
          "Allowed step types: open_new_tab, navigate, search, screenshot, run_js, click_coordinates, click_selector, type, press, scroll, wait, done.",
          "Return 2-10 ordered steps.",
          "Return ONLY object instance, never schema wrapper.",
          'Output format: {"steps": [...], "reasoning": "..."}',
        ].join("\n"),
      },
      {
        role: "user" as const,
        content: [
          ...(ctx.screenshot
            ? [{ type: "image" as const, image: ctx.screenshot }]
            : []),
          {
            type: "text" as const,
            text: [
              "The screenshot above shows the current live state of the browser.",
              `Goal: ${goal}`,
              `URL: ${ctx.url ?? "unknown"}`,
              `Viewport: ${ctx.viewport ? `${ctx.viewport.width}x${ctx.viewport.height}` : "unknown"}`,
              `Page text:`,
              this.truncateText(ctx.pageText ?? "", 1500),
            ].join("\n"),
          },
        ],
      },
    ];

    try {
      const { object } = await generateObject({
        model: this.model,
        schema: INITIAL_PLAN_SCHEMA,
        mode: "json",
        maxRetries: 2,
        temperature: 0.2,
        messages: planningMessages,
      } as any);

      const plan = object as z.infer<typeof INITIAL_PLAN_SCHEMA>;
      return this.normalizePlannedSteps(plan.steps ?? [], nextStepId);
    } catch (error) {
      const repaired = repairPlanFromError(error, nextStepId);
      if (repaired.length > 0) {
        console.warn("buildInitialPlan recovered using repaired output");
        return repaired;
      }

      try {
        const { object } = await generateObject({
          model: this.model,
          schema: LOOSE_PLAN_SCHEMA,
          mode: "json",
          maxRetries: 2,
          temperature: 0,
          messages: planningMessages,
        } as any);

        const loose = object as z.infer<typeof LOOSE_PLAN_SCHEMA>;
        const rawSteps =
          loose.steps ??
          loose.plan ??
          loose.actions ??
          loose.properties?.steps ??
          [];

        return this.normalizePlannedSteps(rawSteps, nextStepId);
      } catch (looseError) {
        console.warn("buildInitialPlan fallback:", looseError);
      }

      return [];
    }
  }

  async resolveStepVisually(
    step: AgentStep,
    goal: string,
    ctx: PageContext,
    preferCoordinates?: boolean,
  ): Promise<z.infer<typeof VISUAL_RESOLUTION_SCHEMA>> {
    try {
      const { object } = await generateObject({
        model: this.model,
        schema: VISUAL_RESOLUTION_SCHEMA,
        mode: "json",
        maxRetries: 3,
        temperature: 0.1,
        messages: [
          {
            role: "system",
            content: [
              "You are a browser vision agent that locates UI elements in screenshots and returns their exact pixel coordinates.",
              "The user screenshot is the single source of truth — look at it carefully before responding.",
              "Your only job: find the element described in the step and return its CENTER x/y pixel coordinates from the screenshot.",
              "Only target webpage content in the active tab. Ignore any browser UI, app sidebar/chat, or shell controls.",
              "Do NOT guess selectors or use generic tag names. Ground every answer in what you can actually see in the screenshot.",
              "If the target element is visible, always set targetMatched=true and confidence=high or medium.",
              "Only set confidence=low if you genuinely cannot see anything resembling the target.",
              "Always respond with valid JSON matching the schema.",
              ...(preferCoordinates
                ? [
                    "REQUIRED: type MUST be 'click_coordinates'. You MUST return numeric x and y.",
                    "Identify the target element in the screenshot, then return the pixel coordinates of its center.",
                    "If there are multiple similar items, pick the most prominent / first one visible.",
                  ]
                : []),
            ].join("\n"),
          },
          {
            role: "user",
            content: [
              ...(ctx.screenshot
                ? [{ type: "image" as const, image: ctx.screenshot }]
                : []),
              {
                type: "text" as const,
                text: [
                  "The screenshot above is the CURRENT live state of the browser. Use it to locate the target.",
                  `User's original goal: ${goal}`,
                  `Current URL: ${ctx.url ?? "unknown"}`,
                  `Action to perform: ${step.title}`,
                  `Step type: ${step.type}`,
                  `Step description: ${step.description}`,
                  `Page text snippet:\n${this.truncateText(ctx.pageText ?? "", 800)}`,
                  ...(preferCoordinates
                    ? [
                        "Look at the screenshot above. Find the element that matches the action description.",
                        "Return the x and y pixel coordinates of the CENTER of that element.",
                        "The coordinates must correspond to a visible, clickable element in the screenshot.",
                      ]
                    : []),
                  "Return object instance only, not schema wrapper.",
                ].join("\n"),
              },
            ],
          },
        ],
      } as any);

      return object as z.infer<typeof VISUAL_RESOLUTION_SCHEMA>;
    } catch (error) {
      if (this.isNoObjectGeneratedError(error)) {
        return {
          type: step.type === "type" ? "type" : "click_coordinates",
          x: step.x,
          y: step.y,
          selector: step.selector,
          text: step.text,
          key: step.key,
          targetMatched: false,
          confidence: "low",
          reasoning: "Fallback: model output did not match schema.",
        };
      }
      throw error;
    }
  }

  private normalizePlannedSteps(
    rawSteps: unknown[],
    nextStepId: (prefix?: string) => string,
  ): AgentStep[] {
    return rawSteps
      .map((raw, index) => {
        const step = createAgentStepFromRaw(raw, index, nextStepId);
        const rawType = (raw as { type?: unknown } | undefined)?.type;
        const type = normalizeStepType(rawType ?? step.type);

        return {
          ...step,
          type,
          description:
            step.description && step.description !== "Execute action"
              ? step.description
              : type.replaceAll("_", " "),
        };
      })
      .slice(0, 20);
  }

  private truncateText(text: string, maxLength: number): string {
    return text.length <= maxLength
      ? text
      : text.substring(0, maxLength) + "...";
  }

  private isNoObjectGeneratedError(error: unknown): boolean {
    return (
      error instanceof Error && error.name.includes("NoObjectGeneratedError")
    );
  }
}
