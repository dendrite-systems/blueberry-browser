# Blueberry Browser

An Electron-based browser with an AI sidebar that generates mini-apps on the fly.

## Features

### AI-Generated CRUD Apps

Ask the AI to create data tracking apps and it generates them instantly:

- "Create a job application tracker"
- "Make an expense tracker"
- "Build a reading list"

Generated apps include:
- Sortable, searchable tables
- Add/edit/delete functionality
- Persistent storage (IndexedDB)
- "Fill from Page" button that uses vision AI to extract data from the current webpage

### App Management

- Apps are saved to a shelf for reuse
- Mention apps with @ to modify them
- Apps run in sandboxed iframes for isolation

### Page Recipes (WIP)

> **Note:** This feature is experimental and untested.

Create recipes that automatically analyze pages matching URL patterns:
- "Create a recipe to summarize LinkedIn profiles"
- "Analyze job postings for red flags"

Recipes trigger on matching URLs and display insights in a floating widget.

### Browser Tools

The AI can also:
- Navigate to URLs
- Answer questions about the current page

## Setup

```bash
pnpm install
```

Add your API key to `.env`:
```
OPENAI_API_KEY=sk-...
# or
ANTHROPIC_API_KEY=sk-ant-...
LLM_PROVIDER=anthropic
```

## Development

```bash
pnpm dev
```

## Architecture

- Main process: Electron window, tab management, LLM client
- Sidebar: React app with chat interface and app shelf
- Mini-apps: Run in sandboxed iframes with postMessage bridge
- CrudApp framework: Declarative schema-based CRUD generation

### CrudApp Framework

The framework converts JSON configs into fully interactive CRUD apps:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              USER REQUEST                                   │
│                    "Create a job application tracker"                       │
└─────────────────────────────────────────────────────────────────────────────┘
                                     │
                                     ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                         LLM (generateObject)                                │
│                                                                             │
│  Uses Zod schema to output structured JSON config:                          │
│  ┌─────────────────────────────────────────────────────────────────────┐   │
│  │ {                                                                    │   │
│  │   "name": "Job Application",                                         │   │
│  │   "schema": {                                                        │   │
│  │     "company": { "type": "text", "required": true },                 │   │
│  │     "position": { "type": "text" },                                  │   │
│  │     "status": { "type": "select", "options": ["Applied",...] },      │   │
│  │     "appliedDate": { "type": "date", "defaultValue": "today" }       │   │
│  │   }                                                                  │   │
│  │ }                                                                    │   │
│  └─────────────────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────────────────┘
                                     │
                                     ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                           buildAppHtml()                                    │
│                                                                             │
│  Assembles complete HTML document:                                          │
│  ┌─────────────────────────────────────────────────────────────────────┐   │
│  │ <!DOCTYPE html>                                                      │   │
│  │ <style>/* Tailwind CSS */</style>                                    │   │
│  │ <script>/* PostMessage Bridge */</script>                            │   │
│  │ <script>/* CrudAppRuntime.js */</script>  ◄── Single source of truth │   │
│  │ <script>                                                             │   │
│  │   const config = {...};                                              │   │
│  │   const app = new CrudApp(config);                                   │   │
│  │   app._init(storage, ui);                                            │   │
│  │   app.render();                                                      │   │
│  │ </script>                                                            │   │
│  └─────────────────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────────────────┘
                                     │
                                     ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                         SANDBOXED IFRAME                                    │
│  ┌───────────────────────────────────────────────────────────────────────┐ │
│  │                          CrudApp                                      │ │
│  │                                                                       │ │
│  │  ┌─────────────┐    ┌─────────────┐    ┌─────────────┐               │ │
│  │  │  Toolbar    │    │   Table     │    │   Modal     │               │ │
│  │  │ [+ Add]     │    │ sortable    │    │   Form      │               │ │
│  │  │ [Search...] │    │ searchable  │    │ [Save]      │               │ │
│  │  └─────────────┘    └─────────────┘    └─────────────┘               │ │
│  │         │                  │                  │                       │ │
│  │         └──────────────────┴──────────────────┘                       │ │
│  │                            │                                          │ │
│  │                    attachEventListeners()                             │ │
│  │                            │                                          │ │
│  └────────────────────────────┼──────────────────────────────────────────┘ │
│                               │ postMessage                                │
└───────────────────────────────┼─────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                         PARENT (Sidebar)                                    │
│                                                                             │
│  AppSandbox.tsx handles bridge messages:                                    │
│  ┌─────────────────────────────────────────────────────────────────────┐   │
│  │ storage-get/set  ───►  IndexedDB (per-app isolated storage)         │   │
│  │ vision-extract   ───►  LLM + Screenshot of active tab               │   │
│  │ dom-query/click  ───►  Tab WebContents (via preload bridge)         │   │
│  └─────────────────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────────────────┘
```

**Key design decisions:**

1. **JSON config, not code** - LLM outputs structured data via `generateObject`, not JavaScript
2. **Single runtime** - `CrudAppRuntime.js` is the only source of truth (imported as raw string)
3. **Iframe isolation** - Apps can't interfere with sidebar or each other
4. **PostMessage bridge** - Controlled API surface for storage and DOM access

### Future: Custom Protocol

Currently uses `srcdoc` injection. Could upgrade to Electron custom protocol for better DevTools:

```typescript
// main: protocol.handle('mini-app', req => new Response(buildAppHtml(...)))
// sidebar: <iframe src="mini-app://job-tracker" />
```
