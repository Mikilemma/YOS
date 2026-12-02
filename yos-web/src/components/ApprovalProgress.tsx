'use client';

import React from 'react';
import { Check, ChevronRight, Clock3, X } from 'lucide-react';

export interface ApprovalProgressStep {
  stepNo: number;
  label: string;
}

export interface ApprovalProgressAction {
  stepNo: number;
  action: string;
}

interface ApprovalProgressProps {
  steps: ApprovalProgressStep[];
  currentStep?: number | null;
  status?: string | null;
  actions?: ApprovalProgressAction[];
}

export default function ApprovalProgress({
  steps,
  currentStep,
  status,
  actions = [],
}: ApprovalProgressProps) {
  if (steps.length === 0) return null;

  const normalizedStatus = status?.toUpperCase() || '';
  const isComplete = normalizedStatus === 'APPROVED' || normalizedStatus === 'COMPLETED';
  const isRejected = normalizedStatus === 'REJECTED';
  const statusLabel = isComplete ? 'Complete' : isRejected ? 'Rejected' : 'In progress';

  const actionForStep = (stepNo: number) => {
    let action: string | undefined;
    actions.forEach((entry) => {
      if (entry.stepNo === stepNo) action = entry.action.toUpperCase();
    });
    return action;
  };

  return (
    <section aria-label="Approval progress" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[10px] font-semibold   text-text-2">Approval route</span>
        <span className={`text-[10px] font-semibold ${isComplete ? 'text-brand' : isRejected ? 'text-danger' : 'text-text-2'}`}>
          {statusLabel}
        </span>
      </div>
      <ol className="flex flex-wrap items-center gap-2">
        {steps.map((step, index) => {
          const action = actionForStep(step.stepNo);
          const isStepComplete = isComplete || action === 'APPROVE' || action === 'APPROVED';
          const isStepRejected = action === 'REJECT' || action === 'REJECTED' ||
            (isRejected && currentStep === step.stepNo);
          const isCurrent = !isComplete && !isRejected && currentStep === step.stepNo;
          const state = isStepRejected ? 'rejected' : isStepComplete ? 'approved' : isCurrent ? 'current' : 'waiting';
          const stateLabel = {
            approved: 'Approved',
            current: 'Current approver',
            waiting: 'Waiting',
            rejected: 'Rejected',
          }[state];

          return (
            <React.Fragment key={step.stepNo}>
              {index > 0 && <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 text-text-2" />}
              <li
                aria-current={isCurrent ? 'step' : undefined}
                className={`flex min-w-[150px] flex-1 items-center gap-2 rounded-lg border px-2.5 py-2 ${
                  state === 'approved'
                    ? 'border-border-strong bg-surface-2'
                    : state === 'current'
                      ? 'border-border-strong bg-surface-2'
                      : state === 'rejected'
                        ? 'border-border-subtle bg-bg'
                        : 'border-border-subtle bg-bg'
                }`}
              >
                <span className={`flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md text-[10px] font-semibold ${
                  state === 'approved'
                    ? 'bg-brand text-on-brand'
                    : state === 'current'
                      ? 'bg-brand text-on-brand'
                      : state === 'rejected'
                        ? 'bg-surface-2 text-on-brand'
                        : 'bg-surface-3 text-text-2'
                }`}>
                  {state === 'approved' ? <Check className="h-3.5 w-3.5" /> :
                    state === 'rejected' ? <X className="h-3.5 w-3.5" /> : index + 1}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[11px] font-semibold text-text-1">{step.label}</span>
                  <span className="flex items-center gap-1 text-[9px] text-text-2">
                    {state === 'current' && <Clock3 className="h-3 w-3" />}
                    {stateLabel}
                  </span>
                </span>
              </li>
            </React.Fragment>
          );
        })}
      </ol>
    </section>
  );
}
