import { NativeImage, WebContentsView } from "electron";

export type NavigationCallback = (url: string, tabId: string) => void;
export type ActivityType = 'idle' | 'designing' | 'navigating';

export class Tab {
  private webContentsView: WebContentsView;
  private _id: string;
  private _title: string;
  private _url: string;
  private _isVisible: boolean = false;
  private _faviconUrl: string | null = null;
  private onNavigateCallback: NavigationCallback | null = null;
  private _currentActivity: ActivityType = 'idle';
  private _activityCssKey: string | null = null;

  constructor(id: string, url: string = "https://www.google.com") {
    this._id = id;
    this._url = url;
    this._title = "New Tab";

    // Create the WebContentsView for web content only
    this.webContentsView = new WebContentsView({
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
      },
    });

    // Set up event listeners
    this.setupEventListeners();

    // Load the initial URL
    this.loadURL(url);
  }

  private setupEventListeners(): void {
    // Update title when page title changes
    this.webContentsView.webContents.on("page-title-updated", (_, title) => {
      this._title = title;
    });

    // Update URL when navigation occurs
    this.webContentsView.webContents.on("did-navigate", (_, url) => {
      this._url = url;
      this._faviconUrl = null;
      this.onNavigateCallback?.(url, this._id);
    });

    this.webContentsView.webContents.on("did-navigate-in-page", (_, url) => {
      this._url = url;
      this.onNavigateCallback?.(url, this._id);
    });

    // Track favicon updates
    this.webContentsView.webContents.on("page-favicon-updated", (_, favicons) => {
      if (favicons.length > 0) {
        this._faviconUrl = favicons[0];
      }
    });
  }

  // Getters
  get id(): string {
    return this._id;
  }

  get title(): string {
    return this._title;
  }

  get url(): string {
    return this._url;
  }

  get faviconUrl(): string | null {
    return this._faviconUrl;
  }

  get isVisible(): boolean {
    return this._isVisible;
  }

  get webContents() {
    return this.webContentsView.webContents;
  }

  get view(): WebContentsView {
    return this.webContentsView;
  }

  // Set navigation callback
  onNavigate(callback: NavigationCallback): void {
    this.onNavigateCallback = callback;
  }

  // Public methods
  show(): void {
    this._isVisible = true;
    this.webContentsView.setVisible(true);
  }

  hide(): void {
    this._isVisible = false;
    this.webContentsView.setVisible(false);
  }

  async screenshot(): Promise<NativeImage> {
    return await this.webContentsView.webContents.capturePage();
  }

  async runJs(code: string): Promise<any> {
    return await this.webContentsView.webContents.executeJavaScript(code);
  }

  async getTabHtml(): Promise<string> {
    return await this.runJs("document.documentElement.outerHTML");
  }

  async getTabText(): Promise<string> {
    return await this.runJs("document.documentElement.innerText");
  }

  loadURL(url: string): Promise<void> {
    this._url = url;
    return this.webContentsView.webContents.loadURL(url);
  }

  goBack(): void {
    if (this.webContentsView.webContents.navigationHistory.canGoBack()) {
      this.webContentsView.webContents.navigationHistory.goBack();
    }
  }

  goForward(): void {
    if (this.webContentsView.webContents.navigationHistory.canGoForward()) {
      this.webContentsView.webContents.navigationHistory.goForward();
    }
  }

  reload(): void {
    this.webContentsView.webContents.reload();
  }

  stop(): void {
    this.webContentsView.webContents.stop();
  }

  destroy(): void {
    this.webContentsView.webContents.close();
  }

  // Activity glow effect
  async setActivity(activity: ActivityType): Promise<void> {
    if (this._currentActivity === activity) return;
    this._currentActivity = activity;

    const glowStyles: Record<ActivityType, string> = {
      idle: 'none',
      designing: '0 0 0 4px rgba(99, 102, 241, 0.4) inset, 0 0 30px rgba(99, 102, 241, 0.2) inset',
      navigating: '0 0 0 4px rgba(59, 130, 246, 0.4) inset, 0 0 30px rgba(59, 130, 246, 0.2) inset',
    };

    const css = `
      html {
        box-shadow: ${glowStyles[activity]} !important;
        transition: box-shadow 0.3s ease-in-out !important;
      }
    `;

    try {
      // Remove previous style if exists
      if (this._activityCssKey) {
        await this.webContentsView.webContents.removeInsertedCSS(this._activityCssKey).catch(() => {});
        this._activityCssKey = null;
      }
      // Add new style if not idle
      if (activity !== 'idle') {
        this._activityCssKey = await this.webContentsView.webContents.insertCSS(css, { cssOrigin: 'user' });
        console.log('[Tab] Activity glow set:', activity, 'key:', this._activityCssKey);
      }
    } catch (error) {
      console.error('[Tab] Failed to set activity glow:', error);
    }
  }

  get currentActivity(): ActivityType {
    return this._currentActivity;
  }
}
