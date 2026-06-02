import type { Window } from "./Window";
import type { Tab } from "./Tab";
import type {
  AgentActionBlocked,
  AgentEvent,
  BrowserToolResult,
} from "../shared/agent";

type EmitAgentEvent = (event: AgentEvent) => void;
type EmitBlockedAction = (event: AgentActionBlocked) => void;

interface InteractiveElementSummary {
  index: number;
  tag: string;
  type: string;
  text: string;
  label: string;
  placeholder: string;
  name: string;
  ariaLabel: string;
  href: string;
  selector: string;
  sensitive: boolean;
  danger: boolean;
}

interface PageObservation {
  url: string;
  title: string;
  text: string;
  interactiveElements: InteractiveElementSummary[];
}

interface TargetLookup {
  found: boolean;
  blocked: boolean;
  reason?: string;
  element?: InteractiveElementSummary;
}

const MAX_PAGE_TEXT_LENGTH = 6000;
const MAX_INTERACTIVE_ELEMENTS = 80;
const DEFAULT_SEARCH_URL = "https://www.google.com/search?q=";

const SENSITIVE_PATTERN =
  /password|passcode|2fa|two[- ]?factor|otp|one[- ]?time|token|secret|credit|card|cc-|cvc|cvv|expiry|expiration|ssn|social security|routing|bank|iban/i;

const DANGER_PATTERN =
  /pay|purchase|checkout|place order|buy now|delete|remove|destroy|disable|cancel|confirm|submit order|transfer|withdraw|download|upload|sign up|create account|register/i;

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

const makeId = (prefix: string): string =>
  `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const normalizeUrl = (urlOrQuery: string): string => {
  const trimmed = urlOrQuery.trim();
  if (!trimmed) return "about:blank";

  if (/^(https?|file|data|about|blueberry):/i.test(trimmed)) {
    return trimmed;
  }

  if (/^[\w.-]+\.[a-z]{2,}(\/.*)?$/i.test(trimmed)) {
    return `https://${trimmed}`;
  }

  return `${DEFAULT_SEARCH_URL}${encodeURIComponent(trimmed)}`;
};

const safeJson = (value: unknown): string =>
  JSON.stringify(value).replaceAll("</script", "<\\/script");

export class BrowserAutomationController {
  private readonly mainWindow: Window;
  private readonly emitAgentEvent: EmitAgentEvent;
  private readonly emitBlockedAction: EmitBlockedAction;

  constructor(
    mainWindow: Window,
    emitAgentEvent: EmitAgentEvent,
    emitBlockedAction: EmitBlockedAction,
  ) {
    this.mainWindow = mainWindow;
    this.emitAgentEvent = emitAgentEvent;
    this.emitBlockedAction = emitBlockedAction;
  }

  getActiveTabId(): string | null {
    return this.mainWindow.activeTab?.id ?? null;
  }

  getTab(tabId?: string | null): Tab | null {
    if (tabId) {
      return this.mainWindow.getTab(tabId);
    }

    return this.mainWindow.activeTab;
  }

  createAgentTab(title: string, parentId?: string): Tab {
    const tab = this.mainWindow.createTab("about:blank");
    tab.setTitle(`Agent: ${title.slice(0, 48)}`);
    this.mainWindow.switchActiveTab(tab.id);
    this.emitAgentEvent({
      id: makeId("agent-tab"),
      parentId,
      type: "agent",
      status: "running",
      title: `Created visible agent tab: ${tab.title}`,
      tabId: tab.id,
      url: tab.url,
      timestamp: Date.now(),
    });
    return tab;
  }

  closeAgentTab(tabId: string, parentId?: string): boolean {
    const tab = this.mainWindow.getTab(tabId);
    if (!tab) return false;

    const closed = this.mainWindow.closeTab(tabId);
    if (closed) {
      this.emitAgentEvent({
        id: makeId("agent-tab-closed"),
        parentId,
        type: "agent",
        status: "completed",
        title: `Closed agent tab: ${tab.title}`,
        tabId,
        url: tab.url,
        timestamp: Date.now(),
      });
    }

    return closed;
  }

  switchToTab(tabId: string | null): boolean {
    if (!tabId) return false;
    return this.mainWindow.switchActiveTab(tabId);
  }

