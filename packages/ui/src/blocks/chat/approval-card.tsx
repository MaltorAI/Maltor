import {
  Alert02Icon,
  CancelCircleIcon,
  CheckmarkCircle02Icon,
  Shield01Icon,
  Shield02Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@maltor/ui/components/ui/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
} from "@maltor/ui/components/ui/card";
import { cn } from "cn";

import type { CodeThemeId } from "../../theme/code-themes";
import { CodeBlock } from "../code/code-block";
import type {
  ChatApprovalDecision,
  ChatApprovalItem,
  ChatApprovalRisk,
} from "./types";

export type {
  ChatApprovalDecision,
  ChatApprovalItem,
  ChatApprovalRisk,
  ChatApprovalStatus,
} from "./types";

/** Localized copy for `ApprovalCard` (all fields have clean English defaults). */
export interface ApprovalCardLabels {
  readonly allowOnce: string;
  readonly allowSession: string;
  readonly deny: string;
  readonly submitting: string;
  readonly approvedOnce: string;
  readonly approvedSession: string;
  readonly denied: string;
  readonly riskLow: string;
  readonly riskMedium: string;
  readonly riskHigh: string;
  readonly copyPayload: string;
  readonly copiedPayload: string;
}

const DEFAULT_APPROVAL_LABELS: ApprovalCardLabels = {
  allowOnce: "Allow once",
  allowSession: "Allow for session",
  deny: "Deny",
  submitting: "Submitting…",
  approvedOnce: "Approved once",
  approvedSession: "Approved for session",
  denied: "Denied",
  riskLow: "Low risk",
  riskMedium: "Medium risk",
  riskHigh: "High risk",
  copyPayload: "Copy payload",
  copiedPayload: "Copied",
};

/** Pure-UI props for `ApprovalCard`. */
export interface ApprovalCardProps {
  readonly item: ChatApprovalItem;
  readonly onDecision?:
    | ((decision: ChatApprovalDecision, approvalId: string) => void)
    | undefined;
  readonly isSubmitting?: boolean | undefined;
  readonly submittingDecision?: ChatApprovalDecision | undefined;
  readonly disabled?: boolean | undefined;
  readonly appearance?: "light" | "dark" | undefined;
  readonly codeThemeId?: CodeThemeId | undefined;
  readonly labels?: Partial<ApprovalCardLabels> | undefined;
  readonly className?: string | undefined;
}

const RISK_STYLES: Readonly<
  Record<
    ChatApprovalRisk,
    {
      readonly badgeClass: string;
      readonly iconClass: string;
      readonly pendingBorderClass: string;
      readonly icon: typeof Shield01Icon;
    }
  >
> = {
  low: {
    badgeClass: "border-info/25 bg-info/10 text-info-foreground",
    iconClass: "text-info",
    pendingBorderClass: "border-border",
    icon: Shield01Icon,
  },
  medium: {
    badgeClass: "border-warning/25 bg-warning/10 text-warning-foreground",
    iconClass: "text-warning",
    pendingBorderClass: "border-warning/30",
    icon: Alert02Icon,
  },
  high: {
    badgeClass:
      "border-destructive/25 bg-destructive/10 text-destructive-foreground",
    iconClass: "text-destructive",
    pendingBorderClass: "border-destructive/30",
    icon: Shield02Icon,
  },
};

const getRiskLabel = (
  risk: ChatApprovalRisk,
  labels: ApprovalCardLabels
): string => {
  if (risk === "high") {
    return labels.riskHigh;
  }
  if (risk === "medium") {
    return labels.riskMedium;
  }
  return labels.riskLow;
};

const getResolvedBadge = (
  decision: ChatApprovalDecision,
  labels: ApprovalCardLabels
) => {
  if (decision === "denied") {
    return {
      label: labels.denied,
      badgeClass:
        "border-destructive/25 bg-destructive/10 text-destructive-foreground",
      iconClass: "text-destructive",
      icon: CancelCircleIcon,
    };
  }
  return {
    label:
      decision === "approved_session"
        ? labels.approvedSession
        : labels.approvedOnce,
    badgeClass: "border-success/25 bg-success/10 text-success-foreground",
    iconClass: "text-success",
    icon: CheckmarkCircle02Icon,
  };
};

interface ApprovalCardActionsProps {
  readonly controlsDisabled: boolean;
  readonly isSubmitting: boolean;
  readonly submittingDecision?: ChatApprovalDecision | undefined;
  readonly labels: ApprovalCardLabels;
  readonly onTrigger: (decision: ChatApprovalDecision) => void;
}

