import { ipcMain, WebContents } from "electron";
import { generateText } from "ai";
import { openai } from "@ai-sdk/openai";
import { anthropic } from "@ai-sdk/anthropic";
import type { Window } from "./Window";

export class EventManager {
  private mainWindow: Window;

  constructor(mainWindow: Window) {
    this.mainWindow = mainWindow;
    this.setupEventHandlers();
  }

  private setupEventHandlers(): void {
    // Tab management events
    this.handleTabEvents();

    // Sidebar events
    this.handleSidebarEvents();

    // Page content events
    this.handlePageContentEvents();

    // DOM bridge for mini-apps
    this.handleDOMBridgeEvents();

    // Vision extraction for mini-apps
    this.handleVisionEvents();

    // Dark mode events
    this.handleDarkModeEvents();

    // Debug events
    this.handleDebugEvents();
  }

  private handleTabEvents(): void {
    // Create new tab
    ipcMain.handle("create-tab", (_, url?: string) => {
      const newTab = this.mainWindow.createTab(url);
      return { id: newTab.id, title: newTab.title, url: newTab.url };
    });

    // Close tab
    ipcMain.handle("close-tab", (_, id: string) => {
      this.mainWindow.closeTab(id);
    });

    // Switch tab
    ipcMain.handle("switch-tab", (_, id: string) => {
      this.mainWindow.switchActiveTab(id);
    });

    // Get tabs
    ipcMain.handle("get-tabs", () => {
      const activeTabId = this.mainWindow.activeTab?.id;
      return this.mainWindow.allTabs.map((tab) => ({
        id: tab.id,
        title: tab.title,
        url: tab.url,
        isActive: activeTabId === tab.id,
      }));
    });

    // Navigation (for compatibility with existing code)
    ipcMain.handle("navigate-to", (_, url: string) => {
      if (this.mainWindow.activeTab) {
        this.mainWindow.activeTab.loadURL(url);
      }
    });

    ipcMain.handle("navigate-tab", async (_, tabId: string, url: string) => {
      const tab = this.mainWindow.getTab(tabId);
      if (tab) {
        await tab.loadURL(url);
        return true;
      }
      return false;
    });

    ipcMain.handle("go-back", () => {
      if (this.mainWindow.activeTab) {
        this.mainWindow.activeTab.goBack();
      }
    });

    ipcMain.handle("go-forward", () => {
      if (this.mainWindow.activeTab) {
        this.mainWindow.activeTab.goForward();
      }
    });

    ipcMain.handle("reload", () => {
      if (this.mainWindow.activeTab) {
        this.mainWindow.activeTab.reload();
      }
    });

    // Tab-specific navigation handlers
    ipcMain.handle("tab-go-back", (_, tabId: string) => {
      const tab = this.mainWindow.getTab(tabId);
      if (tab) {
        tab.goBack();
        return true;
      }
      return false;
    });

    ipcMain.handle("tab-go-forward", (_, tabId: string) => {
      const tab = this.mainWindow.getTab(tabId);
      if (tab) {
        tab.goForward();
        return true;
      }
      return false;
    });

    ipcMain.handle("tab-reload", (_, tabId: string) => {
      const tab = this.mainWindow.getTab(tabId);
      if (tab) {
        tab.reload();
        return true;
      }
      return false;
    });

    ipcMain.handle("tab-screenshot", async (_, tabId: string) => {
      const tab = this.mainWindow.getTab(tabId);
      if (tab) {
        const image = await tab.screenshot();
        return image.toDataURL();
      }
      return null;
    });

    ipcMain.handle("tab-run-js", async (_, tabId: string, code: string) => {
      const tab = this.mainWindow.getTab(tabId);
      if (tab) {
        return await tab.runJs(code);
      }
      return null;
    });

    // Tab info
    ipcMain.handle("get-active-tab-info", () => {
      const activeTab = this.mainWindow.activeTab;
      if (activeTab) {
        return {
          id: activeTab.id,
          url: activeTab.url,
          title: activeTab.title,
          faviconUrl: activeTab.faviconUrl,
          canGoBack: activeTab.webContents.canGoBack(),
          canGoForward: activeTab.webContents.canGoForward(),
        };
      }
      return null;
    });
  }

