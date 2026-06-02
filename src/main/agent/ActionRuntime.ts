import type {
  ActionResult,
  AgentAction,
  ExtractedDataset,
  PageElement,
  PageState,
  SafetyLevel,
} from "../../shared/agent";
import type { Window } from "../Window";
import { createId, nowIso } from "./ids";

const OVERLAY_SCRIPT = String.raw`
(() => {
  if (window.__blueberryPilotOverlay) return;
  const root = document.createElement("div");
  root.id = "__blueberry-pilot-overlay";
  root.style.cssText = "position:fixed;inset:0;z-index:2147483647;pointer-events:none;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif";
  const cursor = document.createElement("div");
  cursor.style.cssText = "position:fixed;width:18px;height:18px;border-radius:999px;background:#4f46e5;box-shadow:0 0 0 5px rgba(79,70,229,.18);transform:translate(-50%,-50%);transition:left .22s ease,top .22s ease;left:24px;top:24px";
  const spotlight = document.createElement("div");
  spotlight.style.cssText = "position:fixed;border:2px solid #4f46e5;border-radius:8px;box-shadow:0 0 0 9999px rgba(15,23,42,.08),0 0 0 5px rgba(79,70,229,.18);opacity:0;transition:all .18s ease";
  const toast = document.createElement("div");
  toast.style.cssText = "position:fixed;left:16px;bottom:16px;max-width:min(360px,calc(100vw - 32px));padding:9px 11px;border-radius:8px;background:rgba(20,20,20,.92);color:white;font-size:12px;line-height:1.35;box-shadow:0 12px 30px rgba(0,0,0,.22);opacity:0;transition:opacity .16s ease";
  root.append(spotlight, cursor, toast);
  document.documentElement.appendChild(root);
  window.__blueberryPilotOverlay = {
    show(selector, label) {
      const node = selector ? document.querySelector(selector) : null;
      if (node) {
        const rect = node.getBoundingClientRect();
        cursor.style.left = Math.round(rect.left + rect.width / 2) + "px";
        cursor.style.top = Math.round(rect.top + rect.height / 2) + "px";
        spotlight.style.left = Math.max(0, Math.round(rect.left) - 4) + "px";
        spotlight.style.top = Math.max(0, Math.round(rect.top) - 4) + "px";
        spotlight.style.width = Math.round(rect.width + 8) + "px";
        spotlight.style.height = Math.round(rect.height + 8) + "px";
        spotlight.style.opacity = "1";
      } else {
        spotlight.style.opacity = "0";
      }
      toast.textContent = label || "";
      toast.style.opacity = label ? "1" : "0";
    },
    clear() {
      spotlight.style.opacity = "0";
      toast.style.opacity = "0";
    }
  };
})()
`;

const CLEAR_OVERLAY_SCRIPT = String.raw`
(() => {
  if (window.__blueberryPilotOverlay) {
    window.__blueberryPilotOverlay.clear();
  }
})()
`;

const NAVIGATION_TIMEOUT_MS = 15_000;
const SCRIPT_TIMEOUT_MS = 8_000;
const MAX_WAIT_MS = 5_000;
const MAX_SCROLL_PX = 2_000;
const MAX_BACKGROUND_EXPLORATION_TABS = 3;
const MAX_BACKGROUND_SEARCH_TABS = 3;
const BACKGROUND_TEXT_LIMIT = 1600;
const BLOCKED_RESULT_HOSTS = [
  "google.",
  "youtube.com",
  "support.google.",
  "accounts.google.",
];
const UI_RESULT_PATTERN =
  /^(result|results|more results|περισσότερα αποτελέσματα|images|videos|news|shopping|maps|settings|search settings|ρυθμίσεις αναζήτησης|accessibility|προσβασιμότητα|sign in|login|tools|all|όλα|ai mode|λειτουργία ai)$/i;

export class ActionRuntime {
  constructor(private readonly mainWindow: Window) {}

