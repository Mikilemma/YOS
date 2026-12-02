'use client';
import ModalOverlay from './ModalOverlay';

import React from 'react';
import { Award, ClipboardList, X } from 'lucide-react';

interface PresentationWalkthroughProps {
  showDailyReport: boolean;
  showIncentives: boolean;
  onClose: () => void;
  onOpenDailyReport: () => void;
  onOpenIncentives: () => void;
}

const demoSteps = {
  dailyReport: [
    {
      role: 'Site Engineer · Dawit Bekele',
      task: 'Open the Daily Site Diary, enter production and workforce details, then submit the report.',
    },
    {
      role: 'Project Manager · Alemayehu Tadesse',
      task: 'Open the pending report, review it, and approve. It forwards when another route step is configured.',
    },
    {
      role: 'Next configured approver',
      task: 'If another step is configured, sign in as that role and confirm the report is waiting there. If the PM is final, show the completed status.',
    },
  ],
  incentives: [
    {
      role: 'Site Engineer · Dawit Bekele',
      task: 'Tag employees on the production logs while submitting the daily report. Statements are created automatically once the report is approved.',
    },
    {
      role: 'Project Manager · Alemayehu Tadesse',
      task: 'Review the statement, record the required appraisal, then approve to advance the route.',
    },
    {
      role: 'Next configured approver',
      task: 'Continue with the next configured role, if any; after the final step, confirm the statement is approved.',
    },
  ],
};

function WalkthroughSteps({ steps }: { steps: typeof demoSteps.dailyReport }) {
  return (
    <ol className="space-y-3">
      {steps.map((step, index) => (
        <li key={step.role} className="flex gap-3">
          <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md bg-brand text-[11px] font-semibold text-on-brand">
            {index + 1}
          </span>
          <div>
            <p className="text-xs font-semibold text-text-1">{step.role}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-text-2">{step.task}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

export default function PresentationWalkthrough({
  showDailyReport,
  showIncentives,
  onClose,
  onOpenDailyReport,
  onOpenIncentives,
}: PresentationWalkthroughProps) {
  return (
    <ModalOverlay
      role="dialog"
      aria-modal="true"
      aria-labelledby="presentation-walkthrough-title"
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-surface-2 p-4 backdrop-blur-sm"
    >
      <div className="my-auto max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-surface-1 shadow-2xl">
        <header className="flex items-start justify-between gap-4 border-b border-border-subtle p-5 sm:p-6">
          <div>
            <p className="text-[10px] font-semibold  r text-brand">Presentation guide</p>
            <h2 id="presentation-walkthrough-title" className="mt-1 text-lg font-semibold text-brand">
              Demonstrate a complete approval journey
            </h2>
            <p className="mt-1 text-xs text-text-2">
              Use the training demo accounts to switch roles. Approval routes are configured per project.
            </p>
            <p className="mt-2 text-[10px] font-medium text-warning">
              For a handoff demo, confirm each project route has at least two approvers; otherwise the first approver may be final.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close presentation guide"
            className="rounded-lg p-2 text-text-3 transition-colors hover:bg-surface-2 hover:text-text-1"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="grid gap-4 p-5 sm:p-6 lg:grid-cols-2">
          {showDailyReport && (
            <section className="rounded-xl border border-border-subtle p-4">
              <div className="mb-4 flex items-center gap-2">
                <ClipboardList className="h-4 w-4 text-brand" />
                <h3 className="text-sm font-semibold text-brand">Daily report approval</h3>
              </div>
              <WalkthroughSteps steps={demoSteps.dailyReport} />
              <button
                type="button"
                onClick={onOpenDailyReport}
                className="mt-5 w-full rounded-lg bg-brand px-4 py-2.5 text-xs font-semibold text-on-brand transition-colors hover:bg-brand"
              >
                Open Daily Site Diary
              </button>
            </section>
          )}

          {showIncentives && (
            <section className="rounded-xl border border-border-subtle p-4">
              <div className="mb-4 flex items-center gap-2">
                <Award className="h-4 w-4 text-brand" />
                <h3 className="text-sm font-semibold text-brand">Incentive statement approval</h3>
              </div>
              <WalkthroughSteps steps={demoSteps.incentives} />
              <button
                type="button"
                onClick={onOpenIncentives}
                className="mt-5 w-full rounded-lg bg-brand px-4 py-2.5 text-xs font-semibold text-on-brand transition-colors hover:bg-brand"
              >
                Open Incentives
              </button>
            </section>
          )}
        </div>

        <footer className="border-t border-border-subtle bg-bg px-5 py-3 text-[10px] text-text-2 sm:px-6">
          Use the same demo project and follow the live route shown on each report or statement.
        </footer>
      </div>
    </ModalOverlay>
  );
}
