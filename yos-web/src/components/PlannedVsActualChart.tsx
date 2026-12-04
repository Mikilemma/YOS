'use client';

interface ChartActivity {
  id: string;
  name: string;
  unit: string;
  plannedQty: number;
  actualQty: number | null;
}

export default function PlannedVsActualChart({ activities }: { activities: ChartActivity[] }) {
  const rows = activities.filter((a) => (Number(a.plannedQty) || 0) > 0 || (Number(a.actualQty) || 0) > 0);
  if (rows.length === 0) return null;
  const max = Math.max(...rows.map((a) => Math.max(Number(a.plannedQty) || 0, Number(a.actualQty) || 0)), 1);

  return (
    <section className="rounded-xl border border-border-subtle bg-surface-1 p-5 space-y-3">
      <div>
        <h3 className="font-semibold">Planned versus actual production</h3>
        <p className="text-xs text-text-2">Approved diary output against the WBS plan, by activity.</p>
      </div>
      <div className="space-y-3">
        {rows.map((activity) => {
          const planned = Number(activity.plannedQty) || 0;
          const actual = activity.actualQty === null ? null : Number(activity.actualQty) || 0;
          return (
            <div key={activity.id}>
              <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                <span className="truncate font-medium text-text-1" title={activity.name}>{activity.name}</span>
                <span className="shrink-0 text-text-2">
                  {actual === null ? 'Actual unavailable' : `${actual.toLocaleString()} / ${planned.toLocaleString()} ${activity.unit}`}
                </span>
              </div>
              <div className="space-y-1">
                <div className="flex h-2.5 overflow-hidden rounded-md bg-surface-2">
                  <div className="h-full bg-brand" style={{ width: `${(planned / max) * 100}%` }} />
                </div>
                <div className="flex h-2.5 overflow-hidden rounded-md bg-surface-2">
                  <div
                    className={actual !== null && actual < planned ? 'h-full bg-danger' : 'h-full bg-brand'}
                    style={{ width: `${((actual ?? 0) / max) * 100}%` }}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <p className="flex gap-4 text-[10px] text-text-2">
        <span className="flex items-center gap-1"><span className="inline-block h-2 w-4 rounded bg-brand" /> Planned</span>
        <span className="flex items-center gap-1"><span className="inline-block h-2 w-4 rounded bg-brand" /> Actual at or above plan</span>
        <span className="flex items-center gap-1"><span className="inline-block h-2 w-4 rounded bg-danger" /> Actual below plan</span>
      </p>
    </section>
  );
}
