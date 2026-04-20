import { dialog, ipcMain, WebContents } from "electron";
import { readFile } from "node:fs/promises";
import { extname, basename } from "node:path";
import type { Window } from "./Window";
import type { WorkspaceAttachment } from "./agentTypes";

export class EventManager {
  private static currentWindow: Window | null = null;
  private static handlersRegistered = false;
  private mainWindow: Window;

  constructor(mainWindow: Window) {
    this.mainWindow = mainWindow;
    EventManager.currentWindow = mainWindow;

    if (!EventManager.handlersRegistered) {
      this.setupEventHandlers();
      EventManager.handlersRegistered = true;
    }
  }

  private static getWindow(): Window | null {
    return EventManager.currentWindow;
  }

  private setupEventHandlers(): void {
    this.handleTabEvents();
    this.handleSidebarEvents();
    this.handlePageContentEvents();
    this.handleDarkModeEvents();
    this.handleDebugEvents();
  }

  private handleTabEvents(): void {
    ipcMain.handle("create-tab", (_, url?: string) => {
      const window = EventManager.getWindow();
      if (!window) return null;

      const newTab = window.createTab(url);
      return { id: newTab.id, title: newTab.title, url: newTab.url };
    });

    ipcMain.handle("close-tab", (_, id: string) => {
      EventManager.getWindow()?.closeTab(id);
      return true;
    });

    ipcMain.handle("switch-tab", (_, id: string) => {
      EventManager.getWindow()?.switchActiveTab(id);
      return true;
    });

    ipcMain.handle("get-tabs", () => {
      const window = EventManager.getWindow();
      if (!window) return [];

      const activeTabId = window.activeTab?.id;
      return window.allTabs.map((tab) => ({
        id: tab.id,
        title: tab.title,
        url: tab.url,
        isActive: activeTabId === tab.id,
      }));
    });

    ipcMain.handle("navigate-to", (_, url: string) => {
      EventManager.getWindow()?.activeTab?.loadURL(url);
      return true;
    });

    ipcMain.handle("navigate-tab", async (_, tabId: string, url: string) => {
      const tab = EventManager.getWindow()?.getTab(tabId);
      if (tab) {
        await tab.loadURL(url);
        return true;
      }
      return false;
    });

    ipcMain.handle("go-back", () => {
      EventManager.getWindow()?.activeTab?.goBack();
      return true;
    });

    ipcMain.handle("go-forward", () => {
      EventManager.getWindow()?.activeTab?.goForward();
      return true;
    });

    ipcMain.handle("reload", () => {
      EventManager.getWindow()?.activeTab?.reload();
      return true;
    });

    ipcMain.handle("tab-go-back", (_, tabId: string) => {
      const tab = EventManager.getWindow()?.getTab(tabId);
      if (tab) {
        tab.goBack();
        return true;
      }
      return false;
    });

    ipcMain.handle("tab-go-forward", (_, tabId: string) => {
      const tab = EventManager.getWindow()?.getTab(tabId);
      if (tab) {
        tab.goForward();
        return true;
      }
      return false;
    });

    ipcMain.handle("tab-reload", (_, tabId: string) => {
      const tab = EventManager.getWindow()?.getTab(tabId);
      if (tab) {
        tab.reload();
        return true;
      }
      return false;
    });

    ipcMain.handle("tab-screenshot", async (_, tabId: string) => {
      const tab = EventManager.getWindow()?.getTab(tabId);
      if (tab) {
        const image = await tab.screenshot();
        return image.toDataURL();
      }
      return null;
    });

    ipcMain.handle("tab-run-js", async (_, tabId: string, code: string) => {
      const tab = EventManager.getWindow()?.getTab(tabId);
      if (tab) {
        return await tab.runJs(code);
      }
      return null;
    });

    ipcMain.handle("get-active-tab-info", () => {
      const activeTab = EventManager.getWindow()?.activeTab;
      if (!activeTab) return null;

      return {
        id: activeTab.id,
        url: activeTab.url,
        title: activeTab.title,
        canGoBack: activeTab.webContents.canGoBack(),
        canGoForward: activeTab.webContents.canGoForward(),
      };
    });
  }

