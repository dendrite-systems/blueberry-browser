export interface WorkspaceArtifact {
  id: string;
  kind: "text" | "json" | "csv";
  title: string;
  content: string;
}

export interface WorkspaceAttachment {
  id: string;
  name: string;
  path: string;
  mimeType: string;
  content: string;
  size: number;
}

export interface WorkspaceEvent {
  id: string;
  type: "status" | "tool_start" | "tool_result" | "artifact" | "final" | "error";
  label: string;
  detail?: string;
  timestamp: number;
}
