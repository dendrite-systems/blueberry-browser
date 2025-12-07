import { NativeImage, WebContentsView } from "electron";

export type NavigationCallback = (url: string, tabId: string) => void;
export type ActivityType = 'idle' | 'designing' | 'navigating';

// Safe logging that won't crash on EPIPE errors
function safeLog(...args: unknown[]): void {
  try {
    console.log(...args);
  } catch {
    // Ignore EPIPE errors when stdout is closed
  }
}

function safeError(...args: unknown[]): void {
  try {
    console.error(...args);
  } catch {
    // Ignore EPIPE errors when stderr is closed
  }
}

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
  private urlPollInterval: NodeJS.Timeout | null = null;
  private lastPolledUrl: string = '';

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
      this.lastPolledUrl = url;
      this.onNavigateCallback?.(url, this._id);
    });

    this.webContentsView.webContents.on("did-navigate-in-page", (_, url) => {
      this._url = url;
      this.lastPolledUrl = url;
      this.onNavigateCallback?.(url, this._id);
    });

    // Track favicon updates
    this.webContentsView.webContents.on("page-favicon-updated", (_, favicons) => {
      if (favicons.length > 0) {
        this._faviconUrl = favicons[0];
      }
    });

    // Start URL polling for SPA navigation detection
    // SPAs like LinkedIn use pushState which doesn't always trigger did-navigate events
    this.startUrlPolling();
  }

  private startUrlPolling(): void {
    this.lastPolledUrl = this._url;

    this.urlPollInterval = setInterval(async () => {
      try {
        const currentUrl = this.webContentsView.webContents.getURL();
        if (currentUrl && currentUrl !== this.lastPolledUrl && currentUrl !== 'about:blank') {
          safeLog(`[Tab] URL change detected via polling: ${this.lastPolledUrl} -> ${currentUrl}`);
          this._url = currentUrl;
          this.lastPolledUrl = currentUrl;
          this.onNavigateCallback?.(currentUrl, this._id);
        }
      } catch (error) {
        // Tab might be destroyed, ignore
      }
    }, 1000); // Poll every second
  }

  private stopUrlPolling(): void {
    if (this.urlPollInterval) {
      clearInterval(this.urlPollInterval);
      this.urlPollInterval = null;
    }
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

  /**
   * Capture a full-page screenshot by scrolling to top first, then capturing.
   * For longer pages, scrolls through and returns multiple captures as data URLs.
   * Handles both document-level scrolling and scrollable containers (SPAs).
   */
  async screenshotFullPage(): Promise<{ images: string[]; scrollHeight: number; viewportHeight: number }> {
    try {
      // Get page dimensions - use generic algorithm to find scrollable containers
      const dimensions = await this.runJs(`(function() {
        var viewportHeight = window.innerHeight;
        var docScrollHeight = Math.max(document.body.scrollHeight, document.documentElement.scrollHeight);
        var debug = [];

        debug.push('Doc: ' + docScrollHeight + ' vs viewport: ' + viewportHeight);

        // Check if document itself scrolls
        if (docScrollHeight > viewportHeight + 50) {
          var scrollTop = window.scrollY;
          window.scrollTo(0, 0);
          debug.push('Using document-level scrolling');
          return {
            scrollHeight: docScrollHeight,
            viewportHeight: viewportHeight,
            originalScrollTop: scrollTop,
            containerId: null,
            debug: debug
          };
        }

        // Generic algorithm to find the main scrollable container
        function isScrollable(el) {
          if (!el || el === document.body || el === document.documentElement) return false;
          var hasScrollableContent = el.scrollHeight > el.clientHeight + 50;
          if (!hasScrollableContent) return false;
          var style = window.getComputedStyle(el);
          var overflowY = style.overflowY;
          return overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay';
        }

        // Find all scrollable elements and pick the largest one
        var allElements = document.querySelectorAll('*');
        var bestContainer = null;
        var bestScrollArea = 0;
        var candidates = [];

        for (var i = 0; i < allElements.length; i++) {
          var el = allElements[i];
          if (isScrollable(el)) {
            var scrollArea = el.scrollHeight * el.clientWidth;
            candidates.push(el.tagName + '.' + (el.className || '').split(' ')[0] + ' scrollH:' + el.scrollHeight + ' area:' + scrollArea);
            if (scrollArea > bestScrollArea) {
              bestScrollArea = scrollArea;
              bestContainer = el;
            }
          }
        }

        debug.push('Found ' + candidates.length + ' scrollable containers');
        if (candidates.length > 0) {
          debug.push('Candidates: ' + candidates.slice(0, 5).join(', '));
        }

        if (bestContainer) {
          var tempId = 'brw-scroll-container-' + Date.now();
          bestContainer.setAttribute('data-brw-scroll-id', tempId);
          var scrollTop = bestContainer.scrollTop;
          bestContainer.scrollTop = 0;
          debug.push('Using: ' + bestContainer.tagName + '.' + (bestContainer.className || '').split(' ')[0]);
          return {
            scrollHeight: bestContainer.scrollHeight,
            viewportHeight: bestContainer.clientHeight,
            originalScrollTop: scrollTop,
            containerId: tempId,
            debug: debug
          };
        }

        debug.push('No scrollable container found, using document fallback');
        return {
          scrollHeight: docScrollHeight,
          viewportHeight: viewportHeight,
          originalScrollTop: window.scrollY,
          containerId: null,
          debug: debug
        };
      })()`);

      const { scrollHeight, viewportHeight, originalScrollTop, containerId, debug } = dimensions;

      // Log debug info
      if (debug && debug.length > 0) {
        safeLog(`[Tab] Scroll detection:`, debug.join(' | '));
      }

      // Wait for scroll to complete
      await new Promise(resolve => setTimeout(resolve, 150));

      safeLog(`[Tab] Full page screenshot: ${scrollHeight}px height, ${viewportHeight}px viewport${containerId ? ' (scrollable container detected)' : ''}`);

      // Calculate captures needed (cap at 3 to keep response manageable)
      const maxCaptures = 3;
      const numCaptures = Math.min(Math.ceil(scrollHeight / viewportHeight), maxCaptures);
      const images: string[] = [];

      // Capture each section
      for (let i = 0; i < numCaptures; i++) {
        const scrollY = i * viewportHeight;

        // Scroll to position (either window or container)
        if (containerId) {
          await this.runJs(`(function() {
            var container = document.querySelector('[data-brw-scroll-id="${containerId}"]');
            if (container) container.scrollTop = ${scrollY};
          })()`);
        } else {
          await this.runJs(`window.scrollTo(0, ${scrollY})`);
        }
        await new Promise(resolve => setTimeout(resolve, 100));

        // Capture and convert to data URL
        const image = await this.webContentsView.webContents.capturePage();
        images.push(image.toDataURL());

        safeLog(`[Tab] Captured section ${i + 1}/${numCaptures} at scrollY=${scrollY}`);
      }

      // Restore original scroll position and clean up
      if (containerId) {
        await this.runJs(`(function() {
          var container = document.querySelector('[data-brw-scroll-id="${containerId}"]');
          if (container) {
            container.scrollTop = ${originalScrollTop};
            container.removeAttribute('data-brw-scroll-id');
          }
        })()`);
      } else {
        await this.runJs(`window.scrollTo(0, ${originalScrollTop})`);
      }

      return { images, scrollHeight, viewportHeight };
    } catch (error) {
      safeError('[Tab] Full page screenshot failed, using single capture:', error);
      const image = await this.screenshot();
      return { images: [image.toDataURL()], scrollHeight: 0, viewportHeight: 0 };
    }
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
    this.stopUrlPolling();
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
        safeLog('[Tab] Activity glow set:', activity, 'key:', this._activityCssKey);
      }
    } catch (error) {
      safeError('[Tab] Failed to set activity glow:', error);
    }
  }

  get currentActivity(): ActivityType {
    return this._currentActivity;
  }
}
