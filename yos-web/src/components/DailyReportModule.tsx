'use client';
import DiaryCatalog, { type Catalog } from './DiaryCatalog';
import ModalOverlay from './ModalOverlay';

import React, { useEffect, useState, useCallback } from 'react';
import {
  AlertTriangle, CheckCircle2, AlertCircle, Plus, Trash2, Users,
  Camera, ChevronDown, ChevronUp, Search, Send, X, Zap,
} from 'lucide-react';
import { useAuth } from '../lib/authContext';
import {
  fetchProjects, submitDailyReport,
  fetchManagedDailyReports, updateDailyReportStatus, fetchPendingDailyReports,
  fetchReportIncentiveEntries, saveReportIncentiveEntries, fetchProjectEmployees,
  uploadDailyReportAttachment, mediaUrl,
} from '../lib/api';
import ApprovalProgress from './ApprovalProgress';

// ---- Types ----
type Project = { id: string; projectCode: string; projectName: string };
type Equipment = Catalog['fleet'][number];
type ProjectEmployee = { id: string; fullName: string; employeeNo?: string | null; profileImageUrl?: string | null; assignmentRole: string };
type EmployeeLogRow = { userId: string; attendanceStatus: 'PRESENT' | 'ABSENT' | 'LEAVE' | 'HALF_DAY'; tradeName: string; normalHours: number; otHours: number; workDescription: string };

type ManpowerRow = { tradeName: string; headcount: number; normalHours: number; otHours: number };
type EquipmentRow = { equipmentId: string; ownershipType: string; workingHours: number; idleHours: number; downtimeHours: number; downtimeReason: string };
type ProductionRow = { activityName: string; soilCondition: string; quantityExecuted: number; unit: string; remarks: string };
type MaterialRow = { materialName: string; receivedQty: number; consumedQty: number; balanceQty: number; unit: string };
type ConstraintRow = { issueDescription: string; actionTaken: string; status: string };
type HseRow = { safetyObservations: string; incidentsAccidents: string; qualityChecks: string; nonConformities: string };

// Per production log: list of tagged employee IDs
type IncentiveTag = { productionLogIndex: number; employeeIds: string[] };
type ReportFilters = {
  search: string;
  projectId: string;
  departmentId: string;
  status: string;
  fromDate: string;
  toDate: string;
};
const REPORTS_PER_PAGE = 25;
const EMPTY_REPORT_FILTERS: ReportFilters = {
  search: '',
  projectId: '',
  departmentId: '',
  status: 'ALL',
  fromDate: '',
  toDate: '',
};

const SOIL_CONDITIONS = ['SOIL_WEATHERED_ROCK', 'HARD_ROCK', 'DTH_ROCK', 'FLIGHT_AUGER', 'SOFT_SOIL', 'N/A'];
const ACTIVITIES = ['Piling Dia 600mm', 'Piling Dia 800mm', 'Piling Dia 1000mm', 'Ground Anchoring', 'Shotcrete', 'Grouting', 'Soil Nailing', 'Bored Pile', 'Other'];
const UNITS = ['ml', 'm', 'm2', 'm3', 'kg', 'No.', 'pcs'];
const WEEKDAYS = ['M', 'TU', 'WED', 'TH', 'FR', 'SAT', 'SUN'];
const WEATHER = ['Clear', 'Bright Sun', 'Overcast', 'Rainy', 'Foggy'];

function emptyManpower(): ManpowerRow { return { tradeName: '', headcount: 1, normalHours: 8, otHours: 0 }; }
function employeeLogFor(employee: ProjectEmployee): EmployeeLogRow {
  return { userId: employee.id, attendanceStatus: 'PRESENT', tradeName: employee.assignmentRole, normalHours: 8, otHours: 0, workDescription: '' };
}
function emptyEquipment(): EquipmentRow { return { equipmentId: '', ownershipType: 'OWNED', workingHours: 0, idleHours: 0, downtimeHours: 0, downtimeReason: '' }; }
function emptyProduction(): ProductionRow { return { activityName: '', soilCondition: 'SOIL_WEATHERED_ROCK', quantityExecuted: 0, unit: 'ml', remarks: '' }; }
function emptyMaterial(): MaterialRow { return { materialName: '', receivedQty: 0, consumedQty: 0, balanceQty: 0, unit: 'kg' }; }
function emptyConstraint(): ConstraintRow { return { issueDescription: '', actionTaken: '', status: 'PENDING' }; }
function emptyHse(): HseRow { return { safetyObservations: '', incidentsAccidents: '', qualityChecks: '', nonConformities: '' }; }

function todayStr() { return new Date().toISOString().slice(0, 10); }
function weekdayOf(dateStr: string) { return WEEKDAYS[new Date(dateStr).getDay() === 0 ? 6 : new Date(dateStr).getDay() - 1]; }
function weekNumberOf(dateStr: string) {
  const d = new Date(dateStr);
  const start = new Date(d.getFullYear(), 0, 1);
  return Math.ceil(((d.getTime() - start.getTime()) / 86400000 + start.getDay() + 1) / 7);
}

