/**
 * LLM Prompts for the browser assistant
 */

export const SYSTEM_PROMPTS = {
  // Base assistant prompt
  BASE: `You are a helpful AI assistant integrated into a web browser.
You can analyze and discuss web pages with the user.
The user's messages may include screenshots of the current page as the first image.`,

  // Context for current page
  PAGE_CONTEXT: (url: string | null, pageText: string | null) => {
    const parts: string[] = [];
    if (url) parts.push(`Current page URL: ${url}`);
    if (pageText) parts.push(`Page content:\n${pageText}`);
    return parts.join('\n\n');
  },

  // Tool usage instructions
  TOOL_INSTRUCTIONS: `
## Available Tools

You have access to the following tools:

### createMiniApp
Creates interactive mini-apps to extract data or interact with the current web page.
Use when the user asks to:
- Extract specific data (titles, links, prices, products, etc.)
- Collect or scrape information from the page
- Create a reusable tool for the site
- Build any feature that needs to read or interact with page content

### modifyApp
Modifies an existing mini-app that the user mentioned with @.
Use when the user:
- Mentions an app with @ and asks to change it
- Wants to fix a bug in an existing app
- Requests new features for an existing app
The app's current code will be provided in the context when mentioned.

### navigateTo
Navigates the browser to a specific URL.
Use when the user asks to:
- Go to a website (e.g., "take me to github.com")
- Open a specific page

For normal questions and conversations, respond directly without using tools.`,
};

/**
 * Tool descriptions for AI SDK tool definitions
 */
export const TOOL_DESCRIPTIONS = {
  createMiniApp: `Create a mini-app for one of two purposes:

1. EXTRACTION: Extract data from the current web page
   - Get titles, links, prices, or other data from the page
   - Scrape or collect information

2. CRUD/TRACKING: Manage user data with the CrudApp framework
   - Track lists of things (jobs, expenses, tasks, contacts)
   - Create data management apps with sortable tables and forms
   - Build persistent apps that store data locally

Use CRUD when user says: "track", "manage", "log", "list of", "tracker"
Use EXTRACTION when user says: "from this page", "extract", "scrape", "get from"`,

  navigateTo: `Navigate the browser to a specific URL.
Use this tool when the user asks to:
- Go to a specific website or URL
- Open a webpage
- Visit a site`,

  modifyApp: `Modify an existing mini-app that the user mentioned with @.
Use this tool when the user wants to:
- Update or fix an app they mentioned
- Add new features to an existing app
- Change how an app works
The app's current code is provided in the system context.

IMPORTANT for scripts:
- domBridge.query/queryAll return DATA OBJECTS (not live DOM elements)
- To MODIFY the page, use: await domBridge.execute(\`...JS code...\`)
- Example: await domBridge.execute(\`document.querySelector('#el').style.color = 'red';\`)`,
};

/**
 * CRUD App Generator prompt
 */
export const CRUD_APP_PROMPT = (userRequest: string) => `You MUST call the finalizeApp tool to create a CRUD app.

User wants: "${userRequest}"

The CrudApp framework provides: sortable tables, forms, IndexedDB storage, and a "Fill from Page" button that uses AI vision to extract data from the current webpage.

Call finalizeApp with these exact parameters:
- name: Short descriptive name (e.g., "Job Application Tracker")
- description: Brief description of what it tracks
- script: CrudApp code (see template below)

SCRIPT TEMPLATE - customize the schema for the user's request:
const app = new CrudApp({
  name: 'Job Application Tracker',
  schema: {
    company: { type: 'text', required: true, placeholder: 'Company name' },
    position: { type: 'text', required: true, placeholder: 'Job title' },
    status: { type: 'select', options: ['Applied', 'Phone Screen', 'Interview', 'Offer', 'Rejected'], defaultValue: 'Applied' },
    dateApplied: { type: 'date', defaultValue: 'today' },
    salary: { type: 'text', placeholder: 'Salary range' },
    url: { type: 'url', label: 'Job Posting URL' },
    notes: { type: 'textarea', placeholder: 'Notes...' }
  },
  columns: ['company', 'position', 'status', 'dateApplied'],
  sortable: true,
  searchable: true,
  defaultSort: { field: 'dateApplied', direction: 'desc' }
});
app._init(storage, ui);  // Initialize with bridge APIs (required!)
app.render();

FIELD TYPES:
- text: Single line input
- textarea: Multi-line input
- number: Numeric input
- date: Date picker (use defaultValue: 'today' for current date)
- select: Dropdown (requires options array)
- checkbox: Boolean toggle
- url: URL with link formatting
- email: Email input

MORE EXAMPLES:

Expense Tracker:
schema: {
  description: { type: 'text', required: true },
  amount: { type: 'number', required: true },
  category: { type: 'select', options: ['Food', 'Transport', 'Entertainment', 'Bills', 'Other'] },
  date: { type: 'date', defaultValue: 'today' },
  notes: { type: 'textarea' }
}

Book Reading List:
schema: {
  title: { type: 'text', required: true },
  author: { type: 'text', required: true },
  status: { type: 'select', options: ['Want to Read', 'Reading', 'Finished'] },
  rating: { type: 'number', placeholder: '1-5' },
  notes: { type: 'textarea' }
}

NOW CALL finalizeApp with appropriate schema for: "${userRequest}"`;

/**
 * Vision extraction prompt
 */
export const VISION_EXTRACT_PROMPT = (pageUrl: string, schemaDescription: string) =>
  `You are looking at a screenshot of a web page (URL: ${pageUrl}).

Extract the following information from the page:
${schemaDescription}

Return ONLY a JSON object with the extracted values. If a field cannot be found, use null.
Example: {"company": "Acme Inc", "position": "Software Engineer", "salary": null}`;
