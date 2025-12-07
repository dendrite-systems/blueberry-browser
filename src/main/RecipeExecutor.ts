import { generateText, type LanguageModel } from "ai";
import type { Tab } from "./Tab";
import type { PageRecipe, RecipeResult } from "../renderer/sidebar/src/lib/recipeTypes";
import { RECIPE_EXECUTOR_SYSTEM_PROMPT, VISION_RECIPE_EXECUTOR_PROMPT } from "./prompts";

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

/**
 * RecipeExecutor handles executing page recipes on browser tabs.
 * It extracts page content, uses LLM to analyze it, and injects widgets.
 */
export class RecipeExecutor {
  // Track active executions to prevent duplicates
  private activeExecutions: Map<string, number> = new Map();

  constructor(private model: LanguageModel) {}

  /**
   * Execute a recipe on a tab
   * @param recipe - The recipe to execute
   * @param tab - The tab to execute on
   * @param cachedData - Optional cached data to skip LLM extraction
   */
  async execute(recipe: PageRecipe, tab: Tab, cachedData?: Record<string, unknown>): Promise<RecipeResult> {
    const executionId = Date.now();
    const executionKey = `${recipe.id}:${tab.url}`;

    // Check if already executing this recipe on this URL
    const lastExecution = this.activeExecutions.get(executionKey);
    if (lastExecution && executionId - lastExecution < 5000) {
      safeLog(`[RecipeExecutor] Skipping duplicate execution of "${recipe.name}" (last: ${executionId - lastExecution}ms ago)`);
      throw new Error('Recipe execution already in progress');
    }

    this.activeExecutions.set(executionKey, executionId);

    const isCached = !!cachedData;
    safeLog(`[RecipeExecutor] Executing recipe "${recipe.name}" on ${tab.url} (execution #${executionId}) ${isCached ? '[CACHED]' : '[LLM]'}`);

    try {
      // 1. Remove any existing widget first to ensure fresh state
      await this.removeWidget(tab);

      // 2. Create the widget container (always needed)
      await this.injectLoadingWidget(tab);

      let analysisText: string;

      if (cachedData?.analysis) {
        // Use cached analysis - no LLM call needed
        safeLog(`[RecipeExecutor] Using cached analysis`);
        analysisText = String(cachedData.analysis);
      } else {
        // 3. Take full-page screenshots for vision-based extraction
        safeLog(`[RecipeExecutor] Taking full-page screenshots for vision analysis...`);
        const { images } = await tab.screenshotFullPage();
        safeLog(`[RecipeExecutor] Captured ${images.length} screenshot(s)`);

        // 4. Use LLM with vision to analyze the page screenshots
        analysisText = await this.analyzeWithVision(recipe, images, tab.url);
        safeLog(`[RecipeExecutor] Vision analysis complete (${analysisText.length} chars)`);
      }

      // 5. Render and inject result widget
      await this.injectWidget(tab, analysisText, recipe.name, recipe.triggers?.urlPatterns);

      safeLog(`[RecipeExecutor] Successfully executed recipe "${recipe.name}"`);

      return {
        recipeId: recipe.id,
        url: tab.url,
        data: { analysis: analysisText },
        timestamp: executionId,
      };
    } catch (error) {
      safeError(`[RecipeExecutor] Error executing recipe "${recipe.name}":`, error);

      // Show error widget
      await this.injectErrorWidget(tab, error instanceof Error ? error.message : "Unknown error");

      throw error;
    } finally {
      // Clean up old execution tracking (keep only last 5 seconds)
      const now = Date.now();
      for (const [key, time] of this.activeExecutions.entries()) {
        if (now - time > 10000) {
          this.activeExecutions.delete(key);
        }
      }
    }
  }

  /**
   * Use LLM with vision to analyze the page screenshots
   * This is more reliable than CSS selectors as it visually understands the page
   * Supports multiple images for full-page analysis
   */
  private async analyzeWithVision(
    recipe: PageRecipe,
    images: string[],
    url: string
  ): Promise<string> {
    // Build content array with all images
    const content: Array<{ type: "image"; image: string } | { type: "text"; text: string }> = [];

    // Add images (multiple if full-page capture)
    for (let i = 0; i < images.length; i++) {
      content.push({ type: "image", image: images[i] });
    }

    // Add text prompt
    const imageNote = images.length > 1
      ? `\n\nNote: You are seeing ${images.length} screenshots of the page, captured by scrolling from top to bottom. Analyze ALL of them together to get the full picture.`
      : "";

    content.push({
      type: "text",
      text: VISION_RECIPE_EXECUTOR_PROMPT(recipe.extraction.prompt, url) + imageNote,
    });

    const result = await generateText({
      model: this.model,
      messages: [
        {
          role: "system",
          content: RECIPE_EXECUTOR_SYSTEM_PROMPT,
        },
        {
          role: "user",
          content,
        },
      ],
    });

    return result.text;
  }

