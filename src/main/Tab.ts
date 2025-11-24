import { NativeImage, WebContentsView } from "electron";

export class Tab {
  private webContentsView: WebContentsView;
  private _id: string;
  private _title: string;
  private _url: string;
  private _isVisible: boolean = false;
  private _groupId: string | null = null;
  private onNavigate?: (tab: Tab) => void;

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

  /**
   * Set callback to be called when tab navigates
   */
  setNavigationCallback(callback: (tab: Tab) => void): void {
    this.onNavigate = callback;
  }

  private setupEventListeners(): void {
    // Update title when page title changes
    this.webContentsView.webContents.on("page-title-updated", (_, title) => {
      this._title = title;
    });

    // Update URL when navigation occurs
    this.webContentsView.webContents.on("did-navigate", (_, url) => {
      this._url = url;
      // Notify about navigation
      if (this.onNavigate) {
        this.onNavigate(this);
      }
    });

    this.webContentsView.webContents.on("did-navigate-in-page", (_, url) => {
      this._url = url;
      // Notify about navigation
      if (this.onNavigate) {
        this.onNavigate(this);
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

  get isVisible(): boolean {
    return this._isVisible;
  }

  get groupId(): string | null {
    return this._groupId;
  }

  get webContents() {
    return this.webContentsView.webContents;
  }

  get view(): WebContentsView {
    return this.webContentsView;
  }

  // Tab group management
  setGroup(groupId: string | null): void {
    this._groupId = groupId;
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
    try {
      // Wait for page to be ready with timeout
      if (this.webContents.isLoading()) {
        await Promise.race([
          new Promise<void>((resolve) => {
            this.webContents.once('did-finish-load', () => resolve());
          }),
          new Promise<void>((resolve) => setTimeout(resolve, 5000)) // 5s timeout
        ]);
      }
      
      const html = await this.runJs(`
        (function() {
          try {
            return document.documentElement.outerHTML || '';
          } catch (e) {
            console.error('Failed to get outerHTML:', e);
            return '';
          }
        })()
      `);
      
      return html || '';
    } catch (error) {
      console.error(`Failed to get HTML from tab ${this.id} (${this.url}):`, error);
      return '';
    }
  }
  
  async getTabText(): Promise<string> {
    try {
      // Wait for page to be ready with timeout
      if (this.webContents.isLoading()) {
        await Promise.race([
          new Promise<void>((resolve) => {
            this.webContents.once('did-finish-load', () => resolve());
          }),
          new Promise<void>((resolve) => setTimeout(resolve, 5000)) // 5s timeout
        ]);
      }
      
      const text = await this.runJs(`
        (function() {
          try {
            return document.documentElement.innerText || '';
          } catch (e) {
            console.error('Failed to get innerText:', e);
            return '';
          }
        })()
      `);
      
      return text || '';
    } catch (error) {
      console.error(`Failed to get text from tab ${this.id} (${this.url}):`, error);
      return '';
    }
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
}
