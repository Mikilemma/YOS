'use client';
import { useEffect, useState } from 'react';
import { projectData } from '../lib/api';

type CivilProject = {
  id: string;
  projectCode: string;
  projectName: string;
  clientName: string;
  status: string;
  category: string;
  contractAmount: number;
  startDate: string;
  endDate: string;
  progressPct: number | null;
  activities: Array<{ id: string; code: string; name: string; unit: string; plannedQty: number; actualQty: number | null; progressPct: number | null }>;
  expenditure: number;
  approvedBudget: number;
  budgetUtilizationPct: number | null;
  profitability: number;
  pendingRequests: number;
  delayedActivities: Array<{ id: string; code: string; name: string; plannedEndDate: string; progressPct: number | null }>;
  rag: 'GREEN' | 'AMBER' | 'RED' | 'UNKNOWN';
};

const money = (value: number) => 'ETB ' + Math.round(value).toLocaleString();
const ragClasses: Record<CivilProject['rag'], string> = {
  GREEN: 'bg-brand text-on-brand',
  AMBER: 'bg-warning text-text-1',
  RED: 'bg-danger text-on-brand',
  UNKNOWN: 'bg-surface-2 text-text-2',
};
const ragLabel: Record<CivilProject['rag'], string> = {
  GREEN: 'On schedule',
  AMBER: 'Slipping',
  RED: 'Behind schedule',
  UNKNOWN: 'No data',
};

export default function CivilDashboard({ projects }: { projects: any[] }) {
  const [rows, setRows] = useState<CivilProject[] | null>(null);
  const [status, setStatus] = useState('ACTIVE');
  const [projectId, setProjectId] = useState('');
  const [error, setError] = useState('');
  const [version, reload] = useState(0);

  useEffect(() => {
    let active = true;
    setRows(null);
    setError('');
    projectData('/dashboard/civil')
      .then((result) => { if (active) setRows(result.projects); })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : 'Unable to load the civil dashboard.'); });
    return () => { active = false; };
  }, [version]);

  const visible = (rows || []).filter((row) => (!status || row.status === status) && (!projectId || row.id === projectId));
  const totals = visible.reduce(
    (acc, row) => ({
      contracts: acc.contracts + row.contractAmount,
      expenditure: acc.expenditure + row.expenditure,
      budget: acc.budget + row.approvedBudget,
      profit: acc.profit + row.profitability,
      pending: acc.pending + row.pendingRequests,
      delayed: acc.delayed + row.delayedActivities.length,
    }),
    { contracts: 0, expenditure: 0, budget: 0, profit: 0, pending: 0, delayed: 0 }
  );

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Civil operations dashboard</h2>
          <p className="text-xs text-text-2">Progress, delays, expenditure and profitability across the Civil Wing projects you can access.</p>
        </div>
        <div className="flex flex-wrap items-end gap-3 text-xs">
          <label className="grid gap-1">Status
            <select className="rounded-lg border border-border-strong bg-surface-1 p-2" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              {['DRAFT', 'ACTIVE', 'SUSPENDED', 'COMPLETED'].map((value) => <option key={value}>{value}</option>)}
            </select>
          </label>
          <label className="grid gap-1">Project
            <select className="rounded-lg border border-border-strong bg-surface-1 p-2" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">All accessible projects</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.projectName}</option>)}
            </select>
          </label>
          <button type="button" className="rounded-lg border border-border-strong px-3 py-2 font-semibold" onClick={() => reload((v) => v + 1)}>Refresh</button>
        </div>
      </div>

      {error && <p role="alert" className="rounded-xl border border-border-strong bg-surface-2 p-3 text-sm text-danger">{error}</p>}
      {!rows && !error && <p>Loading civil performance…</p>}

      {rows && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ['Active project value', money(totals.contracts), `${visible.filter((row) => row.status === 'ACTIVE').length} active projects`],
              ['Total expenditure', money(totals.expenditure), totals.budget > 0 ? `${((100 * totals.expenditure) / totals.budget).toFixed(1)}% of approved budget` : 'No approved budget recorded'],
              ['Portfolio profitability', money(totals.profit), 'Contract value less recorded expenditure'],
              ['Delayed activities / pending requests', `${totals.delayed} / ${totals.pending}`, 'WBS activities past finish date and open requisitions'],
            ].map(([label, value, note]) => (
              <article key={label} className="rounded-xl border border-border-subtle bg-surface-1 p-4 shadow-sm">
                <h3 className="text-xs font-semibold text-text-2">{label}</h3>
                <p className="mt-1 text-xl font-semibold text-brand">{value}</p>
                <p className="mt-1 text-[11px] text-text-2">{note}</p>
              </article>
            ))}
          </div>

          <div className="overflow-x-auto rounded-xl border border-border-subtle bg-surface-1">
            <table className="w-full text-left text-sm">
              <caption className="p-4 text-left font-semibold">Project performance</caption>
              <thead className="bg-surface-2 text-[11px] uppercase text-text-2">
                <tr>
                  <th className="p-3">Project</th><th className="p-3">Schedule</th><th className="p-3">Progress</th>
                  <th className="p-3">Planned / actual by activity</th><th className="p-3">Expenditure</th><th className="p-3">Budget use</th>
                  <th className="p-3">Profitability</th><th className="p-3">Requests</th><th className="p-3">Delays</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {visible.map((row) => (
                  <tr key={row.id}>
                    <td className="p-3"><strong>{row.projectCode}</strong><div className="text-[11px] text-text-2">{row.projectName}</div></td>
                    <td className="p-3"><span className={`rounded px-2 py-0.5 text-[10px] font-semibold ${ragClasses[row.rag]}`}>{ragLabel[row.rag]}</span></td>
                    <td className="p-3">{row.progressPct === null ? 'Unavailable' : row.progressPct + '%'}</td>
                    <td className="p-3 space-y-0.5">
                      {row.activities.length === 0 && 'No WBS activities'}
                      {row.activities.map((activity) => (
                        <div key={activity.id} className="text-[11px] text-text-2">
                          {activity.code} · {activity.actualQty === null ? 'unmatched' : activity.actualQty.toLocaleString()} / {activity.plannedQty.toLocaleString()} {activity.unit}
                        </div>
                      ))}
                    </td>
                    <td className="p-3">{money(row.expenditure)}</td>
                    <td className="p-3">{row.budgetUtilizationPct === null ? 'No budget' : row.budgetUtilizationPct + '%'}</td>
                    <td className={`p-3 font-semibold ${row.profitability < 0 ? 'text-danger' : 'text-brand'}`}>{money(row.profitability)}</td>
                    <td className="p-3">{row.pendingRequests}</td>
                    <td className="p-3">{row.delayedActivities.length === 0 ? 'None' : row.delayedActivities.map((a) => <div key={a.id} className="text-[11px]">{a.code} · {a.name}</div>)}</td>
                  </tr>
                ))}
                {visible.length === 0 && <tr><td colSpan={9} className="p-6 text-center text-text-2">No projects match the selected filters.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
