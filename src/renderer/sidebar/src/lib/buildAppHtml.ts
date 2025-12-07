/**
 * Build App HTML
 *
 * Generates the complete HTML document to inject into a sandboxed iframe.
 * Includes Tailwind CSS, the bridge script, CrudApp framework, and the app config.
 */

import type { MiniApp } from './types'
import { getBridgeScript } from './iframeBridge'
// @ts-expect-error - Vite ?raw import
import crudAppRuntimeCode from './frameworks/CrudAppRuntime.js?raw'

/**
 * Generate the app initialization script from config.
 * This creates the CrudApp instance and initializes it.
 */
function generateAppScript(app: MiniApp): string {
  const configJson = JSON.stringify(app.config)
  return `
    const config = ${configJson};
    const app = new CrudApp(config);
    app._init(storage, ui);
    app.render();
  `
}

/**
 * Get compiled CSS from the parent document's stylesheets.
 * This extracts all CSS rules including Tailwind classes.
 */
function getCompiledStyles(): string {
  try {
    const styleSheets = Array.from(document.styleSheets)
    let css = ''

    for (const sheet of styleSheets) {
      try {
        // Try to access cssRules (may fail for cross-origin stylesheets)
        const rules = Array.from(sheet.cssRules)
        css += rules.map((r) => r.cssText).join('\n')
      } catch {
        // Skip cross-origin stylesheets
      }
    }

    return css
  } catch {
    // Fallback: return minimal styles
    return getMinimalStyles()
  }
}

/**
 * Minimal fallback styles if we can't extract compiled CSS.
 * These provide basic theming support.
 */
function getMinimalStyles(): string {
  return `
    :root {
      --background: 0 0% 100%;
      --foreground: 222.2 84% 4.9%;
      --muted: 210 40% 96.1%;
      --muted-foreground: 215.4 16.3% 46.9%;
      --border: 214.3 31.8% 91.4%;
      --primary: 222.2 47.4% 11.2%;
      --primary-foreground: 210 40% 98%;
    }

    @media (prefers-color-scheme: dark) {
      :root {
        --background: 222.2 84% 4.9%;
        --foreground: 210 40% 98%;
        --muted: 217.2 32.6% 17.5%;
        --muted-foreground: 215 20.2% 65.1%;
        --border: 217.2 32.6% 17.5%;
        --primary: 210 40% 98%;
        --primary-foreground: 222.2 47.4% 11.2%;
      }
    }

    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }

    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, sans-serif;
      font-size: 14px;
      line-height: 1.5;
      background-color: hsl(var(--background));
      color: hsl(var(--foreground));
    }
  `
}

/**
 * Get CSS variable definitions for theming.
 * These are extracted from the parent document's computed styles.
 */
function getCssVariables(): string {
  try {
    const root = document.documentElement
    const styles = getComputedStyle(root)

    // Common CSS variable names used by Tailwind/shadcn
    const variableNames = [
      '--background',
      '--foreground',
      '--card',
      '--card-foreground',
      '--popover',
      '--popover-foreground',
      '--primary',
      '--primary-foreground',
      '--secondary',
      '--secondary-foreground',
      '--muted',
      '--muted-foreground',
      '--accent',
      '--accent-foreground',
      '--destructive',
      '--destructive-foreground',
      '--border',
      '--input',
      '--ring',
      '--radius',
    ]

    const variables: string[] = []
    for (const name of variableNames) {
      const value = styles.getPropertyValue(name)
      if (value) {
        variables.push(`${name}: ${value};`)
      }
    }

    return variables.length > 0 ? `:root { ${variables.join(' ')} }` : ''
  } catch {
    return ''
  }
}

/**
 * Build the complete HTML document for a mini-app.
 * This will be injected into a sandboxed iframe.
 */
export function buildAppHtml(app: MiniApp): string {
  const bridgeScript = getBridgeScript()
  const compiledCss = getCompiledStyles()
  const cssVariables = getCssVariables()

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(app.name)}</title>
  <style>
    /* CSS Variables for theming */
    ${cssVariables}

    /* Compiled Tailwind CSS from parent */
    ${compiledCss}

    /* Base styles for iframe - mobile app style */
    html, body {
      height: 100%;
      overflow-x: hidden;
    }

    body {
      padding: 0;
      margin: 0;
      background-color: hsl(var(--background));
      color: hsl(var(--foreground));
    }

    #app {
      min-height: 100%;
      padding: 16px;
    }

    /* Mobile app style scrollbar */
    ::-webkit-scrollbar {
      width: 4px;
    }
    ::-webkit-scrollbar-track {
      background: transparent;
    }
    ::-webkit-scrollbar-thumb {
      background: hsl(var(--muted-foreground) / 0.3);
      border-radius: 2px;
    }

    /* Modal slide-up animation */
    @keyframes slide-up {
      from {
        opacity: 0;
        transform: translateY(100%);
      }
      to {
        opacity: 1;
        transform: translateY(0);
      }
    }
    .animate-slide-up {
      animation: slide-up 0.3s ease-out;
    }
  </style>
</head>
<body class="bg-background text-foreground">
  <div id="app"></div>

  <script>
    // PostMessage bridge for communication with parent
    ${bridgeScript}
  </script>

  <script>
    // CrudApp framework (loaded as raw JS via Vite ?raw import)
    ${crudAppRuntimeCode}
  </script>

  <script>
    // App script
    (async () => {
      try {
        ${generateAppScript(app)}
      } catch (error) {
        console.error('[App Error]', error);
        const appEl = document.getElementById('app');
        if (appEl) {
          appEl.innerHTML = '<div style="color: red; padding: 20px;">' +
            '<strong>Error:</strong> ' + (error.message || 'Unknown error') +
            '</div>';
        }
        // Notify parent of error
        window.parent.postMessage({
          type: 'error',
          value: error.message || 'Unknown error'
        }, '*');
      }
    })();
  </script>
</body>
</html>`
}

/**
 * Escape HTML special characters to prevent XSS.
 */
function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}