  async observePage(tabId?: string | null): Promise<BrowserToolResult> {
    const tab = this.getTab(tabId);
    if (!tab) {
      return {
        ok: false,
        tabId: null,
        url: null,
        error: "No active tab is available.",
      };
    }

    const observation = await this.getPageObservation(tab);
    const screenshot = await this.captureScreenshot(tab);

    return {
      ok: true,
      tabId: tab.id,
      url: observation.url,
      title: observation.title,
      summary: this.formatObservation(observation),
      screenshot,
    };
  }

  async navigate(
    urlOrQuery: string,
    tabId?: string | null,
  ): Promise<BrowserToolResult> {
    const tab = this.getTab(tabId);
    if (!tab) {
      return {
        ok: false,
        tabId: null,
        url: null,
        error: "No active tab is available.",
      };
    }

    const url = normalizeUrl(urlOrQuery);
    this.mainWindow.switchActiveTab(tab.id);
    await tab.loadURL(url);
    await sleep(500);

    return this.observePage(tab.id);
  }

  async click(input: {
    selector?: string;
    text?: string;
    index?: number;
    tabId?: string | null;
  }): Promise<BrowserToolResult> {
    const tab = this.getTab(input.tabId);
    if (!tab) {
      return {
        ok: false,
        tabId: null,
        url: null,
        error: "No active tab is available.",
      };
    }

    const target = await this.findTarget(tab, input);
    if (!target.found || !target.element) {
      return {
        ok: false,
        tabId: tab.id,
        url: tab.url,
        error: "No matching clickable element was found.",
      };
    }

    if (target.blocked) {
      this.reportBlocked("click", target.reason ?? "Unsafe click target", tab);
      return {
        ok: false,
        tabId: tab.id,
        url: tab.url,
        error: target.reason,
      };
    }

    await tab.runJs(`
      (() => {
        const element = document.querySelector(${safeJson(target.element.selector)});
        if (!element) return false;
        element.scrollIntoView({ block: "center", inline: "center" });
        element.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
        element.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
        element.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
        element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        return true;
      })();
    `);
    await sleep(500);

    return this.observePage(tab.id);
  }

  async typeText(input: {
    text: string;
    selector?: string;
    label?: string;
    placeholder?: string;
    name?: string;
    tabId?: string | null;
  }): Promise<BrowserToolResult> {
    const tab = this.getTab(input.tabId);
    if (!tab) {
      return {
        ok: false,
        tabId: null,
        url: null,
        error: "No active tab is available.",
      };
    }

    const target = await this.findTarget(tab, {
      selector: input.selector,
      text: input.label ?? input.placeholder ?? input.name,
    });

    if (!target.found || !target.element) {
      return {
        ok: false,
        tabId: tab.id,
        url: tab.url,
        error: "No matching input element was found.",
      };
    }

    if (target.blocked || target.element.sensitive) {
      const reason =
        target.reason ??
        "This field looks sensitive, so the agent will not type into it automatically.";
      this.reportBlocked("typeText", reason, tab);
      return {
        ok: false,
        tabId: tab.id,
        url: tab.url,
        error: reason,
      };
    }

    await tab.runJs(`
      (() => {
        const element = document.querySelector(${safeJson(target.element.selector)});
        if (!element) return false;
        element.scrollIntoView({ block: "center", inline: "center" });
        element.focus();
        element.value = ${safeJson(input.text)};
        element.dispatchEvent(new Event("input", { bubbles: true }));
        element.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
      })();
    `);

    return this.observePage(tab.id);
  }

