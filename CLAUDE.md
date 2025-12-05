# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Blueberry Browser is an Electron-based web browser with an AI chat sidebar. It uses React for the UI and integrates with OpenAI/Anthropic APIs for LLM functionality.

## Commands

```bash
pnpm install          # Install dependencies
pnpm dev              # Run in development mode
pnpm build            # Typecheck and build for production
pnpm lint             # Run ESLint
pnpm format           # Format code with Prettier
pnpm typecheck        # Run TypeScript type checking
pnpm build:mac        # Build for macOS
```

## Architecture

### Process Structure (Electron Multi-Process)

The app uses Electron's multi-process architecture with separate renderer processes:

- **Main Process** (`src/main/`): Node.js process managing windows, tabs, IPC, and LLM
- **Preload Scripts** (`src/preload/`): Bridge between main and renderer with context isolation
- **Renderer Processes** (`src/renderer/`): React apps for UI components

### Main Process Components

| File | Purpose |
|------|---------|
| `Window.ts` | Main browser window, manages tabs and child views |
| `Tab.ts` | Individual browser tab (WebContentsView wrapper) |
| `TopBar.ts` | Tab bar and address bar view |
| `SideBar.ts` | AI chat panel (400px right sidebar) |
| `LLMClient.ts` | AI integration (OpenAI/Anthropic via Vercel AI SDK) |
| `EventManager.ts` | IPC handler registration for all inter-process communication |

### Renderer Apps

Two separate React applications, each with their own entry point:

1. **TopBar** (`src/renderer/topbar/`): Tab management and navigation
   - Uses `BrowserContext` for state
   - Exposes `window.topBarAPI` via preload

2. **Sidebar** (`src/renderer/sidebar/`): AI chat interface
   - Uses `ChatContext` for state
   - Exposes `window.sidebarAPI` via preload

Shared code lives in `src/renderer/common/` (aliased as `@common`).

### IPC Communication Pattern

All communication between renderer and main uses `ipcMain.handle`/`ipcRenderer.invoke`:
- Tab ops: `create-tab`, `close-tab`, `switch-tab`, `navigate-tab`
- Tab actions: `tab-go-back`, `tab-go-forward`, `tab-reload`, `tab-screenshot`, `tab-run-js`
- Sidebar: `sidebar-chat-message`, `sidebar-clear-chat`, `toggle-sidebar`
- Page content: `get-page-content`, `get-page-text`, `get-current-url`

### LLM Configuration

Set in `.env` file:
```
OPENAI_API_KEY=sk-...           # Required for OpenAI (default)
ANTHROPIC_API_KEY=sk-ant-...    # Required for Anthropic
LLM_PROVIDER=openai             # or "anthropic"
LLM_MODEL=gpt-4o-mini           # Optional, override model
```

The LLM client captures screenshots from the active tab and includes page text in context.

## Key Technical Details

- Uses `BaseWindow` + `WebContentsView` (not `BrowserWindow`) for tab management
- TopBar height: 88px (40px tabs + 48px address bar)
- Sidebar width: 400px (toggleable)
- Tab content sandbox enabled with context isolation
- Path aliases: `@common` → `src/renderer/common`