  enrichAction(action: AgentAction, state: PageState): AgentAction {
    const target = this.findTarget(action, state);
    const safetyLevel = this.classifyAction(action, target);

    return {
      ...action,
      id: action.id || createId("action"),
      selector: action.selector || target?.selector,
      targetElementId: action.targetElementId || target?.id,
      safetyLevel,
    };
  }

  needsApproval(action: AgentAction): boolean {
    return (
      action.safetyLevel === "sensitive" || action.safetyLevel === "dangerous"
    );
  }

  async execute(action: AgentAction, state: PageState): Promise<ActionResult> {
    const tab = action.tabId
      ? this.mainWindow.getTab(action.tabId)
      : this.mainWindow.activeTab;
    if (!tab) {
      return this.result(
        action,
        false,
        "No active tab is available.",
        undefined,
        "No active tab",
      );
    }

    try {
      await this.showOverlay(action);

      switch (action.kind) {
        case "navigate":
          if (!action.url) throw new Error("Navigate action is missing a URL.");
          await this.withTimeout(
            tab.loadURL(this.normalizeUrl(action.url)),
            NAVIGATION_TIMEOUT_MS,
            `Timed out navigating to ${action.url}`,
          );
          await this.wait(500);
          return this.result(action, true, `Navigated to ${action.url}`);

        case "click":
          await this.click(tab, action, state);
          await this.wait(450);
          return this.result(action, true, `Clicked ${action.label}`);

        case "type":
          if (!action.text) throw new Error("Type action is missing text.");
          await this.typeInto(tab, action, state);
          return this.result(action, true, `Typed into ${action.label}`);

        case "press":
          if (!action.key) throw new Error("Press action is missing a key.");
          tab.webContents.sendInputEvent({
            type: "keyDown",
            keyCode: action.key,
          });
          tab.webContents.sendInputEvent({
            type: "keyUp",
            keyCode: action.key,
          });
          await this.wait(250);
          return this.result(action, true, `Pressed ${action.key}`);

        case "scroll":
          await this.runJs(
            tab,
            `window.scrollBy({ top: ${this.scrollDelta(action)}, behavior: "smooth" })`,
          );
          await this.wait(600);
          return this.result(
            action,
            true,
            `Scrolled ${action.direction || "down"}`,
          );

        case "wait":
          await this.wait(this.waitDuration(action));
          return this.result(action, true, "Waited for the page.");

        case "extract": {
          const dataset = await this.extract(tab, action, state);
          const ok = dataset.rows.length > 0;
          return this.result(
            action,
            ok,
            ok
              ? `Extracted ${dataset.rows.length} rows.`
              : "No useful extractable results were found on the page.",
            ok ? dataset : undefined,
            ok ? undefined : "No extractable results",
          );
        }

        case "openTab": {
          const newTab = this.mainWindow.createTab(action.url);
          this.mainWindow.switchActiveTab(newTab.id);
          await this.wait(500);
          return this.result(action, true, `Opened tab ${newTab.id}`);
        }

        case "switchTab":
          if (!action.tabId)
            throw new Error("Switch tab action is missing tabId.");
          this.mainWindow.switchActiveTab(action.tabId);
          return this.result(action, true, `Switched to ${action.tabId}`);

        case "inspectElement":
          return this.result(
            action,
            true,
            "Inspected element.",
            this.findTarget(action, state),
          );

        case "runPageScript":
          if (!action.script)
            throw new Error("Script action is missing script.");
          return this.result(
            action,
            true,
            "Ran page script.",
            await this.runJs(tab, action.script),
          );

        case "askUser":
        case "confirmRiskyAction":
          return this.result(
            action,
            false,
            "This action must be handled by an approval prompt.",
          );

        case "finish":
          return this.result(action, true, action.label || "Finished.");

        case "select":
        case "download":
        case "upload":
          return this.result(
            action,
            false,
            `${action.kind} is not implemented in the MVP runtime.`,
          );
      }
    } catch (error) {
      return this.result(
        action,
        false,
        error instanceof Error ? error.message : "Action failed.",
        undefined,
        error instanceof Error ? error.message : "Unknown action error",
      );
    } finally {
      await this.runJs(tab, CLEAR_OVERLAY_SCRIPT).catch(() => undefined);
    }
  }

