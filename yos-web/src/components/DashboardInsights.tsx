'use client';

import React from 'react';

export interface DashboardActivity {
  code: string;
  name: string;
  category: string;
  unit: string;
  plannedQty: number;
  startDate: string;
  endDate: string;
  progressPct: number;
}

export interface DashboardBudgetCategory {
  category: string;
  approved: number;
  actual: number;
  variance: number;
  utilizationPct: number | null;
  status: string;
}

interface DashboardInsightsProps {
  activities: DashboardActivity[];
  budgetCategories: DashboardBudgetCategory[];
  reports: Array<{ approvalStatus?: string; status?: string }>;
  showProgress: boolean;
  showBudget: boolean;
  showApprovals: boolean;
}

function ChartCard({ children }: { children: React.ReactNode }) {
  return <section className="rounded-xl border border-border-subtle bg-surface-1 p-4 shadow-sm">{children}</section>;
}

function ChartHeading({ title, note }: { title: string; note: string }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-2">
      <div>
        <h4 className="text-sm font-semibold text-brand">{title}</h4>
        <p className="mt-1 text-[10px] text-text-2">{note}</p>
      </div>
    </div>
  );
}

function ProgressChart({ activities }: { activities: DashboardActivity[] }) {
  const rows = activities.slice(0, 5);
  const average = rows.length
    ? Math.round(rows.reduce((sum, activity) => sum + Math.min(100, Math.max(0, Number(activity.progressPct) || 0)), 0) / rows.length)
    : 0;

  return (
    <ChartCard>
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-brand">Work package progress</h4>
          <p className="mt-1 text-[10px] text-text-2">Completion against a 100% target</p>
        </div>
      </div>
      {rows.length ? (
        <div className="space-y-3">
          {rows.map((activity) => {
            const progress = Math.min(100, Math.max(0, Number(activity.progressPct) || 0));
            return (
              <div key={activity.code}>
                <div className="mb-1 flex items-center justify-between gap-2 text-[10px]">
                  <span className="truncate font-medium text-text-1" title={activity.name}>
                    {activity.code} · {activity.name}
                  </span>
                  <span className="shrink-0 font-semibold text-text-2">{progress.toFixed(progress % 1 ? 1 : 0)}%</span>
                </div>
                <div
                  role="img"
                  aria-label={`${activity.name}: ${progress}% complete, 100% target`}
                  className="h-2 overflow-hidden rounded-md bg-surface-2"
                >
                  <div className="h-full rounded-md bg-brand" style={{ width: `${progress}%` }} />
                </div>
              </div>
            );
          })}
          <p className="border-t border-border-subtle pt-2 text-[10px] font-semibold text-text-2">
            Average across shown packages: {average}%
          </p>
        </div>
      ) : (
        <p className="text-xs text-text-2">No work package progress is available for this project.</p>
      )}
    </ChartCard>
  );
}

function BudgetChart({ categories }: { categories: DashboardBudgetCategory[] }) {
  const rows = categories.slice(0, 5);

  return (
    <ChartCard>
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-brand">Budget vs. actual spend</h4>
          <p className="mt-1 text-[10px] text-text-2">Spend compared with each approved category budget</p>
        </div>
      </div>
      {rows.length ? (
        <>
          <div className="mb-3 flex items-center gap-3 text-[9px] font-semibold text-text-2">
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-surface-3" />Approved budget</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-brand" />Actual spend</span>
          </div>
          <div className="space-y-3">
            {rows.map((category) => {
              const approved = Math.max(0, Number(category.approved) || 0);
              const actual = Math.max(0, Number(category.actual) || 0);
              const utilization = approved > 0 ? (actual / approved) * 100 : null;
              const fill = Math.min(100, utilization ?? 0);
              const fillColor = (utilization ?? 0) >= 100 ? 'bg-surface-2' : (utilization ?? 0) >= 90 ? 'bg-surface-20' : 'bg-brand';

              return (
                <div key={category.category}>
                  <div className="mb-1 flex items-center justify-between gap-2 text-[10px]">
                    <span className="truncate font-medium text-text-1">{category.category}</span>
                    <span className="shrink-0 font-semibold text-text-2">
                      {utilization === null ? 'No approved budget' : utilization.toFixed(0) + '%'} - ETB {(actual / 1000000).toFixed(1)}M / {(approved / 1000000).toFixed(1)}M
                    </span>
                  </div>
                  <div
                    role="img"
                    aria-label={`${category.category}: ETB ${actual.toLocaleString()} spent of ETB ${approved.toLocaleString()} approved`}
                    className="h-2 overflow-hidden rounded-md bg-surface-2"
                  >
                    <div className={`h-full rounded-md ${fillColor}`} style={{ width: `${fill}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <p className="text-xs text-text-2">No budget categories are available for this project.</p>
      )}
    </ChartCard>
  );
}

function ApprovalChart({ reports }: { reports: DashboardInsightsProps['reports'] }) {
  const statusOf = (report: DashboardInsightsProps['reports'][number]) =>
    (report.approvalStatus || report.status || '').toUpperCase();
  const rows = [
    {
      label: 'Awaiting approval',
      value: reports.filter((report) => ['SUBMITTED', 'IN_REVIEW', 'UNDER_REVIEW', 'PENDING'].includes(statusOf(report))).length,
      color: 'bg-surface-20',
    },
    {
      label: 'Approved',
      value: reports.filter((report) => ['APPROVED', 'COMPLETED'].includes(statusOf(report))).length,
      color: 'bg-brand',
    },
    {
      label: 'Rejected',
      value: reports.filter((report) => statusOf(report) === 'REJECTED').length,
      color: 'bg-surface-2',
    },
  ];
  const maxValue = Math.max(1, ...rows.map((row) => row.value));

  return (
    <ChartCard>
      <ChartHeading title="Daily report approvals" note={`Recent reports · ${reports.length} in view`} />
      {reports.length ? (
        <div className="space-y-4">
          {rows.map((row) => (
            <div key={row.label}>
              <div className="mb-1 flex justify-between text-[10px]">
                <span className="font-medium text-text-1">{row.label}</span>
                <span className="font-semibold text-text-2">{row.value}</span>
              </div>
              <div
                role="img"
                aria-label={`${row.label}: ${row.value} reports`}
                className="h-2 overflow-hidden rounded-md bg-surface-2"
              >
                <div className={`h-full rounded-md ${row.color}`} style={{ width: `${(row.value / maxValue) * 100}%` }} />
              </div>
            </div>
          ))}
          <p className="border-t border-border-subtle pt-2 text-[10px] text-text-2">
            Current approval status for reports visible in your access scope.
          </p>
        </div>
      ) : (
        <p className="text-xs text-text-2">No recent reports are available for this project.</p>
      )}
    </ChartCard>
  );
}

export default function DashboardInsights({
  activities,
  budgetCategories,
  reports,
  showProgress,
  showBudget,
  showApprovals,
}: DashboardInsightsProps) {
  if (!showProgress && !showBudget && !showApprovals) return null;

  return (
    <section aria-label="Project performance charts" className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
      {showProgress && <ProgressChart activities={activities} />}
      {showBudget && <BudgetChart categories={budgetCategories} />}
      {showApprovals && <ApprovalChart reports={reports} />}
    </section>
  );
}