  /**
   * Escape HTML special characters (only dangerous ones, preserve quotes for readability)
   */
  private escapeHtml(text: string): string {
    const map: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
    };
    return text.replace(/[&<>]/g, (m) => map[m]);
  }

  /**
   * Convert plain text with markdown-like formatting to HTML
   */
  private formatAnalysisText(text: string): string {
    // Process markdown BEFORE escaping HTML
    // We'll escape the content parts but preserve our generated HTML tags

    const lines = text.split('\n');
    const processedLines: string[] = [];
    let inList = false;

    for (const line of lines) {
      let processed = line;

      // Check for headers first (before escaping)
      const h3Match = processed.match(/^###\s+(.+)$/);
      const h2Match = processed.match(/^##\s+(.+)$/);
      const h1Match = processed.match(/^#\s+(.+)$/);
      const bulletMatch = processed.match(/^[-•*]\s+(.+)$/);

      if (h3Match) {
        if (inList) { processedLines.push('</ul>'); inList = false; }
        processed = `<h4 class="brw-h4">${this.escapeHtml(h3Match[1])}</h4>`;
      } else if (h2Match) {
        if (inList) { processedLines.push('</ul>'); inList = false; }
        processed = `<h3 class="brw-h3">${this.escapeHtml(h2Match[1])}</h3>`;
      } else if (h1Match) {
        if (inList) { processedLines.push('</ul>'); inList = false; }
        processed = `<h2 class="brw-h2">${this.escapeHtml(h1Match[1])}</h2>`;
      } else if (bulletMatch) {
        if (!inList) { processedLines.push('<ul class="brw-list">'); inList = true; }
        processed = `<li>${this.escapeHtml(bulletMatch[1])}</li>`;
      } else {
        if (inList) { processedLines.push('</ul>'); inList = false; }
        // Regular line - escape and convert to paragraph if not empty
        const escaped = this.escapeHtml(processed);
        processed = escaped.trim() ? escaped : '';
      }

      processedLines.push(processed);
    }

    // Close any open list
    if (inList) { processedLines.push('</ul>'); }

    // Join and process inline formatting
    let html = processedLines.join('\n');

    // Convert **bold** to <strong> (on already escaped content)
    html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

    // Convert line breaks to <br> but not after block elements
    html = html.replace(/\n(?!<)/g, '<br>');
    html = html.replace(/<br>\n/g, '<br>');

    // Clean up empty <br> and extra spacing
    html = html.replace(/<\/h[234]>\n?<br>/g, (match) => match.replace('<br>', ''));
    html = html.replace(/<\/ul>\n?<br>/g, '</ul>');
    html = html.replace(/<br><br>/g, '<br>');

    return html;
  }

  /**
   * Get the widget CSS - cleaner design matching sidebar
   */
  private getWidgetCSS(): string {
    return `
      @keyframes brw-pulse {
        0%, 100% { opacity: 0.4; transform: scale(0.8); }
        50% { opacity: 1; transform: scale(1); }
      }
      #blueberry-recipe-widget {
        all: initial;
        position: fixed;
        bottom: 20px;
        right: 20px;
        width: 320px;
        max-height: 56px;
        z-index: 2147483647;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        font-size: 13px;
        background: #ffffff;
        border-radius: 12px;
        box-shadow: 0 4px 20px rgba(0,0,0,0.12), 0 0 0 1px rgba(0,0,0,0.04);
        overflow: hidden;
        display: flex;
        flex-direction: column;
        transition: max-height 0.25s ease-out, box-shadow 0.2s ease;
        cursor: pointer;
      }
      #blueberry-recipe-widget.brw-expanded {
        max-height: 420px;
        cursor: default;
        box-shadow: 0 8px 32px rgba(0,0,0,0.16), 0 0 0 1px rgba(0,0,0,0.04);
      }
      @media (prefers-color-scheme: dark) {
        #blueberry-recipe-widget {
          background: #141414;
          box-shadow: 0 4px 20px rgba(0,0,0,0.4), 0 0 0 1px rgba(255,255,255,0.06);
        }
        #blueberry-recipe-widget.brw-expanded {
          box-shadow: 0 8px 32px rgba(0,0,0,0.5), 0 0 0 1px rgba(255,255,255,0.06);
        }
      }
      #blueberry-recipe-widget .brw-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 14px;
        background: #141414;
        color: #fafafa;
        font-weight: 500;
        font-size: 13px;
        cursor: pointer;
        flex-shrink: 0;
        border-bottom: 1px solid rgba(255,255,255,0.06);
      }
      @media (prefers-color-scheme: dark) {
        #blueberry-recipe-widget .brw-header {
          background: #1a1a1a;
          border-bottom: 1px solid rgba(255,255,255,0.08);
        }
      }
      #blueberry-recipe-widget .brw-header-left {
        display: flex;
        align-items: center;
        gap: 10px;
      }
      #blueberry-recipe-widget .brw-icon {
        width: 18px;
        height: 18px;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      #blueberry-recipe-widget .brw-close {
        all: initial;
        background: none;
        border: none;
        color: rgba(255,255,255,0.5);
        cursor: pointer;
        padding: 4px;
        border-radius: 4px;
        line-height: 1;
        font-size: 16px;
        font-family: inherit;
        transition: color 0.15s ease, background 0.15s ease;
      }
      #blueberry-recipe-widget .brw-close:hover {
        color: #fff;
        background: rgba(255,255,255,0.1);
      }
      #blueberry-recipe-widget .brw-loading {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 10px 14px;
        background: #fafafa;
      }
      @media (prefers-color-scheme: dark) {
        #blueberry-recipe-widget .brw-loading {
          background: #141414;
        }
      }
      #blueberry-recipe-widget .brw-dot {
        width: 6px;
        height: 6px;
        background: #141414;
        border-radius: 50%;
        animation: brw-pulse 1.2s ease-in-out infinite;
      }
      #blueberry-recipe-widget .brw-dot:nth-child(2) { animation-delay: 0.2s; }
      #blueberry-recipe-widget .brw-dot:nth-child(3) { animation-delay: 0.4s; }
      @media (prefers-color-scheme: dark) {
        #blueberry-recipe-widget .brw-dot { background: #fafafa; }
      }
      #blueberry-recipe-widget .brw-preview {
        padding: 10px 14px;
        color: #6b7280;
        font-size: 12px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        background: #fafafa;
      }
      #blueberry-recipe-widget.brw-expanded .brw-preview { display: none; }
      @media (prefers-color-scheme: dark) {
        #blueberry-recipe-widget .brw-preview {
          color: #9ca3af;
          background: #141414;
        }
      }
      #blueberry-recipe-widget .brw-content {
        padding: 16px;
        overflow-y: auto;
        flex: 1;
        line-height: 1.6;
        display: none;
        background: #fafafa;
        color: #1a1a1a;
      }
      #blueberry-recipe-widget.brw-expanded .brw-content { display: block; }
      @media (prefers-color-scheme: dark) {
        #blueberry-recipe-widget .brw-content {
          background: #141414;
          color: #fafafa;
        }
      }
      #blueberry-recipe-widget .brw-content strong { color: #2563eb; font-weight: 600; }
      @media (prefers-color-scheme: dark) {
        #blueberry-recipe-widget .brw-content strong { color: #60a5fa; }
      }
      #blueberry-recipe-widget .brw-list {
        margin: 8px 0;
        padding-left: 20px;
        list-style-type: disc;
      }
      #blueberry-recipe-widget .brw-list li { margin-bottom: 6px; line-height: 1.5; }
      #blueberry-recipe-widget .brw-list li:last-child { margin-bottom: 0; }
      #blueberry-recipe-widget .brw-h2 { font-size: 15px; font-weight: 600; margin: 14px 0 6px 0; color: #111; }
      #blueberry-recipe-widget .brw-h3 { font-size: 14px; font-weight: 600; margin: 12px 0 4px 0; color: #1a1a1a; }
      #blueberry-recipe-widget .brw-h4 { font-size: 13px; font-weight: 600; margin: 10px 0 4px 0; color: #374151; }
      #blueberry-recipe-widget .brw-h2:first-child,
      #blueberry-recipe-widget .brw-h3:first-child,
      #blueberry-recipe-widget .brw-h4:first-child { margin-top: 0; }
      @media (prefers-color-scheme: dark) {
        #blueberry-recipe-widget .brw-h2 { color: #fafafa; }
        #blueberry-recipe-widget .brw-h3 { color: #f5f5f5; }
        #blueberry-recipe-widget .brw-h4 { color: #d4d4d4; }
      }
      #blueberry-recipe-widget .brw-error {
        color: #dc2626;
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 12px 14px;
        background: #fafafa;
      }
      @media (prefers-color-scheme: dark) {
        #blueberry-recipe-widget .brw-error {
          color: #f87171;
          background: #141414;
        }
      }
    `;
  }

  /**
   * Inject a loading widget into the page (always bottom-right)
   */
  private async injectLoadingWidget(tab: Tab): Promise<void> {
    const css = this.getWidgetCSS();
    await tab.runJs(`(function() {
      var existing = document.getElementById('blueberry-recipe-widget');
      if (existing) existing.remove();

      var style = document.getElementById('blueberry-recipe-style');
      if (!style) {
        style = document.createElement('style');
        style.id = 'blueberry-recipe-style';
        style.textContent = ${JSON.stringify(css)};
        document.head.appendChild(style);
      }

      var widget = document.createElement('div');
      widget.id = 'blueberry-recipe-widget';
      widget.innerHTML = '<div class="brw-header"><div class="brw-header-left"><span class="brw-icon">⚡</span><span>Analyzing page</span></div><button class="brw-close">×</button></div><div class="brw-loading"><div class="brw-dot"></div><div class="brw-dot"></div><div class="brw-dot"></div></div>';

      widget.querySelector('.brw-close').onclick = function(e) {
        e.stopPropagation();
        widget.remove();
      };

      document.body.appendChild(widget);
    })()`);
  }

  /**
   * Inject the result widget into the page
   */
  private async injectWidget(
    tab: Tab,
    analysisText: string,
    recipeName: string,
    urlPatterns?: string[]
  ): Promise<void> {
    const formattedHtml = this.formatAnalysisText(analysisText);
    const escapedContent = JSON.stringify(formattedHtml);
    const escapedName = JSON.stringify(recipeName);
    const escapedPatterns = JSON.stringify(urlPatterns || []);

    // Get a short preview - strip markdown and get first meaningful text
    const cleanPreview = analysisText
      .replace(/^#+\s*/gm, '')
      .replace(/^\s*[-*]\s*/gm, '')
      .replace(/\*\*/g, '')
      .split('\n')
      .find(line => line.trim().length > 0) || '';
    const previewText = cleanPreview.slice(0, 55) + (cleanPreview.length > 55 ? '...' : '');
    const escapedPreview = JSON.stringify(previewText);

    await tab.runJs(`(function() {
      var widget = document.getElementById('blueberry-recipe-widget');
      if (!widget) return;

      // Store URL patterns for auto-removal on navigation
      widget.dataset.urlPatterns = ${escapedPatterns};

      widget.innerHTML = '<div class="brw-header"><div class="brw-header-left"><span class="brw-icon">⚡</span><span>' + ${escapedName} + '</span></div><button class="brw-close">×</button></div><div class="brw-preview">' + ${escapedPreview} + '</div><div class="brw-content">' + ${escapedContent} + '</div>';

      // Auto-expand when content is ready
      widget.classList.add('brw-expanded');

      // Header click toggles expand/collapse
      var header = widget.querySelector('.brw-header');
      header.onclick = function(e) {
        if (!e.target.closest('.brw-close')) {
          widget.classList.toggle('brw-expanded');
        }
      };

      // Close button
      widget.querySelector('.brw-close').onclick = function(e) {
        e.stopPropagation();
        widget.remove();
      };

      // Click on preview area expands (if collapsed)
      widget.querySelector('.brw-preview').onclick = function() {
        widget.classList.add('brw-expanded');
      };

      // Set up navigation listener to auto-remove widget when leaving matching URL
      if (!window.__brwNavListener) {
        window.__brwNavListener = true;
        var checkUrl = function() {
          var w = document.getElementById('blueberry-recipe-widget');
          if (!w || !w.dataset.urlPatterns) return;
          try {
            var patterns = JSON.parse(w.dataset.urlPatterns);
            if (patterns.length === 0) return;
            var url = location.href;
            var matches = patterns.some(function(p) {
              var regex = new RegExp('^' + p.replace(/\\*/g, '.*').replace(/\\?/g, '.') + '$', 'i');
              return regex.test(url);
            });
            if (!matches) {
              w.remove();
            }
          } catch (e) {}
        };
        // Listen for URL changes (SPA navigation)
        var pushState = history.pushState;
        history.pushState = function() {
          pushState.apply(history, arguments);
          setTimeout(checkUrl, 100);
        };
        window.addEventListener('popstate', function() { setTimeout(checkUrl, 100); });
      }
    })()`);
  }

  /**
   * Inject an error widget
   */
  private async injectErrorWidget(tab: Tab, errorMessage: string): Promise<void> {
    const escapedError = JSON.stringify(errorMessage);

    await tab.runJs(`(function() {
      var widget = document.getElementById('blueberry-recipe-widget');
      if (!widget) return;

      widget.classList.add('brw-expanded');
      widget.innerHTML = '<div class="brw-header" style="background:#dc2626;"><div class="brw-header-left"><span class="brw-icon">⚠</span><span>Error</span></div><button class="brw-close">×</button></div><div class="brw-error"><span>' + ${escapedError} + '</span></div>';

      widget.querySelector('.brw-close').onclick = function(e) {
        e.stopPropagation();
        widget.remove();
      };
    })()`);
  }

  /**
   * Remove widget from page
   */
  async removeWidget(tab: Tab): Promise<void> {
    await tab.runJs(`
      (function() {
        const widget = document.getElementById('blueberry-recipe-widget');
        if (widget) widget.remove();
      })();
    `);
  }
}