  private findTarget(
    action: AgentAction,
    state: PageState,
  ): PageElement | null {
    if (action.targetElementId) {
      return (
        state.elements.find(
          (element) => element.id === action.targetElementId,
        ) ?? null
      );
    }

    if (action.selector) {
      return (
        state.elements.find((element) =>
          element.selectorCandidates.includes(action.selector || ""),
        ) ?? null
      );
    }

    const label = [action.label, action.text]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    if (!label) return null;

    return (
      state.elements.find((element) => {
        const haystack =
          `${element.name} ${element.text} ${element.placeholder ?? ""}`.toLowerCase();
        return (
          haystack.includes(label) || label.includes(element.name.toLowerCase())
        );
      }) ?? null
    );
  }

  private classifyAction(
    action: AgentAction,
    target: PageElement | null,
  ): SafetyLevel {
    if (
      action.safetyLevel === "dangerous" ||
      action.safetyLevel === "sensitive"
    ) {
      return action.safetyLevel;
    }

    if (
      target?.safetyLevel === "dangerous" ||
      target?.safetyLevel === "sensitive"
    ) {
      return target.safetyLevel;
    }

    if (
      action.kind === "runPageScript" ||
      action.kind === "upload" ||
      action.kind === "download"
    ) {
      return "sensitive";
    }

    if (action.kind === "type" && target?.type === "password") {
      return "sensitive";
    }

    if (
      ["navigate", "click", "type", "select", "openTab", "switchTab"].includes(
        action.kind,
      )
    ) {
      return target?.safetyLevel === "medium" ? "medium" : "medium";
    }

    return "safe";
  }

  private async click(
    tab: NonNullable<Window["activeTab"]>,
    action: AgentAction,
    state: PageState,
  ): Promise<void> {
    const selector =
      action.selector || this.findTarget(action, state)?.selector;
    if (!selector) throw new Error("Click action has no selector.");

    const script = `
      (() => {
        const node = document.querySelector(${JSON.stringify(selector)});
        if (!node) throw new Error("Target not found: ${selector.replace(/"/g, '\\"')}");
        node.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
        node.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
        node.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
        node.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
        node.click();
        return true;
      })()
    `;
    await this.runJs(tab, script);
  }

  private async typeInto(
    tab: NonNullable<Window["activeTab"]>,
    action: AgentAction,
    state: PageState,
  ): Promise<void> {
    const selector =
      action.selector || this.findTarget(action, state)?.selector;
    if (!selector) throw new Error("Type action has no selector.");

    const script = `
      (() => {
        const node = document.querySelector(${JSON.stringify(selector)});
        if (!node) throw new Error("Target not found: ${selector.replace(/"/g, '\\"')}");
        node.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
        node.focus();
        const value = ${JSON.stringify(action.text || "")};
        if ("value" in node) {
          node.value = value;
          node.dispatchEvent(new Event("input", { bubbles: true }));
          node.dispatchEvent(new Event("change", { bubbles: true }));
        } else {
          node.textContent = value;
          node.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: value }));
        }
        return true;
      })()
    `;
    await this.runJs(tab, script);
  }