  private handleSidebarEvents(): void {
    ipcMain.handle("toggle-sidebar", () => {
      const window = EventManager.getWindow();
      if (!window) return false;

      window.sidebar.toggle();
      window.updateAllBounds();
      return true;
    });

    ipcMain.handle("sidebar-chat-message", async (_, request) => {
      const window = EventManager.getWindow();
      if (!window) return false;

      return await window.sidebar.client.beginChatMessage(request);
    });

    ipcMain.handle("sidebar-apply-sandbox-result", (_, result) => {
      const window = EventManager.getWindow();
      if (!window) return false;

      window.sidebar.client.applySandboxResult(result);
      return true;
    });

    ipcMain.handle("sidebar-complete-chat-message", async (_, messageId: string) => {
      const window = EventManager.getWindow();
      if (!window) return false;

      await window.sidebar.client.completeChatMessage(messageId);
      return true;
    });

    ipcMain.handle("sidebar-clear-chat", () => {
      const window = EventManager.getWindow();
      if (!window) return false;

      window.sidebar.client.clearMessages();
      return true;
    });

    ipcMain.handle("sidebar-get-messages", () => {
      return EventManager.getWindow()?.sidebar.client.getSnapshot() ?? {
        messages: [],
        events: [],
        artifacts: [],
        attachments: [],
      };
    });

    ipcMain.handle("sidebar-select-files", async () => {
      const window = EventManager.getWindow();
      if (!window) return [];

      const result = await dialog.showOpenDialog(window.baseWindow, {
        properties: ["openFile", "multiSelections"],
        filters: [
          {
            name: "Supported files",
            extensions: ["txt", "md", "json", "csv"],
          },
        ],
      });

      if (result.canceled || result.filePaths.length === 0) {
        return window.sidebar.client.getSnapshot().attachments;
      }

      const attachments = await Promise.all(
        result.filePaths.map((filePath, index) =>
          this.readAttachment(filePath, index)
        )
      );

      const nextAttachments = attachments.filter(
        (file): file is WorkspaceAttachment => file !== null
      );

      window.sidebar.client.setAttachments(nextAttachments);
      return nextAttachments;
    });
  }

  private async readAttachment(
    filePath: string,
    index: number
  ): Promise<WorkspaceAttachment | null> {
    try {
      const raw = await readFile(filePath, "utf8");
      const content = raw.length > 50_000 ? `${raw.slice(0, 50_000)}...` : raw;

      return {
        id: `attachment-${Date.now()}-${index}`,
        name: basename(filePath),
        path: filePath,
        mimeType: this.getMimeType(filePath),
        content,
        size: Buffer.byteLength(raw, "utf8"),
      };
    } catch (error) {
      console.error("Failed to read attachment:", filePath, error);
      return null;
    }
  }

  private getMimeType(filePath: string): string {
    switch (extname(filePath).toLowerCase()) {
      case ".json":
        return "application/json";
      case ".csv":
        return "text/csv";
      case ".md":
        return "text/markdown";
      case ".txt":
      default:
        return "text/plain";
    }
  }

  private handlePageContentEvents(): void {
    ipcMain.handle("get-page-content", async () => {
      const activeTab = EventManager.getWindow()?.activeTab;
      if (!activeTab) return null;

      try {
        return await activeTab.getTabHtml();
      } catch (error) {
        console.error("Error getting page content:", error);
        return null;
      }
    });

    ipcMain.handle("get-page-text", async () => {
      const activeTab = EventManager.getWindow()?.activeTab;
      if (!activeTab) return null;

      try {
        return await activeTab.getTabText();
      } catch (error) {
        console.error("Error getting page text:", error);
        return null;
      }
    });

    ipcMain.handle("get-current-url", () => {
      return EventManager.getWindow()?.activeTab?.url ?? null;
    });
  }

  private handleDarkModeEvents(): void {
    ipcMain.on("dark-mode-changed", (event, isDarkMode) => {
      this.broadcastDarkMode(event.sender, isDarkMode);
    });
  }

  private handleDebugEvents(): void {
    ipcMain.on("ping", () => console.log("pong"));
  }

  private broadcastDarkMode(sender: WebContents, isDarkMode: boolean): void {
    const window = EventManager.getWindow();
    if (!window) return;

    if (window.topBar.view.webContents !== sender) {
      window.topBar.view.webContents.send("dark-mode-updated", isDarkMode);
    }

    if (window.sidebar.view.webContents !== sender) {
      window.sidebar.view.webContents.send("dark-mode-updated", isDarkMode);
    }

    window.allTabs.forEach((tab) => {
      if (tab.webContents !== sender) {
        tab.webContents.send("dark-mode-updated", isDarkMode);
      }
    });
  }

  public cleanup(): void {
    if (EventManager.currentWindow === this.mainWindow) {
      EventManager.currentWindow = null;
    }
  }
}
