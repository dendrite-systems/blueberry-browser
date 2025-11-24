import React, { useState, useEffect } from 'react';
import { TrendingUp, ChevronUp, ChevronDown, Sparkles, RefreshCw } from 'lucide-react';
import { Button } from '@common/components/Button';
import { cn } from '@common/lib/utils';

type Insight = {
  type: string;
  message: string;
  confidence: number;
  data?: any;
};

const getInsightIcon = (type: string) => 
  type === 'related_topics' 
    ? <Sparkles className="size-4 text-purple-500" /> 
    : <TrendingUp className="size-4 text-primary" />;

const getConfidenceBadge = (confidence: number) => {
  const pct = Math.round(confidence * 100);
  const color = confidence > 0.7 ? 'bg-green-500/20 text-green-700 dark:text-green-400' : 
                confidence > 0.5 ? 'bg-yellow-500/20 text-yellow-700 dark:text-yellow-400' :
                'bg-blue-500/20 text-blue-700 dark:text-blue-400';
  return <span className={cn("px-2 py-0.5 rounded-full text-xs font-medium", color)}>{pct}%</span>;
};

export const InsightsPanel: React.FC = () => {
  const [insights, setInsights] = useState<Insight[]>([]);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => { loadInsights(); }, []);

  const loadInsights = async () => {
    setIsLoading(true);
    try {
      const result = await window.electron.ipcRenderer.invoke('get-insights', false);
      setInsights(result || []);
    } catch (error) {
      console.error('Failed to load insights:', error);
    } finally {
      setIsLoading(false);
    }
  };


  if (insights.length === 0 && !isLoading) {
    return (
      <div className="p-4 border-b border-border bg-muted/30">
        <div className="flex items-center gap-2 text-muted-foreground">
          <Sparkles className="size-4" />
          <p className="text-sm">
            Not enough data yet. Keep browsing to see insights!
          </p>
        </div>
      </div>
    );
  }

  const displayedInsights = isExpanded ? insights : insights.slice(0, 2);

  return (
    <div className="border-b border-border bg-muted/20">
      <div className="p-4">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Sparkles className="size-5 text-primary" />
            <h3 className="font-semibold text-foreground">Your Insights</h3>
          </div>
          
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant="ghost"
              onClick={loadInsights}
              disabled={isLoading}
              title="Refresh insights"
            >
              <RefreshCw className={cn(
                "size-4",
                isLoading && "animate-spin"
              )} />
            </Button>
            
            {insights.length > 2 && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setIsExpanded(!isExpanded)}
              >
                {isExpanded ? (
                  <ChevronUp className="size-4" />
                ) : (
                  <ChevronDown className="size-4" />
                )}
              </Button>
            )}
          </div>
        </div>

        {isLoading ? (
          <div className="text-center py-4 text-muted-foreground text-sm">
            Analyzing patterns...
          </div>
        ) : (
          <div className="space-y-3">
            {displayedInsights.map((insight, index) => (
              <div
                key={index}
                className="p-3 rounded-lg border border-border bg-background hover:bg-muted/50 transition-colors"
              >
                <div className="flex items-start gap-3">
                  <div className="mt-0.5">{getInsightIcon(insight.type)}</div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-foreground mb-2">{insight.message}</p>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">Confidence:</span>
                      {getConfidenceBadge(insight.confidence)}
                    </div>
                  </div>
                </div>
              </div>
            ))}

            {!isExpanded && insights.length > 2 && (
              <button
                onClick={() => setIsExpanded(true)}
                className="w-full text-center text-sm text-primary hover:underline py-2"
              >
                Show {insights.length - 2} more insights
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

