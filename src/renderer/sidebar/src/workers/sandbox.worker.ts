interface SandboxInput {
    code: string | null
    userRequest: string
    pageUrl: string | null
    pageText: string | null
    pageHtml: string | null
    extractedData: Record<string, unknown>
    pastedText: string | null
    attachments: Array<{
        name: string
        mimeType: string
        content: string
        size: number
    }>
}

interface SandboxExecutionResult {
    logs: string[]
    result: unknown
    error: string | null
}

const DEFAULT_SCRIPT = `
const attachmentText = input.attachments
  .map((file) => \`# FILE: \${file.name}\\n\${file.content || ""}\`)
  .join("\\n\\n")
  .trim();
const primaryText = (attachmentText || input.pastedText || input.pageText || "").trim();
const lines = primaryText ? primaryText.split(/\\n+/).map((line) => line.trim()).filter(Boolean) : [];
const wordCount = primaryText ? primaryText.split(/\\s+/).filter(Boolean).length : 0;
const linkCount = Array.isArray(input.extractedData.links) ? input.extractedData.links.length : 0;
const headingCount = Array.isArray(input.extractedData.headings) ? input.extractedData.headings.length : 0;
const attachmentHeadings = input.attachments.flatMap((file) =>
  (file.content || "")
    .split(/\\n+/)
    .map((line) => line.trim())
    .filter((line) => /^#{1,6}\\s+/.test(line))
);

return {
  summary: [
    lines.length ? \`Text lines: \${lines.length}\` : "No text lines available",
    \`Word count: \${wordCount}\`,
    \`Detected links: \${linkCount}\`,
    \`Detected headings: \${headingCount}\`,
    \`Attached files: \${input.attachments.length}\`,
    \`Markdown headings in attachments: \${attachmentHeadings.length}\`
  ].join("\\n"),
  text: lines.slice(0, 12).join("\\n"),
  json: {
    lineCount: lines.length,
    wordCount,
    linkCount,
    headingCount,
    attachmentCount: input.attachments.length,
    attachmentHeadingCount: attachmentHeadings.length,
    sample: lines.slice(0, 10),
    attachedFiles: input.attachments.map((file) => ({
      name: file.name,
      mimeType: file.mimeType,
      size: file.size
    }))
  }
};
`

const stringifyValue = (value: unknown): string => {
    if (typeof value === 'string') {
        return value
    }

    try {
        return JSON.stringify(value)
    } catch {
        return String(value)
    }
}

self.onmessage = (event: MessageEvent<SandboxInput>) => {
    const input = event.data
    const logs: string[] = []
    const source = (input.code && input.code.trim()) || DEFAULT_SCRIPT

    try {
        const executor = new Function(
            'input',
            'console',
            `"use strict";\n${source}`
        ) as (input: SandboxInput, console: { log: (...args: unknown[]) => void }) => unknown

        const result = executor(input, {
            log: (...args: unknown[]) => {
                logs.push(args.map(stringifyValue).join(' '))
            },
        })

        const payload: SandboxExecutionResult = {
            logs,
            result,
            error: null,
        }

        self.postMessage(payload)
    } catch (error) {
        const payload: SandboxExecutionResult = {
            logs,
            result: null,
            error: error instanceof Error ? error.message : 'Unknown sandbox execution error.',
        }

        self.postMessage(payload)
    }
}
