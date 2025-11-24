import { DataManager } from './DataManager';
import { generateText } from 'ai';
import { openai } from '@ai-sdk/openai';
import { azure } from '@ai-sdk/azure';
import { CONFIG } from './config';

type Pattern = {
  type: 'recurring_topic' | 'workflow_pattern' | 'related_topics';
  description: string;
  confidence: number;
  data: any;
};

export class PatternAnalyzer {
  private dataManager: DataManager;
  private cache: { patterns: Pattern[]; timestamp: number } | null = null;

  constructor(dataManager: DataManager) {
    this.dataManager = dataManager;
  }

  /**
   * Analyze browsing patterns using LLM-based semantic analysis
   */
  async analyzePatterns(): Promise<Pattern[]> {
    if (this.cache && Date.now() - this.cache.timestamp < CONFIG.CACHE.PATTERN_TTL_MS) {
      return this.cache.patterns;
    }

    const contexts = await this.dataManager.loadContexts({ limit: 50 });
    if (contexts.length < CONFIG.RECOMMENDATIONS.MIN_SESSIONS_FOR_PATTERNS) return [];

    try {
      const patterns = await this.generatePatterns(contexts);
      this.cache = { patterns, timestamp: Date.now() };
      return patterns;
    } catch (error) {
      console.error('Failed to analyze patterns:', error);
      return [];
    }
  }

  /**
   * Use LLM to analyze browsing patterns semantically
   */
  private async generatePatterns(contexts: any[]): Promise<Pattern[]> {
    // Build rich session summary with queries and navigation flows
    const sessionSummary = contexts.slice(0, 30).map(ctx => {
      const recentDays = Math.floor((Date.now() - ctx.timestamp) / (1000 * 60 * 60 * 24));
      const age = recentDays === 0 ? 'today' : recentDays < 7 ? `${recentDays}d ago` : `${Math.floor(recentDays / 7)}w ago`;
      
      const parts = [`[${age}] ${ctx.name}`];
      
      // Include user queries if available (shows intent)
      if (ctx.queries && ctx.queries.length > 0) {
        const queryPreview = ctx.queries.slice(0, 2).join('; ');
        parts.push(`Asked: "${queryPreview}"`);
      }
      
      // Include navigation workflows (shows behavior patterns)
      const workflows = ctx.tabs.slice(0, 3).map((t: any) => {
        if (t.visits && t.visits.length > 1) {
          // Extract domain flow to identify patterns
          const domains = t.visits.map((v: any) => {
            try {
              return new URL(v.url).hostname.replace('www.', '');
            } catch {
              return null;
            }
          }).filter(Boolean);
          
          // Show unique domain progression
          const uniqueDomains = [...new Set(domains)];
          if (uniqueDomains.length > 1) {
            return uniqueDomains.join(' → ');
          }
        }
        return null;
      }).filter(Boolean);
      
      if (workflows.length > 0) {
        parts.push(`Workflow: ${workflows[0]}`);
      }
      
      return parts.join(' | ');
    }).join('\n');

    const useAzure = process.env.LLM_PROVIDER === 'azure';
    const model = useAzure 
      ? azure(process.env.LLM_MODEL || 'gpt-4o-mini')
      : openai('gpt-4o-mini');

    const result = await generateText({
      model,
      prompt: `Analyze these browsing sessions to identify BOTH recurring topics AND behavioral workflows.

Sessions (most recent first):
${sessionSummary}

Return ONLY valid JSON array with patterns:
[
  {
    "type": "recurring_topic" | "workflow_pattern",
    "topic": "specific topic or workflow name (2-5 words)",
    "description": "insight describing what the user does",
    "confidence": 0.7,
    "occurrences": 5
  }
]

PATTERN TYPES:

1. RECURRING TOPICS - what user researches:
   - Look for repeated subjects across sessions
   - Be SPECIFIC: "sourdough techniques" not "baking"
   - Wording: "You've researched X a few times" (3-4), "often look into X" (5-7), "frequently research X" (8+)

2. WORKFLOW PATTERNS - how user works:
   - Look at "Workflow:" fields showing domain progressions
   - Look at "Asked:" fields showing what user wanted to accomplish
   - Examples: "search → documentation → code repos", "LinkedIn → sheets", "research → note-taking"
   - Wording: "You often [action pattern]" like "You often search for profiles and collect data"

RULES:
- Count occurrences for each pattern (min 3 sessions)
- Use queries (Asked:) to understand USER INTENT, not just content
- Use workflows to identify BEHAVIORS like data collection, comparison shopping, code research
- Confidence: 0.5-0.7 (3-4 sessions), 0.7-0.9 (5-7), 0.9+ (8+)
- Max 5 patterns total (mix of both types if possible)
- IGNORE platform names - focus on tasks and topics
- If no meaningful patterns, return []

ONLY return the JSON array, no other text`,
      temperature: 0.3,
    });

    return this.parsePatterns(result.text);
  }

  /**
   * Parse LLM response into Pattern objects
   */
  private parsePatterns(text: string): Pattern[] {
    try {
      // Extract JSON from response (in case LLM adds extra text)
      const jsonMatch = text.match(/\[[\s\S]*\]/);
      if (!jsonMatch) return [];

      const parsed = JSON.parse(jsonMatch[0]);
      
      return parsed
        .filter((p: any) => {
          // Validate required fields
          if (!p.topic || !p.description || typeof p.confidence !== 'number') {
            return false;
          }
          // Filter out patterns with less than 3 occurrences if provided
          if (p.occurrences && p.occurrences < 3) {
            return false;
          }
          return true;
        })
        .map((p: any) => ({
          type: p.type || 'recurring_topic',
          description: p.description,
          confidence: Math.max(0.4, Math.min(1, p.confidence)),
          data: { 
            topic: p.topic,
            occurrences: p.occurrences || undefined,
          },
        }));
    } catch (error) {
      console.error('Failed to parse pattern response:', error);
      return [];
    }
  }
}
