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

### Browser Tools

The AI can also:
- Navigate to URLs
- Search the web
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