  private handleSidebarEvents(): void {
    // Toggle sidebar
    ipcMain.handle("toggle-sidebar", () => {
      this.mainWindow.sidebar.toggle();
      this.mainWindow.updateAllBounds();
      return true;
    });

    // Chat message
    ipcMain.handle("sidebar-chat-message", async (_, request) => {
      // The LLMClient now handles getting the screenshot and context directly
      await this.mainWindow.sidebar.client.sendChatMessage(request);
    });

    // Clear chat
    ipcMain.handle("sidebar-clear-chat", () => {
      this.mainWindow.sidebar.client.clearMessages();
      return true;
    });

    // Get messages
    ipcMain.handle("sidebar-get-messages", () => {
      return this.mainWindow.sidebar.client.getMessages();
    });
  }

  private handlePageContentEvents(): void {
    // Get page content
    ipcMain.handle("get-page-content", async () => {
      if (this.mainWindow.activeTab) {
        try {
          return await this.mainWindow.activeTab.getTabHtml();
        } catch (error) {
          console.error("Error getting page content:", error);
          return null;
        }
      }
      return null;
    });

    // Get page text
    ipcMain.handle("get-page-text", async () => {
      if (this.mainWindow.activeTab) {
        try {
          return await this.mainWindow.activeTab.getTabText();
        } catch (error) {
          console.error("Error getting page text:", error);
          return null;
        }
      }
      return null;
    });

    // Get current URL
    ipcMain.handle("get-current-url", () => {
      if (this.mainWindow.activeTab) {
        return this.mainWindow.activeTab.url;
      }
      return null;
    });
  }

  private handleDOMBridgeEvents(): void {
    ipcMain.handle("dom-query", async (_, selector: string) => {
      const tab = this.mainWindow.activeTab;
      if (!tab) return null;
      return await tab.runJs(`
        (() => {
          const el = document.querySelector(${JSON.stringify(selector)});
          if (!el) return null;
          return {
            tagName: el.tagName,
            text: el.innerText,
            html: el.innerHTML,
            attributes: Object.fromEntries([...el.attributes].map(a => [a.name, a.value]))
          };
        })()
      `);
    });

    ipcMain.handle("dom-query-all", async (_, selector: string) => {
      const tab = this.mainWindow.activeTab;
      if (!tab) return [];
      return await tab.runJs(`
        (() => {
          return [...document.querySelectorAll(${JSON.stringify(selector)})].map(el => ({
            tagName: el.tagName,
            text: el.innerText?.substring(0, 500),
            html: el.innerHTML?.substring(0, 1000),
            attributes: Object.fromEntries([...el.attributes].map(a => [a.name, a.value]))
          }));
        })()
      `);
    });

    ipcMain.handle("dom-click", async (_, selector: string) => {
      const tab = this.mainWindow.activeTab;
      if (!tab) return false;
      return await tab.runJs(`
        (() => {
          const el = document.querySelector(${JSON.stringify(selector)});
          if (el) { el.click(); return true; }
          return false;
        })()
      `);
    });

    ipcMain.handle("dom-fill", async (_, selector: string, value: string) => {
      const tab = this.mainWindow.activeTab;
      if (!tab) return false;
      return await tab.runJs(`
        (() => {
          const el = document.querySelector(${JSON.stringify(selector)});
          if (el) {
            el.value = ${JSON.stringify(value)};
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
            return true;
          }
          return false;
        })()
      `);
    });

    ipcMain.handle("dom-get-attribute", async (_, selector: string, attribute: string) => {
      const tab = this.mainWindow.activeTab;
      if (!tab) return null;
      return await tab.runJs(`
        (() => {
          const el = document.querySelector(${JSON.stringify(selector)});
          return el ? el.getAttribute(${JSON.stringify(attribute)}) : null;
        })()
      `);
    });

    ipcMain.handle("dom-execute", async (_, code: string) => {
      const tab = this.mainWindow.activeTab;
      if (!tab) return null;
      return await tab.runJs(code);
    });

    // Remove elements matching selector
    ipcMain.handle("dom-remove", async (_, selector: string) => {
      const tab = this.mainWindow.activeTab;
      if (!tab) return 0;
      return await tab.runJs(`
        (() => {
          const els = [...document.querySelectorAll(${JSON.stringify(selector)})];
          els.forEach(el => el.remove());
          return els.length;
        })()
      `);
    });

    // Hide elements matching selector (reversible)
    ipcMain.handle("dom-hide", async (_, selector: string) => {
      const tab = this.mainWindow.activeTab;
      if (!tab) return 0;
      return await tab.runJs(`
        (() => {
          const els = [...document.querySelectorAll(${JSON.stringify(selector)})];
          els.forEach(el => el.style.display = 'none');
          return els.length;
        })()
      `);
    });

    // Navigate to URL from sidebar
    ipcMain.handle("sidebar-navigate", async (_, url: string) => {
      const tab = this.mainWindow.activeTab;
      if (!tab) return false;
      await tab.loadURL(url);
      return true;
    });

    // Search using default search engine (Google)
    ipcMain.handle("sidebar-search", async (_, query: string) => {
      const tab = this.mainWindow.activeTab;
      if (!tab) return false;
      const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
      await tab.loadURL(searchUrl);
      return true;
    });
  }

