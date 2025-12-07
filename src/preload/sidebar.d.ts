import { ElectronAPI } from "@electron-toolkit/preload";

interface MentionedAppInfo {
  id: string;
  name: string;
  script: string;
  styles?: string;
}

interface ChatRequest {
  message: string;
  context: {
    url: string | null;
    content: string | null;
    text: string | null;
  };
  messageId: string;
  mentionedApps?: MentionedAppInfo[];
}

interface ChatResponse {
  messageId: string;
  content: string;
  isComplete: boolean;
}

interface TabInfo {
  id: string;
  title: string;
  url: string;
  faviconUrl: string | null;
  isActive: boolean;
}

interface DOMElementInfo {
  tagName: string;
  text: string;
  html: string;
  attributes: Record<string, string>;
}

interface DOMBridge {
  query: (selector: string) => Promise<DOMElementInfo | null>;
  queryAll: (selector: string) => Promise<DOMElementInfo[]>;
  click: (selector: string) => Promise<boolean>;
  fill: (selector: string, value: string) => Promise<boolean>;
  getAttribute: (selector: string, attribute: string) => Promise<string | null>;
  execute: <T = unknown>(code: string) => Promise<T>;
}

interface VisionExtractResult {
  success?: boolean;
  data?: Record<string, unknown>;
  error?: string;
  raw?: string;
}

interface VisionScreenshotResult {
  success?: boolean;
  dataUrl?: string;
  error?: string;
}

interface VisionBridge {
  extract: (schema: Record<string, { type: string; description?: string }>) => Promise<VisionExtractResult>;
  screenshot: () => Promise<VisionScreenshotResult>;
}

interface SchemaPreview {
  config: {
    name: string;
    description: string;
    schema: Record<string, {
      type: string;
      label?: string;
      required?: boolean;
      options?: string[];
      placeholder?: string;
      defaultValue?: string | number | boolean;
    }>;
    columns?: string[];
    sortable?: boolean;
    searchable?: boolean;
    defaultSort?: { field: string; direction: 'asc' | 'desc' };
  };
  refinementCount: number;
  /** If set, this preview is modifying an existing app (preserve this ID on approve) */
  existingAppId?: string;
}

interface ApproveSchemaResult {
  success: boolean;
  app?: any;
  error?: string;
}

interface RefineSchemaResult {
  success: boolean;
  preview?: SchemaPreview;
  error?: string;
}

interface NavigationEvent {
  url: string;
  tabId: string;
}

interface SidebarAPI {
  // Chat functionality
  sendChatMessage: (request: Partial<ChatRequest>) => Promise<void>;
  onChatResponse: (callback: (data: ChatResponse) => void) => void;
  removeChatResponseListener: () => void;
  clearChat: () => Promise<boolean>;
  getMessages: () => Promise<any[]>;
  onMessagesUpdated: (callback: (messages: any[]) => void) => void;
  removeMessagesUpdatedListener: () => void;

  // Schema preview actions (for iterative app creation)
  approveSchemaPreview: () => Promise<ApproveSchemaResult>;
  refineSchemaPreview: (feedback: string) => Promise<RefineSchemaResult>;
  getPendingPreview: () => Promise<SchemaPreview | null>;

  // Navigation events - for auto-activating apps
  onTabNavigated: (callback: (data: NavigationEvent) => void) => void;
  removeTabNavigatedListener: () => void;

  // Activity events - for UI glow effects
  onActivityChange: (callback: (activity: 'idle' | 'designing' | 'navigating') => void) => void;
  removeActivityChangeListener: () => void;

  // Page content access
  getPageContent: () => Promise<string | null>;
  getPageText: () => Promise<string | null>;
  getCurrentUrl: () => Promise<string | null>;

  // Tab information
  getActiveTabInfo: () => Promise<TabInfo | null>;

  // DOM bridge for mini-apps
  domBridge: DOMBridge;

  // Vision extraction - use LLM to extract structured data from page screenshot
  vision: VisionBridge;

  // Navigation - control browser from sidebar
  navigate: (url: string) => Promise<boolean>;

  // Debug utilities
  debugLog: (...args: unknown[]) => void;
  openDevTools: () => Promise<void>;
}

declare global {
  interface Window {
    electron: ElectronAPI;
    sidebarAPI: SidebarAPI;
  }
}