  private async extract(
    tab: NonNullable<Window["activeTab"]>,
    action: AgentAction,
    state: PageState,
  ): Promise<ExtractedDataset> {
    const rowsFromTables = this.extractTableRows(state);

    if (rowsFromTables.length > 0) {
      return {
        id: createId("data"),
        label: action.extractionGoal || "Extracted table data",
        sourceUrl: state.url,
        columns: Object.keys(rowsFromTables[0] ?? {}),
        rows: rowsFromTables.slice(0, 60),
        extractedAt: nowIso(),
      };
    }

    const pageRows = (await this.runJs(
      tab,
      String.raw`
      (() => {
        function textOf(node) {
          return (node?.innerText || node?.textContent || "").replace(/\s+/g, " ").trim();
        }

        function cleanUrl(value) {
          try {
            const url = new URL(value, location.href);
            if (!/^https?:$/i.test(url.protocol)) return "";
            if (url.hostname.includes("google.") && (url.pathname === "/search" || url.pathname === "/url")) {
              return url.searchParams.get("q") || url.searchParams.get("url") || "";
            }
            return url.href;
          } catch {
            return "";
          }
        }

        function hostOf(value) {
          try {
            return new URL(value).hostname.replace(/^www\./, "");
          } catch {
            return "";
          }
        }

        function priceOf(text) {
          return (text.match(/(?:[$€£]\s?[\d,.]+|[\d,.]+\s?(?:€|EUR|USD|GBP|\$))/i) || [])[0] || "";
        }

        function rowFromLink(link) {
          const url = cleanUrl(link.href);
          if (!url || url.startsWith(location.origin + "/search")) return null;

          const root = link.closest("div.g, div.MjjYud, div.SoaBEf, article, li, section, [class*='card'], [class*='result']") || link.parentElement;
          const rootText = textOf(root);
          const heading = textOf(link.querySelector("h1,h2,h3,h4")) || textOf(link);
          if (!heading || heading.length < 3 || /^(images|videos|news|shopping|maps)$/i.test(heading)) return null;

          const image = root?.querySelector("img")?.src || "";
          const lines = rootText.split(/ (?=[A-ZΑ-Ω0-9])/).map((line) => line.trim()).filter(Boolean);
          const description = lines
            .filter((line) => line !== heading && !line.includes(url) && !line.includes(hostOf(url)))
            .join(" ")
            .slice(0, 520);

          return {
            title: heading.slice(0, 180),
            description,
            url,
            source: hostOf(url),
            image,
            price: priceOf(rootText),
          };
        }

        const linkedRows = Array.from(document.querySelectorAll("a[href]"))
          .filter((link) => link.querySelector("h1,h2,h3,h4") || textOf(link).length > 12)
          .map(rowFromLink)
          .filter(Boolean);

        const cardRows = Array.from(document.querySelectorAll("article, [class*='card'], [class*='result'], li, section"))
          .filter((node) => {
            const rect = node.getBoundingClientRect();
            const text = textOf(node);
            return rect.width > 120 && rect.height > 40 && text.length > 20;
          })
          .slice(0, 40)
          .map((node) => {
          const link = node.querySelector("a[href]");
          const img = node.querySelector("img");
          const text = textOf(node);
          const url = link ? cleanUrl(link.href) : "";
          return {
            title: textOf(node.querySelector("h1,h2,h3,h4,a")) || text.slice(0, 140),
            description: text.slice(0, 420),
            url,
            source: hostOf(url),
            image: img?.src || "",
            price: priceOf(text),
          };
        });

        const seen = new Set();
        return [...linkedRows, ...cardRows]
          .filter((row) => {
            const key = (row.url || row.title).toLowerCase();
            if (!key || seen.has(key)) return false;
            seen.add(key);
            return row.title || row.description;
          })
          .slice(0, 24);
      })()
    `,
    )) as Array<Record<string, string>>;

    const candidateRows = this.cleanExtractedRows(
      pageRows.filter((row) => row.title || row.description),
      action,
    );
    const rows = this.cleanExtractedRows(
      await this.enrichRowsFromBackgroundPages(candidateRows, action),
      action,
    );
    return {
      id: createId("data"),
      label: action.extractionGoal || "Extracted page data",
      sourceUrl: state.url,
      columns: ["title", "price", "source", "description", "url", "image"],
      rows: rows.slice(0, 60),
      extractedAt: nowIso(),
    };
  }

