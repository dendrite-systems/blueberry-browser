/**
 * Iframe Bridge Utilities
 *
 * Provides communication between sandboxed iframe apps and the parent sidebar.
 * Uses postMessage for all cross-context communication.
 */

/**
 * Script to be injected into the iframe that sets up the bridge.
 * This creates the storage, domBridge, and ui APIs that apps use.
 */
export function getBridgeScript(): string {
  return `
// PostMessage bridge for sandboxed apps
(function() {
  const pendingRequests = new Map();

  // Handle responses from parent
  window.addEventListener('message', (e) => {
    const { id, value, error } = e.data;
    if (id && pendingRequests.has(id)) {
      const { resolve, reject } = pendingRequests.get(id);
      pendingRequests.delete(id);
      if (error) {
        reject(new Error(error));
      } else {
        resolve(value);
      }
    }
  });

  // Make a request to parent and wait for response
  function request(type, data) {
    const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
    return new Promise((resolve, reject) => {
      // Timeout after 30 seconds
      const timeout = setTimeout(() => {
        pendingRequests.delete(id);
        reject(new Error('Request timeout: ' + type));
      }, 30000);

      pendingRequests.set(id, {
        resolve: (value) => {
          clearTimeout(timeout);
          resolve(value);
        },
        reject: (err) => {
          clearTimeout(timeout);
          reject(err);
        }
      });

      window.parent.postMessage({ type, id, ...data }, '*');
    });
  }

  // Storage API - persists data per app
  window.storage = {
    get: (key) => request('storage-get', { key }),
    set: (key, value) => request('storage-set', { key, value }),
  };

  // DOM Bridge API - interact with the browser tab
  window.domBridge = {
    query: (selector) => request('dom-query', { selector }),
    queryAll: (selector) => request('dom-query-all', { selector }),
    click: (selector) => request('dom-click', { selector }),
    fill: (selector, value) => request('dom-fill', { selector, value }),
    getAttribute: (selector, attr) => request('dom-get-attribute', { selector, attribute: attr }),
    execute: (script) => request('dom-execute', { script }),
    remove: (selector) => request('dom-remove', { selector }),
    hide: (selector) => request('dom-hide', { selector }),
  };

  // Vision API - use LLM to extract data from page screenshots
  window.vision = {
    // Extract structured data from the current page using LLM vision
    extract: (schema) => request('vision-extract', { schema }),
    // Take a screenshot of the current page (returns dataUrl)
    screenshot: () => request('vision-screenshot', {}),
  };

  // UI API - control app output
  window.ui = {
    setOutput: (output) => {
      window.parent.postMessage({ type: 'output', value: output }, '*');
    },
    setHtml: (html) => {
      const appEl = document.getElementById('app');
      if (appEl) {
        appEl.innerHTML = html;
      }
    },
  };

  // Notify parent that bridge is ready
  console.log('[IframeBridge] Bridge initialized, sending bridge-ready');
  window.parent.postMessage({ type: 'bridge-ready' }, '*');
  console.log('[IframeBridge] bridge-ready sent');
})();
`;
}

/**
 * Message types sent from iframe to parent
 */
export type IframeMessage =
  | { type: 'bridge-ready' }
  | { type: 'output'; value: unknown }
  | { type: 'storage-get'; id: string; key: string }
  | { type: 'storage-set'; id: string; key: string; value: unknown }
  | { type: 'dom-query'; id: string; selector: string }
  | { type: 'dom-query-all'; id: string; selector: string }
  | { type: 'dom-click'; id: string; selector: string }
  | { type: 'dom-fill'; id: string; selector: string; value: string }
  | { type: 'dom-get-attribute'; id: string; selector: string; attribute: string }
  | { type: 'dom-execute'; id: string; script: string }
  | { type: 'dom-remove'; id: string; selector: string }
  | { type: 'dom-hide'; id: string; selector: string }
  | { type: 'vision-extract'; id: string; schema: Record<string, { type: string; description?: string }> }
  | { type: 'vision-screenshot'; id: string };

/**
 * Message types sent from parent to iframe
 */
export interface IframeResponse {
  id: string;
  value?: unknown;
  error?: string;
}
