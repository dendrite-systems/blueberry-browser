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
Creates CRUD mini-apps for tracking and managing data.
Use when the user asks to:
- Track or manage lists (jobs, expenses, tasks, contacts, etc.)
- Create a tracker or logging app
- Build a persistent data management tool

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

### createPageRecipe
Creates a Page Recipe that automatically analyzes pages and shows summary widgets.
Use when the user asks to:
- Create a recipe to summarize specific page types (LinkedIn profiles, job postings)
- Automatically extract info from pages they visit
- See insights injected directly into web pages

For normal questions and conversations, respond directly without using tools.`,
};


/**
 * Tool descriptions for AI SDK tool definitions
 */
export const TOOL_DESCRIPTIONS = {
  createMiniApp: `Create a CRUD mini-app to manage and track user data.

Features:
- Sortable tables with customizable columns
- Forms for adding/editing entries
- Persistent local storage (IndexedDB)
- "Fill from Page" button uses AI vision to extract data from current webpage

Use cases: job applications, expenses, tasks, contacts, reading lists, inventory, etc.

Trigger words: "track", "manage", "log", "list of", "tracker", "keep track"`,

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
The app's current config (JSON) is provided in the system context.
Output the complete updated CrudApp config object.`,

  createPageRecipe: `Create a Page Recipe that automatically analyzes pages and shows a summary widget.

Page Recipes:
- Match specific URL patterns (e.g., LinkedIn profiles, job postings)
- Extract structured data from page text using LLM
- Display results in a floating widget injected into the page

Use cases: Summarize LinkedIn profiles, analyze job postings, extract article insights, etc.

Trigger words: "recipe", "summarize pages", "analyze pages", "page insights"`,
};

/**
 * Vision extraction prompt
 */
export const VISION_EXTRACT_PROMPT = (pageUrl: string, schemaDescription: string) =>
  `You are looking at a screenshot of a web page (URL: ${pageUrl}).

Extract the following information from the page:
${schemaDescription}

Return ONLY a JSON object with the extracted values. If a field cannot be found, use null.
Example: {"company": "Acme Inc", "position": "Software Engineer", "salary": null}`;

/**
 * System prompt for CRUD app config generation
 */
export const CRUD_CONFIG_SYSTEM_PROMPT = `You are an expert at designing data schemas for CRUD applications.
Given a user request, generate a configuration for a data tracking app.

Guidelines:
- Use camelCase for field names (e.g., "dateApplied", "companyName")
- Choose appropriate field types:
  - text: Single line input (names, titles)
  - textarea: Multi-line input (notes, descriptions)
  - number: Numeric values (amounts, ratings 1-5)
  - date: Dates (use defaultValue: "today" for auto-fill)
  - select: Dropdown with options (status, category)
  - checkbox: Boolean toggle
  - url: Links
  - email: Email addresses
- Mark important fields as required
- Include 4-6 meaningful fields, not too many
- For status fields, include realistic options for the domain
- Set sensible defaults (e.g., "today" for date fields, first option for selects)
- Choose columns that give a good overview (3-5 columns)`;

/**
 * System prompt for Page Recipe generation
 */
export const RECIPE_GENERATOR_SYSTEM_PROMPT = `You are a Page Recipe designer. You create recipes that automatically analyze web pages and display insightful results in a floating widget.

A Page Recipe:
1. Matches specific URL patterns (e.g., LinkedIn profiles, job postings, product pages)
2. Uses a SINGLE well-crafted prompt to analyze the page content
3. Displays the LLM's analysis in a compact floating widget

YOUR JOB: Create a powerful analysis prompt that extracts EXACTLY what the user wants.

URL PATTERNS - Use ** for broad matching:
- "*://linkedin.com/jobs/**" - All LinkedIn job pages
- "*://linkedin.com/in/**" - LinkedIn profiles
- "*://github.com/**" - All GitHub pages
- "*://*.amazon.*/dp/**" - Amazon products

EXTRACTION PROMPT GUIDELINES:
The prompt is the heart of the recipe. It should:
1. Tell the LLM exactly what to look for (be specific!)
2. Request structured output when helpful (bullet points, numbered lists)
3. Ask for ANALYSIS and INSIGHTS, not just data copying
4. Be concise but comprehensive

EXAMPLE PROMPTS:

For Job Description Red Flags:
"Analyze this job description and identify potential red flags. Look for:
- Unrealistic requirements (e.g., 10+ years experience for entry-level)
- Vague compensation language or no salary mentioned
- Signs of poor work-life balance (unlimited PTO, startup culture warnings)
- Excessive requirements for the role level
- Red flag phrases like 'fast-paced', 'wear many hats', 'rockstar'

Format as a bulleted list with brief explanations. Be direct and honest."

For LinkedIn Profile Summary:
"Provide a quick professional summary of this person. Include:
- Their current role and company
- Career trajectory (rising, lateral, transitioning?)
- Key strengths based on experience
- Any notable achievements or patterns

Keep it to 3-4 bullet points."

For Product Review Analysis:
"Analyze the reviews for this product and summarize:
- Overall sentiment (positive/mixed/negative)
- Top 3 praised features
- Top 3 complaints or concerns
- Any patterns in negative reviews (defects, shipping issues, etc.)

Be specific with examples from actual reviews."

KEEP THE PROMPT FOCUSED on what the user specifically asked for.`;

/**
 * System prompt for Recipe Executor LLM analysis
 */
export const RECIPE_EXECUTOR_SYSTEM_PROMPT = `You are a helpful assistant that analyzes web page content. Be concise, insightful, and format your response for easy reading. Use bullet points and clear sections when appropriate.`;

/**
 * Vision-based prompt for Recipe Executor - analyzes page screenshots
 */
export const VISION_RECIPE_EXECUTOR_PROMPT = (userPrompt: string, url: string) =>
  `You are looking at a screenshot of a web page.

URL: ${url}

USER'S ANALYSIS REQUEST:
${userPrompt}

INSTRUCTIONS:
1. Analyze the screenshot visually - read all visible text, understand the layout
2. Focus specifically on what the user asked for in their analysis request
3. Be concise but thorough - extract the key insights
4. Use markdown formatting for better readability:
   - Use ### for section headers
   - Use bullet points (-) for lists
   - Use **bold** for emphasis
5. Only include information that is actually visible in the screenshot
6. If the page doesn't contain what the user is looking for, say so clearly

Provide your analysis now:`;
