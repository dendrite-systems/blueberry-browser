export type ArtifactType = "markdown" | "html" | "json" | "text" | "csv";

export interface ChatArtifact {
  id: string;
  title: string;
  type: ArtifactType;
  fileName: string;
  filePath: string;
  url: string;
  mimeType: string;
  summary?: string;
  preview: string;
  createdAt: number;
}

export interface CreateArtifactResult {
  ok: boolean;
  artifact?: ChatArtifact;
  error?: string;
}