// ---- IncentiveTagger: employee search + tag for one production log ----
function IncentiveTagger({
  logIndex, log, taggedIds, allUsers, onChange,
}: {
  logIndex: number;
  log: ProductionRow;
  taggedIds: string[];
  allUsers: ProjectEmployee[];
  onChange: (ids: string[]) => void;
}) {
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(false);

  const filtered = query.trim()
    ? allUsers.filter((u) =>
        u.fullName.toLowerCase().includes(query.toLowerCase()) ||
        u.assignmentRole.toLowerCase().includes(query.toLowerCase())
      )
    : allUsers;

  const tagged = allUsers.filter((u) => taggedIds.includes(u.id));

  const toggle = (userId: string) => {
    onChange(taggedIds.includes(userId) ? taggedIds.filter((id) => id !== userId) : [...taggedIds, userId]);
  };

  return (
    <div className="mt-2 rounded-lg border border-border-subtle bg-bg p-2">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between text-[11px] font-semibold text-text-1"
      >
        <span className="flex items-center gap-1">
          <Users className="w-3.5 h-3.5" />
          Incentive tagging
          {tagged.length > 0 && (
            <span className="ml-1 rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] text-on-brand">
              {tagged.length}
            </span>
          )}
        </span>
        {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
      </button>

      {expanded && (
        <div className="mt-2 space-y-2">
          {tagged.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {tagged.map((u) => (
                <span key={u.id} className="flex items-center gap-1 rounded-md bg-surface-2 px-2 py-0.5 text-[11px] text-text-1">
                  {u.fullName}
                  <button type="button" onClick={() => toggle(u.id)} className="ml-0.5 text-text-2 hover:text-text-1">
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="relative">
            <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-3" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search employee or role…"
              className="w-full rounded-lg border border-border-subtle py-1.5 pl-7 pr-2 text-[11px]"
            />
          </div>
          <ul className="max-h-36 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-border-subtle bg-surface-1">
            {filtered.slice(0, 20).map((u) => (
              <li key={u.id}>
                <label className="flex cursor-pointer items-center gap-2 px-3 py-1.5 hover:bg-bg">
                  <input
                    type="checkbox"
                    checked={taggedIds.includes(u.id)}
                    onChange={() => toggle(u.id)}
                    className="h-3.5 w-3.5 accent-indigo-600"
                  />
                  <span className="text-[11px] text-text-1">{u.fullName}</span>
                  <span className="ml-auto text-[10px] text-text-3">{u.assignmentRole}</span>
                </label>
              </li>
            ))}
            {filtered.length === 0 && (
              <li className="p-2 text-center text-[11px] text-text-3">No employees found</li>
            )}
          </ul>
          <p className="text-[10px] text-text-2">
            Employees with the same role will split the incentive equally.
          </p>
        </div>
      )}
    </div>
  );
}

// ---- ReportIncentivePanel: tagged employees per report + amendments on approved reports ----
type ReportIncentiveEntry = {
  id: string;
  splitShare: number;
  calculatedAmount: number;
  isAmendment: boolean;
  user: { id: string; fullName: string; role: { roleName: string } };
  productionLog: { id: string; activityName: string; soilCondition: string; quantityExecuted: number; unit: string };
};

type ReportProductionLog = {
  id: string;
  activityName: string;
  soilCondition: string;
  quantityExecuted: number;
  unit: string;
};

function ReportIncentivePanel({
  reportId, projectId, productionLogs, approved, canAmend, onUpdated,
}: {
  reportId: string;
  projectId: string;
  productionLogs: ReportProductionLog[];
  approved: boolean;
  canAmend: boolean;
  onUpdated: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<ReportIncentiveEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [tags, setTags] = useState<IncentiveTag[]>([]);
  const [saving, setSaving] = useState(false);
  const [projectEmployees, setProjectEmployees] = useState<ProjectEmployee[]>([]);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [data, employees] = await Promise.all([
        fetchReportIncentiveEntries(reportId),
        approved && canAmend ? fetchProjectEmployees(projectId) : Promise.resolve({ employees: [] }),
      ]);
      setEntries(data.entries || []);
      setProjectEmployees(employees.employees || []);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  const toggleOpen = () => {
    const next = !open;
    setOpen(next);
    if (next) load();
  };

  const tagsFor = (idx: number) => tags.find((t) => t.productionLogIndex === idx)?.employeeIds ?? [];
  const setTagsFor = (idx: number, ids: string[]) => {
    setTags((prev) => {
      const without = prev.filter((t) => t.productionLogIndex !== idx);
      return ids.length ? [...without, { productionLogIndex: idx, employeeIds: ids }] : without;
    });
  };

  const submitAmendment = async () => {
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const payload = tags
        .filter((t) => t.employeeIds.length > 0 && productionLogs[t.productionLogIndex])
        .map((t) => ({
          productionLogId: productionLogs[t.productionLogIndex].id,
          employees: t.employeeIds.map((id) => ({ userId: id })),
        }));
      if (!payload.length) throw new Error('Tag at least one employee before saving an amendment');
      const result = await saveReportIncentiveEntries(reportId, payload);
      const count = result.statements?.length ?? 0;
      setFeedback(`Amendment saved — ${count} incentive statement(s) started a new approval workflow.`);
      setTags([]);
      await load();
      await onUpdated();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const total = entries.reduce((sum, e) => sum + e.calculatedAmount, 0);

  return (
    <div className="mt-2 rounded-xl border border-border-subtle bg-bg">
      <button
        type="button"
        onClick={toggleOpen}
        className="flex w-full items-center justify-between px-3 py-2 text-[11px] font-semibold text-text-1"
      >
        <span className="flex items-center gap-1">
          <Zap className="w-3.5 h-3.5" />
          Incentive entries
          {entries.length > 0 && (
            <span className="ml-1 rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] text-on-brand">{entries.length}</span>
          )}
        </span>
        {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
      </button>

      {open && (
        <div className="space-y-3 border-t border-border-subtle p-3">
          {loading && <p className="text-[11px] text-text-2">Loading entries…</p>}
          {error && <p role="alert" className="text-[11px] font-semibold text-danger">{error}</p>}
          {feedback && <p role="status" className="text-[11px] font-semibold text-brand">{feedback}</p>}

          {!loading && entries.length === 0 && (
            <p className="text-[11px] text-text-2">No employees tagged on this report.</p>
          )}

          {productionLogs.map((log) => {
            const rows = entries.filter((e) => e.productionLog.id === log.id);
            if (!rows.length) return null;
            return (
              <div key={log.id} className="rounded-lg bg-surface-1 p-2">
                <p className="text-[11px] font-semibold text-text-1">
                  {log.activityName} · {log.quantityExecuted} {log.unit}
                </p>
                <ul className="mt-1 space-y-0.5">
                  {rows.map((e) => (
                    <li key={e.id} className="flex justify-between gap-2 text-[11px] text-text-2">
                      <span>
                        {e.user.fullName}
                        <span className="ml-1 text-text-3">
                          {e.user.role.roleName} · {(e.splitShare * 100).toFixed(0)}%
                        </span>
                        {e.isAmendment && (
                          <span className="ml-1 rounded bg-surface-2 px-1 text-[9px] font-semibold text-text-2">AMENDMENT</span>
                        )}
                      </span>
                      <span className="font-semibold text-text-1">ETB {e.calculatedAmount.toLocaleString()}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}

          {entries.length > 0 && (
            <p className="text-right text-[11px] font-semibold text-text-1">Tagged total: ETB {total.toLocaleString()}</p>
          )}

          {approved && canAmend ? (
            <div className="space-y-2 rounded-lg border border-border-strong bg-surface-2 p-2">
              <p className="text-[11px] font-semibold text-warning">Add an amendment</p>
              <p className="text-[10px] text-warning">
                Saving creates a new incentive statement marked as an amendment and starts a fresh approval workflow.
              </p>
              {productionLogs.map((log, i) => (
                <IncentiveTagger
                  key={log.id}
                  logIndex={i}
                  log={{
                    activityName: log.activityName,
                    soilCondition: log.soilCondition,
                    quantityExecuted: log.quantityExecuted,
                    unit: log.unit,
                    remarks: '',
                  }}
                  taggedIds={tagsFor(i)}
                  allUsers={projectEmployees}
                  onChange={(ids) => setTagsFor(i, ids)}
                />
              ))}
              <button
                type="button"
                disabled={saving || !tags.some((t) => t.employeeIds.length)}
                onClick={submitAmendment}
                className="rounded-lg bg-surface-2 px-3 py-1.5 text-[11px] font-semibold text-on-brand disabled:opacity-40"
              >
                {saving ? 'Saving…' : 'Save amendment'}
              </button>
            </div>
          ) : (
            !approved && <p className="text-[10px] text-text-3">Amendments are available once the report is approved.</p>
          )}
        </div>
      )}
    </div>
  );
}

// ---- Main Component ----
export default function DailyReportModule({ projectId, onProjectChange, onDirty }: { projectId: string; onDirty: (dirty: boolean) => void; onProjectChange: (id: string) => void }) {
  const { role, can } = useAuth();
  useEffect(() => () => onDirty(false), [onDirty]);
  const canSubmit = can('module.daily_report.create') || can('module.daily_report.submit');
  const canApprove = can('module.daily_report.approve');

  const [projects, setProjects] = useState<Project[]>([]);
  const [fleet, setFleet] = useState<Equipment[]>([]);
  const [activities, setActivities] = useState<Catalog['activities']>([]);
  const loadCatalog = useCallback((data: Catalog) => { setFleet(data.fleet); setActivities(data.activities); }, []);
  const [projectEmployees, setProjectEmployees] = useState<ProjectEmployee[]>([]);
  const [employeeLoadFailed, setEmployeeLoadFailed] = useState(false);
  const [rosterAttempt, setRosterAttempt] = useState(0);
  const [employeesLoading, setEmployeesLoading] = useState(false);
  const [recentReports, setRecentReports] = useState<any[]>([]);
  const [reportTotal, setReportTotal] = useState(0);
  const [reportDepartments, setReportDepartments] = useState<Array<{ id: string; name: string }>>([]);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportPage, setReportPage] = useState(1);
  const [reportFilterDraft, setReportFilterDraft] = useState<ReportFilters>(EMPTY_REPORT_FILTERS);
  const [activeReportFilters, setActiveReportFilters] = useState<ReportFilters>(EMPTY_REPORT_FILTERS);
  const [pendingReports, setPendingReports] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'submit' | 'pending' | 'history'>('submit');

  // Form state

  const [reportDate, setReportDate] = useState(todayStr());
  const [weather, setWeather] = useState('Clear');
  const [workingHours, setWorkingHours] = useState(8);
  const [manpower, setManpower] = useState<ManpowerRow[]>([emptyManpower()]);
  const [employeeLogs, setEmployeeLogs] = useState<EmployeeLogRow[]>([]);
  const [equipment, setEquipment] = useState<EquipmentRow[]>([emptyEquipment()]);
  const [production, setProduction] = useState<ProductionRow[]>([emptyProduction()]);
  const [materials, setMaterials] = useState<MaterialRow[]>([emptyMaterial()]);
  const [constraints, setConstraints] = useState<ConstraintRow[]>([]);
  const [hse, setHse] = useState<HseRow>(emptyHse());
  const [incentiveTags, setIncentiveTags] = useState<IncentiveTag[]>([]);
  const [showIncentiveWarning, setShowIncentiveWarning] = useState(false);
  const [reportFiles, setReportFiles] = useState<File[]>([]);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [pendingAttachmentReportId, setPendingAttachmentReportId] = useState<string | null>(null);

  // Approval state
  const [approvalRemarks, setApprovalRemarks] = useState<Record<string, string>>({});
  const [pendingApproval, setPendingApproval] = useState<{ reportId: string; action: 'APPROVE' | 'REJECT' } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const pRes = await fetchProjects();
      const projectList: Project[] = pRes.projects || [];
      setProjects(projectList);



      const pendRes = await fetchPendingDailyReports();
      setPendingReports(pendRes.reports || []);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [can]);

  useEffect(() => { loadData(); }, [loadData]);

  const loadManagedReports = useCallback(async () => {
    setReportLoading(true);
    setError(null);
    try {
      const result = await fetchManagedDailyReports({
        ...activeReportFilters,
        projectId: activeReportFilters.projectId || undefined,
        departmentId: activeReportFilters.departmentId || undefined,
        status: activeReportFilters.status,
        search: activeReportFilters.search.trim(),
        fromDate: activeReportFilters.fromDate || undefined,
        toDate: activeReportFilters.toDate || undefined,
        page: reportPage,
        pageSize: REPORTS_PER_PAGE,
      });
      setRecentReports(result.reports || []);
      setReportTotal(result.total || 0);
      setReportDepartments(result.departments || []);
    } catch (loadError: unknown) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load managed daily reports');
    } finally {
      setReportLoading(false);
    }
  }, [activeReportFilters, reportPage]);

  useEffect(() => {
    if (activeTab === 'history') void loadManagedReports();
  }, [activeTab, loadManagedReports]);

  useEffect(() => {
    let cancelled = false;
    setProjectEmployees([]);
    setEmployeeLoadFailed(false);
    if (!projectId) return;
    setEmployeesLoading(true);
    fetchProjectEmployees(projectId)
      .then((result) => { if (!cancelled) setProjectEmployees(result.employees || []); })
      .catch(() => { if (!cancelled) setEmployeeLoadFailed(true); })
      .finally(() => { if (!cancelled) setEmployeesLoading(false); });
    return () => { cancelled = true; };
  }, [projectId, rosterAttempt]);

  const getTagsForIndex = (idx: number) =>
    incentiveTags.find((t) => t.productionLogIndex === idx)?.employeeIds ?? [];

  const setTagsForIndex = (idx: number, ids: string[]) => {
    setIncentiveTags((prev) => {
      const without = prev.filter((t) => t.productionLogIndex !== idx);
      return ids.length ? [...without, { productionLogIndex: idx, employeeIds: ids }] : without;
    });
  };

  const hasProductionLogs = production.some((p) => p.activityName && p.quantityExecuted > 0);
  const hasAnyTags = incentiveTags.some((t) => t.employeeIds.length > 0);

  const uploadSelectedReportFiles = async (reportId: string) => {
    const uploaded: File[] = [];
    const total = reportFiles.length;
    try {
      for (let index = 0; index < total; index += 1) {
        const file = reportFiles[index];
        const label = `Uploading ${index + 1} of ${total} — ${file.name}`;
        setUploadProgress(`${label} (0%)`);
        await uploadDailyReportAttachment(reportId, file, {
          onProgress: (percent) => setUploadProgress(`${label} (${percent}%)`),
        });
        uploaded.push(file);
      }
    } finally {
      setUploadProgress(null);
      if (uploaded.length) {
        setReportFiles((current) => current.filter((file) => !uploaded.includes(file)));
      }
    }
  };
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectId) { setError('Select a project first.'); return; }

    if (pendingAttachmentReportId) {
      setSaving(true);
      setError(null);
      try {
        await uploadSelectedReportFiles(pendingAttachmentReportId);
        setPendingAttachmentReportId(null);
        setReportFiles([]);
        setFeedback('The saved report attachments uploaded successfully.');
        await loadData();
        setTimeout(() => setFeedback(null), 5000);
      } catch (err: any) {
        setError(`The report is already saved. Retry or remove the remaining attachment(s); do not submit the report again. ${err.message}`);
      } finally {
        setSaving(false);
      }
      return;
    }

    // Warn if production logs exist but no incentive tags
    if (hasProductionLogs && !hasAnyTags && !showIncentiveWarning) {
      setShowIncentiveWarning(true);
      return;
    }
    setShowIncentiveWarning(false);

    setSaving(true);
    setError(null);
    try {
      // Build payload — the server maps each tag to its production log by index
      const result = await submitDailyReport({
        projectId,
        reportDate,
        weekday: weekdayOf(reportDate),
        weekNumber: weekNumberOf(reportDate),
        weather,
        workingHours,
        manpowerLogs: manpower.filter((m) => m.tradeName),
        employeeLogs,
        equipmentLogs: equipment.filter((e) => e.equipmentId),
        productionLogs: production.filter((p) => p.activityName),
        materialLogs: materials.filter((m) => m.materialName),
        constraints: constraints.filter((c) => c.issueDescription),
        hseLogs: [hse],
        incentiveEntries: incentiveTags
          .filter((t) => t.employeeIds.length > 0)
          .map((t) => ({
            productionLogIndex: t.productionLogIndex,
            employees: t.employeeIds.map((id) => ({ userId: id })),
          })),
      });

      if (reportFiles.length) {
        if (!result.report?.id) throw new Error('The report was submitted, but the server did not return its ID for attachment upload.');
        setPendingAttachmentReportId(result.report.id);
        try {
          await uploadSelectedReportFiles(result.report.id);
          setPendingAttachmentReportId(null);
        } catch (uploadError: any) {
          throw new Error(`The report was saved, but an attachment could not be uploaded. Retry the remaining file(s) without submitting again. ${uploadError.message}`);
        }
      }

      onDirty(false);
      setFeedback(reportFiles.length ? 'Daily report and attachments submitted successfully.' : 'Daily report submitted successfully.');
      setReportFiles([]);
      // Reset form
      setManpower([emptyManpower()]);
      setEmployeeLogs([]);
      setEquipment([emptyEquipment()]);
      setProduction([emptyProduction()]);
      setMaterials([emptyMaterial()]);
      setConstraints([]);
      setHse(emptyHse());
      setIncentiveTags([]);
      await loadData();
      setTimeout(() => setFeedback(null), 5000);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleApprove = async (reportId: string, action: 'APPROVE' | 'REJECT', confirmed = false) => {
    const remarks = approvalRemarks[reportId]?.trim();
    if (action === 'REJECT' && !remarks) { setError('Enter a reason before rejecting.'); return; }
    if (!confirmed) { setPendingApproval({ reportId, action }); return; }
    setSaving(true);
    setError(null);
    try {
      await updateDailyReportStatus(reportId, action, remarks);
      setPendingApproval(null);
      setFeedback(`Report ${action === 'APPROVE' ? 'approved' : 'rejected'}.`);
      await loadData();
      setTimeout(() => setFeedback(null), 4000);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return (
    <div className="flex items-center justify-center p-12 text-sm text-text-3">Loading report data…</div>
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="rounded-2xl bg-brand p-5 text-on-brand">
        <p className="text-xs font-semibold text-on-brand-muted">Daily Site Diary</p>
        <h2 className="mt-1 text-xl font-semibold">Site Production Report</h2>
        <p className="mt-1 text-xs text-on-brand-muted">
          Log daily production, manpower, equipment and materials. Tag employees for incentive calculation.
        </p>
      </div>

      {canSubmit && activeTab === 'submit' && <DiaryCatalog key={projectId} projectId={projectId} onLoad={loadCatalog} />}

      {/* Tabs */}
      <div className="flex gap-1 rounded-xl border border-border-subtle bg-bg p-1">
        {([
          { id: 'submit', label: 'Submit Report' },
          { id: 'pending', label: `Pending Approval${pendingReports.length ? ` (${pendingReports.length})` : ''}` },
          { id: 'history', label: 'Manage Reports' },
        ] as const).map(({ id, label }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
              activeTab === id ? 'bg-brand text-on-brand shadow-sm' : 'text-text-2 hover:text-brand'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Feedback */}
      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-border-strong bg-surface-2 p-3 text-sm text-danger">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {feedback && (
        <div role="status" className="flex items-center gap-2 rounded-xl border border-border-strong bg-surface-2 p-3 text-sm font-semibold text-brand">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Incentive skip warning */}
      {showIncentiveWarning && (
        <div role="alert" className="flex items-start gap-3 rounded-xl border border-border-strong bg-surface-2 p-4">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
          <div className="flex-1">
            <p className="text-sm font-semibold text-warning">No incentive employees tagged</p>
            <p className="mt-1 text-xs text-warning">
              You have production logs but no employees tagged for incentive calculation.
              You can add them later from the report detail, but it will trigger a new approval workflow.
            </p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => { setShowIncentiveWarning(false); setActiveTab('submit'); }}
                className="rounded-lg border border-border-subtle px-3 py-1.5 text-xs font-semibold text-warning hover:bg-surface-2"
              >
                Go back and tag
              </button>
              <button
                type="button"
                onClick={async () => {
                  setShowIncentiveWarning(false);
                  const fakeEvent = { preventDefault: () => {} } as React.FormEvent;
                  // Force submit without tags by bypassing warning
                  setSaving(true);
                  setError(null);
                  try {
                    if (pendingAttachmentReportId) {
                      await uploadSelectedReportFiles(pendingAttachmentReportId);
                      setPendingAttachmentReportId(null);
                      setReportFiles([]);
                      setFeedback('Saved report attachments uploaded successfully.');
                      await loadData();
                      return;
                    }
                    const result = await submitDailyReport({
                      projectId, reportDate,
                      weekday: weekdayOf(reportDate), weekNumber: weekNumberOf(reportDate),
                      weather, workingHours,
                      manpowerLogs: manpower.filter((m) => m.tradeName),
                      employeeLogs,
                      equipmentLogs: equipment.filter((e) => e.equipmentId),
                      productionLogs: production.filter((p) => p.activityName),
                      materialLogs: materials.filter((m) => m.materialName),
                      constraints: constraints.filter((c) => c.issueDescription),
                      hseLogs: [hse],
                    });
                    if (reportFiles.length) {
                      if (!result.report?.id) throw new Error('The report was submitted, but the server did not return its ID for attachment upload.');
                      setPendingAttachmentReportId(result.report.id);
                      try {
                        await uploadSelectedReportFiles(result.report.id);
                        setPendingAttachmentReportId(null);
                      } catch (uploadError: any) {
                        throw new Error(`The report was saved, but an attachment could not be uploaded. Retry the remaining file(s) without submitting again. ${uploadError.message}`);
                      }
                    }
                    onDirty(false);
      setFeedback(reportFiles.length ? 'Report and attachments submitted without incentive tagging.' : 'Report submitted without incentive tagging.');
                    setReportFiles([]);
                    setManpower([emptyManpower()]); setEquipment([emptyEquipment()]);
                    setEmployeeLogs([]);
                    setProduction([emptyProduction()]); setMaterials([emptyMaterial()]);
                    setConstraints([]); setHse(emptyHse()); setIncentiveTags([]);
                    await loadData();
                    setTimeout(() => setFeedback(null), 5000);
                  } catch (err: any) { setError(err.message); }
                  finally { setSaving(false); }
                }}
                className="rounded-lg bg-surface-2 px-3 py-1.5 text-xs font-semibold text-on-brand hover:bg-surface-2"
              >
                Submit anyway
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ---- SUBMIT TAB ---- */}
      {activeTab === 'submit' && canSubmit && (
        <form onChange={event => { if ((event.target as HTMLElement).id !== "diary-project") onDirty(true); }} onSubmit={handleSubmit} className="space-y-4">
          {/* Report header */}
          <section className="rounded-2xl border border-border-subtle bg-surface-1 p-5 shadow-sm">
            <h3 className="mb-3 font-semibold text-brand text-sm">Report Header</h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="text-xs font-semibold text-text-1">
                Project
                <select id="diary-project" value={projectId} onChange={(e) => onProjectChange(e.target.value)}
                  required className="mt-1 w-full rounded-lg border border-border-strong p-2 text-sm">
                  <option disabled value="">Select project</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>{p.projectCode} — {p.projectName}</option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold text-text-1">
                Report Date
                <input type="date" value={reportDate} onChange={(e) => setReportDate(e.target.value)}
                  required className="mt-1 w-full rounded-lg border border-border-strong p-2 text-sm" />
              </label>
              <label className="text-xs font-semibold text-text-1">
                Weather
                <select value={weather} onChange={(e) => setWeather(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-border-strong p-2 text-sm">
                  {WEATHER.map((w) => <option key={w}>{w}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold text-text-1">
                Working Hours
                <input type="number" min={0} max={24} step={0.5} value={workingHours}
                  onChange={(e) => setWorkingHours(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-border-strong p-2 text-sm" />
              </label>
            </div>
          </section>

          {/* Project employees */}
          <section className="rounded-2xl border border-border-subtle bg-surface-1 p-5 shadow-sm">
            <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-semibold text-brand text-sm">Employees on this project</h3>
                <p className="mt-1 text-[11px] text-text-2">Select one or more assigned employees, then record attendance and each person’s work.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <select
                  value=""
                  disabled={!projectId || employeesLoading || projectEmployees.every((employee) => employeeLogs.some((row) => row.userId === employee.id))}
                  onChange={(e) => {
                    const employee = projectEmployees.find((person) => person.id === e.target.value);
                    if (employee) setEmployeeLogs((rows) => rows.some((row) => row.userId === employee.id) ? rows : [...rows, employeeLogFor(employee)]);
                  }}
                  aria-label="Add project employee"
                  className="rounded-lg border border-border-strong bg-surface-1 px-3 py-2 text-xs"
                >
                  <option value="">{employeesLoading ? 'Loading employees…' : 'Add employee…'}</option>
                  {projectEmployees.filter((employee) => !employeeLogs.some((row) => row.userId === employee.id)).map((employee) => (
                    <option key={employee.id} value={employee.id}>{employee.fullName} · {employee.assignmentRole}</option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={employeesLoading || !projectEmployees.some((employee) => !employeeLogs.some((row) => row.userId === employee.id))}
                  onClick={() => setEmployeeLogs((rows) => {
                    const existing = new Set(rows.map((row) => row.userId));
                    return [...rows, ...projectEmployees.filter((employee) => !existing.has(employee.id)).map(employeeLogFor)];
                  })}
                  className="rounded-lg border border-border-strong px-3 py-2 text-xs font-semibold text-brand disabled:opacity-40"
                >Add all assigned</button>
              </div>
            </div>
            {!projectId ? (
              <p className="text-xs text-text-3">Choose a project to see its active assignments.</p>
            ) : employeesLoading ? (
              <p className="text-xs text-text-3">Loading project employees…</p>
            ) : employeeLoadFailed ? (<p role="alert">Employee list unavailable. <button type="button" className="underline" onClick={() => setRosterAttempt(n => n+1)}>Retry</button></p>) : projectEmployees.length === 0 ? (
              <p className="text-xs text-text-3">No active employee assignments were found for this project.</p>
            ) : employeeLogs.length === 0 ? (
              <p className="text-xs text-text-3">No employees selected yet. Add one employee or include everyone assigned to the project.</p>
            ) : (
              <div className="space-y-3">
                {employeeLogs.map((row, index) => {
                  const employee = projectEmployees.find((person) => person.id === row.userId);
                  return (
                    <div key={row.userId} className="rounded-xl border border-border-subtle bg-bg p-3">
                      <div className="mb-3 flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2">
                          {employee?.profileImageUrl ? (
                            <img src={mediaUrl(employee.profileImageUrl)} alt="" className="h-9 w-9 rounded-full object-cover" />
                          ) : (
                            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-surface-2 text-xs font-semibold text-brand">
                              {employee?.fullName.split(/\s+/).map((part) => part[0]).slice(0, 2).join('') || '—'}
                            </span>
                          )}
                          <span className="min-w-0">
                            <span className="block truncate text-xs font-semibold text-text-1">{employee?.fullName || 'Assigned employee'}</span>
                            <span className="block truncate text-[10px] text-text-3">{employee?.employeeNo || 'No employee number'} · Site role: {employee?.assignmentRole || row.tradeName}</span>
                          </span>
                        </div>
                        <button type="button" onClick={() => setEmployeeLogs((rows) => rows.filter((_, i) => i !== index))}
                          aria-label={`Remove ${employee?.fullName || 'employee'} from report`}
                          className="rounded-lg border border-border-subtle p-2 text-danger">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_100px_90px_minmax(180px,2fr)]">
                        <label className="text-[10px] font-semibold text-text-2">Attendance
                          <select value={row.attendanceStatus} onChange={(e) => setEmployeeLogs((rows) => rows.map((item, i) => i === index ? {
                            ...item,
                            attendanceStatus: e.target.value as EmployeeLogRow['attendanceStatus'],
                            ...(e.target.value === 'ABSENT' || e.target.value === 'LEAVE' ? { normalHours: 0, otHours: 0 } : {}),
                          } : item))} className="mt-1 w-full rounded-lg border border-border-strong bg-surface-1 p-2 text-xs">
                            <option value="PRESENT">Present</option><option value="HALF_DAY">Half day</option><option value="ABSENT">Absent</option><option value="LEAVE">Leave</option>
                          </select>
                        </label>
                        <label className="text-[10px] font-semibold text-text-2">Trade / duty
                          <input value={row.tradeName} onChange={(e) => setEmployeeLogs((rows) => rows.map((item, i) => i === index ? { ...item, tradeName: e.target.value } : item))}
                            className="mt-1 w-full rounded-lg border border-border-strong bg-surface-1 p-2 text-xs" />
                        </label>
                        <label className="text-[10px] font-semibold text-text-2">Regular hours
                          <input type="number" min={0} max={24} step={0.5} value={row.normalHours} disabled={row.attendanceStatus === 'ABSENT' || row.attendanceStatus === 'LEAVE'}
                            onChange={(e) => setEmployeeLogs((rows) => rows.map((item, i) => i === index ? { ...item, normalHours: Number(e.target.value) } : item))}
                            className="mt-1 w-full rounded-lg border border-border-strong bg-surface-1 p-2 text-xs disabled:opacity-50" />
                        </label>
                        <label className="text-[10px] font-semibold text-text-2">Overtime
                          <input type="number" min={0} max={24} step={0.5} value={row.otHours} disabled={row.attendanceStatus === 'ABSENT' || row.attendanceStatus === 'LEAVE'}
                            onChange={(e) => setEmployeeLogs((rows) => rows.map((item, i) => i === index ? { ...item, otHours: Number(e.target.value) } : item))}
                            className="mt-1 w-full rounded-lg border border-border-strong bg-surface-1 p-2 text-xs disabled:opacity-50" />
                        </label>
                        <label className="text-[10px] font-semibold text-text-2">Work performed
                          <input maxLength={1000} value={row.workDescription} onChange={(e) => setEmployeeLogs((rows) => rows.map((item, i) => i === index ? { ...item, workDescription: e.target.value } : item))}
                            placeholder="Describe this employee’s work today"
                            className="mt-1 w-full rounded-lg border border-border-strong bg-surface-1 p-2 text-xs" />
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Manpower */}
          <section className="rounded-2xl border border-border-subtle bg-surface-1 p-5 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-semibold text-brand text-sm">Manpower</h3>
              <button type="button" onClick={() => setManpower((p) => [...p, emptyManpower()])}
                className="flex items-center gap-1 text-xs font-semibold text-brand">
                <Plus className="w-3.5 h-3.5" /> Add row
              </button>
            </div>
            <div className="space-y-2">
              {manpower.map((row, i) => (
                <div key={i} className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_minmax(6rem,1fr)_minmax(6rem,1fr)_minmax(6rem,1fr)_auto]">
                  <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-text-2">
                    <span>Trade or role</span>
                    <input placeholder="Trade / role name" value={row.tradeName}
                      onChange={(e) => setManpower((p) => p.map((r, j) => j === i ? { ...r, tradeName: e.target.value } : r))}
                      className="w-full min-w-0 text-text-1 rounded-lg border border-border-strong p-2 text-xs" />
                  </label>
                  <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-text-2">
                    <span>Number of workers</span>
                    <input type="number" min={1} placeholder="Count" value={row.headcount}
                      onChange={(e) => setManpower((p) => p.map((r, j) => j === i ? { ...r, headcount: Number(e.target.value) } : r))}
                      className="w-full min-w-0 text-text-1 rounded-lg border border-border-strong p-2 text-xs" />
                  </label>
                  <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-text-2">
                    <span>Regular hours per worker</span>
                    <input type="number" min={0} step={0.5} placeholder="Hrs" value={row.normalHours}
                      onChange={(e) => setManpower((p) => p.map((r, j) => j === i ? { ...r, normalHours: Number(e.target.value) } : r))}
                      className="w-full min-w-0 text-text-1 rounded-lg border border-border-strong p-2 text-xs" />
                  </label>
                  <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-text-2">
                    <span>Overtime hours per worker</span>
                    <input type="number" min={0} step={0.5} placeholder="OT" value={row.otHours}
                      onChange={(e) => setManpower((p) => p.map((r, j) => j === i ? { ...r, otHours: Number(e.target.value) } : r))}
                      className="w-full min-w-0 text-text-1 rounded-lg border border-border-strong p-2 text-xs" />
                  </label>
                  <button type="button" aria-label={`Remove manpower row ${i + 1}`} disabled={manpower.length === 1}
                    onClick={() => setManpower((p) => p.filter((_, j) => j !== i))}
                    className="rounded-lg border border-border-subtle p-2 text-text-3 disabled:opacity-30">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* Equipment */}
          <section className="rounded-2xl border border-border-subtle bg-surface-1 p-5 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-semibold text-brand text-sm">Equipment</h3>
              <button type="button" onClick={() => setEquipment((p) => [...p, emptyEquipment()])}
                className="flex items-center gap-1 text-xs font-semibold text-brand">
                <Plus className="w-3.5 h-3.5" /> Add row
              </button>
            </div>
            <div className="space-y-2">
              {equipment.map((row, i) => (
                <div key={i} className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_100px_minmax(6rem,1fr)_minmax(6rem,1fr)_minmax(6rem,1fr)_auto]">
                  <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-text-2">
                    <span>Equipment</span>
                    <select value={row.equipmentId}
                      onChange={(e) => setEquipment((p) => p.map((r, j) => j === i ? { ...r, equipmentId: e.target.value, ownershipType: fleet.find(f => f.id === e.target.value)?.ownershipType || r.ownershipType } : r))}
                      className="w-full min-w-0 text-text-1 rounded-lg border border-border-strong p-2 text-xs">
                      <option value="">Select equipment</option>
                      {fleet.map((f) => <option key={f.id} value={f.id}>{f.assetCode} — {f.modelName}</option>)}
                    </select>
                  </label>
                  <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-text-2">
                    <span>Ownership</span>
                    <select value={row.ownershipType}
                      onChange={(e) => setEquipment((p) => p.map((r, j) => j === i ? { ...r, ownershipType: e.target.value } : r))}
                      className="w-full min-w-0 text-text-1 rounded-lg border border-border-strong p-2 text-xs">
                      <option value="OWNED">Owned</option>
                      <option value="RENTED">Rented</option>
                    </select>
                  </label>
                  {(['workingHours', 'idleHours', 'downtimeHours'] as const).map((field) => (
                    <label key={field} className="flex min-w-0 flex-col gap-1 text-xs font-medium text-text-2">
                      <span>{{ workingHours: 'Working hours', idleHours: 'Idle hours', downtimeHours: 'Downtime hours' }[field]}</span>
                      <input type="number" min={0} step={0.5}
                        value={row[field]}
                        onChange={(e) => setEquipment((p) => p.map((r, j) => j === i ? { ...r, [field]: Number(e.target.value) } : r))}
                        className="w-full min-w-0 text-text-1 rounded-lg border border-border-strong p-2 text-xs" />
                    </label>
                  ))}
                  <button type="button" aria-label={`Remove equipment row ${i + 1}`} disabled={equipment.length === 1}
                    onClick={() => setEquipment((p) => p.filter((_, j) => j !== i))}
                    className="rounded-lg border border-border-subtle p-2 text-text-3 disabled:opacity-30">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* Production Logs + Incentive Tagging */}
          <section className="rounded-2xl border border-border-subtle bg-surface-1 p-5 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-brand text-sm">Production Logs</h3>
                <p className="text-[11px] text-text-2">Tag employees per activity for incentive calculation.</p>
              </div>
              <button type="button" onClick={() => setProduction((p) => [...p, emptyProduction()])}
                className="flex items-center gap-1 text-xs font-semibold text-brand">
                <Plus className="w-3.5 h-3.5" /> Add row
              </button>
            </div>
            <div className="space-y-4">
              {production.map((row, i) => (
                <div key={i} className="rounded-xl border border-border-subtle bg-bg p-3">
                  <div className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_100px_minmax(6rem,1fr)_auto]">
                    <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-text-2">
                      <span>Activity</span>
                      <select value={row.activityName}
                        onChange={(e) => setProduction((p) => p.map((r, j) => j === i ? { ...r, activityName: e.target.value, unit: activities.find(a => a.name === e.target.value)?.unit || r.unit } : r))}
                        className="w-full min-w-0 text-text-1 rounded-lg border border-border-strong bg-surface-1 p-2 text-xs">
                        <option value="">Activity</option>
                        {Array.from(new Set([...ACTIVITIES, ...activities.map(a => a.name)])).map((a) => <option key={a}>{a}</option>)}
                      </select>
                    </label>
                    <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-text-2">
                      <span>Soil condition</span>
                      <select value={row.soilCondition}
                        onChange={(e) => setProduction((p) => p.map((r, j) => j === i ? { ...r, soilCondition: e.target.value } : r))}
                        className="w-full min-w-0 text-text-1 rounded-lg border border-border-strong bg-surface-1 p-2 text-xs">
                        {SOIL_CONDITIONS.map((s) => <option key={s}>{s}</option>)}
                      </select>
                    </label>
                    <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-text-2">
                      <span>Quantity completed</span>
                      <input type="number" min={0} step={0.01} placeholder="Qty"
                        value={row.quantityExecuted || ''}
                        onChange={(e) => setProduction((p) => p.map((r, j) => j === i ? { ...r, quantityExecuted: Number(e.target.value) } : r))}
                        className="w-full min-w-0 text-text-1 rounded-lg border border-border-strong bg-surface-1 p-2 text-xs" />
                    </label>
                    <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-text-2">
                      <span>Unit of measure</span>
                      <select value={row.unit}
                        onChange={(e) => setProduction((p) => p.map((r, j) => j === i ? { ...r, unit: e.target.value } : r))}
                        className="w-full min-w-0 text-text-1 rounded-lg border border-border-strong bg-surface-1 p-2 text-xs">
                        {Array.from(new Set([...UNITS, row.unit])).map((u) => <option key={u}>{u}</option>)}
                      </select>
                    </label>
                    <button type="button" aria-label={`Remove production row ${i + 1}`} disabled={production.length === 1}
                      onClick={() => { setProduction((p) => p.filter((_, j) => j !== i)); setTagsForIndex(i, []); }}
                      className="rounded-lg border border-border-subtle bg-surface-1 p-2 text-text-3 disabled:opacity-30">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-text-2 mt-2">
                    <span>Remarks (optional)</span>
                    <input placeholder="Remarks (optional)" value={row.remarks}
                      onChange={(e) => setProduction((p) => p.map((r, j) => j === i ? { ...r, remarks: e.target.value } : r))}
                      className="w-full min-w-0 text-text-1 w-full rounded-lg border border-border-strong bg-surface-1 p-2 text-xs" />
                  </label>
                  {/* Incentive tagging per production log */}
                  <IncentiveTagger
                    logIndex={i}
                    log={row}
                    taggedIds={getTagsForIndex(i)}
                    allUsers={projectEmployees}
                    onChange={(ids) => setTagsForIndex(i, ids)}
                  />
                </div>
              ))}
            </div>
          </section>

          {/* Materials */}
          <section className="rounded-2xl border border-border-subtle bg-surface-1 p-5 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-semibold text-brand text-sm">Materials</h3>
              <button type="button" onClick={() => setMaterials((p) => [...p, emptyMaterial()])}
                className="flex items-center gap-1 text-xs font-semibold text-brand">
                <Plus className="w-3.5 h-3.5" /> Add row
              </button>
            </div>
            <div className="space-y-2">
              {materials.map((row, i) => (
                <div key={i} className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_minmax(6rem,1fr)_minmax(6rem,1fr)_minmax(6rem,1fr)_minmax(6rem,1fr)_auto]">
                  <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-text-2">
                    <span>Material name</span>
                    <input placeholder="Material name" value={row.materialName}
                      onChange={(e) => setMaterials((p) => p.map((r, j) => j === i ? { ...r, materialName: e.target.value } : r))}
                      className="w-full min-w-0 text-text-1 rounded-lg border border-border-strong p-2 text-xs" />
                  </label>
                  {(['receivedQty', 'consumedQty', 'balanceQty'] as const).map((field) => (
                    <label key={field} className="flex min-w-0 flex-col gap-1 text-xs font-medium text-text-2">
                      <span>{{ receivedQty: 'Quantity received', consumedQty: 'Quantity used', balanceQty: 'Remaining quantity' }[field]}</span>
                      <input type="number" min={0} step={0.01}
                        value={row[field] || ''}
                        onChange={(e) => setMaterials((p) => p.map((r, j) => j === i ? { ...r, [field]: Number(e.target.value) } : r))}
                        className="w-full min-w-0 text-text-1 rounded-lg border border-border-strong p-2 text-xs" />
                    </label>
                  ))}
                  <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-text-2">
                    <span>Unit of measure</span>
                    <select value={row.unit}
                      onChange={(e) => setMaterials((p) => p.map((r, j) => j === i ? { ...r, unit: e.target.value } : r))}
                      className="w-full min-w-0 text-text-1 rounded-lg border border-border-strong p-2 text-xs">
                      {UNITS.map((u) => <option key={u}>{u}</option>)}
                    </select>
                  </label>
                  <button type="button" aria-label={`Remove materials row ${i + 1}`} disabled={materials.length === 1}
                    onClick={() => setMaterials((p) => p.filter((_, j) => j !== i))}
                    className="rounded-lg border border-border-subtle p-2 text-text-3 disabled:opacity-30">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* HSE */}
          <section className="rounded-2xl border border-border-subtle bg-surface-1 p-5 shadow-sm">
            <h3 className="mb-3 font-semibold text-brand text-sm">HSE & Site Conditions</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {([
                ['safetyObservations', 'Safety Observations'],
                ['incidentsAccidents', 'Incidents / Accidents'],
                ['qualityChecks', 'Quality Checks'],
                ['nonConformities', 'Non-Conformities'],
              ] as const).map(([field, label]) => (
                <label key={field} className="text-xs font-semibold text-text-1">
                  {label}
                  <textarea rows={2} value={hse[field]}
                    onChange={(e) => setHse((h) => ({ ...h, [field]: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-border-strong p-2 text-xs" />
                </label>
              ))}
            </div>
          </section>

          {/* Constraints */}
          <section className="rounded-2xl border border-border-subtle bg-surface-1 p-5 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-semibold text-brand text-sm">Site Constraints</h3>
              <button type="button" onClick={() => setConstraints((p) => [...p, emptyConstraint()])}
                className="flex items-center gap-1 text-xs font-semibold text-brand">
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
            {constraints.map((row, i) => (
              <div key={i} className="mb-2 grid gap-2 sm:grid-cols-[1fr_1fr_120px_auto]">
                <input placeholder="Issue description" value={row.issueDescription}
                  onChange={(e) => setConstraints((p) => p.map((r, j) => j === i ? { ...r, issueDescription: e.target.value } : r))}
                  className="rounded-lg border border-border-strong p-2 text-xs" />
                <input placeholder="Action taken" value={row.actionTaken}
                  onChange={(e) => setConstraints((p) => p.map((r, j) => j === i ? { ...r, actionTaken: e.target.value } : r))}
                  className="rounded-lg border border-border-strong p-2 text-xs" />
                <select value={row.status}
                  onChange={(e) => setConstraints((p) => p.map((r, j) => j === i ? { ...r, status: e.target.value } : r))}
                  className="rounded-lg border border-border-strong p-2 text-xs">
                  <option value="PENDING">Pending</option>
                  <option value="RESOLVED">Resolved</option>
                  <option value="ESCALATED">Escalated</option>
                </select>
                <button type="button" onClick={() => setConstraints((p) => p.filter((_, j) => j !== i))}
                  className="rounded-lg border border-border-subtle p-2 text-text-3">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            {constraints.length === 0 && <p className="text-xs text-text-3">No constraints logged.</p>}
          </section>

          {/* Incentive summary */}
          <section className="rounded-2xl border border-border-subtle bg-surface-1 p-5 shadow-sm">
            <h3 className="mb-1 font-semibold text-brand text-sm">Photos and videos</h3>
            <p className="mb-3 text-[11px] text-text-2">Attach site evidence. Images up to 20 MB and videos up to 150 MB each.</p>
            <div className="flex flex-wrap gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-surface-2 px-3 py-2 text-xs font-semibold text-text-1">
                <Camera className="h-4 w-4" />
                Take photo
                <input
                  type="file"
                  accept="image/*,video/*"
                  capture="environment"
                  onChange={(e) => {
                    const files = Array.from(e.currentTarget.files || []);
                    setReportFiles((previous) => [...previous, ...files]);
                    e.currentTarget.value = '';
                  }}
                  className="sr-only"
                />
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border-subtle px-3 py-2 text-xs font-semibold text-text-1">
                Choose files
                <input
                  type="file"
                  multiple
                  accept=".jpg,.jpeg,.png,.webp,.gif,.bmp,.tif,.tiff,.avif,.heic,.heif,.mp4,.m4v,.mov,.webm,.avi,.mkv,.wmv,image/*,video/*"
                  onChange={(e) => {
                    const files = Array.from(e.currentTarget.files || []);
                    setReportFiles((previous) => [...previous, ...files]);
                    e.currentTarget.value = '';
                  }}
                  className="sr-only"
                />
              </label>
            </div>
            {reportFiles.length > 0 && <ul className="mt-3 space-y-1">{reportFiles.map((file, index) => (
              <li key={`${file.name}-${index}`} className="flex items-center justify-between gap-2 text-xs text-text-2">
                <span className="truncate">{file.name} <span className="text-text-3">({(file.size / 1048576).toFixed(1)} MB)</span></span>
                <button type="button" onClick={() => setReportFiles((files) => files.filter((_, i) => i !== index))} className="text-danger">Remove</button>
              </li>
            ))}</ul>}
          </section>

          {/* Incentive summary */}
          {hasAnyTags && (
            <div className="flex items-center gap-2 rounded-xl border border-border-subtle bg-bg p-3 text-xs text-text-1">
              <Zap className="h-4 w-4 shrink-0 text-text-2" />
              <span>
                <strong>{incentiveTags.reduce((s, t) => s + t.employeeIds.length, 0)} employee(s)</strong> tagged across{' '}
                <strong>{incentiveTags.length} production log(s)</strong>. Incentive statements will be auto-created when this report is fully approved.
              </span>
            </div>
          )}

          <p className="text-sm font-semibold">{projects.find((project) => project.id === projectId)?.projectCode} · {reportDate}</p>
          <button type="submit" disabled={saving || !projectId}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3 text-sm font-semibold text-on-brand disabled:opacity-50">
            <Send className="h-4 w-4" />
            {saving ? 'Submitting…' : 'Submit Daily Report'}
          </button>
          {uploadProgress && (
            <p role="status" className="text-center text-xs text-text-2">{uploadProgress}</p>
          )}
        </form>
      )}

      {activeTab === 'submit' && !canSubmit && (
        <div className="rounded-xl border border-border-subtle bg-bg p-6 text-center text-sm text-text-2">
          Your role does not have permission to submit daily reports.
        </div>
      )}

      {/* ---- PENDING APPROVAL TAB ---- */}
      {activeTab === 'pending' && (
        <section className="space-y-3">
          {pendingReports.length === 0 && (
            <div className="rounded-xl border border-border-subtle bg-surface-1 p-8 text-center text-sm text-text-3">
              No reports pending your approval.
            </div>
          )}
          {pendingReports.map((r) => (
            <div key={r.id} className="rounded-2xl border border-border-subtle bg-surface-1 p-4 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-text-1 text-sm">
                  {r.project?.projectCode} — {new Date(r.reportDate).toLocaleDateString()}
                </span>
                <span className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                  r.approvalStatus === 'SUBMITTED' ? 'bg-surface-2 text-warning' : 'bg-surface-2 text-text-1'
                }`}>
                  {r.approvalStatus}
                </span>
                {r.lateSubmissionFlag && (
                  <span className="rounded-md bg-surface-2 px-2 py-0.5 text-[10px] font-semibold text-danger">Late</span>
                )}
              </div>
              <p className="text-xs text-text-2">
                Prepared by {r.preparedBy?.fullName} · {r.productionLogs?.length ?? 0} production log(s)
              </p>
              {r.employeeLogs?.length > 0 && (
                <div className="rounded-lg border border-border-subtle bg-bg p-3">
                  <p className="mb-2 text-[11px] font-semibold text-text-1">Employee attendance and work</p>
                  <div className="space-y-1">
                    {r.employeeLogs.map((log: any) => (
                      <p key={log.id} className="text-[11px] text-text-2">
                        <span className="font-semibold">{log.employee?.fullName || 'Employee'}</span>
                        {' · '}{log.attendanceStatus} · {log.tradeName} · {log.normalHours} regular + {log.otHours} OT hrs
                        {log.workDescription ? ` · ${log.workDescription}` : ''}
                      </p>
                    ))}
                  </div>
                </div>
              )}
              {canApprove && (
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    placeholder="Remarks (required for rejection)"
                    value={approvalRemarks[r.id] || ''}
                    onChange={(e) => setApprovalRemarks((prev) => ({ ...prev, [r.id]: e.target.value }))}
                    className="flex-1 rounded-lg border border-border-strong p-2 text-xs"
                  />
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleApprove(r.id, 'APPROVE')}
                    className="rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-on-brand disabled:opacity-50"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleApprove(r.id, 'REJECT')}
                    className="rounded-lg border border-border-strong px-4 py-2 text-xs font-semibold text-danger disabled:opacity-50"
                  >
                    Reject
                  </button>
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      {/* ---- HISTORY TAB ---- */}
      {activeTab === 'history' && (
        <section className="space-y-3">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              setReportPage(1);
              setActiveReportFilters(reportFilterDraft);
            }}
            className="grid gap-2 rounded-xl border border-border-subtle bg-surface-1 p-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <input
              type="search"
              aria-label="Search reports"
              value={reportFilterDraft.search}
              onChange={(event) => setReportFilterDraft((filters) => ({ ...filters, search: event.target.value }))}
              placeholder="Search project or author"
              className="rounded-lg border border-border-strong bg-surface-1 px-3 py-2 text-xs"
            />
            <select
              aria-label="Filter reports by project"
              value={reportFilterDraft.projectId}
              onChange={(event) => setReportFilterDraft((filters) => ({ ...filters, projectId: event.target.value }))}
              className="rounded-lg border border-border-strong bg-surface-1 px-3 py-2 text-xs"
            >
              <option value="">All accessible projects</option>
              {projects.map((project) => <option key={project.id} value={project.id}>{project.projectCode} — {project.projectName}</option>)}
            </select>
            <select
              aria-label="Filter reports by department"
              value={reportFilterDraft.departmentId}
              onChange={(event) => setReportFilterDraft((filters) => ({ ...filters, departmentId: event.target.value }))}
              className="rounded-lg border border-border-strong bg-surface-1 px-3 py-2 text-xs"
            >
              <option value="">All accessible departments</option>
              {reportDepartments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
            </select>
            <select
              aria-label="Filter reports by status"
              value={reportFilterDraft.status}
              onChange={(event) => setReportFilterDraft((filters) => ({ ...filters, status: event.target.value }))}
              className="rounded-lg border border-border-strong bg-surface-1 px-3 py-2 text-xs"
            >
              <option value="ALL">All statuses</option>
              <option value="DRAFT">Draft</option>
              <option value="SUBMITTED">Submitted</option>
              <option value="REVIEWED">Under review</option>
              <option value="APPROVED">Approved</option>
              <option value="REJECTED">Rejected</option>
            </select>
            <label className="flex items-center gap-2 text-xs text-text-2">
              <span className="shrink-0">From</span>
              <input
                type="date"
                aria-label="Reports from date"
                value={reportFilterDraft.fromDate}
                onChange={(event) => setReportFilterDraft((filters) => ({ ...filters, fromDate: event.target.value }))}
                className="min-w-0 flex-1 rounded-lg border border-border-strong bg-surface-1 px-2 py-2"
              />
            </label>
            <label className="flex items-center gap-2 text-xs text-text-2">
              <span className="shrink-0">To</span>
              <input
                type="date"
                aria-label="Reports to date"
                value={reportFilterDraft.toDate}
                onChange={(event) => setReportFilterDraft((filters) => ({ ...filters, toDate: event.target.value }))}
                className="min-w-0 flex-1 rounded-lg border border-border-strong bg-surface-1 px-2 py-2"
              />
            </label>
            <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-2 lg:justify-end">
              <button type="submit" className="rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-on-brand">Apply filters</button>
              <button
                type="button"
                onClick={() => {
                  setReportFilterDraft(EMPTY_REPORT_FILTERS);
                  setReportPage(1);
                  setActiveReportFilters(EMPTY_REPORT_FILTERS);
                }}
                className="rounded-lg border border-border-strong px-3 py-2 text-xs font-semibold text-text-2"
              >
                Clear
              </button>
              <button
                type="button"
                disabled={reportLoading}
                onClick={() => void loadManagedReports()}
                className="rounded-lg border border-border-strong px-3 py-2 text-xs font-semibold text-text-2 disabled:opacity-50"
              >
                Refresh
              </button>
            </div>
          </form>
          <div className="flex items-center justify-between text-xs text-text-2">
            <span>{reportLoading ? 'Loading reports…' : `${reportTotal} report(s)`}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={reportLoading || reportPage <= 1}
                onClick={() => setReportPage((page) => page - 1)}
                className="rounded-md border border-border-strong px-2 py-1 disabled:opacity-40"
              >
                Previous
              </button>
              <span>Page {reportPage} of {Math.max(1, Math.ceil(reportTotal / REPORTS_PER_PAGE))}</span>
              <button
                type="button"
                disabled={reportLoading || reportPage >= Math.ceil(reportTotal / REPORTS_PER_PAGE)}
                onClick={() => setReportPage((page) => page + 1)}
                className="rounded-md border border-border-strong px-2 py-1 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
          {reportLoading ? (
            <div className="rounded-xl border border-border-subtle bg-surface-1 p-8 text-center text-sm text-text-3">Loading managed reports…</div>
          ) : recentReports.length === 0 ? (
            <div className="rounded-xl border border-border-subtle bg-surface-1 p-8 text-center text-sm text-text-3">
              No reports match these filters.
            </div>
          ) : null}
          {!reportLoading && recentReports.map((r) => {
            const approvalInstance = r.approvalInstances?.[0];
            const approvalSteps = approvalInstance?.route.steps.filter(
              (step: any) => step.approverRole.id !== r.preparedBy?.roleId
            ) || [];
            return (
            <div key={r.id} className="rounded-2xl border border-border-subtle bg-surface-1 p-4 shadow-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-text-1 text-sm">
                  {r.project?.projectCode} — {new Date(r.reportDate).toLocaleDateString()}
                </span>
                <span className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                  r.approvalStatus === 'APPROVED'
                    ? 'bg-surface-2 text-brand'
                    : r.approvalStatus === 'REJECTED'
                    ? 'bg-surface-2 text-danger'
                    : 'bg-surface-2 text-warning'
                }`}>
                  {r.approvalStatus}
                </span>
                {r.revisionNo > 1 && (
                  <span className="rounded-md bg-surface-2 px-2 py-0.5 text-[10px] font-semibold text-text-2">
                    Rev {r.revisionNo}
                  </span>
                )}
              </div>
              <div className="mt-1 text-xs text-text-2">
                Prepared by {r.preparedBy?.fullName || 'Unknown'}{r.preparedBy?.department?.name ? ` · ${r.preparedBy.department.name}` : ''}
                {' · '}
                {r.productionLogs?.length ?? 0} production log(s) · {r.manpowerLogs?.length ?? 0} manpower row(s)
              </div>
              {approvalInstance && (
                <div className="mt-3">
                  <ApprovalProgress
                    steps={approvalSteps.map((step: any) => ({
                      stepNo: step.stepNo,
                      label: step.approverRole.roleName,
                    }))}
                    currentStep={approvalInstance.currentStep}
                    status={approvalInstance.status}
                    actions={approvalInstance.actions}
                  />
                  {approvalInstance.actions.length > 0 && (
                    <ul className="mt-2 space-y-1 text-[10px] text-text-2">
                      {approvalInstance.actions.map((action: any) => {
                        const step = approvalInstance.route.steps.find((entry: any) => entry.stepNo === action.stepNo);
                        return (
                          <li key={action.id}>
                            {step?.approverRole?.roleName || 'Approver'} · {action.action} by {action.approver?.fullName || 'user'}
                            {' · '}{new Date(action.actedAt).toLocaleString()}
                            {action.comment ? ` · ${action.comment}` : ''}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
              {r.employeeLogs?.length > 0 && (
                <div className="mt-3 rounded-lg border border-border-subtle bg-bg p-3">
                  <p className="mb-2 text-[11px] font-semibold text-text-1">Employee attendance and work</p>
                  <div className="space-y-1">
                    {r.employeeLogs.map((log: any) => (
                      <p key={log.id} className="text-[11px] text-text-2">
                        <span className="font-semibold">{log.employee?.fullName || 'Employee'}</span>
                        {' · '}{log.attendanceStatus} · {log.tradeName} · {log.normalHours} regular + {log.otHours} OT hrs
                        {log.workDescription ? ` · ${log.workDescription}` : ''}
                      </p>
                    ))}
                  </div>
                </div>
              )}
              {r.productionLogs?.length > 0 && (
                <ul className="mt-2 space-y-0.5">
                  {r.productionLogs.map((l: any) => (
                    <li key={l.id} className="text-[11px] text-text-2">
                      {l.activityName} · {l.quantityExecuted} {l.unit} · {l.soilCondition}
                    </li>
                  ))}
                </ul>
              )}
              {r.attachments?.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {r.attachments.map((attachment: any) => (
                    <a key={attachment.id} href={mediaUrl(attachment.url || `/media/${attachment.storagePath}`)} target="_blank" rel="noreferrer" className="rounded-lg border border-border-subtle px-2.5 py-1.5 text-[11px] font-medium text-brand hover:bg-bg">
                      {attachment.fileName}
                    </a>
                  ))}
                </div>
              )}
              <ReportIncentivePanel
                reportId={r.id}
                projectId={r.projectId}
                productionLogs={r.productionLogs || []}
                approved={r.approvalStatus === 'APPROVED'}
                canAmend={can('module.daily_report.update')}
                onUpdated={loadManagedReports}
              />
            </div>
            );
          })}
        </section>
      )}
      {pendingApproval && (
        <ModalOverlay className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4">
          <section role="alertdialog" aria-modal="true" aria-labelledby="report-approval-confirmation-title" className="w-full max-w-md rounded-xl border border-border-subtle bg-surface-1 p-5 shadow-xl">
            <h3 id="report-approval-confirmation-title" className="text-base font-semibold text-brand">Confirm report {pendingApproval.action.toLowerCase()}</h3>
            <p className="mt-2 text-sm text-text-2">{pendingApproval.action === 'APPROVE' ? 'This advances the daily report through its approval route.' : 'This rejects the report and returns it for correction.'}</p>
            {pendingApproval.action === 'REJECT' && <p className="mt-2 text-xs text-text-2">Reason: {approvalRemarks[pendingApproval.reportId]}</p>}
            {error && <p role="alert" className="mt-3 rounded-lg border border-danger/30 bg-danger/5 p-2 text-xs text-danger">{error}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" disabled={saving} onClick={() => setPendingApproval(null)} className="rounded-lg border border-border-strong px-3 py-2 text-xs font-semibold text-text-1 disabled:opacity-50">Cancel</button>
              <button type="button" disabled={saving} onClick={() => void handleApprove(pendingApproval.reportId, pendingApproval.action, true)} className={`rounded-lg px-3 py-2 text-xs font-semibold text-on-brand disabled:opacity-50 ${pendingApproval.action === 'REJECT' ? 'bg-danger' : 'bg-brand'}`}>{saving ? 'Processing…' : `Confirm ${pendingApproval.action.toLowerCase()}`}</button>
            </div>
          </section>
        </ModalOverlay>
      )}
    </div>
  );
}
