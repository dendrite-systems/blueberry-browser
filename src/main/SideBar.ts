import { is } from "@electron-toolkit/utils";
import { BaseWindow, WebContentsView } from "electron";
import { join } from "path";
import { LLMClient } from "./LLMClient";

export class SideBar {
  private webContentsView: WebContentsView;
  private baseWindow: BaseWindow;
  private llmClient: LLMClient;
  private isVisible: boolean = false;
  private isAnimating: boolean = false;
  private animationTimer: NodeJS.Timeout | null = null;
  private readonly SIDEBAR_WIDTH = 450;
  private readonly ANIMATION_DURATION = 200; // milliseconds
  private readonly ANIMATION_FPS = 60;

  constructor(baseWindow: BaseWindow) {
    this.baseWindow = baseWindow;
    this.webContentsView = this.createWebContentsView();
    baseWindow.contentView.addChildView(this.webContentsView);
    this.setupBounds();

    // Initialize LLM client
    this.llmClient = new LLMClient(this.webContentsView.webContents);
  }

  private createWebContentsView(): WebContentsView {
    const webContentsView = new WebContentsView({
      webPreferences: {
        preload: join(__dirname, "../preload/sidebar.js"),
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: false, // Need to disable sandbox for preload to work
      },
    });

    // Set transparent background
    webContentsView.setBackgroundColor('#00000000');

    // Load the Sidebar React app
    if (is.dev && process.env["ELECTRON_RENDERER_URL"]) {
      // In development, load through Vite dev server
      const sidebarUrl = new URL(
        "/sidebar/",
        process.env["ELECTRON_RENDERER_URL"]
      );
      webContentsView.webContents.loadURL(sidebarUrl.toString());
    } else {
      webContentsView.webContents.loadFile(
        join(__dirname, "../renderer/sidebar.html")
      );
    }

    return webContentsView;
  }

  private setupBounds(): void {
    if (!this.isVisible) return;

    const bounds = this.baseWindow.getBounds();
    const topPadding = 104;
    const bottomPadding = 16;
    this.webContentsView.setBounds({
      x: bounds.width - this.SIDEBAR_WIDTH,
      y: topPadding,
      width: this.SIDEBAR_WIDTH,
      height: bounds.height - topPadding - bottomPadding,
    });
  }

  private easeOutCubic(t: number): number {
    return 1 - Math.pow(1 - t, 3);
  }

  private animate(targetX: number, callback?: () => void): void {
    // clear any existing animation
    if (this.animationTimer) {
      clearInterval(this.animationTimer);
    }

    this.isAnimating = true;
    const startTime = Date.now();
    const bounds = this.baseWindow.getBounds();
    const currentBounds = this.webContentsView.getBounds();
    const startX = currentBounds.x;
    const deltaX = targetX - startX;

    const topPadding = 104; // 88 (topbar) + 16 (margin)
    const bottomPadding = 16;

    const frameInterval = 1000 / this.ANIMATION_FPS;

    this.animationTimer = setInterval(() => {
      const elapsed = Date.now() - startTime;
      const progress = Math.min(elapsed / this.ANIMATION_DURATION, 1);
      const easedProgress = this.easeOutCubic(progress);

      const currentX = startX + deltaX * easedProgress;

      this.webContentsView.setBounds({
        x: Math.round(currentX),
        y: topPadding,
        width: this.SIDEBAR_WIDTH,
        height: bounds.height - topPadding - bottomPadding,
      });

      if (progress >= 1) {
        if (this.animationTimer) {
          clearInterval(this.animationTimer);
          this.animationTimer = null;
        }
        this.isAnimating = false;
        if (callback) callback();
      }
    }, frameInterval);
  }

  updateBounds(): void {
    // don't update bounds during animation
    if (this.isAnimating) return;

    const topPadding = 104;
    const bottomPadding = 16;

    if (this.isVisible) {
      this.setupBounds();
    } else {
      // position off-screen to the right
      const bounds = this.baseWindow.getBounds();
      this.webContentsView.setBounds({
        x: bounds.width,
        y: topPadding,
        width: this.SIDEBAR_WIDTH,
        height: bounds.height - topPadding - bottomPadding,
      });
    }
  }

  get view(): WebContentsView {
    return this.webContentsView;
  }

  get client(): LLMClient {
    return this.llmClient;
  }

  show(): void {
    if (this.isVisible || this.isAnimating) return;

    this.isVisible = true;
    const bounds = this.baseWindow.getBounds();
    const topPadding = 104;
    const bottomPadding = 16;

    // start from off-screen (right side)
    this.webContentsView.setBounds({
      x: bounds.width,
      y: topPadding,
      width: this.SIDEBAR_WIDTH,
      height: bounds.height - topPadding - bottomPadding,
    });

    const targetX = bounds.width - this.SIDEBAR_WIDTH;
    this.animate(targetX);
  }

  hide(): void {
    if (!this.isVisible || this.isAnimating) return;

    const bounds = this.baseWindow.getBounds();
    const targetX = bounds.width;

    this.animate(targetX, () => {
      this.isVisible = false;
    });
  }

  toggle(): void {
    if (this.isVisible) {
      this.hide();
    } else {
      this.show();
    }
  }

  getIsVisible(): boolean {
    return this.isVisible;
  }
}