  async selectOption(input: {
    value: string;
    selector?: string;
    label?: string;
    tabId?: string | null;
  }): Promise<BrowserToolResult> {
    const tab = this.getTab(input.tabId);
    if (!tab) {
      return {
        ok: false,
        tabId: null,
        url: null,
        error: "No active tab is available.",
      };
    }

    const target = await this.findTarget(tab, {
      selector: input.selector,
      text: input.label,
    });

    if (!target.found || !target.element) {
      return {
        ok: false,
        tabId: tab.id,
        url: tab.url,
        error: "No matching select element was found.",
      };
    }

    if (target.blocked || target.element.sensitive) {
      const reason =
        target.reason ??
        "This select control looks sensitive, so the agent will not change it automatically.";
      this.reportBlocked("selectOption", reason, tab);
      return {
        ok: false,
        tabId: tab.id,
        url: tab.url,
        error: reason,
      };
    }

    await tab.runJs(`
      (() => {
        const element = document.querySelector(${safeJson(target.element.selector)});
        if (!element || element.tagName.toLowerCase() !== "select") return false;
        element.scrollIntoView({ block: "center", inline: "center" });
        element.value = ${safeJson(input.value)};
        element.dispatchEvent(new Event("input", { bubbles: true }));
        element.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
      })();
    `);

    return this.observePage(tab.id);
  }

  async scroll(input: {
    direction?: "up" | "down" | "left" | "right";
    amount?: number;
    tabId?: string | null;
  }): Promise<BrowserToolResult> {
    const tab = this.getTab(input.tabId);
    if (!tab) {
      return {
        ok: false,
        tabId: null,
        url: null,
        error: "No active tab is available.",
      };
    }

    const amount = Math.min(Math.max(input.amount ?? 700, 100), 3000);
    const direction = input.direction ?? "down";
    const x = direction === "left" ? -amount : direction === "right" ? amount : 0;
    const y = direction === "up" ? -amount : direction === "down" ? amount : 0;

    await tab.runJs(`window.scrollBy({ left: ${x}, top: ${y}, behavior: "smooth" });`);
    await sleep(400);

    return this.observePage(tab.id);
  }

  async waitForPage(
    milliseconds: number,
    tabId?: string | null,
  ): Promise<BrowserToolResult> {
    const tab = this.getTab(tabId);
    if (!tab) {
      return {
        ok: false,
        tabId: null,
        url: null,
        error: "No active tab is available.",
      };
    }

    await sleep(Math.min(Math.max(milliseconds, 250), 10000));
    return this.observePage(tab.id);
  }

  async extractPageInfo(tabId?: string | null): Promise<BrowserToolResult> {
    return this.observePage(tabId);
  }

  private async captureScreenshot(tab: Tab): Promise<string | undefined> {
    try {
      const image = await tab.screenshot();
      return image.toDataURL();
    } catch (error) {
      console.error("Failed to capture automation screenshot:", error);
      return undefined;
    }
  }

  private async getPageObservation(tab: Tab): Promise<PageObservation> {
    return (await tab.runJs(`
      (() => {
        const getSelector = (element) => {
          if (element.id) return "#" + CSS.escape(element.id);
          const parts = [];
          let node = element;
          while (node && node.nodeType === Node.ELEMENT_NODE && parts.length < 4) {
            let selector = node.nodeName.toLowerCase();
            if (node.classList.length > 0) {
              selector += "." + Array.from(node.classList).slice(0, 2).map((name) => CSS.escape(name)).join(".");
            }
            const parent = node.parentElement;
            if (parent) {
              const siblings = Array.from(parent.children).filter((child) => child.nodeName === node.nodeName);
              if (siblings.length > 1) {
                selector += ":nth-of-type(" + (siblings.indexOf(node) + 1) + ")";
              }
            }
            parts.unshift(selector);
            node = parent;
          }
          return parts.join(" > ");
        };

        const textFor = (element) => {
          const text = [
            element.innerText,
            element.textContent,
            element.getAttribute("aria-label"),
            element.getAttribute("title"),
            element.getAttribute("alt"),
          ].filter(Boolean).join(" ");
          return text.replace(/\\s+/g, " ").trim().slice(0, 160);
        };

        const labelFor = (element) => {
          if (element.id) {
            const label = document.querySelector("label[for='" + CSS.escape(element.id) + "']");
            if (label?.innerText) return label.innerText.replace(/\\s+/g, " ").trim();
          }
          const parentLabel = element.closest("label");
          return parentLabel?.innerText?.replace(/\\s+/g, " ").trim() || "";
        };

        const candidates = Array.from(document.querySelectorAll(
          "a, button, input, textarea, select, [role=button], [role=link], [contenteditable=true]"
        )).filter((element) => {
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
        }).slice(0, ${MAX_INTERACTIVE_ELEMENTS});

        return {
          url: location.href,
          title: document.title,
          text: document.documentElement.innerText.replace(/\\s+/g, " ").trim().slice(0, ${MAX_PAGE_TEXT_LENGTH}),
          interactiveElements: candidates.map((element, index) => {
            const type = (element.getAttribute("type") || "").toLowerCase();
            const text = textFor(element);
            const label = labelFor(element);
            const placeholder = element.getAttribute("placeholder") || "";
            const name = element.getAttribute("name") || "";
            const ariaLabel = element.getAttribute("aria-label") || "";
            const href = element.getAttribute("href") || "";
            const combined = [type, text, label, placeholder, name, ariaLabel, href].join(" ");
            const hrefProtocol = href ? (() => {
              try {
                return new URL(href, location.href).protocol;
              } catch {
                return "";
              }
            })() : "";
            const nonWebProtocol = hrefProtocol && !["http:", "https:"].includes(hrefProtocol);
            return {
              index,
              tag: element.tagName.toLowerCase(),
              type,
              text,
              label,
              placeholder,
              name,
              ariaLabel,
              href,
              selector: getSelector(element),
              sensitive: ${SENSITIVE_PATTERN}.test(combined),
              danger: ${DANGER_PATTERN}.test(combined) || element.hasAttribute("download") || Boolean(nonWebProtocol),
            };
          }),
        };
      })();
    `)) as PageObservation;
  }