  private async enrichRowsFromBackgroundPages(
    rows: Array<Record<string, string>>,
    action: AgentAction,
  ): Promise<Array<Record<string, string>>> {
    const rowsToExplore = this.relevantRows(rows, action)
      .filter((row) => this.isExplorableUrl(row.url || ""))
      .slice(0, MAX_BACKGROUND_EXPLORATION_TABS);

    if (rowsToExplore.length === 0) {
      return this.actionNeedsPriceEvidence(action)
        ? await this.enrichMissingPricesFromSearch(rows)
        : rows;
    }

    const enrichments: Array<Record<string, string>> = await Promise.all(
      rowsToExplore.map(async (row) => {
        const tab = this.mainWindow.createTab("about:blank");
        try {
          await this.withTimeout(
            tab.loadURL(row.url),
            NAVIGATION_TIMEOUT_MS,
            `Timed out exploring ${row.url}`,
          );
          await this.wait(500);
          const text = await this.withTimeout(
            tab.getTabText(),
            SCRIPT_TIMEOUT_MS,
            `Timed out reading ${row.url}`,
          );
          const title = tab.title && tab.title !== "New Tab" ? tab.title : "";
          const description = this.summarizePageText(text);
          const price = row.price || this.priceFromText(text);

          return {
            url: row.url,
            title: title || row.title,
            description: description || row.description,
            price,
            explored: "yes",
            explorationError: "",
          };
        } catch (error) {
          return {
            url: row.url,
            title: "",
            description: "",
            price: "",
            explored: "failed",
            explorationError:
              error instanceof Error ? error.message : "Exploration failed",
          };
        } finally {
          this.mainWindow.closeTab(tab.id);
        }
      }),
    );

    const enrichedRows = rows.map((row) => {
      const enrichment = enrichments.find((item) => item.url === row.url);
      if (!enrichment) return row;

      return Object.fromEntries(
        Object.entries({ ...row, ...enrichment }).filter(([, value]) =>
          value.trim(),
        ),
      );
    });

    if (!this.actionNeedsPriceEvidence(action)) {
      return enrichedRows;
    }

    return await this.enrichMissingPricesFromSearch(enrichedRows);
  }

  private async enrichMissingPricesFromSearch(
    rows: Array<Record<string, string>>,
  ): Promise<Array<Record<string, string>>> {
    const rowsNeedingPrice = rows
      .filter(
        (row) =>
          this.isRelevantResultRow(row) &&
          row.title &&
          !this.priceFromText(Object.values(row).join(" ")),
      )
      .slice(0, MAX_BACKGROUND_SEARCH_TABS);

    if (rowsNeedingPrice.length === 0) return rows;

    const priceSearches: Array<Record<string, string>> = await Promise.all(
      rowsNeedingPrice.map(async (row) => {
        const query = `${row.title} price buy`;
        const url = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
        const tab = this.mainWindow.createTab("about:blank");

        try {
          await this.withTimeout(
            tab.loadURL(url),
            NAVIGATION_TIMEOUT_MS,
            `Timed out searching prices for ${row.title}`,
          );
          await this.wait(500);
          const text = await this.withTimeout(
            tab.getTabText(),
            SCRIPT_TIMEOUT_MS,
            `Timed out reading price search for ${row.title}`,
          );
          const price = this.priceFromText(text);

          return {
            title: row.title,
            price,
            priceSource: price ? "price search" : "",
            priceSearchUrl: url,
          };
        } catch {
          return {
            title: row.title,
            price: "",
            priceSource: "",
            priceSearchUrl: url,
          };
        } finally {
          this.mainWindow.closeTab(tab.id);
        }
      }),
    );

    return rows.map((row) => {
      const priceSearch = priceSearches.find(
        (item) => item.title.toLowerCase() === row.title.toLowerCase(),
      );
      if (!priceSearch?.price) return row;

      return {
        ...row,
        price: row.price || priceSearch.price,
        priceSource: priceSearch.priceSource,
        priceSearchUrl: priceSearch.priceSearchUrl,
      };
    });
  }

  private actionNeedsPriceEvidence(action: AgentAction): boolean {
    const joined =
      `${action.label} ${action.why} ${action.extractionGoal ?? ""}`.toLowerCase();
    return /\b(cheap|cheapest|price|prices|cost|deal|deals|sale|buy|shop|shopping|budget)\b/.test(
      joined,
    );
  }

