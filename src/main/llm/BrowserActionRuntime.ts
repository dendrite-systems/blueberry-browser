/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Window } from "../Window";
import type { AgentStep, PageContext } from "./types";

export class BrowserActionRuntime {
  constructor(
    private readonly getWindow: () => Window | null,
    private readonly getSidebarWebContentsId?: () => number,
  ) {}

  async executeStep(step: AgentStep): Promise<string> {
    switch (step.type) {
      case "screenshot":
        return "Screenshot captured";

      case "open_new_tab": {
        const windowRef = this.getWindow() as any;
        const currentUrl = windowRef?.activeTab?.url;
        const url = step.url ?? currentUrl ?? "about:blank";
        const tab = windowRef?.createTab?.(url);
        if (tab?.id) windowRef?.switchActiveTab?.(tab.id);
        else await windowRef?.activeTab?.loadURL?.(url);
        await this.sleep(this.stepSettleMs(step));
        return `Opened tab: ${url}`;
      }

      case "navigate": {
        if (!step.url) throw new Error("navigate requires url");
        await (this.getWindow() as any)?.activeTab?.loadURL?.(step.url);
        await this.sleep(this.stepSettleMs(step));
        return `Navigated to ${step.url}`;
      }

      case "search": {
        const query = (step.query ?? step.text ?? "").trim();
        if (!query) throw new Error("search requires query");
        const result = await this.executeSearch(query);
        await this.sleep(this.stepSettleMs(step));
        return result;
      }

      case "run_js": {
        const script = (step.script ?? "").trim();
        if (!script) throw new Error("run_js requires script");
        const result = await this.executeDomScript(script);
        await this.sleep(this.stepSettleMs(step));
        return `Executed run_js: ${result}`;
      }

      case "click_coordinates": {
        if (typeof step.x !== "number" || typeof step.y !== "number") {
          throw new Error(
            `click_coordinates requires x/y — got ${step.x},${step.y}`,
          );
        }
        const result = await this.runInActiveTab<string>(
          `(x, y) => {
            const dpr = window.devicePixelRatio || 1;
            const width = window.innerWidth;
            const height = window.innerHeight;

            const clamp = (v, min, max) => Math.min(Math.max(v, min), max);
            const candidates = [];
            const seen = new Set();

            const add = (cx, cy, label) => {
              if (!Number.isFinite(cx) || !Number.isFinite(cy)) return;
              const px = Math.round(clamp(cx, 1, Math.max(1, width - 1)));
              const py = Math.round(clamp(cy, 1, Math.max(1, height - 1)));
              const key = px + "," + py;
              if (seen.has(key)) return;
              seen.add(key);
              candidates.push({ x: px, y: py, label });
            };

            add(x, y, "raw");
            add(x / dpr, y / dpr, "scaled-down-by-dpr");
            add(x * dpr, y * dpr, "scaled-up-by-dpr");
            add(x + 10, y + 10, "offset+10");
            add(x - 10, y - 10, "offset-10");

            const findClickable = (el) => {
              if (!el) return null;
              const clickable = el.closest(
                'button, a, input, textarea, select, [role="button"], [role="link"], [tabindex], video, [data-testid], [aria-label]'
              );
              return clickable || el;
            };

            const clickElement = (target) => {
              const node = target;
              node.scrollIntoView?.({ block: "center", inline: "center" });

              const rect = node.getBoundingClientRect();
              const centerX = Math.round(
                clamp(rect.left + rect.width / 2, 1, Math.max(1, width - 1)),
              );
              const centerY = Math.round(
                clamp(rect.top + rect.height / 2, 1, Math.max(1, height - 1)),
              );

              const centerRaw = document.elementFromPoint(centerX, centerY);
              const centerNode = findClickable(centerRaw) || node;

              const mouseInit = {
                bubbles: true,
                cancelable: true,
                clientX: centerX,
                clientY: centerY,
              };

              centerNode.dispatchEvent(new MouseEvent("mousedown", mouseInit));
              centerNode.dispatchEvent(new MouseEvent("mouseup", mouseInit));
              centerNode.dispatchEvent(new MouseEvent("click", mouseInit));
              if (typeof centerNode.click === "function") centerNode.click();

              return { node: centerNode, centerX, centerY };
            };

            for (const candidate of candidates) {
              const rawEl = document.elementFromPoint(candidate.x, candidate.y);
              const el = findClickable(rawEl);
              if (!el) continue;

              const clicked = clickElement(el);
              return "Clicked center (" + clicked.centerX + "," + clicked.centerY + ") from candidate (" + candidate.x + "," + candidate.y + ") [" + candidate.label + "] → <" + clicked.node.tagName.toLowerCase() + "> " + (clicked.node.textContent || "").trim().slice(0, 60);
            }

            throw new Error(
              "No clickable element at requested coordinates; tried candidates from raw/dpr-adjusted points. input=(" +
                x +
                "," +
                y +
                "), viewport=(" +
                width +
                "x" +
                height +
                "), dpr=" +
                dpr
            );
          }`,
          [step.x, step.y],
        );
        await this.sleep(this.stepSettleMs(step));
        return result;
      }

      case "click_selector": {
        if (!step.selector) throw new Error("click_selector requires selector");

        if (typeof step.x === "number" && typeof step.y === "number") {
          return this.executeStep({ ...step, type: "click_coordinates" });
        }

        try {
          const result = await this.runInActiveTab<string>(
            `(selector) => {
              const width = window.innerWidth;
              const height = window.innerHeight;
              const clamp = (v, min, max) => Math.min(Math.max(v, min), max);

              const findClickable = (el) => {
                if (!el) return null;
                const clickable = el.closest(
                  'button, a, input, textarea, select, [role="button"], [role="link"], [tabindex], video, [data-testid], [aria-label]'
                );
                return clickable || el;
              };

              const el = document.querySelector(selector);
              if (!el) throw new Error("Not found: " + selector);

              const target = findClickable(el) || el;
              target.scrollIntoView?.({ block: "center", inline: "center" });

              const rect = target.getBoundingClientRect();
              const centerX = Math.round(
                clamp(rect.left + rect.width / 2, 1, Math.max(1, width - 1)),
              );
              const centerY = Math.round(
                clamp(rect.top + rect.height / 2, 1, Math.max(1, height - 1)),
              );

              const centerRaw = document.elementFromPoint(centerX, centerY);
              const centerNode = findClickable(centerRaw) || target;

              const mouseInit = {
                bubbles: true,
                cancelable: true,
                clientX: centerX,
                clientY: centerY,
              };

              centerNode.dispatchEvent(new MouseEvent("mousedown", mouseInit));
              centerNode.dispatchEvent(new MouseEvent("mouseup", mouseInit));
              centerNode.dispatchEvent(new MouseEvent("click", mouseInit));
              if (typeof centerNode.click === "function") centerNode.click();

              return "Clicked center of selector " + selector + " at (" + centerX + "," + centerY + ")";
            }`,
            [step.selector],
          );
          await this.sleep(this.stepSettleMs(step));
          return result;
        } catch {
          if (typeof step.x === "number" && typeof step.y === "number") {
            return this.executeStep({ ...step, type: "click_coordinates" });
          }
          throw new Error(`Selector "${step.selector}" not found`);
        }
      }

      case "type": {
        if (typeof step.text !== "string") {
          throw new Error("type requires text");
        }
        const result = await this.runInActiveTab<string>(
          `(text, x, y, selector) => {
            const isEditable = (node) => {
              if (!node) return false;
              const tag = (node.tagName || "").toLowerCase();
              const type = (node.getAttribute?.("type") || "").toLowerCase();
              if (node.isContentEditable) return true;
              if (tag === "textarea") return true;
              if (tag === "input") {
                return ![
                  "button",
                  "submit",
                  "reset",
                  "checkbox",
                  "radio",
                  "file",
                  "range",
                  "color",
                  "image",
                  "hidden",
                ].includes(type);
              }
              return false;
            };

            const isVisible = (node) => {
              if (!node || !node.getBoundingClientRect) return false;
              const rect = node.getBoundingClientRect();
              if (rect.width <= 0 || rect.height <= 0) return false;
              const style = window.getComputedStyle(node);
              return style.visibility !== "hidden" && style.display !== "none";
            };

            const findBestEditable = () => {
              const candidates = [
                ...document.querySelectorAll('input[type="search"], input[name*="search" i], input[placeholder*="search" i], input[aria-label*="search" i]'),
                ...document.querySelectorAll('input, textarea, [contenteditable=""], [contenteditable="true"]'),
              ];
              const unique = candidates.filter((node, idx, arr) => arr.indexOf(node) === idx);
              return unique.find((node) => isEditable(node) && isVisible(node)) ?? null;
            };

            let el = null;
            if (x != null && y != null) el = document.elementFromPoint(x, y);
            if (!el && selector) el = document.querySelector(selector);
            if (!el) el = document.activeElement;
            if (!isEditable(el)) {
              const closestEditable = el?.closest?.('input, textarea, [contenteditable=""], [contenteditable="true"]');
              if (closestEditable && isEditable(closestEditable)) {
                el = closestEditable;
              }
            }
            if (!isEditable(el)) {
              el = findBestEditable();
            }
            if (!el) throw new Error("No target element for type");

            if (typeof el.focus === "function") el.focus();

            if ("value" in el) {
              const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set
                || Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
              if (setter) setter.call(el, text);
              else el.value = text;
            } else if (el.isContentEditable) {
              el.textContent = text;
            } else {
              throw new Error("Element not editable: " + (el.tagName || "unknown"));
            }

            el.dispatchEvent(new Event("input", { bubbles: true }));
            el.dispatchEvent(new Event("change", { bubbles: true }));
            return "Typed into <" + el.tagName.toLowerCase() + ">";
          }`,
          [step.text, step.x ?? null, step.y ?? null, step.selector ?? null],
        );
        await this.sleep(this.stepSettleMs(step));
        return result;
      }

      case "press": {
        if (!step.key) throw new Error("press requires key");
        const result = await this.runInActiveTab<string>(
          `(key) => {
            const t = document.activeElement || document.body;
            t.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
            t.dispatchEvent(new KeyboardEvent("keypress", { key, bubbles: true, cancelable: true }));
            t.dispatchEvent(new KeyboardEvent("keyup", { key, bubbles: true, cancelable: true }));
            return "Pressed " + key;
          }`,
          [step.key],
        );
        await this.sleep(this.stepSettleMs(step));
        return result;
      }

      case "scroll": {
        const result = await this.runInActiveTab<string>(
          `(selector, amount) => {
            if (selector) {
              const el = document.querySelector(selector);
              if (el && typeof el.scrollBy === "function") {
                el.scrollBy({ top: amount, behavior: "smooth" });
                return "Scrolled " + selector;
              }
            }
            window.scrollBy({ top: amount, behavior: "smooth" });
            return "Scrolled page by " + amount;
          }`,
          [step.selector ?? null, step.waitMs ?? 400],
        );
        await this.sleep(this.stepSettleMs(step));
        return result;
      }

      case "wait": {
        await this.sleep(step.waitMs ?? 1000);
        return `Waited ${step.waitMs ?? 1000}ms`;
      }

      case "done":
        return "Done";

      default:
        throw new Error(`Unsupported step type: ${step.type}`);
    }
  }

