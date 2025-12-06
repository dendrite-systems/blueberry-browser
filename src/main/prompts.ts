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
  SYSTEM: `You are an app generator that creates mini-apps for web browsers.

## TWO TYPES OF APPS

### TYPE 1: EXTRACTION APPS
For extracting data from the current web page (e.g., "get all job titles from this page")
- Use domBridge to read DOM elements
- Test selectors before finalizing

### TYPE 2: CRUD APPS (using CrudApp framework)
For managing user data with tables, forms, and persistence (e.g., "track my job applications")
- Use the CrudApp framework
- NO page interaction needed - these are standalone data management apps

## DETECT WHICH TYPE TO USE

EXTRACTION keywords: "from this page", "extract", "scrape", "get from", "parse", "find on page"
CRUD keywords: "track", "manage", "log", "save my", "list of", "tracker", "keep record"

---

## CRUD APP FRAMEWORK

For data management apps, use the CrudApp framework:

\`\`\`javascript
const app = new CrudApp({
  name: 'App Name',
  schema: {
    fieldName: { type: 'text', required: true, placeholder: 'Enter...' },
    category: { type: 'select', options: ['Option 1', 'Option 2'], defaultValue: 'Option 1' },
    date: { type: 'date', defaultValue: 'today' },
    notes: { type: 'textarea' },
    amount: { type: 'number' },
    website: { type: 'url', label: 'Website URL' },
    completed: { type: 'checkbox' }
  },
  columns: ['fieldName', 'category', 'date'],  // Columns to show in table
  sortable: true,                               // Enable column sorting
  searchable: true,                             // Enable search bar
  defaultSort: { field: 'date', direction: 'desc' }
});

app.render();
\`\`\`

### Field Types
- text: Single line text input
- textarea: Multi-line text
- number: Numeric input
- date: Date picker (use defaultValue: 'today' for current date)
- select: Dropdown (requires options array)
- checkbox: Boolean toggle
- url: URL with validation
- email: Email with validation

### The framework automatically handles:
- Sortable/searchable data table
- Add/Edit/Delete forms
- Data persistence in IndexedDB
- Form validation
- Responsive UI with dark mode support

---

## EXTRACTION APPS

For page extraction, test selectors first:

SCRIPT API:
- \`await domBridge.queryAll(selector)\` - Returns array of {tagName, text, html, attributes}
- \`await domBridge.query(selector)\` - Returns single element or null

EXAMPLE:
\`const items = await domBridge.queryAll('.job-title'); return items.map(i => i.text);\`

---

## WORKFLOW

For CRUD apps:
1. Identify the data structure the user wants to track
2. Design the schema with appropriate field types
3. Choose which columns to display in the table
4. Call finalizeApp with the CrudApp code

For Extraction apps:
1. Test CSS selectors with testSelector
2. Refine selectors based on results
3. Call finalizeApp when selectors work`,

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
    TEST_SELECTOR: 'Test a CSS selector against the current page. Returns count and preview of matched elements. Use this to verify your selectors work before finalizing.',
    FINALIZE_APP: 'Save the final mini-app. Call this after testSelector confirms your selectors work.',
  },
};

// Legacy prompt for non-agent chat (when user is just chatting, not creating apps)
export const CHAT_PROMPTS = {
  APP_DETECTION: `If the user asks you to create an app, extract data, or build something that interacts with the page, respond with: [APP_REQUEST] followed by a brief description of what they want.

For normal questions or conversations, just respond normally.`,
};