  private handleVisionEvents(): void {
    // Vision extraction - take screenshot and use LLM to extract structured data
    ipcMain.handle("vision-extract", async (_, schema: Record<string, { type: string; description?: string }>) => {
      const tab = this.mainWindow.activeTab;
      if (!tab) {
        return { error: "No active tab" };
      }

      try {
        // Take screenshot of current tab
        const image = await tab.screenshot();
        const imageDataUrl = image.toDataURL();

        // Get page URL for context
        const pageUrl = tab.url;

        // Build extraction prompt
        const schemaDescription = Object.entries(schema)
          .map(([key, val]) => `- ${key}: ${val.description || val.type}`)
          .join("\n");

        const prompt = `You are looking at a screenshot of a web page (URL: ${pageUrl}).

Extract the following information from the page:
${schemaDescription}

Return ONLY a JSON object with the extracted values. If a field cannot be found, use null.
Example: {"company": "Acme Inc", "position": "Software Engineer", "salary": null}`;

        // Determine which model to use based on provider
        const provider = process.env.LLM_PROVIDER?.toLowerCase() || "openai";

        let result;
        if (provider === "anthropic") {
          result = await generateText({
            model: anthropic(process.env.LLM_MODEL || "claude-3-5-sonnet-20241022"),
            messages: [
              {
                role: "user",
                content: [
                  { type: "image", image: imageDataUrl },
                  { type: "text", text: prompt },
                ],
              },
            ],
          });
        } else {
          result = await generateText({
            model: openai(process.env.LLM_MODEL || "gpt-4o-mini"),
            messages: [
              {
                role: "user",
                content: [
                  { type: "image", image: imageDataUrl },
                  { type: "text", text: prompt },
                ],
              },
            ],
          });
        }

        // Parse the response as JSON
        const text = result.text.trim();
        // Try to extract JSON from the response (handle markdown code blocks)
        const jsonMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/) || [null, text];
        const jsonStr = jsonMatch[1] || text;

        try {
          const extracted = JSON.parse(jsonStr);
          return { success: true, data: extracted };
        } catch {
          // If parsing fails, return the raw text
          console.error("[vision-extract] Failed to parse JSON:", jsonStr);
          return { error: "Failed to parse LLM response as JSON", raw: text };
        }
      } catch (error) {
        console.error("[vision-extract] Error:", error);
        return { error: error instanceof Error ? error.message : "Unknown error" };
      }
    });

    // Take screenshot only (for apps that want to display it)
    ipcMain.handle("vision-screenshot", async () => {
      const tab = this.mainWindow.activeTab;
      if (!tab) {
        return { error: "No active tab" };
      }
      // TODO: Add full page screenshot support via CDP
      const image = await tab.screenshot();
      return { success: true, dataUrl: image.toDataURL() };
    });
  }

  private handleDarkModeEvents(): void {
    // Dark mode broadcasting
    ipcMain.on("dark-mode-changed", (event, isDarkMode) => {
      this.broadcastDarkMode(event.sender, isDarkMode);
    });
  }

  private handleDebugEvents(): void {
    // Ping test
    ipcMain.on("ping", () => console.log("pong"));

    // Open sidebar devtools
    ipcMain.handle("open-sidebar-devtools", () => {
      this.mainWindow.sidebar.openDevTools();
      return true;
    });

    // Log from renderer to main process
    ipcMain.on("debug-log", (_, ...args) => {
      console.log("[Sidebar]", ...args);
    });
  }

  private broadcastDarkMode(sender: WebContents, isDarkMode: boolean): void {
    // Send to topbar
    if (this.mainWindow.topBar.view.webContents !== sender) {
      this.mainWindow.topBar.view.webContents.send(
        "dark-mode-updated",
        isDarkMode
      );
    }

    // Send to sidebar
    if (this.mainWindow.sidebar.view.webContents !== sender) {
      this.mainWindow.sidebar.view.webContents.send(
        "dark-mode-updated",
        isDarkMode
      );
    }

    // Send to all tabs
    this.mainWindow.allTabs.forEach((tab) => {
      if (tab.webContents !== sender) {
        tab.webContents.send("dark-mode-updated", isDarkMode);
      }
    });
  }

  // Clean up event listeners
  public cleanup(): void {
    ipcMain.removeAllListeners();
  }
}
