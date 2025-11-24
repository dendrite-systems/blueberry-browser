import React from 'react';
import { FileText, ExternalLink, Copy, Check, Download } from 'lucide-react';
import { Button } from '@common/components/Button';
import { cn } from '@common/lib/utils';

/**
 * SynthesisCard
 * 
 * Rich card displaying synthesis results with source attribution.
 * Allows users to jump to source tabs and copy results.
 */

interface Tab {
  id: string;
  title: string;
  url: string;
}

interface SynthesisCardProps {
  title: string;
  content: string;
  sourceTabs?: Tab[];
  onTabClick?: (tabId: string) => void;
}

export const SynthesisCard: React.FC<SynthesisCardProps> = ({
  title,
  content,
  sourceTabs = [],
  onTabClick,
}) => {
  const [copied, setCopied] = React.useState(false);
  const [exported, setExported] = React.useState(false);
  const [showExportMenu, setShowExportMenu] = React.useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleExportMarkdown = async (saveToFile: boolean) => {
    try {
      const data = {
        title,
        content,
        sources: sourceTabs,
        timestamp: Date.now(),
      };

      const success = await window.electron.ipcRenderer.invoke(
        'export-markdown',
        data,
        saveToFile
      );

      if (success) {
        setExported(true);
        setShowExportMenu(false);
        setTimeout(() => setExported(false), 2000);
      }
    } catch (error) {
      console.error('Export failed:', error);
    }
  };

  return (
    <div className={cn(
      "rounded-lg border border-border bg-muted/30 p-4",
      "space-y-3 my-4"
    )}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 flex-1">
          <FileText className="size-5 text-primary shrink-0" />
          <h3 className="font-semibold text-foreground">{title}</h3>
        </div>
        
        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant="ghost"
            onClick={handleCopy}
            title="Copy to clipboard"
          >
            {copied ? (
              <Check className="size-4 text-green-500" />
            ) : (
              <Copy className="size-4" />
            )}
          </Button>

          <div className="relative">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setShowExportMenu(!showExportMenu)}
              title="Export options"
            >
              {exported ? (
                <Check className="size-4 text-green-500" />
              ) : (
                <Download className="size-4" />
              )}
            </Button>

            {showExportMenu && (
              <div className={cn(
                "absolute right-0 top-full mt-1 z-10",
                "bg-background border border-border rounded-md shadow-lg",
                "min-w-[160px] overflow-hidden"
              )}>
                <button
                  onClick={() => handleExportMarkdown(false)}
                  className="w-full px-3 py-2 text-sm text-left hover:bg-muted transition-colors"
                >
                  Copy as Markdown
                </button>
                <button
                  onClick={() => handleExportMarkdown(true)}
                  className="w-full px-3 py-2 text-sm text-left hover:bg-muted transition-colors"
                >
                  Save to File
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="text-sm text-foreground whitespace-pre-wrap leading-relaxed">
        {content}
      </div>

      {sourceTabs.length > 0 && (
        <div className="pt-3 border-t border-border">
          <p className="text-xs text-muted-foreground mb-2">Sources:</p>
          <div className="flex flex-wrap gap-2">
            {sourceTabs.map((tab) => (
              <button
                key={tab.id}
                onClick={() => onTabClick?.(tab.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 px-2 py-1",
                  "text-xs rounded-md",
                  "bg-background border border-border",
                  "hover:bg-muted transition-colors",
                  "text-foreground"
                )}
                title={tab.url}
              >
                <ExternalLink className="size-3" />
                <span className="truncate max-w-[150px]">{tab.title}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

