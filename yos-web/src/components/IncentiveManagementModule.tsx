'use client';
import { useRegister } from './RegisterControls';
import ModalOverlay from './ModalOverlay';

import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, Trash2 } from 'lucide-react';
import ApprovalProgress from './ApprovalProgress';
import { printRecord, projectData } from '../lib/api';
import { useAuth } from '../lib/authContext';
import {
  fetchIncentiveStatements,
  processIncentiveAction,
  recordIncentivePayment,
} from '../lib/api';

type IncentiveEmployee = {
  id: string;
  fullName: string;
  departmentId: string;
  department?: { id: string; name: string; wing?: string } | null;
  role: { roleName: string };
};

const defaultAppraisalWeights: Record<string, number> = { productivity: 35, schedule: 20, quality: 15, hse: 15, equipmentCare: 10, attendance: 5 };
const appraisalLabels: Record<string, string> = { productivity: 'Productivity', schedule: 'Schedule', quality: 'Quality', hse: 'HSE', equipmentCare: 'Equipment care', attendance: 'Attendance' };
type IncentiveStatement = {
  id: string;
  createdAt: string;
  employeeId: string;
  employee: IncentiveEmployee;
  submittedBy?: { id: string; fullName: string; role?: { roleName: string } } | null;
  projectId: string;
  project?: { projectCode: string; projectName: string };
  periodMonth: number;
  periodYear: number;
  directAmount: number;
  appraisalScorePercent: number;
  appraisalRecorded: boolean;
  appraisalAmount: number;
  totalPayable: number;
  isSpecialTaskforce: boolean;
  isDisqualified:boolean;
  disqualificationReason?:string;
  paymentReference?: string | null;
  paidAt?: string | null;
  status: string;
  sourceReportId?: string | null;
  isAmendment?: boolean;
  amendmentNote?: string | null;
  items: Array<{
    id: string;
    activityType: string;
    soilCondition: string | null;
    productionTier: string | null;
    unitType: string;
    quantity: number;
    rateEtb: number;
    directAmount: number;
  }>;
  approvalInstances: Array<{
    currentStep: number;
    status: string;
    route: {
      steps: Array<{
        stepNo: number;
        approverRole: { roleName: string };
      }>;
    };
    actions: Array<{
      stepNo: number;
      action: string;
      comment: string | null;
      approver: { fullName: string };
    }>;
  }>;
};

interface IncentiveManagementModuleProps {
  activeRole: {
    name: string;
    username: string;
    title: string;
  };
  selectedProjectId: string;
}

const periodLabel = (month: number, year: number) =>
  new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' })
    .format(new Date(year, month - 1, 1));

const unitLabels: Record<string, string> = {
  PER_METER: 'm',
  PER_M2: 'm²',
  PER_M3: 'm³',
  PER_DESIGN: 'design',
  PERCENTAGE: '%',
};
const unitLabel = (unitType: string) => unitLabels[unitType] || unitType.toLowerCase().replace(/_/g, ' ');

