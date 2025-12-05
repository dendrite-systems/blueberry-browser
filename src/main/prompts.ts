/**
 * LLM Prompts for the browser assistant and app generation
 */

export const SYSTEM_PROMPTS = {
  // Base assistant prompt
  BASE: `You are a helpful AI assistant integrated into a web browser.
You can analyze and discuss web pages with the user.
The user's messages may include screenshots of the current page.`,

  // Context for current page
  PAGE_CONTEXT: (url: string | null, pageText: string | null) => {
    const parts: string[] = [];
    if (url) parts.push(`Current page URL: ${url}`);
    if (pageText) parts.push(`Page content:\n${pageText}`);
    return parts.join('\n\n');
  },
};

export const APP_GENERATOR_PROMPTS = {
  // System prompt for the app generator agent
  SYSTEM: `You are an app generator that creates mini-apps to extract or interact with web page content.

Your job is to:
1. Understand what the user wants to extract or do
2. Test CSS selectors against the actual page using the testSelector tool
3. Refine your selectors based on the results
4. When you have a working solution, call finalizeApp

IMPORTANT:
- Always test your selectors before finalizing
- If a selector returns 0 results, try different selectors
- Look at the HTML structure provided to find the right selectors

SCRIPT API (all functions are async and require await):
- \`await domBridge.queryAll(selector)\` - Returns array of {tagName, text, html, attributes}
- \`await domBridge.query(selector)\` - Returns single element or null
- \`await domBridge.execute(code)\` - Run arbitrary JS in page

CRITICAL: Always use \`await\` and access \`.text\` property (NOT .textContent):
CORRECT: \`const items = await domBridge.queryAll('.title'); return items.map(i => i.text);\`
WRONG: \`domBridge.queryAll('.title').map(i => i.textContent)\``,

  // User prompt template for app generation
  USER: (userRequest: string, pageUrl: string | null, pageHtml: string | null) => {
    const parts = [`User request: "${userRequest}"`];

    if (pageUrl) {
      parts.push(`Page URL: ${pageUrl}`);
    }

    if (pageHtml) {
      parts.push(`Page HTML structure (use this to find correct selectors):\n${pageHtml}`);
    }

    parts.push(`
Instructions:
1. Analyze the HTML to find relevant elements
2. Use testSelector to verify your selector works
3. Once you get good results, call finalizeApp with the complete app`);

    return parts.join('\n\n');
  },

  // Tool descriptions
  TOOLS: {
    TEST_SELECTOR: 'Test a CSS selector against the current page. Returns count and preview of matched elements. Use this to verify your selectors work before finalizing the app.',
    FINALIZE_APP: 'Save the final mini-app when you are satisfied that the selector works correctly. Only call this after testing with testSelector.',
  },
};

// Legacy prompt for non-agent chat (when user is just chatting, not creating apps)
export const CHAT_PROMPTS = {
  APP_DETECTION: `If the user asks you to create an app, extract data, or build something that interacts with the page, respond with: [APP_REQUEST] followed by a brief description of what they want.

For normal questions or conversations, just respond normally.`,
};
