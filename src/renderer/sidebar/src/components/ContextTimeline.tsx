import React, { useState, useEffect } from 'react';
import { Clock, FolderOpen, ExternalLink } from 'lucide-react';
import { Button } from '@common/components/Button';
import { cn } from '@common/lib/utils';
import { InsightsPanel } from './InsightsPanel';
import { RecommendationCard } from './RecommendationCard';

/**
 * ContextTimeline
 * 
 * Visual timeline of past browsing sessions with restore functionality.
 * Shows session name, timestamp, tab count, and allows quick restoration.
 */

interface Context {
  id: string;
  name: string;
  timestamp: number;
  tabCount: number;
  duration: number;
}

interface Recommendation {
  contextId: string;
  contextName: string;
  score: number;
  reason: string;
  timestamp: number;
  tabCount: number;
}

export const ContextTimeline: React.FC = () => {
  const [contexts, setContexts] = useState<Context[]>([]);
  const [recommendations, setRecommendations] = useState<Recommendation[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      setLoading(true);
      await Promise.all([loadContexts(), loadRecommendations()]);
    } catch (error) {
      console.error('Failed to load data:', error);
    } finally {
      setLoading(false);
    }
  };

  const loadContexts = async () => {
    try {
      const result = await window.electron.ipcRenderer.invoke('load-contexts', 20);
      setContexts(result || []);
    } catch (error) {
      console.error('Failed to load contexts:', error);
      setContexts([]);
    }
  };

  const loadRecommendations = async () => {
    try {
      const recs = await window.electron.ipcRenderer.invoke('get-recommendations');
      setRecommendations(recs || []);
    } catch (error) {
      console.error('Failed to load recommendations:', error);
    }
  };

  const handleRestore = async (contextId: string) => {
    try {
      const result = await window.electron.ipcRenderer.invoke('restore-context', contextId);
      if (result.error) {
        console.error('Failed to restore context:', result.error);
      } else {
        console.log('Restored context:', result);
      }
    } catch (error) {
      console.error('Failed to restore context:', error);
    }
  };

  const handleDismissRecommendation = (contextId: string) => {
    setRecommendations(prev => prev.filter(r => r.contextId !== contextId));
  };

  const formatTime = (timestamp: number) => {
    const now = Date.now();
    const diff = now - timestamp;
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    
    if (days === 0) return 'Today';
    if (days === 1) return 'Yesterday';
    return `${days} days ago`;
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center p-8">
        <div className="text-muted-foreground">Loading history...</div>
      </div>
    );
  }

  if (contexts.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center p-8 text-center">
        <Clock className="size-12 text-muted-foreground mb-4" />
        <h3 className="font-semibold text-foreground mb-2">No browsing history yet</h3>
        <p className="text-sm text-muted-foreground max-w-md">
          Your browsing sessions will appear here. Keep working and come back later!
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      <div className="p-4 border-b border-border">
        <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
          <Clock className="size-5" />
          Browsing History
        </h2>
        <p className="text-sm text-muted-foreground mt-1">
          Restore previous work sessions
        </p>
      </div>

      {/* Insights Panel */}
      <InsightsPanel />

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {/* Recommendations */}
        {recommendations.map((rec) => (
          <RecommendationCard
            key={rec.contextId}
            recommendation={rec}
            onRestore={handleRestore}
            onDismiss={() => handleDismissRecommendation(rec.contextId)}
          />
        ))}

        {/* Contexts */}
        {contexts.map((context) => (
          <div
            key={context.id}
            className={cn(
              "p-4 rounded-lg border border-border",
              "bg-background hover:bg-muted/50",
              "transition-colors cursor-pointer"
            )}
            onClick={() => handleRestore(context.id)}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-2">
                  <FolderOpen className="size-4 text-primary shrink-0" />
                  <h3 className="font-medium text-foreground truncate">
                    {context.name}
                  </h3>
                </div>
                
                <div className="flex items-center gap-4 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <Clock className="size-3" />
                    {formatTime(context.timestamp)}
                  </span>
                  <span className="flex items-center gap-1">
                    <ExternalLink className="size-3" />
                    {context.tabCount} tabs
                  </span>
                </div>
              </div>

              <Button
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  handleRestore(context.id);
                }}
              >
                Restore
              </Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