  private async findTarget(
    tab: Tab,
    input: {
      selector?: string;
      text?: string;
      index?: number;
    },
  ): Promise<TargetLookup> {
    const observation = await this.getPageObservation(tab);
    const requestedText = input.text?.trim().toLowerCase();

    let element: InteractiveElementSummary | undefined;
    if (typeof input.index === "number") {
      element = observation.interactiveElements.find(
        (candidate) => candidate.index === input.index,
      );
    }

    if (!element && input.selector) {
      element = observation.interactiveElements.find(
        (candidate) => candidate.selector === input.selector,
      );
    }

    if (!element && requestedText) {
      element = observation.interactiveElements.find((candidate) =>
        [
          candidate.text,
          candidate.label,
          candidate.placeholder,
          candidate.name,
          candidate.ariaLabel,
        ]
          .join(" ")
          .toLowerCase()
          .includes(requestedText),
      );
    }

    if (!element) {
      return { found: false, blocked: false };
    }

    if (element.sensitive) {
      return {
        found: true,
        blocked: true,
        element,
        reason:
          "The target looks like a credential, payment, identity, or security field.",
      };
    }

    if (element.danger) {
      return {
        found: true,
        blocked: true,
        element,
        reason:
          "The target looks like a payment, account, destructive, download, upload, or submit action.",
      };
    }

    return { found: true, blocked: false, element };
  }

  private reportBlocked(action: string, reason: string, tab: Tab): void {
    const id = makeId("blocked");
    this.emitBlockedAction({
      id,
      action,
      reason,
      tabId: tab.id,
      url: tab.url,
    });
    this.emitAgentEvent({
      id,
      type: "tool",
      status: "blocked",
      title: `${action} blocked`,
      tabId: tab.id,
      url: tab.url,
      error: reason,
      timestamp: Date.now(),
    });
  }

  private formatObservation(observation: PageObservation): string {
    const elements = observation.interactiveElements
      .map((element) => {
        const label =
          element.text ||
          element.label ||
          element.placeholder ||
          element.name ||
          element.ariaLabel ||
          element.href ||
          "(unlabeled)";
        const flags = [
          element.sensitive ? "sensitive" : "",
          element.danger ? "blocked-risk" : "",
        ]
          .filter(Boolean)
          .join(", ");
        return `[${element.index}] ${element.tag}${element.type ? `:${element.type}` : ""} "${label}" selector=${element.selector}${flags ? ` (${flags})` : ""}`;
      })
      .join("\n");

    return [
      `Title: ${observation.title || "(untitled)"}`,
      `URL: ${observation.url}`,
      `Text: ${observation.text || "(no readable text)"}`,
      elements ? `Interactive elements:\n${elements}` : "Interactive elements: none",
    ].join("\n\n");
  }
}
