import React from 'react';
import { Lightbulb, X, ExternalLink } from 'lucide-react';
import { Button } from '@common/components/Button';
import { cn } from '@common/lib/utils';

/**
 * RecommendationCard
 * 
 * Non-intrusive card suggesting relevant past contexts.
 * Shows why the context is recommended and allows one-click restore.
 */

interface Recommendation {
  contextId: string;
  contextName: string;
  score: number;
  reason: string;
  timestamp: number;
  tabCount: number;
}

interface RecommendationCardProps {
  recommendation: Recommendation;
  onRestore: (contextId: string) => void;
  onDismiss: () => void;
}

export const RecommendationCard: React.FC<RecommendationCardProps> = ({
  recommendation,
  onRestore,
  onDismiss,
}) => {
  const formatTime = (timestamp: number) => {
    const now = Date.now();
    const diff = now - timestamp;
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    
    if (days === 0) return 'today';
    if (days === 1) return 'yesterday';
    if (days < 7) return `${days} days ago`;
    if (days < 30) return `${Math.floor(days / 7)} weeks ago`;
    return `${Math.floor(days / 30)} months ago`;
  };

  return (
    <div className={cn(
      "relative rounded-lg border border-primary/30 bg-primary/5 p-4",
      "animate-fade-in mb-4"
    )}>
      {/* Dismiss button */}
      <button
        onClick={onDismiss}
        className={cn(
          "absolute top-2 right-2 p-1 rounded-md",
          "hover:bg-background/50 transition-colors"
        )}
        title="Dismiss"
      >
        <X className="size-3 text-muted-foreground" />
      </button>

      {/* Content */}
      <div className="pr-6">
        <div className="flex items-start gap-2 mb-2">
          <Lightbulb className="size-4 text-primary mt-0.5 shrink-0" />
          <div className="flex-1">
            <p className="text-xs font-medium text-primary mb-1">
              Suggested Context
            </p>
            <h3 className="font-semibold text-foreground text-sm mb-1">
              {recommendation.contextName}
            </h3>
            <p className="text-xs text-muted-foreground">
              {recommendation.reason}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between mt-3">
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span>{recommendation.tabCount} tabs</span>
            <span>•</span>
            <span>from {formatTime(recommendation.timestamp)}</span>
          </div>

          <Button
            size="sm"
            onClick={() => onRestore(recommendation.contextId)}
            className="h-7 text-xs"
          >
            Restore
          </Button>
        </div>
      </div>
    </div>
  );
};