  /**
   * Returns the appropriate post-action settle delay (ms) for a given step.
   * Heavier operations (navigation, search, Enter key) wait longer so the
   * page has time to fully load before the next screenshot-grounded LLM call.
   */
  stepSettleMs(step: AgentStep): number {
    switch (step.type) {
      case "open_new_tab":
      case "navigate":
        return 1500;
      case "search":
        return 1200;
      case "run_js":
        return 600;
      case "click_coordinates":
      case "click_selector":
        return 800;
      case "press":
        return step.key === "Enter" || step.key === "Return" ? 1000 : 500;
      case "type":
        return 300;
      case "scroll":
        return 500;
      case "wait":
        return step.waitMs ?? 1000;
      default:
        return 500;
    }
  }

  async executeSearch(query: string): Promise<string> {
    try {
      return await this.executeSiteSearch(query);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!message.toLowerCase().includes("no search input")) {
        throw error;
      }

      const fallback = await this.executeUniversalSearch(query);
      return `${fallback} (fallback from site search)`;
    }
  }

  async executeUniversalSearch(query: string): Promise<string> {
    const windowRef = this.getWindow() as any;
    const tab = windowRef?.activeTab;
    if (!tab) throw new Error("No active tab for universal search");

    const currentUrl = String(tab.url ?? "");
    const targetUrl = this.buildUniversalSearchUrl(currentUrl, query);
    await tab.loadURL?.(targetUrl);
    await this.sleep(1200);

    return `Searched for "${query}" in current tab via ${targetUrl}`;
  }

  private buildUniversalSearchUrl(currentUrl: string, query: string): string {
    const encoded = encodeURIComponent(query);
    let host = "";

    try {
      host = new URL(currentUrl).hostname.toLowerCase();
    } catch {
      host = "";
    }

    if (host.includes("youtube.com")) {
      return `https://www.youtube.com/results?search_query=${encoded}`;
    }
    if (host.includes("github.com")) {
      return `https://github.com/search?q=${encoded}`;
    }
    if (host.includes("reddit.com")) {
      return `https://www.reddit.com/search/?q=${encoded}`;
    }
    if (host.includes("wikipedia.org")) {
      return `https://en.wikipedia.org/w/index.php?search=${encoded}`;
    }

    return `https://duckduckgo.com/?q=${encoded}`;
  }

  private async executeDomScript(script: string): Promise<string> {
    return this.runInActiveTab<string>(
      `(code) => {
        const toResultString = (value) => {
          if (value == null) return "OK";
          if (typeof value === "string") return value;
          if (typeof value === "number" || typeof value === "boolean") {
            return String(value);
          }
          try {
            return JSON.stringify(value).slice(0, 500);
          } catch {
            return "OK";
          }
        };

        const run = () => {
          const fn = new Function(
            "window",
            "document",
            "Element",
            "HTMLElement",
            '"use strict";\\n' + code,
          );
          return fn(window, document, Element, HTMLElement);
        };

        try {
          const result = run();
          if (result && typeof result.then === "function") {
            return result
              .then((value) => toResultString(value))
              .catch((error) => {
                throw new Error(
                  "run_js async error: " +
                    (error?.message || String(error)),
                );
              });
          }
          return toResultString(result);
        } catch (error) {
          throw new Error(
            "run_js error: " + (error?.message || String(error)),
          );
        }
      }`,
      [script],
    );
  }

  async executeSiteSearch(query: string): Promise<string> {
    const result = await this.runInActiveTab<string>(
      `async (searchText) => {
        const isVisible = (el) => {
          if (!el) return false;
          const rect = el.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return false;
          const style = window.getComputedStyle(el);
          return style.visibility !== "hidden" && style.display !== "none";
        };

        const collectInputs = () =>
          [
            ...document.querySelectorAll('input[type="search"]'),
            ...document.querySelectorAll('input[name*="search" i]'),
            ...document.querySelectorAll('input[placeholder*="search" i]'),
            ...document.querySelectorAll('input[aria-label*="search" i]'),
            ...document.querySelectorAll('[role="searchbox"]'),
            ...document.querySelectorAll('form[role="search"] input'),
          ]
            .filter((el, index, arr) => arr.indexOf(el) === index)
            .filter((el) => isVisible(el));

        const findAndMaybeOpenSearch = async () => {
          let input = collectInputs()[0] ?? null;
          if (input) return input;

          const triggerCandidates = [
            ...document.querySelectorAll('button, [role="button"], a, [aria-label*="search" i], [title*="search" i], [data-testid*="search" i], [class*="search" i]'),
          ].filter((el, index, arr) => arr.indexOf(el) === index);

          const searchTriggers = triggerCandidates.filter((el) => {
            if (!isVisible(el)) return false;
            const text = (el.textContent || "").trim().toLowerCase();
            const aria = (el.getAttribute("aria-label") || "").toLowerCase();
            const title = (el.getAttribute("title") || "").toLowerCase();
            const cls = (el.getAttribute("class") || "").toLowerCase();
            const role = (el.getAttribute("role") || "").toLowerCase();
            return (
              text.includes("search") ||
              aria.includes("search") ||
              title.includes("search") ||
              cls.includes("search") ||
              role.includes("search")
            );
          });

          for (const trigger of searchTriggers.slice(0, 5)) {
            trigger.scrollIntoView?.({ block: "center", inline: "center" });
            trigger.click?.();
            await new Promise((resolve) => setTimeout(resolve, 250));
            input = collectInputs()[0] ?? null;
            if (input) return input;
          }

          return null;
        };

        const maxAttempts = 10;
        let input = null;
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
          input = await findAndMaybeOpenSearch();
          if (input) break;
          await new Promise((resolve) => setTimeout(resolve, 300));
        }

        if (!input) {
          return "NO_SITE_SEARCH_INPUT";
        }

        input.scrollIntoView?.({ block: "center", inline: "center" });
        input.focus?.();

        if ("value" in input) {
          input.value = searchText;
        } else if (input.isContentEditable) {
          input.textContent = searchText;
        }

        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));

        const form = input.closest("form");
        if (form) {
          if (typeof form.requestSubmit === "function") {
            form.requestSubmit();
          } else {
            form.submit();
          }
          return "SITE_SEARCH_SUBMITTED";
        }

        input.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Enter",
            bubbles: true,
            cancelable: true,
          }),
        );
        input.dispatchEvent(
          new KeyboardEvent("keypress", {
            key: "Enter",
            bubbles: true,
            cancelable: true,
          }),
        );
        input.dispatchEvent(
          new KeyboardEvent("keyup", {
            key: "Enter",
            bubbles: true,
            cancelable: true,
          }),
        );

        return "SITE_SEARCH_SUBMITTED";
      }`,
      [query],
    );

    if (result === "NO_SITE_SEARCH_INPUT") {
      throw new Error(
        "No search input found on the current site for site-local search.",
      );
    }

    return `Searched on current site for "${query}"`;
  }

  async capturePageContext(): Promise<PageContext> {
    const tab: any = this.getValidatedActiveTab();
    if (!tab) {
      return { url: null, pageText: null, screenshot: null, viewport: null };
    }

    let screenshot: string | null = null;
    let pageText: string | null = null;
    let viewport: { width: number; height: number } | null = null;

    try {
      const image = await tab.screenshot?.();
      screenshot = image?.toDataURL?.() ?? null;
    } catch (error: unknown) {
      console.error("Error capturing screenshot:", error);
    }

    try {
      pageText = (await tab.getTabText?.()) ?? null;
    } catch (error: unknown) {
      console.error("Error capturing page text:", error);
    }

    try {
      viewport = await this.runInActiveTab<{ width: number; height: number }>(
        `() => ({ width: window.innerWidth, height: window.innerHeight })`,
        [],
      );
    } catch (error: unknown) {
      console.error("Error capturing viewport:", error);
    }

    return { url: tab.url ?? null, pageText, screenshot, viewport };
  }

  /**
   * Captures a lightweight snapshot of the current page state (URL, title, body hash).
   * Used as a baseline to detect changes after a click or interaction.
   */
  async capturePageSnapshot(): Promise<{
    url: string;
    title: string;
    bodyHash: string;
  }> {
    const tab: any = this.getValidatedActiveTab();
    const url = (tab?.url as string | null) ?? "";

    let title = "";
    let bodyHash = "";

    try {
      const result = await this.runInActiveTab<{
        title: string;
        bodyHash: string;
      }>(
        `() => {
          const text = (document.body?.innerHTML ?? "").slice(0, 8000);
          let h = 0;
          for (let i = 0; i < text.length; i++) {
            h = Math.imul(31, h) + text.charCodeAt(i) | 0;
          }
          return { title: document.title, bodyHash: String(h) };
        }`,
        [],
      );
      title = result.title;
      bodyHash = result.bodyHash;
    } catch {
      // ignore — page may not be ready
    }

    return { url, title, bodyHash };
  }

  /**
   * Polls until the page state changes relative to `initial` snapshot or `timeoutMs` elapses.
   * Detects URL navigation, title changes, and significant DOM mutations.
   */
  async waitForPageChange(
    initial: { url: string; title: string; bodyHash: string },
    options?: { timeoutMs?: number; intervalMs?: number },
  ): Promise<{ changed: boolean; newUrl: string | null; reason: string }> {
    const { timeoutMs = 5000, intervalMs = 350 } = options ?? {};
    const tab: any = this.getValidatedActiveTab();
    if (!tab) {
      return { changed: false, newUrl: null, reason: "no active tab" };
    }

    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
      await this.sleep(intervalMs);
      const current = await this.capturePageSnapshot().catch(() => null);
      if (!current) continue;

      if (current.url && current.url !== initial.url) {
        return {
          changed: true,
          newUrl: current.url,
          reason: `navigated to ${current.url}`,
        };
      }
      if (current.title && initial.title && current.title !== initial.title) {
        return {
          changed: true,
          newUrl: current.url,
          reason: "page title changed",
        };
      }
      if (current.bodyHash && current.bodyHash !== initial.bodyHash) {
        return {
          changed: true,
          newUrl: current.url,
          reason: "page content updated",
        };
      }
    }

    return {
      changed: false,
      newUrl: (tab.url as string | null) ?? null,
      reason: "no change detected after timeout",
    };
  }

  async sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private async runInActiveTab<T>(
    fnSource: string,
    args: unknown[],
  ): Promise<T> {
    const tab: any = this.getValidatedActiveTab();
    if (!tab) throw new Error("No active tab");
    const payload = JSON.stringify(args).replace(/</g, "\\u003c");
    const script = `(${fnSource})(...${payload})`;
    if (typeof tab.runJs === "function") return (await tab.runJs(script)) as T;
    const wc =
      tab.webContents ?? tab.view?.webContents ?? tab.browserView?.webContents;
    if (!wc?.executeJavaScript)
      throw new Error("No executeJavaScript available");
    return (await wc.executeJavaScript(script, true)) as T;
  }

  private getValidatedActiveTab(): any {
    const tab: any = this.getWindow()?.activeTab;
    if (!tab) return null;

    const sidebarId = this.getSidebarWebContentsId?.();
    const tabWebContentsId =
      tab?.webContents?.id ??
      tab?.view?.webContents?.id ??
      tab?.browserView?.webContents?.id;

    if (
      typeof sidebarId === "number" &&
      typeof tabWebContentsId === "number" &&
      sidebarId === tabWebContentsId
    ) {
      throw new Error(
        "Safety guard: active execution target resolves to sidebar webContents, aborting browser action.",
      );
    }

    return tab;
  }
}