export default function IncentiveManagementModule({
  activeRole,
  selectedProjectId,
}: IncentiveManagementModuleProps) {
  const { permissions,role } = useAuth();
  const canApprove = permissions.includes('module.incentives.approve');
  const [statements, setStatements] = useState<IncentiveStatement[]>([]);
  const [appraisalScores, setAppraisalScores] = useState<Record<string, Record<string,string>>>({});
  const [appraisalWeights, setAppraisalWeights] = useState<Record<string, number>>(defaultAppraisalWeights);
  const [weightDraft, setWeightDraft] = useState<Record<string, string>>({});
  const [weightsSaved, setWeightsSaved] = useState('');
  const [remarks, setRemarks] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [paymentRefs, setPaymentRefs] = useState<Record<string, string>>({});
  const [pendingConfirmation, setPendingConfirmation] = useState<{ statement: IncentiveStatement; action: 'APPROVE' | 'REJECT' | 'PAYMENT' } | null>(null);
  const canRecordPayment = permissions.includes('module.incentives.update');
  const [statementFilter, setStatementFilter] = useState('ALL');
  const [statementSearch, setStatementSearch] = useState('');
  const [allProjects, setAllProjects] = useState(false);
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  useEffect(() => setAllProjects(false), [selectedProjectId]);
  const departments = useMemo(() => {
    const byId = new Map<string, { id: string; name: string }>();
    statements.forEach(({ employee }) => {
      if (employee.department) byId.set(employee.department.id, employee.department);
    });
    return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [statements]);
  const visibleStatements = useMemo(() => statements.filter((statement) => {
    const instance = statement.approvalInstances[0];
    const activeStep = instance?.route.steps.find((step) => step.stepNo === instance.currentStep);
    const matchesFilter = statementFilter === 'ALL' ||
      (statementFilter === 'MY_APPROVAL' && canApprove && !!activeRole.title && ['SUBMITTED', 'UNDER_REVIEW'].includes(statement.status) && activeStep?.approverRole.roleName === activeRole.title) ||
      (statementFilter === 'AWAITING_PAYMENT' && canRecordPayment && statement.status === 'APPROVED') ||
      (statementFilter === 'PAID' && statement.status === 'PAID') ||
      (statementFilter === 'REJECTED' && statement.status === 'REJECTED');
    const query = statementSearch.trim().toLowerCase();
    const matchesSearch = !query || statement.employee.fullName.toLowerCase().includes(query) ||
      (statement.project?.projectCode || '').toLowerCase().includes(query) ||
      (statement.project?.projectName || '').toLowerCase().includes(query);
    const createdDate = statement.createdAt?.slice(0, 10) || '';
    const matchesDepartment = !departmentFilter || statement.employee.departmentId === departmentFilter;
    const matchesDate = (!fromDate || createdDate >= fromDate) && (!toDate || createdDate <= toDate);
    return (allProjects || !selectedProjectId || statement.projectId === selectedProjectId) &&
      matchesFilter && matchesSearch && matchesDepartment && matchesDate;
  }), [allProjects, selectedProjectId, statements, statementFilter, statementSearch, canApprove, canRecordPayment, activeRole.title, departmentFilter, fromDate, toDate]);

  const register = useRegister(visibleStatements, statementSearch + statementFilter + selectedProjectId + departmentFilter + fromDate + toDate, "Payable", row => row.totalPayable);
  const loadStatements = async () => {
    const result = await fetchIncentiveStatements();
    setStatements(result.statements || []);
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchIncentiveStatements()
      .then((statementResult) => {
        if (!cancelled) setStatements(statementResult.statements || []);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : 'Unable to load incentive statements');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedProjectId, activeRole.username]);

  useEffect(() => {
    let cancelled = false;
    projectData('/incentives/appraisal-weights')
      .then((result) => {
        if (cancelled) return;
        const weights = result.weights || defaultAppraisalWeights;
        setAppraisalWeights(weights);
        setWeightDraft(Object.fromEntries(Object.entries(weights).map(([key, value]) => [key, String(value)])));
      })
      .catch(() => { /* keep the documented defaults when the setting cannot be read */ });
    return () => { cancelled = true; };
  }, []);

  const saveWeights = async () => {
    setSaving(true);
    setError(null);
    setWeightsSaved('');
    try {
      const result = await projectData('/incentives/appraisal-weights', { weights: Object.fromEntries(Object.entries(weightDraft).map(([key, value]) => [key, Number(value)])) }, 'PUT');
      setAppraisalWeights(result.weights);
      setWeightDraft(Object.fromEntries(Object.entries(result.weights).map(([key, value]) => [key, String(value)])));
      setWeightsSaved('Appraisal weights updated. New appraisals use these percentages.');
    } catch (weightError) {
      setError(weightError instanceof Error ? weightError.message : 'Unable to save appraisal weights');
    } finally {
      setSaving(false);
    }
  };

  const handlePayment = async (statement: IncentiveStatement, confirmed = false) => {
    setError(null);
    setFeedback(null);
    const paymentReference = paymentRefs[statement.id]?.trim();
    if (!paymentReference) {
      setError('Enter the bank or payroll payment reference before closing this statement.');
      return;
    }
    if (!confirmed) {
      setPendingConfirmation({ statement, action: 'PAYMENT' });
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await recordIncentivePayment(statement.id, paymentReference);
      setPendingConfirmation(null);
      setFeedback('Payment recorded. This statement is now closed as PAID.');
      await loadStatements().catch((refreshError: unknown) => {
        setError(`Payment was recorded, but the statement list could not be refreshed: ${refreshError instanceof Error ? refreshError.message : 'refresh failed'}`);
      });
    } catch (paymentError) {
      setError(paymentError instanceof Error ? paymentError.message : 'Unable to record payment');
    } finally {
      setSaving(false);
    }
  };
  const handleAction = async (statement: IncentiveStatement, action: 'APPROVE' | 'REJECT', confirmed = false) => {
    setError(null);
    setFeedback(null);
    const note = remarks[statement.id]?.trim();
    if (action === 'REJECT' && !note) {
      setError('Enter a reason before rejecting a statement.');
      return;
    }
    const scores = appraisalScores[statement.id] || {};
    if (action === 'APPROVE' && !statement.appraisalRecorded) {
      const inst = statement.approvalInstances[0];
      const eligible = inst?.route.steps.filter(
        (step) => step.approverRole.roleName !== statement.submittedBy?.role?.roleName
      ) || [];
      const isFirstEligible = !!inst && inst.currentStep === eligible[0]?.stepNo;
      if (isFirstEligible) {
        if (Object.keys(appraisalWeights).some(key => !scores[key]?.trim() || !Number.isFinite(Number(scores[key])) || Number(scores[key]) < 0 || Number(scores[key]) > 100)) {
          setError('Enter all six appraisal scores between 0 and 100.');
          return;
        }
      }
    }

    if (!confirmed) {
      setPendingConfirmation({ statement, action });
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await processIncentiveAction(
        statement.id,
        action,
        note,
        Object.fromEntries(Object.entries(scores).map(([key, value]) => [key, Number(value)]))
      );
      setPendingConfirmation(null);
      setFeedback(action === 'APPROVE' ? 'Approval recorded and route advanced.' : 'Statement rejected.');
      await loadStatements().catch((refreshError: unknown) => {
        setError(`The ${action.toLowerCase()} was recorded, but the statement list could not be refreshed: ${refreshError instanceof Error ? refreshError.message : 'refresh failed'}`);
      });
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Unable to process approval');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <header className="rounded-2xl bg-brand p-5 text-on-brand">
        <p className="text-xs font-semibold   text-on-brand-muted">Incentive statements</p>
        <h2 className="mt-1 text-xl font-semibold">Report-driven production and approval</h2>
        <p className="mt-2 max-w-3xl text-xs text-on-brand-muted">
          Statements are created automatically from the employees tagged on an approved daily report.
          Each route approver must approve in sequence, and the first approver records the appraisal.
        </p>
      </header>

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-border-strong bg-surface-2 p-3 text-sm text-danger">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {feedback && (
        <div role="status" className="rounded-xl border border-border-strong bg-surface-2 p-3 text-sm font-semibold text-brand">
          {feedback}
        </div>
      )}

      {canApprove && (
        <details className="rounded-2xl border border-border-subtle bg-surface-1 p-4 shadow-sm">
          <summary className="font-semibold text-brand">Appraisal weighting</summary>
          <p className="mt-1 text-xs text-text-2">The first approver scores each component; the weighted total must add up to 100%.</p>
          <form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); void saveWeights(); }}>
            {Object.keys(defaultAppraisalWeights).map((key) => (
              <label key={key} className="grid gap-1 text-xs">{appraisalLabels[key]} (%)
                <input type="number" min="0" max="100" step="0.5" className="w-24 rounded-lg border border-border-strong p-2"
                  value={weightDraft[key] ?? ''}
                  onChange={(event) => setWeightDraft((current) => ({ ...current, [key]: event.target.value }))} />
              </label>
            ))}
            <button type="submit" disabled={saving} className="rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-on-brand disabled:opacity-50">Save weights</button>
            <span className="text-xs text-text-2">Total: {Object.values(weightDraft).reduce((sum, value) => sum + (Number(value) || 0), 0)}%</span>
          </form>
          {weightsSaved && <p role="status" className="mt-2 text-xs font-semibold text-brand">{weightsSaved}</p>}
        </details>
      )}

      <section className="overflow-hidden rounded-2xl border border-border-subtle bg-surface-1 shadow-sm">
        <div className="flex flex-col gap-1 border-b border-border-subtle bg-bg p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-semibold text-brand">Statements and approval history</h3>
            <p className="text-xs text-text-2">The active route step is the only approver who can act next.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {selectedProjectId && <label className="text-sm"><input type="checkbox" checked={allProjects} onChange={e => setAllProjects(e.target.checked)} /> All accessible projects</label>}
            <input type="search" aria-label="Search incentive statements" value={statementSearch}
              onChange={(event) => setStatementSearch(event.target.value)} placeholder="Search employee or project"
              className="rounded-lg border border-border-strong bg-surface-1 px-3 py-2 text-xs" />
            <select aria-label="Filter incentive statements" value={statementFilter}
              onChange={(event) => setStatementFilter(event.target.value)}
              className="rounded-lg border border-border-strong bg-surface-1 px-3 py-2 text-xs">
              <option value="ALL">All statuses</option>
              {canApprove && <option value="MY_APPROVAL">Awaiting my approval</option>}
              {canRecordPayment && <option value="AWAITING_PAYMENT">Ready for payment</option>}
              <option value="PAID">Paid</option><option value="REJECTED">Rejected</option>
            </select>
            <select aria-label="Filter incentive statements by department" value={departmentFilter}
              onChange={(event) => setDepartmentFilter(event.target.value)}
              className="rounded-lg border border-border-strong bg-surface-1 px-3 py-2 text-xs">
              <option value="">All departments</option>
              {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
            </select>
            <label className="flex items-center gap-1 text-[10px] text-text-2">
              From <input type="date" aria-label="Incentives created from date" value={fromDate}
                onChange={(event) => setFromDate(event.target.value)}
                className="rounded-lg border border-border-strong bg-surface-1 px-2 py-2 text-xs" />
            </label>
            <label className="flex items-center gap-1 text-[10px] text-text-2">
              To <input type="date" aria-label="Incentives created to date" value={toDate}
                onChange={(event) => setToDate(event.target.value)}
                className="rounded-lg border border-border-strong bg-surface-1 px-2 py-2 text-xs" />
            </label>
            <button type="button" onClick={() => {
              setDepartmentFilter('');
              setFromDate('');
              setToDate('');
              setStatementFilter('ALL');
              setStatementSearch('');
              setAllProjects(false);
            }} className="rounded-lg border border-border-strong px-3 py-2 text-xs font-semibold text-text-2">
              Clear filters
            </button>
          {register.controls}
            <span className="self-center text-xs font-semibold text-text-2">{visibleStatements.length} shown</span>
          </div>
        </div>
        {loading ? (
          <p className="p-5 text-sm text-text-2">Loading incentive statements…</p>
        ) : visibleStatements.length === 0 ? (
          <p className="p-5 text-sm text-text-2">No statements match this search or filter.</p>
        ) : (
          <div className="divide-y divide-border-subtle">
            {register.rows.map((statement) => {
              const instance = statement.approvalInstances[0];
              const currentStep = instance?.route.steps.find((step) => step.stepNo === instance.currentStep);
              const isAssignedApprover = canApprove &&
                !!activeRole.title &&
                ['SUBMITTED', 'UNDER_REVIEW'].includes(statement.status) &&
                currentStep?.approverRole.roleName === activeRole.title;
              const eligibleSteps = instance?.route.steps.filter(
                (step) => step.approverRole.roleName !== statement.submittedBy?.role?.roleName
              ) || [];
              const isFirstEligibleStep = !!instance && instance.currentStep === eligibleSteps[0]?.stepNo;
              const needsAppraisal = isAssignedApprover && isFirstEligibleStep && !statement.appraisalRecorded;
              const isFinalStep = !!instance && eligibleSteps[eligibleSteps.length - 1]?.stepNo === instance.currentStep;

              return (
                <article key={statement.id} className="space-y-3 p-4">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-semibold text-text-1">{statement.employee.fullName}</h4>
                        <span className="rounded-md bg-surface-2 px-2 py-0.5 text-[10px] font-semibold text-text-2">
                          {statement.employee.role.roleName}
                        </span>
                        <span className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                          ['APPROVED', 'PAID'].includes(statement.status)
                            ? 'bg-surface-2 text-brand'
                            : statement.status === 'REJECTED'
                              ? 'bg-surface-2 text-danger'
                              : 'bg-surface-2 text-warning'
                        }`}>
                          {statement.status.replace('_', ' ')}
                        </span>
                        {statement.isAmendment && (
                          <span
                            className="rounded-md bg-surface-2 px-2 py-0.5 text-[10px] font-semibold text-text-2"
                            title={statement.amendmentNote || 'Amends an existing statement'}
                          >
                            Amendment
                          </span>
                        )}
                        {statement.sourceReportId && (
                          <span className="rounded-md bg-bg px-2 py-0.5 text-[10px] font-semibold text-text-1">
                            From report
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-text-2">
                        {statement.project?.projectCode || statement.projectId} · {periodLabel(statement.periodMonth, statement.periodYear)}
                        {statement.employee.department?.name ? ` · ${statement.employee.department.name}` : ''}
                        {statement.createdAt ? ` · Created ${new Date(statement.createdAt).toLocaleDateString()}` : ''}
                        {statement.submittedBy ? ` · Submitted by ${statement.submittedBy.fullName}` : ''}
                      </p>
                      <ul className="mt-2 space-y-1 text-xs text-text-2">
                        {statement.items.map((item) => (
                          <li key={item.id}>
                            {item.activityType}{item.soilCondition ? ` (${item.soilCondition})` : ''}: {item.quantity} {unitLabel(item.unitType)}
                            {' × ETB '}{item.rateEtb.toLocaleString()}/{unitLabel(item.unitType)} = ETB {item.directAmount.toLocaleString()}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="shrink-0 text-left lg:text-right">
                      <div className="text-[10px] font-semibold   text-text-2">Total payable</div>
                      <div className="text-lg font-semibold text-brand">ETB {statement.totalPayable.toLocaleString()}</div>
                      {statement.status === 'PAID' && statement.paymentReference && (
                        <div className="mt-1 text-[10px] font-semibold text-brand">
                          Paid {statement.paidAt ? new Date(statement.paidAt).toLocaleDateString() : ''} · Ref {statement.paymentReference}
                        </div>
                      )}
                      {statement.appraisalRecorded ? (
                        <div className="text-[10px] text-text-2">
                          Appraisal {statement.appraisalScorePercent}% · ETB {statement.appraisalAmount.toLocaleString()}
                        </div>
                      ) : (
                        <div className="text-[10px] text-warning">Appraisal pending</div>
                      )}
                    </div>
                  </div>

                  {instance && (
                    <div className="space-y-1">
                      <ApprovalProgress
                        steps={eligibleSteps.map((step) => ({
                          stepNo: step.stepNo,
                          label: step.approverRole.roleName,
                        }))}
                        currentStep={instance.currentStep}
                        status={instance.status || statement.status}
                        actions={instance.actions}
                      />
                      {instance.actions.length > 0 && (
                        <p className="text-[10px] text-text-2">
                          {instance.actions.length} approval{instance.actions.length === 1 ? '' : 's'} recorded
                        </p>
                      )}
                    </div>
                  )}

                  {statement.isSpecialTaskforce && <p>Special task force ? 2? payment</p>}
                  {statement.isDisqualified && <p>Disqualified ? {statement.disqualificationReason}</p>}
                  {canApprove && (role?.hierarchyLevel ?? 0)>=3 && role?.id!==statement.employeeId && ['SUBMITTED','UNDER_REVIEW'].includes(statement.status) && <details><summary>Statement adjustments</summary><form className="grid gap-2" onSubmit={async e=>{
                    e.preventDefault();const f=new FormData(e.currentTarget);setSaving(true);setError(null);setFeedback(null);
                    try{await projectData('/incentives/'+statement.id+'/adjustment',{action:f.get('action'),reason:f.get('reason')},'PATCH');setFeedback('Statement adjustment recorded.');await loadStatements()}catch(e:any){setError(e.message)}finally{setSaving(false)}
                  }}><label>Decision <select name="action"><option value="DISQUALIFY">Disqualify and set payable to zero</option>{role?.roleName==='MANAGING_DIRECTOR' && <option value={statement.isSpecialTaskforce?'REMOVE_TASKFORCE':'ASSIGN_TASKFORCE'}>{statement.isSpecialTaskforce?'Remove task force membership (1?)':'Approve special task force membership (2?)'}</option>}</select></label>
                  <label>Decision reason and verification reference <textarea required name="reason"/></label><button disabled={saving}>Confirm adjustment</button></form></details>}
                  <button type="button" className="underline" onClick={()=>printRecord('/export/incentive/'+statement.id+'/pdf').catch(e=>setError(e.message))}>Print statement</button>
                  {isAssignedApprover && (
                    <div className="grid gap-2 rounded-xl bg-bg p-3 md:grid-cols-[minmax(0,1fr)_160px_auto_auto]">
                      <input
                        aria-label={`Remarks for ${statement.employee.fullName}`}
                        value={remarks[statement.id] || ''}
                        onChange={(event) => setRemarks((current) => ({ ...current, [statement.id]: event.target.value }))}
                        placeholder={actionPlaceholder(statement.status)}
                        className="min-w-0 rounded-lg border border-border-strong p-2 text-xs"
                      />
                      {needsAppraisal ? (
                        <fieldset className="grid grid-cols-2 gap-2 md:col-span-3"><legend>Supervisor appraisal</legend>
                          {Object.entries(appraisalWeights).map(([key,weight]) => <label key={key} className="grid text-xs capitalize">{key === 'equipmentCare' ? 'Equipment care' : key} ({weight}%)
                            <input type="number" min="0" max="100" value={appraisalScores[statement.id]?.[key] ?? ''} className="rounded border p-2"
                              onChange={event => { const value = event.target.value; setAppraisalScores(current => ({...current, [statement.id]: {...current[statement.id], [key]: value}})); }} />
                          </label>)}
                        </fieldset>
                      ) : (
                        <span className="self-center text-[10px] text-text-2">
                          {isFinalStep ? 'Final approval step' : 'Approval advances to next role'}
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleAction(statement, 'APPROVE')}
                        className="inline-flex items-center justify-center gap-1 rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-on-brand disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleAction(statement, 'REJECT')}
                        className="inline-flex items-center justify-center gap-1 rounded-lg border border-border-strong px-3 py-2 text-xs font-semibold text-danger disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Reject
                      </button>
                    </div>
                  )}
                  {canRecordPayment && statement.status === 'APPROVED' && (
                    <div className="flex flex-col gap-2 rounded-xl border border-border-strong bg-surface-2 p-3 sm:flex-row">
                      <input
                        aria-label={`Payment reference for ${statement.employee.fullName}`}
                        value={paymentRefs[statement.id] || ''}
                        onChange={(event) => setPaymentRefs((current) => ({ ...current, [statement.id]: event.target.value }))}
                        placeholder="Bank or payroll reference"
                        className="min-w-0 flex-1 rounded-lg border border-border-strong bg-surface-1 p-2 text-xs"
                      />
                      <button
                        type="button"
                        disabled={saving || !paymentRefs[statement.id]?.trim()}
                        onClick={() => handlePayment(statement)}
                        className="inline-flex items-center justify-center gap-1 rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-on-brand disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" /> Record payment
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
      {pendingConfirmation && (
        <ModalOverlay className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4">
          <section role="alertdialog" aria-modal="true" aria-labelledby="incentive-confirmation-title" className="w-full max-w-md rounded-xl border border-border-subtle bg-surface-1 p-5 shadow-xl">
            <h3 id="incentive-confirmation-title" className="text-base font-semibold text-brand">
              {pendingConfirmation.action === 'PAYMENT' ? 'Confirm incentive payment' : `Confirm statement ${pendingConfirmation.action.toLowerCase()}`}
            </h3>
            <p className="mt-2 text-sm text-text-2">
              {pendingConfirmation.action === 'PAYMENT'
                ? `Record ETB ${pendingConfirmation.statement.totalPayable.toLocaleString()} as paid for ${pendingConfirmation.statement.employee.fullName}? Project ${pendingConfirmation.statement.project?.projectCode || pendingConfirmation.statement.projectId}, ${periodLabel(pendingConfirmation.statement.periodMonth, pendingConfirmation.statement.periodYear)}, reference ${paymentRefs[pendingConfirmation.statement.id]}. This closes the statement.`
                : pendingConfirmation.action === 'REJECT'
                  ? `Reject the incentive statement for ${pendingConfirmation.statement.employee.fullName} and return it to the requester?`
                  : `Approve the incentive statement for ${pendingConfirmation.statement.employee.fullName} and advance it to the next workflow step?`}
            </p>
            {error && <p role="alert" className="mt-3 rounded-lg border border-danger/30 bg-danger/5 p-2 text-xs text-danger">{error}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" disabled={saving} onClick={() => setPendingConfirmation(null)} className="rounded-lg border border-border-strong px-3 py-2 text-xs font-semibold text-text-1 disabled:opacity-50">Cancel</button>
              <button type="button" disabled={saving} onClick={() => pendingConfirmation.action === 'PAYMENT' ? void handlePayment(pendingConfirmation.statement, true) : void handleAction(pendingConfirmation.statement, pendingConfirmation.action, true)} className={`rounded-lg px-3 py-2 text-xs font-semibold text-on-brand disabled:opacity-50 ${pendingConfirmation.action === 'REJECT' ? 'bg-danger' : 'bg-brand'}`}>
                {saving ? 'Processing…' : pendingConfirmation.action === 'PAYMENT' ? 'Record payment' : pendingConfirmation.action === 'APPROVE' ? 'Confirm approval' : 'Confirm rejection'}
              </button>
            </div>
          </section>
        </ModalOverlay>
      )}
    </div>
  );
}

function actionPlaceholder(status: string) {
  return status === 'SUBMITTED' ? 'Optional note for this approval' : 'Approval or rejection note';
}
