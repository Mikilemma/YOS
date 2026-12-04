'use client';
import { useEffect, useState } from 'react';
import { projectData } from '../lib/api';

type ForecastActivity = {
  id: string;
  code: string;
  name: string;
  progressPct: number | null;
  plannedEndDate: string;
  forecastEndDate: string | null;
  scheduleVarianceDays: number | null;
  status: 'COMPLETE' | 'FORECAST' | 'NO_DATA' | 'NO_PROGRESS';
};
type Forecast = {
  projectCode: string;
  projectName: string;
  plannedEndDate: string;
  forecastEndDate: string | null;
  scheduleVarianceDays: number | null;
  forecastableActivities: number;
  activities: ForecastActivity[];
};

const dateLabel = (value: string | null) => value ? new Date(value).toLocaleDateString() : 'Unavailable';

export default function PlanningForecast({ projectId }: { projectId: string }) {
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setForecast(null);
    setError('');
    if (!projectId) return;
    projectData('/planning/' + projectId + '/forecast')
      .then((result) => { if (active) setForecast(result.forecast); })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : 'Unable to load the completion forecast.'); });
    return () => { active = false; };
  }, [projectId]);

  if (error) return <p role="alert">{error}</p>;
  if (!forecast) return <p>Loading completion forecast…</p>;

  const variance = forecast.scheduleVarianceDays;
  const state = forecast.forecastEndDate === null
    ? { label: 'Forecast unavailable', tone: 'text-text-2', note: 'No approved production has been recorded against the WBS yet.' }
    : variance === null ? { label: dateLabel(forecast.forecastEndDate), tone: 'text-brand', note: 'Based on observed production rate.' }
      : variance > 0
        ? { label: `${variance} day${variance === 1 ? '' : 's'} late`, tone: 'text-danger', note: `Forecast completion ${dateLabel(forecast.forecastEndDate)} against contract completion ${dateLabel(forecast.plannedEndDate)}.` }
        : { label: variance < 0 ? `${Math.abs(variance)} days early` : 'On schedule', tone: 'text-brand', note: `Forecast completion ${dateLabel(forecast.forecastEndDate)} against contract completion ${dateLabel(forecast.plannedEndDate)}.` };

  return (
    <section className="rounded-xl border border-border-subtle bg-surface-1 p-5 space-y-3">
      <div>
        <h3 className="font-semibold">Project completion forecast</h3>
        <p className="text-xs text-text-2">Extrapolated from approved daily production against each WBS activity plan.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <article className="rounded-lg border border-border-subtle p-3">
          <div className="text-[11px] font-semibold text-text-2">Contract completion</div>
          <div className="text-lg font-semibold">{dateLabel(forecast.plannedEndDate)}</div>
        </article>
        <article className="rounded-lg border border-border-subtle p-3">
          <div className="text-[11px] font-semibold text-text-2">Forecast completion</div>
          <div className={`text-lg font-semibold ${state.tone}`}>{state.label}</div>
        </article>
        <article className="rounded-lg border border-border-subtle p-3">
          <div className="text-[11px] font-semibold text-text-2">Activities with forecast</div>
          <div className="text-lg font-semibold">{forecast.forecastableActivities} / {forecast.activities.length}</div>
        </article>
      </div>
      <p className="text-[11px] text-text-2">{state.note}</p>
      {forecast.activities.length > 0 && (
        <details>
          <summary>Activity forecast detail</summary>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-text-2"><tr><th className="p-2">WBS</th><th className="p-2">Activity</th><th className="p-2">Progress</th><th className="p-2">Planned finish</th><th className="p-2">Forecast finish</th><th className="p-2">Variance</th></tr></thead>
              <tbody>
                {forecast.activities.map((activity) => (
                  <tr key={activity.id} className="border-t border-border-subtle">
                    <td className="p-2 font-semibold">{activity.code}</td>
                    <td className="p-2">{activity.name}</td>
                    <td className="p-2">{activity.progressPct === null ? 'Unavailable' : activity.progressPct.toFixed(1) + '%'}</td>
                    <td className="p-2">{dateLabel(activity.plannedEndDate)}</td>
                    <td className="p-2">{activity.status === 'COMPLETE' ? 'Complete' : activity.status === 'NO_PROGRESS' ? 'No progress recorded' : dateLabel(activity.forecastEndDate)}</td>
                    <td className={`p-2 ${activity.scheduleVarianceDays && activity.scheduleVarianceDays > 0 ? 'text-danger' : ''}`}>
                      {activity.scheduleVarianceDays === null ? '—' : activity.scheduleVarianceDays > 0 ? `+${activity.scheduleVarianceDays} d` : `${activity.scheduleVarianceDays} d`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}
