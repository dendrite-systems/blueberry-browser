import { cn } from "@common/lib/utils";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { useState } from "react";
import PropTypes from "prop-types";
import { AgentJob, AgentStep } from "../contexts/ChatContext";

const STATUS_ICON: Record<AgentStep["status"], React.ReactNode> = {
  completed: <CheckCircle2 className="size-4 text-green-500 shrink-0" />,
  failed: <AlertCircle className="size-4 text-red-500 shrink-0" />,
  "in-progress": (
    <Loader2 className="size-4 text-blue-500 animate-spin shrink-0" />
  ),
  pending: <Clock className="size-4 text-gray-400 shrink-0" />,
};

const STATUS_CLASS: Record<AgentStep["status"], string> = {
  completed: "border-green-200 bg-green-50 dark:bg-green-950/20",
  failed: "border-red-200 bg-red-50 dark:bg-red-950/20",
  "in-progress": "border-blue-200 bg-blue-50 dark:bg-blue-950/20",
  pending: "border-gray-200 bg-gray-50 dark:bg-gray-950/20",
};

const StepRow: React.FC<{ step: AgentStep; depth?: number }> = ({
  step,
  depth = 0 as number,
}) => {
  const [open, setOpen] = useState(step.status === "in-progress");
  const hasChildren = (step.subSteps?.length ?? 0) > 0;

  return (
    <div style={{ marginLeft: depth * 12 }}>
      <div
        className={cn(
          "p-2.5 rounded-lg border transition-all mb-1.5",
          STATUS_CLASS[step.status],
        )}
      >
        <div className="flex items-start gap-2">
          {STATUS_ICON[step.status]}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1">
              <span className="text-xs font-semibold text-foreground truncate">
                {step.title}
              </span>
              <span className="text-[10px] text-muted-foreground bg-muted px-1 rounded shrink-0">
                {step.type}
              </span>
              {hasChildren && (
                <button
                  onClick={() => setOpen((v) => !v)}
                  className="ml-auto text-muted-foreground hover:text-foreground"
                >
                  {open ? (
                    <ChevronDown className="size-3" />
                  ) : (
                    <ChevronRight className="size-3" />
                  )}
                </button>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground mt-0.5 leading-tight">
              {step.description}
            </p>
            {step.result && (
              <p className="text-[11px] text-foreground mt-1 bg-white/50 dark:bg-black/20 px-2 py-1 rounded">
                ✓ {step.result}
              </p>
            )}
            {step.error && (
              <p className="text-[11px] text-red-600 dark:text-red-400 mt-1 bg-white/50 dark:bg-black/20 px-2 py-1 rounded">
                ✕ {step.error}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Sub-steps */}
      {hasChildren && open && (
        <div className="ml-2 border-l border-dashed border-muted-foreground/30 pl-2 mb-1">
          {step.subSteps!.map((sub) => (
            <StepRow key={sub.id} step={sub} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  );
};

StepRow.propTypes = {
  step: PropTypes.object.isRequired,
  depth: PropTypes.number,
};

const JOB_STATUS_COLOR: Record<AgentJob["status"], string> = {
  queued: "text-gray-400",
  planning: "text-indigo-500",
  awaiting_approval: "text-amber-500",
  running: "text-blue-500",
  completed: "text-green-500",
  failed: "text-red-500",
  declined: "text-orange-500",
};

export const AgentJobDisplay: React.FC<{
  job: AgentJob;
  onApprove?: (jobId: string) => void;
  onDecline?: (jobId: string) => void;
}> = ({ job, onApprove, onDecline }) => {
  const [collapsed, setCollapsed] = useState(false);
  const done = job.steps.filter((s) => s.status === "completed").length;
  const total = job.steps.length;

  return (
    <div className="rounded-xl border bg-card mb-3 overflow-hidden">
      {/* Header */}
      <button
        onClick={() => setCollapsed((v) => !v)}
        className="w-full flex items-center gap-2 px-3 py-2 hover:bg-muted/50 transition-colors text-left"
      >
        {collapsed ? (
          <ChevronRight className="size-3.5 text-muted-foreground shrink-0" />
        ) : (
          <ChevronDown className="size-3.5 text-muted-foreground shrink-0" />
        )}

        <span className="flex-1 text-xs font-medium text-foreground truncate">
          {job.goal}
        </span>

        <span
          className={cn(
            "text-[10px] font-semibold uppercase shrink-0",
            JOB_STATUS_COLOR[job.status],
          )}
        >
          {job.status}
        </span>

        {total > 0 && (
          <span className="text-[10px] text-muted-foreground shrink-0 ml-1">
            {done}/{total}
          </span>
        )}
      </button>

      {job.status === "awaiting_approval" && (
        <div className="px-3 pt-1 pb-2 flex items-center gap-2">
          <button
            onClick={() => onApprove?.(job.id)}
            className="px-2 py-1 text-[11px] rounded-md bg-primary text-primary-foreground hover:opacity-90"
          >
            Approve
          </button>
          <button
            onClick={() => onDecline?.(job.id)}
            className="px-2 py-1 text-[11px] rounded-md border bg-background hover:bg-muted/50"
          >
            Decline
          </button>
          <span className="text-[10px] text-muted-foreground ml-1">
            Plan is waiting for your decision.
          </span>
        </div>
      )}

      {/* Progress bar */}
      {total > 0 && (
        <div className="h-0.5 bg-muted mx-3">
          <div
            className={cn(
              "h-full transition-all duration-500 rounded-full",
              job.status === "failed" ? "bg-red-400" : "bg-blue-400",
            )}
            style={{ width: `${(done / total) * 100}%` }}
          />
        </div>
      )}

      {/* Steps */}
      {!collapsed && job.steps.length > 0 && (
        <div className="p-2.5 space-y-0.5">
          {job.steps.map((step) => (
            <StepRow key={step.id} step={step} />
          ))}
        </div>
      )}

      {!collapsed && job.steps.length === 0 && (
        <div className="px-3 pb-2 text-[11px] text-muted-foreground flex items-center gap-1.5">
          <Loader2 className="size-3 animate-spin" />
          Planning...
        </div>
      )}
    </div>
  );
};

AgentJobDisplay.propTypes = {
  job: PropTypes.shape({
    id: PropTypes.string.isRequired,
    goal: PropTypes.string.isRequired,
    status: PropTypes.oneOf([
      "queued",
      "planning",
      "awaiting_approval",
      "running",
      "completed",
      "failed",
      "declined",
    ]).isRequired,
    steps: PropTypes.array.isRequired,
  }).isRequired,
  onApprove: PropTypes.func,
  onDecline: PropTypes.func,
};

export const AgentJobsPanel: React.FC<{
  jobs: AgentJob[];
  onApprove?: (jobId: string) => void;
  onDecline?: (jobId: string) => void;
}> = ({ jobs, onApprove, onDecline }) => {
  if (!jobs.length) return null;
  return (
    <div className="my-3">
      {jobs.map((job) => (
        <AgentJobDisplay
          key={job.id}
          job={job}
          onApprove={onApprove}
          onDecline={onDecline}
        />
      ))}
    </div>
  );
};

AgentJobsPanel.propTypes = {
  jobs: PropTypes.array.isRequired,
  onApprove: PropTypes.func,
  onDecline: PropTypes.func,
};
