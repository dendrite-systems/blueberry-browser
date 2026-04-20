import { NativeImage, WebContentsView } from "electron";

export class Tab {
  private webContentsView: WebContentsView;
  private _id: string;
  private _title: string;
  private _url: string;
  private _isVisible: boolean = false;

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
    });

    this.webContentsView.webContents.on("did-navigate-in-page", (_, url) => {
      this._url = url;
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

  get webContents() {
    return this.webContentsView.webContents;
  }

  get view(): WebContentsView {
    return this.webContentsView;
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
    await this.waitForReady();
    return await this.webContentsView.webContents.executeJavaScript(code);
  }

  async getTabHtml(): Promise<string> {
    return await this.runJs("document.documentElement.outerHTML");
  }

  async getTabText(): Promise<string> {
    return await this.runJs("document.documentElement.innerText");
  }

  async getLinks(): Promise<Array<{ text: string; href: string }>> {
    return await this.runJs(`
      (() => Array.from(document.querySelectorAll('a[href]'))
        .slice(0, 100)
        .map((element) => ({
          text: (element.textContent || '').trim(),
          href: element.href
        }))
        .filter((link) => link.href))();
    `);
  }

  async getHeadings(): Promise<Array<{ level: string; text: string }>> {
    return await this.runJs(`
      (() => Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6'))
        .slice(0, 100)
        .map((element) => ({
          level: element.tagName.toLowerCase(),
          text: (element.textContent || '').trim()
        }))
        .filter((heading) => heading.text))();
    `);
  }

  async getForms(): Promise<
    Array<{ action: string; method: string; fieldCount: number }>
  > {
    return await this.runJs(`
      (() => Array.from(document.querySelectorAll('form'))
        .slice(0, 25)
        .map((form) => ({
          action: form.action || '',
          method: (form.method || 'get').toLowerCase(),
          fieldCount: form.querySelectorAll('input, textarea, select, button').length
        })))();
    `);
  }

  private async waitForReady(): Promise<void> {
    const contents = this.webContentsView.webContents;

    if (!contents.isLoadingMainFrame()) {
      return;
    }

    await Promise.race([
      new Promise<void>((resolve) => {
        contents.once("did-finish-load", () => resolve());
      }),
      new Promise<void>((resolve) => {
        setTimeout(resolve, 1500);
      }),
    ]);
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