  private cleanExtractedRows(
    rows: Array<Record<string, string>>,
    action?: AgentAction,
  ): Array<Record<string, string>> {
    const seen = new Set<string>();
    const terms = action ? this.relevanceTerms(action) : [];

    return rows
      .map((row) => ({
        ...row,
        title: (row.title || "").replace(/\s+/g, " ").trim(),
        description: (row.description || "").replace(/\s+/g, " ").trim(),
        source: (row.source || "").replace(/^www\./, "").trim(),
        price: (row.price || "").trim(),
        url: (row.url || "").trim(),
      }))
      .filter((row) => {
        const key = (row.url || row.title).toLowerCase();

        if (!key || seen.has(key)) return false;
        if (!row.title || row.title.length < 4) return false;
        if (!this.isRelevantResultRow(row)) return false;
        if (!row.url && !row.source && row.description.length < 30)
          return false;
        if (
          terms.length > 0 &&
          !this.rowMatchesRelevanceTerms(row, terms) &&
          this.isLikelySearchResult(row)
        ) {
          return false;
        }

        seen.add(key);
        return true;
      })
      .slice(0, 24);
  }

  private relevantRows(
    rows: Array<Record<string, string>>,
    action: AgentAction,
  ): Array<Record<string, string>> {
    const terms = this.relevanceTerms(action);
    if (terms.length === 0)
      return rows.filter((row) => this.isRelevantResultRow(row));

    const stronglyRelevant = rows.filter(
      (row) =>
        this.isRelevantResultRow(row) &&
        this.rowMatchesRelevanceTerms(row, terms),
    );

    return stronglyRelevant.length > 0
      ? stronglyRelevant
      : rows.filter((row) => this.isRelevantResultRow(row));
  }

  private relevanceTerms(action: AgentAction): string[] {
    const joined =
      `${action.label} ${action.why} ${action.extractionGoal ?? ""}`.toLowerCase();
    const stopWords = new Set([
      "find",
      "search",
      "cheap",
      "cheapest",
      "price",
      "prices",
      "buy",
      "shop",
      "shopping",
      "deal",
      "deals",
      "for",
      "the",
      "with",
      "current",
      "goal",
      "extract",
      "results",
      "product",
      "products",
      "information",
      "relevant",
    ]);

    return Array.from(
      new Set(
        joined
          .split(/[^a-z0-9]+/i)
          .map((term) => term.trim())
          .filter((term) => term.length >= 3 && !stopWords.has(term)),
      ),
    ).slice(0, 8);
  }

  private rowMatchesRelevanceTerms(
    row: Record<string, string>,
    terms: string[],
  ): boolean {
    const haystack =
      `${row.title} ${row.description} ${row.source} ${row.url}`.toLowerCase();
    return terms.some((term) => haystack.includes(term));
  }

  private isLikelySearchResult(row: Record<string, string>): boolean {
    return Boolean(row.url || row.source);
  }

  private isRelevantResultRow(row: Record<string, string>): boolean {
    const title = (row.title || "").trim();
    const description = (row.description || "").trim();
    const url = row.url || "";
    const source = row.source || "";
    const combined = `${title} ${description}`.toLowerCase();

    if (!title || title.length < 4) return false;
    if (UI_RESULT_PATTERN.test(title)) return false;
    if (
      combined.includes("accessibility links") ||
      combined.includes("skip to main content") ||
      combined.includes("looking for results in english") ||
      combined.includes("change to english") ||
      combined.includes("παραμονή στα ελληνικά") ||
      combined.includes("ρυθμίσεις γλώσσας")
    ) {
      return false;
    }
    if (this.isBlockedResultUrl(url) || this.isBlockedResultUrl(source)) {
      return false;
    }

    return true;
  }

  private isExplorableUrl(url: string): boolean {
    return /^https?:\/\//i.test(url) && !this.isBlockedResultUrl(url);
  }

  private isBlockedResultUrl(value: string): boolean {
    if (!value) return false;
    try {
      const host = new URL(value).hostname.toLowerCase();
      return BLOCKED_RESULT_HOSTS.some((blockedHost) =>
        host.includes(blockedHost),
      );
    } catch {
      return BLOCKED_RESULT_HOSTS.some((blockedHost) =>
        value.toLowerCase().includes(blockedHost),
      );
    }
  }

