/* eslint-disable @typescript-eslint/explicit-function-return-type */
/* eslint-disable react/prop-types */
import { cn } from "@common/lib/utils";
import { AlertCircle, CheckCircle2, Clock, Loader2 } from "lucide-react";
import { AgentStep } from "../contexts/ChatContext";

interface AgentStepsDisplayProps {
  steps: AgentStep[];
  isExecuting: boolean;
}

const getStatusIcon = (status: AgentStep["status"]) => {
  switch (status) {
    case "completed":
      return <CheckCircle2 className="size-5 text-green-500" />;
    case "failed":
      return <AlertCircle className="size-5 text-red-500" />;
    case "in-progress":
      return <Loader2 className="size-5 text-blue-500 animate-spin" />;
    case "pending":
      return <Clock className="size-5 text-gray-400" />;
  }
};

const StepItem: React.FC<{ step: AgentStep }> = ({ step }) => (
  <div
    className={cn(
      "p-3 rounded-lg border transition-all",
      step.status === "completed" &&
        "border-green-200 bg-green-50 dark:bg-green-950/30",
      step.status === "failed" && "border-red-200 bg-red-50 dark:bg-red-950/30",
      step.status === "in-progress" &&
        "border-blue-200 bg-blue-50 dark:bg-blue-950/30",
      step.status === "pending" &&
        "border-gray-200 bg-gray-50 dark:bg-gray-950/30",
    )}
  >
    <div className="flex items-start gap-3">
      <div className="flex-shrink-0 mt-0.5">{getStatusIcon(step.status)}</div>
      <div className="flex-1 min-w-0">
        <h4 className="font-medium text-sm text-foreground">{step.title}</h4>
        <p className="text-xs text-muted-foreground mt-1">{step.description}</p>
        {step.result && (
          <p className="text-xs text-foreground mt-2 bg-white/50 dark:bg-black/20 p-2 rounded">
            ✓ {step.result}
          </p>
        )}
        {step.error && (
          <p className="text-xs text-red-600 dark:text-red-400 mt-2 bg-white/50 dark:bg-black/20 p-2 rounded">
            ✕ {step.error}
          </p>
        )}
      </div>
    </div>
  </div>
);

export const AgentStepsDisplay: React.FC<AgentStepsDisplayProps> = ({
  steps,
  isExecuting,
}) => {
  if (steps.length === 0) return null;

  return (
    <div className="my-4 space-y-2">
      <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
        {isExecuting ? "Executing Plan..." : "Execution Complete"}
      </div>
      <div className="space-y-2">
        {steps.map((step) => (
          <StepItem key={step.id} step={step} />
        ))}
      </div>
    </div>
  );
};
