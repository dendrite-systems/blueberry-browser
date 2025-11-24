import { dialog, clipboard } from 'electron';
import * as fs from 'fs';

/**
 * MarkdownExporter - Pure functions for markdown export
 * Formats synthesis results and handles clipboard/file operations
 */

interface SynthesisData {
  title: string;
  content: string;
  query?: string;
  sources?: Array<{ id: string; title: string; url: string }>;
  timestamp?: number;
}

/**
 * Format synthesis data as clean markdown
 */
export function formatSynthesis(data: SynthesisData): string {
  const parts = [
    `# ${data.title}\n`,
    data.timestamp ? `*Generated: ${new Date(data.timestamp).toLocaleString()}*\n` : '',
    data.query ? `*Query: "${data.query}"*\n` : '',
    '## Summary\n',
    `${data.content}\n`,
  ];

  if (data.sources?.length) {
    parts.push('## Sources\n');
    data.sources.forEach(s => parts.push(`- [${s.title}](${s.url})`));
  }

  return parts.join('\n');
}

/**
 * Copy markdown to clipboard
 */
export async function copyToClipboard(markdown: string): Promise<boolean> {
  try {
    clipboard.writeText(markdown);
    return true;
  } catch (error) {
    console.error('Failed to copy to clipboard:', error);
    return false;
  }
}

/**
 * Save markdown to file with dialog
 */
export async function saveToFile(markdown: string, defaultName = 'synthesis'): Promise<boolean> {
  try {
    const result = await dialog.showSaveDialog({
      title: 'Export Synthesis',
      defaultPath: `${defaultName}.md`,
      filters: [
        { name: 'Markdown Files', extensions: ['md'] },
        { name: 'Text Files', extensions: ['txt'] },
        { name: 'All Files', extensions: ['*'] }
      ]
    });

    if (result.canceled || !result.filePath) return false;

    fs.writeFileSync(result.filePath, markdown, 'utf-8');
    return true;
  } catch (error) {
    console.error('Failed to save file:', error);
    return false;
  }
}

/**
 * Sanitize title to safe filename
 */
export function sanitizeFilename(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 50);
}