  private summarizePageText(text: string): string {
    return text.replace(/\s+/g, " ").trim().slice(0, BACKGROUND_TEXT_LIMIT);
  }

  private priceFromText(text: string): string {
    return (
      text.match(/(?:[$€£]\s?[\d,.]+|[\d,.]+\s?(?:€|EUR|USD|GBP|\$))/i)?.[0] ||
      ""
    );
  }

  private extractTableRows(state: PageState): Array<Record<string, string>> {
    return state.tables.flatMap((table) => {
      const headers =
        table.headers.length > 0
          ? table.headers
          : (table.rows[0]?.map((_, index) => `Column ${index + 1}`) ?? []);
      const rows = table.rows
        .slice(table.headers.length > 0 ? 0 : 1)
        .map((row) =>
          Object.fromEntries(
            headers.map((header, index) => [
              header || `Column ${index + 1}`,
              row[index] || "",
            ]),
          ),
        );

      return this.isUsefulTable(headers, rows) ? rows : [];
    });
  }

  private isUsefulTable(
    headers: string[],
    rows: Array<Record<string, string>>,
  ): boolean {
    if (rows.length < 2) return false;

    const joinedHeaders = headers.join(" ").toLowerCase();
    const joinedRows = rows
      .flatMap((row) => Object.values(row))
      .join(" ")
      .toLowerCase();
    const textValues = rows
      .flatMap((row) => Object.values(row))
      .map((value) => value.trim())
      .filter(Boolean);
    const nonNumericValues = textValues.filter(
      (value) => !/^[\d\s.,€$£-]+$/.test(value),
    );

    if (nonNumericValues.length < Math.min(3, textValues.length)) return false;
    if (/^(?:\s*(?:column\s*)?\d+\s*)+$/.test(joinedHeaders)) return false;
    if (/^(?:\s*\d+\s*)+$/.test(joinedRows)) return false;

    return true;
  }

  private async showOverlay(action: AgentAction): Promise<void> {
    const tab = this.mainWindow.activeTab;
    if (!tab) return;
    await this.runJs(tab, OVERLAY_SCRIPT).catch(() => undefined);
    const selector = action.selector ? JSON.stringify(action.selector) : "null";
    const label = JSON.stringify(action.label);
    await this.runJs(
      tab,
      `window.__blueberryPilotOverlay?.show(${selector}, ${label})`,
    ).catch(() => undefined);
  }

  private normalizeUrl(url: string): string {
    const trimmed = url.trim();
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) return trimmed;
    if (trimmed.includes(".") && !trimmed.includes(" "))
      return `https://${trimmed}`;
    return `https://www.google.com/search?q=${encodeURIComponent(trimmed)}`;
  }

  private scrollDelta(action: AgentAction): number {
    const amount = Math.min(Math.abs(action.amount ?? 650), MAX_SCROLL_PX);
    if (action.direction === "up" || action.direction === "left")
      return -Math.abs(amount);
    return Math.abs(amount);
  }

  private waitDuration(action: AgentAction): number {
    return Math.min(Math.max(action.amount ?? 1000, 0), MAX_WAIT_MS);
  }

  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private async runJs(
    tab: NonNullable<Window["activeTab"]>,
    code: string,
  ): Promise<unknown> {
    return await this.withTimeout(
      tab.runJs(code),
      SCRIPT_TIMEOUT_MS,
      "Timed out running page script.",
    );
  }

  private async withTimeout<T>(
    promise: Promise<T>,
    timeoutMs: number,
    message: string,
  ): Promise<T> {
    return await new Promise<T>((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        reject(new Error(message));
      }, timeoutMs);

      promise.then(
        (value) => {
          clearTimeout(timeoutId);
          resolve(value);
        },
        (error: unknown) => {
          clearTimeout(timeoutId);
          reject(error);
        },
      );
    });
  }

  private result(
    action: AgentAction,
    ok: boolean,
    message: string,
    data?: unknown,
    error?: string,
  ): ActionResult {
    return {
      actionId: action.id,
      ok,
      message,
      completedAt: nowIso(),
      safetyLevel: action.safetyLevel,
      data,
      error,
    };
  }
}
