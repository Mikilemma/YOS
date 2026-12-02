'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, ArrowUp, ArrowDown, Save, Trash2, Plus, CheckCircle2, AlertTriangle, Info } from 'lucide-react';
import { fetchIncentiveRoutes, saveIncentiveRoute } from '../lib/api';
import { ApproverWarning, useApproverWarnings } from './ApproverWarnings';

interface IncentiveWorkflowModuleProps {
  projects: Array<{ id: string; projectCode: string; projectName: string }>;
}

interface RouteRole {
  id: string;
  roleName: string;
  hierarchyLevel?: number;
}

// Build a plain id→role lookup from all roles + any roles embedded in route steps.
function buildRolesById(roles: any[], routes: any[]): Record<string, RouteRole> {
  const map: Record<string, RouteRole> = {};
  for (const r of roles || []) {
    map[r.id] = { id: r.id, roleName: r.roleName, hierarchyLevel: r.hierarchyLevel };
  }
  for (const route of routes || []) {
    for (const step of route.steps || []) {
      if (step.approverRoleId && step.approverRole?.roleName && !map[step.approverRoleId]) {
        map[step.approverRoleId] = { id: step.approverRoleId, roleName: step.approverRole.roleName };
      }
    }
  }
  return map;
}

export default function IncentiveWorkflowModule({ projects }: IncentiveWorkflowModuleProps) {
  const [routes, setRoutes] = useState<any[]>([]);
  const [rolesById, setRolesById] = useState<Record<string, RouteRole>>({});
  const [projectId, setProjectId] = useState(projects[0]?.id || '');
  const [approverRoleIds, setApproverRoleIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const { warnings, refreshWarnings, availabilityError } = useApproverWarnings(projectId, 'INCENTIVE');

  useEffect(() => {
    if (!projectId && projects.length) setProjectId(projects[0].id);
  }, [projects, projectId]);

  const selectedRoute = useMemo(
    () => routes.find((r) => r.projectId === projectId),
    [projectId, routes]
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchIncentiveRoutes()
      .then((result) => {
        if (cancelled) return;
        const allRoutes = result.routes || [];
        const allRoles = result.roles || [];
        setRoutes(allRoutes);
        setRolesById(buildRolesById(allRoles, allRoutes));
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to load routes');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const ids = selectedRoute?.steps
      ?.slice()
      .sort((a: any, b: any) => a.stepNo - b.stepNo)
      .map((s: any) => s.approverRoleId) || [];
    setApproverRoleIds(ids);
  }, [selectedRoute]);

  useEffect(() => { setSaved(false); }, [projectId]);

  const roleName = (id: string) => rolesById[id]?.roleName ?? `Role …${id.slice(-6)}`;

  const moveStep = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= approverRoleIds.length) return;
    setApproverRoleIds((cur) => {
      const next = [...cur];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const activeRoleIds = selectedRoute?.steps
    ?.slice()
    .sort((a: any, b: any) => a.stepNo - b.stepNo)
    .map((s: any) => s.approverRoleId) || [];

  const routeChanged =
    activeRoleIds.length !== approverRoleIds.length ||
    activeRoleIds.some((id: string, i: number) => id !== approverRoleIds[i]);

  const handleSave = async () => {
    if (!projectId || approverRoleIds.length === 0) {
      setError('Select a project and add at least one approval role.');
      return;
    }
    if (!routeChanged) {
      setError('Change the approver order before saving a new route version.');
      return;
    }
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const result = await saveIncentiveRoute(projectId, approverRoleIds);
      const updatedRoutes = [...routes.filter((r) => r.projectId !== projectId), result.route];
      setRoutes(updatedRoutes);
      // Merge any new roles from the saved route response back into the lookup.
      setRolesById((cur) => buildRolesById(Object.values(cur), [result.route]));
      setSaved(true);
      refreshWarnings();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save approval route');
    } finally {
      setSaving(false);
    }
  };

  const allRoles = Object.values(rolesById).sort(
    (a, b) => (a.hierarchyLevel ?? 99) - (b.hierarchyLevel ?? 99)
  );
  const availableRoles = allRoles.filter((r) => !approverRoleIds.includes(r.id));

  const recommendedIds = ['PROJECT_MANAGER', 'CIVIL_OPS_MANAGER']
    .map((name) => allRoles.find((r) => r.roleName === name)?.id)
    .filter((id): id is string => !!id);

  const stepLabel = (index: number, total: number) => {
    if (total === 1) return 'Sole approver & appraisal';
    if (index === 0) return 'Supervisor appraisal & approval';
    if (index === total - 1) return 'Final authorization';
    return 'Review & approve';
  };

  return (
    <section className="space-y-5 rounded-2xl border border-border-subtle bg-surface-1 p-6 shadow-sm">
      {/* Header */}
      <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="font-semibold text-brand text-base">Incentive approval workflow</h3>
          <p className="mt-1 text-xs text-text-2 max-w-xl">
            Configure the per-project approval chain for employee incentive statements. Each role approves in order;
            the first approver also records the performance appraisal score. Saving creates a new version —
            in-flight statements keep their original route.
          </p>
        </div>
        {selectedRoute && (
          <span className="shrink-0 rounded-lg border border-border-subtle bg-bg px-3 py-1.5 text-[11px] font-semibold text-text-2">
            Active: v{selectedRoute.version} · {selectedRoute.code}
          </span>
        )}
      </div>

      {/* Alerts */}
      {availabilityError && <p role="alert">Could not check approver availability. <button type="button" className="underline" onClick={refreshWarnings}>Retry check</button></p>}
      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-border-strong bg-surface-2 p-3 text-xs font-semibold text-danger">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {error}
        </div>
      )}
      {saved && (
        <div role="status" className="flex items-start gap-2 rounded-xl border border-border-strong bg-surface-2 p-3 text-xs font-semibold text-brand">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          Route saved as a new version. In-flight statements keep their original route.
        </div>
      )}

      {/* Project selector */}
      <label className="block max-w-sm text-xs font-semibold text-text-1">
        Project
        <select
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
          className="mt-1 w-full rounded-lg border border-border-strong p-2.5 text-sm font-normal"
        >
          <option value="">Select project</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>{p.projectCode} — {p.projectName}</option>
          ))}
        </select>
      </label>

      {loading ? (
        <p className="text-sm text-text-3 animate-pulse">Loading approval routes…</p>
      ) : (
        <>
          {/* ── Visual flow pipeline ── */}
          {approverRoleIds.length > 0 ? (
            <div className="rounded-2xl border border-border-subtle bg-surface-1 p-4">
              <p className="mb-3 text-[11px] font-semibold   text-text-2">Approval flow</p>

              {/* Horizontal scroll pipeline */}
              <div className="flex items-stretch gap-0 overflow-x-auto pb-2">
                {/* Submission node */}
                <div className="flex flex-col items-center gap-1 shrink-0">
                  <div className="flex h-10 w-10 items-center justify-center rounded-md border-2 border-dashed border-border-strong bg-surface-1 text-[10px] font-semibold text-text-3">
                    SUB
                  </div>
                  <span className="text-[9px] font-semibold text-text-3 text-center w-16">Site Engineer submits</span>
                </div>

                {approverRoleIds.map((id, index) => (
                  <React.Fragment key={id}>
                    {/* Arrow connector */}
                    <div className="flex items-center px-1 shrink-0 mt-0">
                      <ArrowRight className="h-4 w-4 text-text-2" />
                    </div>

                    {/* Step node */}
                    <div className="flex flex-col items-center gap-1 shrink-0">
                      <div className={`relative flex h-10 w-10 items-center justify-center rounded-md border-2 font-semibold text-xs text-on-brand shadow-sm ${
                        index === 0
                          ? 'border-border-strong bg-surface-20'
                          : index === approverRoleIds.length - 1
                          ? 'border-border-strong bg-brand'
                          : 'border-brand bg-brand'
                      }`}>
                        {index + 1}
                      </div>
                      <span className="text-[9px] font-semibold text-text-1 text-center w-20 leading-tight">
                        {roleName(id)}
                      </span>
                      <span className={`text-[8px] font-semibold text-center w-20 leading-tight ${
                        index === 0 ? 'text-warning' : index === approverRoleIds.length - 1 ? 'text-brand' : 'text-text-3'
                      }`}>
                        {stepLabel(index, approverRoleIds.length)}
                      </span>
                    </div>
                  </React.Fragment>
                ))}

                {/* Arrow + Done node */}
                <div className="flex items-center px-1 shrink-0">
                  <ArrowRight className="h-4 w-4 text-text-2" />
                </div>
                <div className="flex flex-col items-center gap-1 shrink-0">
                  <div className="flex h-10 w-10 items-center justify-center rounded-md border-2 border-dashed border-border-strong bg-surface-1">
                    <CheckCircle2 className="h-5 w-5 text-text-2" />
                  </div>
                  <span className="text-[9px] font-semibold text-brand text-center w-16">Approved → Finance pays</span>
                </div>
              </div>

              {/* Legend */}
              <div className="mt-3 flex flex-wrap gap-3 text-[10px] font-semibold text-text-2">
                <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-md bg-surface-20" />Appraisal step</span>
                <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-md bg-brand" />Review step</span>
                <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-md bg-brand" />Final authorization</span>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-xl border border-border-subtle bg-surface-2 p-3 text-xs text-warning">
              <Info className="h-4 w-4 shrink-0" />
              No approval steps configured. Add at least one role below.
            </div>
          )}

          {/* ── Step editor list ── */}
          <div className="space-y-2">
            {approverRoleIds.map((id, index) => (
              <div
                key={id}
                className={`rounded-xl border p-3 transition-colors ${
                  index === 0
                    ? 'border-border-strong bg-surface-2/50'
                    : index === approverRoleIds.length - 1
                    ? 'border-border-strong bg-surface-2/50'
                    : 'border-border-subtle bg-bg/50'
                }`}
              >
                <div className="flex items-center gap-3">
                  {/* Step badge */}
                  <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-xs font-semibold text-on-brand ${
                    index === 0 ? 'bg-surface-20' : index === approverRoleIds.length - 1 ? 'bg-brand' : 'bg-brand'
                  }`}>
                    {index + 1}
                  </span>

                  {/* Role name & label */}
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-text-1">{roleName(id)}</div>
                    <div className="text-[10px] text-text-2">{stepLabel(index, approverRoleIds.length)}</div>
                  </div>

                  {/* Reorder & remove */}
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => moveStep(index, -1)}
                      aria-label={`Move ${roleName(id)} earlier`}
                      className="rounded-md border border-border-subtle bg-surface-1 p-1.5 text-text-2 disabled:opacity-30 hover:border-border-strong"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={index === approverRoleIds.length - 1}
                      onClick={() => moveStep(index, 1)}
                      aria-label={`Move ${roleName(id)} later`}
                      className="rounded-md border border-border-subtle bg-surface-1 p-1.5 text-text-2 disabled:opacity-30 hover:border-border-strong"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setApproverRoleIds((cur) => cur.filter((rid) => rid !== id))}
                      aria-label={`Remove ${roleName(id)}`}
                      className="rounded-md border border-border-strong bg-surface-1 p-1.5 text-danger hover:bg-surface-2"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <ApproverWarning message={warnings[id]} />
              </div>
            ))}
          </div>

          {/* ── Add role + actions row ── */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Plus className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-3" />
              <select
                aria-label="Add approval role"
                defaultValue=""
                disabled={approverRoleIds.length >= 8 || availableRoles.length === 0}
                onChange={(e) => {
                  const id = e.target.value;
                  if (id) setApproverRoleIds((cur) => [...cur, id]);
                  e.target.value = '';
                }}
                className="w-full rounded-lg border border-border-strong py-2.5 pl-9 pr-3 text-sm disabled:opacity-50"
              >
                <option value="">
                  {availableRoles.length === 0 ? 'All roles already added' : 'Add an approval role…'}
                </option>
                {availableRoles.map((r) => (
                  <option key={r.id} value={r.id}>{r.roleName}</option>
                ))}
              </select>
            </div>

            {recommendedIds.length === 2 && (
              <button
                type="button"
                onClick={() => setApproverRoleIds(recommendedIds)}
                className="shrink-0 rounded-lg border border-border-strong bg-surface-2 px-3 py-2.5 text-xs font-semibold text-brand hover:bg-surface-2"
              >
                Use recommended
              </button>
            )}

            <button
              type="button"
              disabled={saving || !projectId || approverRoleIds.length === 0 || !routeChanged}
              onClick={handleSave}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-on-brand disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving…' : routeChanged ? 'Save new version' : 'No changes'}
            </button>
          </div>

          {recommendedIds.length === 2 && (
            <p className="text-[10px] text-text-3">
              Recommended: Project Manager → Civil Operations Manager. Saving creates a new version; existing submissions are unaffected.
            </p>
          )}
        </>
      )}
    </section>
  );
}