const ApprovalCardActions = ({
  controlsDisabled,
  isSubmitting,
  submittingDecision,
  labels,
  onTrigger,
}: ApprovalCardActionsProps) => (
  <CardFooter className="flex flex-wrap items-center gap-2">
    <Button
      data-decision="approved_once"
      disabled={controlsDisabled}
      onClick={() => {
        onTrigger("approved_once");
      }}
      size="sm"
      type="button"
      variant="default"
    >
      {isSubmitting && submittingDecision === "approved_once"
        ? labels.submitting
        : labels.allowOnce}
    </Button>

    <Button
      data-decision="approved_session"
      disabled={controlsDisabled}
      onClick={() => {
        onTrigger("approved_session");
      }}
      size="sm"
      type="button"
      variant="outline"
    >
      {isSubmitting && submittingDecision === "approved_session"
        ? labels.submitting
        : labels.allowSession}
    </Button>

    <Button
      className="sm:ms-auto"
      data-decision="denied"
      disabled={controlsDisabled}
      onClick={() => {
        onTrigger("denied");
      }}
      size="sm"
      type="button"
      variant="destructive"
    >
      {isSubmitting && submittingDecision === "denied"
        ? labels.submitting
        : labels.deny}
    </Button>

    {isSubmitting && submittingDecision === undefined ? (
      <span className="text-shimmer text-xs font-medium">
        {labels.submitting}
      </span>
    ) : null}
  </CardFooter>
);

/**
 * High-craft host permission gate card for potentially risky agent tool calls.
 * Renders semantic risk severity, command/payload preview via `CodeBlock`,
 * explicit verb+noun action buttons while pending, and a calm read-only badge once resolved.
 */
export const ApprovalCard = ({
  item,
  onDecision,
  isSubmitting = false,
  submittingDecision,
  disabled = false,
  appearance,
  codeThemeId,
  labels: customLabels,
  className,
}: ApprovalCardProps) => {
  const labels: ApprovalCardLabels = {
    ...DEFAULT_APPROVAL_LABELS,
    ...customLabels,
  };
  const isPending = item.status === "pending";
  const controlsDisabled = disabled || isSubmitting;
  const riskStyle = RISK_STYLES[item.risk];
  const resolved = isPending ? null : getResolvedBadge(item.status, labels);
  const hasPayload = item.payload !== undefined && item.payload.length > 0;
  const hasReason =
    item.decisionReason !== undefined && item.decisionReason.trim().length > 0;

  const triggerDecision = (decision: ChatApprovalDecision) => {
    if (controlsDisabled) {
      return;
    }
    onDecision?.(decision, item.id);
  };

  return (
    <Card
      aria-busy={isSubmitting || undefined}
      className={cn(
        "min-w-0",
        isPending ? riskStyle.pendingBorderClass : "border-border",
        className
      )}
      data-approval-id={item.id}
      data-risk={item.risk}
      data-slot="approval-card"
      data-status={item.status}
      size="sm"
    >
      <CardHeader className="gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-medium",
              riskStyle.badgeClass
            )}
            data-slot="approval-risk"
          >
            <HugeiconsIcon
              aria-hidden="true"
              className={cn("size-3.5 shrink-0", riskStyle.iconClass)}
              icon={riskStyle.icon}
              strokeWidth={1.75}
            />
            {getRiskLabel(item.risk, labels)}
          </span>

          <span
            className="bg-muted text-muted-foreground min-w-0 truncate rounded-md px-1.5 py-0.5 font-mono text-xs"
            data-slot="approval-tool"
          >
            {item.toolName}
          </span>

          {resolved === null ? null : (
            <span
              className={cn(
                "ms-auto inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium",
                resolved.badgeClass
              )}
              data-slot="approval-resolution"
            >
              <HugeiconsIcon
                aria-hidden="true"
                className={cn("size-3.5 shrink-0", resolved.iconClass)}
                icon={resolved.icon}
                strokeWidth={1.75}
              />
              {resolved.label}
            </span>
          )}
        </div>

        <p className="text-foreground min-w-0 text-sm leading-snug font-medium wrap-break-word">
          {item.summary}
        </p>
      </CardHeader>

      {hasPayload || hasReason ? (
        <CardContent className="flex min-w-0 flex-col gap-2">
          {hasPayload ? (
            <CodeBlock
              appearance={appearance}
              codeThemeId={codeThemeId}
              contents={item.payload ?? ""}
              copiedLabel={labels.copiedPayload}
              copyLabel={labels.copyPayload}
              disableFileHeader
              disableLineNumbers
              lang={item.payloadLanguage}
              maxHeight={180}
              overflow="wrap"
              plainText={item.payloadLanguage === undefined}
              size="sm"
            />
          ) : null}

          {hasReason ? (
            <p className="text-muted-foreground border-border border-l-2 pl-2.5 text-xs leading-relaxed wrap-break-word">
              {item.decisionReason}
            </p>
          ) : null}
        </CardContent>
      ) : null}

      {isPending ? (
        <ApprovalCardActions
          controlsDisabled={controlsDisabled}
          isSubmitting={isSubmitting}
          labels={labels}
          onTrigger={triggerDecision}
          submittingDecision={submittingDecision}
        />
      ) : null}
    </Card>
  );
};
