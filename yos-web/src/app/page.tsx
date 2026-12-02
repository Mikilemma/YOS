'use client';
import ModalOverlay from '../components/ModalOverlay';

import React, { useState, useEffect } from 'react';
import Image from 'next/image';
import ThemeToggle from '../components/ThemeToggle';
import {
  Building2,
  HardHat,
  Wrench,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  Award,
  Layers,
  Calendar,
  Clock,
  ArrowUpRight,
  TrendingUp,
  Truck,
  Fuel,
  Users,
  Search,
  PlusCircle,
  FileText,
  DollarSign,
  ChevronRight,
  ShieldAlert,
  Send,
  Zap,
  Download,
  Printer,
  BarChart3,
  RefreshCw,
  Sliders,
  Check,
  X,
  Wifi,
  WifiOff,
  LogOut,
  FolderPlus,
  ChevronDown,
  Hammer,
  ClipboardList,
  Settings,
  Warehouse,
  Activity,
  UserCog,
  Menu,
  ChevronLeft,
  Briefcase,
  SlidersHorizontal,
  Bell,
  Camera,
  Paperclip,
  RotateCcw,
  KeyRound,
} from 'lucide-react';
import GeotechnicalModule from '../components/GeotechnicalModule';
import StoreInventoryModule from '../components/StoreInventoryModule';
import UserManagementModule, { type UserManagementSubTab } from '../components/UserManagementModule';
import IncentiveManagementModule from '../components/IncentiveManagementModule';
import DiaryCatalog from '../components/DiaryCatalog';
import DailyReportModule from '../components/DailyReportModule';
import DashboardInsights from '../components/DashboardInsights';
import PresentationWalkthrough from '../components/PresentationWalkthrough';
import LoginPage from '../components/LoginPage';
import { useAuth } from '../lib/authContext';
import {
  fetchProjects,
  fetchFleet,
  fetchRequests,
  processRequestAction,
  fetchPeriodTurnover,
  fetchPlanningWBS,
  fetchBudget,
  fetchRecentReports,
  fetchPeriodTurnoverWorkbook,
  fetchTurnoverRates,
  saveTurnoverRate,
  fetchTurnoverExpenses,
  saveTurnoverExpense,
  fetchMaintenanceOverview,
  fetchJobCards,
  fetchFleetMechanics,
  createJobCard,
  updateJobCardStatus,
  createNewProject,
  fetchAuditLogs,
  triggerDatabaseBackup,
  fetchDatabaseBackups,
  changeMyPassword,
} from '../lib/api';
import {
  getOfflineReportsQueue,
  syncOfflineReportsQueue,
  QueuedDailyReport,
} from '../lib/offlineQueue';

export default function YOSDashboard() {
  const [currentTab, updateTab] = useState('executive');
  const setCurrentTab = (tab: string) => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('tab') !== tab) {
      url.searchParams.set('tab', tab);
      window.history.pushState(null, '', url);
    }
    updateTab(tab);
  };
  const [apiConnected, setApiConnected] = useState(false);
  const [loading, setLoading] = useState(false);

  // Connectivity & Offline Queue State
  const [isOnline, setIsOnline] = useState(true);
  const [offlineQueue, setOfflineQueue] = useState<QueuedDailyReport[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [approvalConfirmation, setApprovalConfirmation] = useState<{ reqId: string; action: 'APPROVE' | 'REJECT' } | null>(null);
  const [approvalRemarks, setApprovalRemarks] = useState('');
  const [isProcessingApproval, setIsProcessingApproval] = useState(false);

  // Multi-Project Portfolio States
  const [projects, setProjects] = useState<any[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [diaryDirty, setDiaryDirty] = useState(false);
  const [switchTo, setSwitchTo] = useState('');
  const changeSite = (id: string) => {
    if (activeTab === 'daily_report' && diaryDirty && id !== selectedProjectId) setSwitchTo(id);
    else setSelectedProjectId(id);
  };
  const [showNewProjectModal, setShowNewProjectModal] = useState(false);
  const [newProjectForm, setNewProjectForm] = useState({
    projectCode: '',
    projectName: '',
    clientName: '',
    contractAmount: 0,
    locationAddress: '',
    startDate: '',
    endDate: '',
  });

  const { role, isAuthenticated, login, logout, can, permissionsReady, permissionError } = useAuth();
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [adminSubTab, setAdminSubTab] = useState<UserManagementSubTab>('users');
  const [expandedNavSections, setExpandedNavSections] = useState<Record<string, boolean>>({});
  const [expandedNavItems, setExpandedNavItems] = useState<Record<string, boolean>>({});
  // Flat navigation opens dashboard panels with ?tab=<panel id>; unknown or
  // unauthorized ids fall back through activeTab, which also maps legacy civil links.
  useEffect(() => {
    const restore = () => updateTab(new URLSearchParams(window.location.search).get('tab') || 'executive');
    restore();
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, []);
  const [showPresentationWalkthrough, setShowPresentationWalkthrough] = useState(false);
  const activeRole = role
    ? {
        id: role.id,
        username: role.username,
        name: role.name,
        level: role.hierarchyLevel ?? role.level,
        wing: role.wing,
        title: role.roleName,
      }
    : { id: '', username: '', name: 'Loading user', level: 1, wing: 'CIVIL', title: '' };

  // Fleet & Workshop Job Cards State
  const [fleetList, setFleetList] = useState<any[]>([]);
  const [fleetViewMode, setFleetViewMode] = useState<'machinery' | 'maintenance'>('machinery');
  const [maintenanceList, setMaintenanceList] = useState<any[]>([]);
  const [jobCards, setJobCards] = useState<any[]>([]);
  const [fleetMechanics, setFleetMechanics] = useState<Array<{ id: string; fullName: string }>>([]);
  const [showJobCardModal, setShowJobCardModal] = useState(false);
  const [jobCardCompletionId, setJobCardCompletionId] = useState<string | null>(null);
  const [jobCardWorkDone, setJobCardWorkDone] = useState('');
  const [isUpdatingJobCard, setIsUpdatingJobCard] = useState(false);
  const [newJobCardForm, setNewJobCardForm] = useState({
    equipmentCode: '',
    serviceType: 'PREVENTIVE_250H',
    reportedIssue: '',
    assignedMechanicId: '',
    currentHours: 0,
    laborHours: 0,
    totalCost: 0,
  });

  // Project Execution Data States
  const [requisitions, setRequisitions] = useState<any[]>([]);
  const [turnoverData, setTurnoverData] = useState<any>(null);
  const [reportingDate, setReportingDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [turnoverPeriod, setTurnoverPeriod] = useState<'day' | 'week' | 'month' | 'year'>('week');
  const [turnoverRates, setTurnoverRates] = useState<any[]>([]);
  const [turnoverExpenses, setTurnoverExpenses] = useState<any[]>([]);
  const [editingTurnoverExpenseId, setEditingTurnoverExpenseId] = useState<string | null>(null);
  const [newTurnoverRate, setNewTurnoverRate] = useState({
    category: 'MANPOWER' as 'MANPOWER' | 'PRODUCTION' | 'CONSTRUCTION_MATERIAL' | 'CONSUMABLE',
    itemName: '',
    unit: '',
    rateEtb: '',
  });
  const [newTurnoverExpense, setNewTurnoverExpense] = useState({
    category: 'SUBCONTRACT' as 'SUBCONTRACT' | 'ACCOMMODATION' | 'PETTY_CASH' | 'OTHER' | 'MOBILIZATION',
    amount: '',
    referenceNo: '',
    description: '',
    expenseDate: new Date().toISOString().slice(0, 10),
  });
  const [creating, setCreating] = useState(false);
  const [creationError, setCreationError] = useState('');
  const [generalFailures, setGeneralFailures] = useState<Array<{panel:string; name:string}>>([]);
  const [projectFailures, setProjectFailures] = useState<Array<{panel:string; name:string}>>([]);
  const projectLoad = React.useRef(0);
  const [wbsActivities, setWbsActivities] = useState<any[]>([]);
  const [budgetData, setBudgetData] = useState<any>(null);
  const [recentReports, setRecentReports] = useState<any[]>([]);
  // Audit Trail & Database Backups States
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [backupsList, setBackupsList] = useState<any[]>([]);
  const [auditFilter, setAuditFilter] = useState<string>('ALL');
  const [expandedAuditId, setExpandedAuditId] = useState<string | null>(null);
  const [isBackingUp, setIsBackingUp] = useState(false);

  // Module 04: New Requisition Modal State (ToR pp. 17-18)
  const [showNewReqModal, setShowNewReqModal] = useState(false);
  const [newReqForm, setNewReqForm] = useState({
    category: 'MATERIAL',
    itemDescription: '',
    quantity: 1,
    unit: '',
    estimatedUnitCost: 0,
    justification: '',
    isUrgent: false,
    requiredDate: new Date(Date.now() + 5 * 86400000).toISOString().split('T')[0],
  });

  // ToR Notification Center State (Mockups pp. 43-46)
  const [showNotifications, setShowNotifications] = useState(false);
  const [notificationsList, setNotificationsList] = useState<any[]>([]);

  // Module 02: WBS Milestone Modal State (ToR pp. 13-14)
  const [showAddWbsModal, setShowAddWbsModal] = useState(false);
  const [wbsForm, setWbsForm] = useState({
    code: '',
    name: '',
    category: '',
    unit: '',
    plannedQty: 0,
    startDate: '',
    endDate: '',
  });

  // Module 03: Budget Revision Modal State (ToR p. 15, Mockup p. 44)
  const [showBudgetRevModal, setShowBudgetRevModal] = useState(false);
  const [budgetRevForm, setBudgetRevForm] = useState({
    category: 'MATERIALS',
    proposedAmount: 0,
    currentAmount: 0,
    justification: '',
  });

  // Module 01: Site Photos & HSE Observations (ToR Mockup p. 43)
  const [sitePhotos, setSitePhotos] = useState<string[]>([]);
  const [dailyHse, setDailyHse] = useState({
    safetyObservation: '',
    qualityInspection: '',
    groundCondition: '',
    delayCauses: '',
  });

  // Initialize Network Listeners & Load Data
  useEffect(() => {
    setIsOnline(navigator.onLine);
    setOfflineQueue(getOfflineReportsQueue());

    const handleOnline = () => {
      setIsOnline(true);
      triggerAutoSync();
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Reload project-specific data when selected project changes
  useEffect(() => {
    if (selectedProjectId && isAuthenticated && permissionsReady && !permissionError) {
      loadProjectSpecificData(selectedProjectId);
    }
  }, [selectedProjectId, isAuthenticated, permissionsReady, permissionError, reportingDate, turnoverPeriod]);

  // Load all core data
  const loadData = async () => {
    if (!isAuthenticated || !permissionsReady || permissionError) return;
    const failures: Array<{panel:string; name:string}> = [];
    setLoading(true);
    try {
      // 1. Projects
      const canListProjects =
        can('module.executive.view') ||
        can('module.civil.view') ||
        can('module.daily_report.view') ||
        can('module.daily_report.create') ||
        can('module.daily_report.submit');
      const projRes = canListProjects ? await fetchProjects() : { projects: [] };
      const availableProjects = projRes.projects || [];
      setProjects(availableProjects);
      if (!selectedProjectId && availableProjects.length > 0) {
        setSelectedProjectId(availableProjects[0].id);
      } else if (selectedProjectId && !availableProjects.some((project: any) => project.id === selectedProjectId)) {
        setSelectedProjectId(availableProjects[0]?.id || '');
      }

      // 2. Fleet Telemetry & Maintenance
      const [fleetRes, maintRes, jcRes, mechanicsRes] = await Promise.all([
        can('module.fleet.view') ? fetchFleet().catch((err) => {
          console.warn('Fleet data unavailable:', err);
          failures.push({ panel: 'fleet', name: 'Fleet data' });
          return { fleet: [] };
        }) : Promise.resolve({ fleet: [] }),
        can('module.fleet.view') ? fetchMaintenanceOverview().catch((err) => {
          console.warn('Fleet maintenance unavailable:', err);
          failures.push({ panel: 'fleet', name: 'Fleet maintenance' });
          return { maintenance: [] };
        }) : Promise.resolve({ maintenance: [] }),
        can('module.fleet.view') ? fetchJobCards().catch((err) => {
          console.warn('Job cards unavailable:', err);
          failures.push({ panel: 'fleet', name: 'Workshop job cards' });
          return { jobCards: [] };
        }) : Promise.resolve({ jobCards: [] }),
        can('module.fleet.view') ? fetchFleetMechanics().catch((err) => {
          console.warn('Mechanical staff unavailable:', err);
          failures.push({ panel: 'fleet', name: 'Workshop staff' });
          return { mechanics: [] };
        }) : Promise.resolve({ mechanics: [] }),
      ]);
      if (fleetRes.fleet) setFleetList(fleetRes.fleet);
      if (maintRes.maintenance) setMaintenanceList(maintRes.maintenance);
      if (jcRes.jobCards) setJobCards(jcRes.jobCards);
      if (mechanicsRes.mechanics) {
        setFleetMechanics(mechanicsRes.mechanics);
        setNewJobCardForm((current) => ({
          ...current,
          assignedMechanicId: current.assignedMechanicId || mechanicsRes.mechanics[0]?.id || '',
        }));
      }

      // 3. Requests
      const reqRes = can('module.approvals.view')
        ? await fetchRequests().catch((err) => {
            console.warn('Request data unavailable:', err);
            failures.push({ panel: 'approvals', name: 'Requisitions' });
            return { requests: [] };
          })
        : { requests: [] };
      setRequisitions(reqRes.requests || []);

      // 4. Recent Reports
      const repRes = can('module.daily_report.view')
        ? await fetchRecentReports(selectedProjectId).catch((err) => {
            console.warn('Daily reports unavailable:', err);
            failures.push({ panel: 'daily_report', name: 'Daily reports' });
            return { reports: [] };
          })
        : { reports: [] };
      if (repRes.reports) setRecentReports(repRes.reports);

      // 5. Audit Logs & Database Backups
      const [auditRes, backupsRes] = await Promise.all([
        can('module.audit.view') ? fetchAuditLogs(40).catch((err) => {
          console.warn('Audit logs unavailable:', err);
          failures.push({ panel: 'audit', name: 'Audit logs' });
          return { logs: [] };
        }) : Promise.resolve({ logs: [] }),
        can('module.audit.view') ? fetchDatabaseBackups().catch((err) => {
          console.warn('Database backup list unavailable:', err);
          failures.push({ panel: 'audit', name: 'Backup history' });
          return { backups: [] };
        }) : Promise.resolve({ backups: [] }),
      ]);
      if (auditRes.logs) setAuditLogs(auditRes.logs);
      if (backupsRes.backups) setBackupsList(backupsRes.backups);

      setGeneralFailures(failures);
      setApiConnected(true);
    } catch (err) {
      console.error('Failed to load system data:', err);
      setApiConnected(false);
      setActionError(err instanceof Error ? `Could not load system data: ${err.message}` : 'Could not load system data. Retry or contact support.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isAuthenticated && permissionsReady && !permissionError) {
      loadData();
    }
  }, [isAuthenticated, permissionsReady, permissionError]);

  const loadProjectSpecificData = async (projId: string) => {
    const failures: Array<{panel:string; name:string}> = [];
    const sequence = ++projectLoad.current;
    setTurnoverData(null);
    try {
      const [wbsRes, bgRes, toRes, reportsRes, ratesRes, expensesRes] = await Promise.all([
        can('module.planning.view') ? fetchPlanningWBS(projId).catch((err) => {
          console.warn('Planning activities unavailable:', err);
          failures.push({ panel: 'planning', name: 'Planning activities' });
          return { activities: [] };
        }) : Promise.resolve({ activities: [] }),
        can('module.budget.view') ? fetchBudget(projId).catch((err) => {
          console.warn('Budget data unavailable:', err);
          failures.push({ panel: 'budget', name: 'Budget data' });
          return { budget: null };
        }) : Promise.resolve({ budget: null }),
        can('module.turnover.view') ? fetchPeriodTurnover(projId, turnoverPeriod, reportingDate).catch((err) => {
          console.warn('Turnover data unavailable:', err);
          failures.push({ panel: 'turnover', name: 'Turnover report' });
          return { turnover: null };
        }) : Promise.resolve({ turnover: null }),
        can('module.daily_report.view') ? fetchRecentReports(projId).catch((err) => {
          console.warn('Daily reports unavailable:', err);
          failures.push({ panel: 'daily_report', name: 'Daily reports' });
          return { reports: [] };
        }) : Promise.resolve({ reports: [] }),
        can('module.turnover.view') ? fetchTurnoverRates(projId).catch((err) => {
          console.warn('Turnover rates unavailable:', err);
          failures.push({ panel: 'turnover', name: 'Turnover rate card' });
          return { rates: [] };
        }) : Promise.resolve({ rates: [] }),
        can('module.turnover.view') ? fetchTurnoverExpenses(projId, turnoverPeriod, reportingDate).catch((err) => {
          console.warn('Turnover expenses unavailable:', err);
          failures.push({ panel: 'turnover', name: 'Turnover expenses' });
          return { expenses: [] };
        }) : Promise.resolve({ expenses: [] }),
      ]);
      if (sequence !== projectLoad.current) return;
      setProjectFailures(failures);
      setWbsActivities(wbsRes.activities || []);
      setBudgetData(bgRes.budget || null);
      setTurnoverData(toRes.turnover || null);
      setTurnoverRates(ratesRes.rates || []);
      setTurnoverExpenses(expensesRes.expenses || []);
      setRecentReports(reportsRes.reports || []);
    } catch (e) {
      console.warn('Error loading project specific details:', e);
    }
  };

  // Sync Offline Queue
  const triggerAutoSync = async () => {
    setIsSyncing(true);
    try {
      const { successCount, failCount, remainingQueue } = await syncOfflineReportsQueue();
      setOfflineQueue(remainingQueue);
      if (failCount > 0) setActionError(`${failCount} offline report${failCount === 1 ? '' : 's'} could not sync and remain queued for retry.`);
      if (successCount === 0 && failCount === 0) setSyncMessage('No offline reports were waiting to sync.');
      if (successCount > 0) {
        setSyncMessage(`✓ Synced ${successCount} offline site diaries to YOS database!`);
        setTimeout(() => setSyncMessage(null), 5000);
        loadData();
      }
    } catch (e) {
      console.error('Sync error:', e);
      setActionError(e instanceof Error ? e.message : 'Offline report sync failed. The queued reports remain saved on this device.');
    } finally {
      setIsSyncing(false);
    }
  };

  // Handle Create Project
  const handleCreateProjectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;
    setCreating(true);
    setCreationError('');
    try {
      const res = await createNewProject(newProjectForm);
      setProjects((prev) => [res.project, ...prev]);
      setSelectedProjectId(res.project.id);
      setShowNewProjectModal(false);
      setSyncMessage(`✓ Project "${res.project.projectName}" registered successfully!`);
      setTimeout(() => setSyncMessage(null), 5000);
    } catch (err: any) {
      setCreationError(err.message);
    } finally {
      setCreating(false);
    }
  };

  // Handle Create Job Card
  const handleCreateJobCardSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;
    setCreating(true);
    setCreationError('');
    try {
      const res = await createJobCard(newJobCardForm);
      setJobCards((prev) => [res.jobCard, ...prev]);
      setShowJobCardModal(false);
      setSyncMessage(`✓ Workshop Job Card ${res.jobCard.jobNumber} opened!`);
      setTimeout(() => setSyncMessage(null), 5000);
    } catch (err: any) {
      setCreationError(err.message);
    } finally {
      setCreating(false);
    }
  };

  // Handle Sign-off Job Card
  const handleJobCardStatus = async (id: string, status: 'IN_PROGRESS' | 'AWAITING_PARTS' | 'COMPLETED') => {
    if (status === 'COMPLETED') {
      setJobCardCompletionId(id);
      setJobCardWorkDone('');
      return;
    }
    try {
      const res = await updateJobCardStatus(id, status);
      setJobCards((prev) => prev.map((c) => (c.id === id ? res.jobCard : c)));
      setSyncMessage(`Job Card moved to ${status}.`);
      setTimeout(() => setSyncMessage(null), 4000);
    } catch (err: any) {
      setActionError(`Job card update failed: ${err.message}`);
    }
  };

  const confirmJobCardCompletion = async () => {
    if (!jobCardCompletionId || !jobCardWorkDone.trim() || isUpdatingJobCard) return;
    setIsUpdatingJobCard(true);
    setActionError(null);
    try {
      const res = await updateJobCardStatus(jobCardCompletionId, 'COMPLETED', { workDone: jobCardWorkDone.trim() });
      setJobCards((prev) => prev.map((card) => card.id === jobCardCompletionId ? res.jobCard : card));
      setJobCardCompletionId(null);
      setJobCardWorkDone('');
      setSyncMessage('Job card completed and signed off successfully.');
      setTimeout(() => setSyncMessage(null), 4000);
    } catch (err: any) {
      setActionError(`Job card sign-off failed: ${err.message}`);
    } finally {
      setIsUpdatingJobCard(false);
    }
  };

  // Handle Trigger Database Backup Snapshot
  const handleTriggerBackup = async () => {
    setIsBackingUp(true);
    try {
      const res = await triggerDatabaseBackup();
      setBackupsList((prev) => [res.backup, ...prev]);
      setSyncMessage(`✓ Immediate Database Snapshot created: ${res.backup.fileName} (${res.backup.sizeKb})`);
      setTimeout(() => setSyncMessage(null), 5000);
      const auditRes = await fetchAuditLogs(40).catch(() => {
        setActionError('Snapshot created. Refresh the audit history to see its entry.');
        return { logs: null };
      });
      if (auditRes.logs) setAuditLogs(auditRes.logs);
    } catch (err: any) {
      setActionError(`Backup failed: ${err.message}`);
    } finally {
      setIsBackingUp(false);
    }
  };

  const handleTurnoverExport = async () => {
    try {
      const workbook = await fetchPeriodTurnoverWorkbook(selectedProjectId, turnoverPeriod, reportingDate);
      const url = window.URL.createObjectURL(workbook);
      const link = document.createElement('a');
      link.href = url;
      link.download = `YOS_Turnover_${turnoverPeriod}_${reportingDate}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Failed to export turnover report');
    }
  };

  const handleSaveTurnoverRate = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      await saveTurnoverRate(selectedProjectId, {
        category: newTurnoverRate.category,
        itemName: newTurnoverRate.itemName.trim(),
        unit: newTurnoverRate.unit.trim(),
        rateEtb: Number(newTurnoverRate.rateEtb),
      });
      const [ratesResult, turnoverResult] = await Promise.all([
        fetchTurnoverRates(selectedProjectId),
        fetchPeriodTurnover(selectedProjectId, turnoverPeriod, reportingDate),
      ]);
      setTurnoverRates(ratesResult.rates || []);
      setTurnoverData(turnoverResult.turnover || null);
      setNewTurnoverRate((previous) => ({ ...previous, itemName: '', unit: '', rateEtb: '' }));
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Failed to save turnover rate');
    }
  };

  const handleSaveTurnoverExpense = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      await saveTurnoverExpense(selectedProjectId, {
        ...(editingTurnoverExpenseId ? { expenseId: editingTurnoverExpenseId } : {}),
        category: newTurnoverExpense.category,
        amount: Number(newTurnoverExpense.amount),
        referenceNo: newTurnoverExpense.referenceNo.trim(),
        description: newTurnoverExpense.description.trim(),
        expenseDate: newTurnoverExpense.expenseDate,
      });
      const [expensesResult, turnoverResult] = await Promise.all([
        fetchTurnoverExpenses(selectedProjectId, turnoverPeriod, reportingDate),
        fetchPeriodTurnover(selectedProjectId, turnoverPeriod, reportingDate),
      ]);
      setTurnoverExpenses(expensesResult.expenses || []);
      setTurnoverData(turnoverResult.turnover || null);
      setEditingTurnoverExpenseId(null);
      setNewTurnoverExpense({
        category: 'SUBCONTRACT',
        amount: '',
        referenceNo: '',
        description: '',
        expenseDate: reportingDate,
      });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Failed to save turnover expense');
    }
  };

  // Handle Requisition Approval
  const handleApprovalAction = async (reqId: string, action: 'APPROVE' | 'REJECT', remarks = '') => {
    if (!can('module.approvals.approve')) {
      setActionError(`Access denied: ${activeRole.name} does not have requisition approval permission.`);
      return;
    }
    if (action === 'REJECT' && !remarks.trim()) {
      setActionError('Enter a reason before rejecting this requisition.');
      return;
    }
    if (isProcessingApproval) return;
    setIsProcessingApproval(true);
    setActionError(null);
    try {
      const { request } = await processRequestAction(reqId, action, remarks.trim() || `Approved by ${activeRole.name} via YOS Portal`);
      setRequisitions((prev) =>
        prev.map((r) =>
          r.id === reqId
            ? { ...r, ...request }
            : r
        )
      );
      setApprovalConfirmation(null);
      setApprovalRemarks('');
      setSyncMessage(`Decision recorded. Requisition status: ${request.currentStatus.replace(/_/g, ' ')}.`);
      setTimeout(() => setSyncMessage(null), 5000);
    } catch (err: any) {
      setActionError(`Requisition ${action.toLowerCase()} failed: ${err.message}`);
    } finally {
      setIsProcessingApproval(false);
    }
  };

  const activeProject = projects.find((p) => p.id === selectedProjectId) || projects[0] || { id: '', projectCode: '', projectName: 'No project selected', clientName: '', contractAmount: null, status: '' };

  const totalPortfolioSum = projects.reduce((acc, p) => acc + (p.contractAmount || 0), 0);
  const dashboardActivities = wbsActivities;
  const dashboardBudgetCategories = Array.isArray(budgetData?.categories) ? budgetData.categories : [];

  const handleChangePassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setPasswordError('The new passwords do not match.');
      return;
    }
    setPasswordSaving(true);
    try {
      await changeMyPassword(passwordForm.currentPassword, passwordForm.newPassword);
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setPasswordSuccess('Your password has been changed.');
    } catch (error: any) {
      setPasswordError(error.message || 'Unable to change password.');
    } finally {
      setPasswordSaving(false);
    }
  };

  const closePasswordModal = () => {
    setShowPasswordModal(false);
    setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    setPasswordError(null);
    setPasswordSuccess(null);
  };

  // If user is not authenticated, render the dedicated Full-Page Login Screen with 1-Click Demo Accounts
  if (!isAuthenticated) {
    return (
      <LoginPage
        onLoginSuccess={(user, token) => {
          login(token, user);
          localStorage.setItem('yos_jwt_token', token);
          localStorage.setItem('yos_current_user', JSON.stringify(user));
          setCurrentTab('executive');
        }}
      />
    );
  }

  // --- PERMISSION-BASED NAVIGATION ---
  interface NavItem {
    id: string;
    name: string;
    icon: any;
    permissionKey: string;
    // Set when the module's API only serves COMPANY-scoped grants; a narrower
    // grant must not surface the workspace, or the panel opens with empty tables.
    scopeType?: 'COMPANY';
    // Extra key that also reveals the item when the primary permission is missing.
    // Civil Operations and the Daily Site Diary share one screen, so a role that
    // still only holds the old civil view keeps its way into that screen.
    altPermissionKey?: string;
    count?: number;
    badge?: number;
    children?: Array<{ id: string; name: string; permissionKey: string; scopeType?: 'COMPANY' }>;
  }

  const navSections: Array<{ group: string; icon: any; items: NavItem[] }> = [
    {
      group: 'Projects & Operations',
      icon: Building2,
      items: [
        { id: 'executive', name: 'Executive Dashboard', icon: TrendingUp, permissionKey: 'module.executive.view' },
        { id: 'planning', name: 'Planning & S-Curves', icon: Calendar, permissionKey: 'module.planning.view' },
        {
          id: 'daily_report',
          name: 'Daily Site Diary',
          icon: FileText,
          permissionKey: 'module.daily_report.view',
          altPermissionKey: 'module.civil.view',
        },
        { id: 'geotechnical', name: 'Geotechnical & Anchors', icon: Activity, permissionKey: 'module.geotechnical.view' },
      ],
    },
    {
      group: 'Fleet & Stores',
      icon: Wrench,
      items: [
        {
          id: 'fleet',
          name: 'Mechanical Fleet & PM',
          icon: Wrench,
          permissionKey: 'module.fleet.view',
          count: fleetList.length,
          children: [
            { id: 'machinery', name: 'Fleet Register', permissionKey: 'module.fleet.view' },
            { id: 'maintenance', name: 'Maintenance & Job Cards', permissionKey: 'module.fleet.view' },
          ],
        },
        { id: 'store', name: 'Store & Bin Cards', icon: Warehouse, permissionKey: 'module.store.view' },
      ],
    },
    {
      group: 'Finance & Requests',
      icon: DollarSign,
      items: [
        { id: 'budget', name: 'Budget & Cost Control', icon: DollarSign, permissionKey: 'module.budget.view' },
        { id: 'turnover', name: 'Turnover Reporting & Export', icon: FileSpreadsheet, permissionKey: 'module.turnover.view' },
        {
          id: 'approvals',
          name: 'Requisitions & Approvals',
          icon: CheckCircle2,
          permissionKey: 'module.approvals.view',
          badge: requisitions.filter(
            (r) => (r.currentStatus || r.status) === 'SUBMITTED' || (r.currentStatus || r.status) === 'UNDER_REVIEW'
          ).length,
        },
        { id: 'incentives', name: 'Incentive Calculator', icon: Award, permissionKey: 'module.incentives.view' },
      ],
    },
    {
      group: 'Administration',
      icon: Settings,
      items: [
        { id: 'audit', name: 'Audit & DB Backups', icon: ShieldAlert, permissionKey: 'module.audit.view' },
        {
          id: 'users',
          name: 'RBAC User Management',
          icon: UserCog,
          permissionKey: 'module.users.view',
          scopeType: 'COMPANY',
          children: [
            { id: 'users', name: 'Users Directory', permissionKey: 'module.users.view', scopeType: 'COMPANY' },
            { id: 'roles', name: 'Roles & Permissions', permissionKey: 'module.users.view', scopeType: 'COMPANY' },
            { id: 'limits', name: 'Approval Limits', permissionKey: 'module.users.view', scopeType: 'COMPANY' },
            { id: 'workflow', name: 'Report Workflow', permissionKey: 'module.approvals.configure', scopeType: 'COMPANY' },
            { id: 'incentiveWorkflow', name: 'Incentive Workflow', permissionKey: 'module.approvals.configure', scopeType: 'COMPANY' },
          ],
        },
      ],
    },
  ];

  const accessibleNavSections = navSections
    .map((section) => ({
      ...section,
      items: section.items
        .filter(
          (item) =>
            can(item.permissionKey, item.scopeType) ||
            (!!item.altPermissionKey && can(item.altPermissionKey, item.scopeType))
        )
        .map((item) => ({
          ...item,
          children: item.children?.filter((child) => can(child.permissionKey, child.scopeType)),
        })),
    }))
    .filter((section) => section.items.length > 0);
  const accessibleNavItems = accessibleNavSections.flatMap((section) => section.items);
  // Civil Operations is the same screen as the Daily Site Diary, so legacy ?tab=civil
  // and /civil links resolve to the one diary panel, in-app clicks included.
  const requestedTabId = currentTab === 'civil' ? 'daily_report' : currentTab;
  const activeTab = accessibleNavItems.some((item) => item.id === requestedTabId)
    ? requestedTabId
    : accessibleNavItems[0]?.id || '';
  const activeSectionGroup = accessibleNavSections.find((section) =>
    section.items.some((item) => item.id === activeTab)
  )?.group;
  const activeNavItem = accessibleNavItems.find((item) => item.id === activeTab);
  // A remembered sub-tab can stop being permitted (role change or narrower scope),
  // which previously left the administration panel rendering nothing.
  const accessibleAdminSubTabs = (accessibleNavItems.find((item) => item.id === 'users')?.children || []).map(
    (child) => child.id as UserManagementSubTab
  );
  const effectiveAdminSubTab: UserManagementSubTab = accessibleAdminSubTabs.includes(adminSubTab)
    ? adminSubTab
    : accessibleAdminSubTabs[0] ?? 'users';
  const activeNavChild = activeNavItem?.children?.find((child) =>
    activeTab === 'users' ? child.id === effectiveAdminSubTab : activeTab === 'fleet' ? child.id === fleetViewMode : false
  );
  const activePageTitle = activeNavChild?.name || activeNavItem?.name || 'YOS';
  const isSectionExpanded = (group: string) =>
    expandedNavSections[group] ?? activeSectionGroup === group;
  const isNavItemExpanded = (item: NavItem) => expandedNavItems[item.id] ?? activeTab === item.id;
  // Phone navigation sits in a bottom bar: four primary panels plus "More",
  // which opens the grouped drawer for every other section.
  const mobilePrimaryOrder = ['executive', 'daily_report', 'approvals', 'fleet'];
  const mobilePrimaryItems: NavItem[] = [];
  for (const id of mobilePrimaryOrder) {
    const item = accessibleNavItems.find((entry) => entry.id === id);
    if (item) mobilePrimaryItems.push(item);
  }
  for (const item of accessibleNavItems) {
    if (mobilePrimaryItems.length >= 4) break;
    if (!mobilePrimaryItems.some((existing) => existing.id === item.id)) mobilePrimaryItems.push(item);
  }
  const mobileShortNames: Record<string, string> = {
    executive: 'Dashboard',
    planning: 'Planning',
    daily_report: 'Site Diary',
    geotechnical: 'Geotech',
    fleet: 'Fleet',
    store: 'Store',
    budget: 'Budget',
    turnover: 'Turnover',
    approvals: 'Approvals',
    incentives: 'Incentives',
    audit: 'Audit',
    users: 'Admin',
  };
  const mobileLabel = (item: NavItem) => mobileShortNames[item.id] || item.name;

  const toggleNavSection = (group: string) => {
    const expanded = isSectionExpanded(group);
    setExpandedNavSections((sections) => ({ ...sections, [group]: !expanded }));
  };

  const handleNavItemClick = (item: NavItem, group: string) => {
    if (item.children?.length) {
      setExpandedNavItems((items) => ({ ...items, [item.id]: !isNavItemExpanded(item) }));
      setExpandedNavSections((sections) => ({ ...sections, [group]: true }));
      setSidebarCollapsed(false);
      return;
    }

    setCurrentTab(item.id);
    setMobileNavOpen(false);
    setExpandedNavSections((sections) => ({ ...sections, [group]: true }));
  };

  const handleSubNavClick = (item: NavItem, subItemId: string, group: string) => {
    setCurrentTab(item.id);
    setMobileNavOpen(false);
    if (item.id === 'users') {
      setAdminSubTab(subItemId as UserManagementSubTab);
    } else if (item.id === 'fleet') {
      setFleetViewMode(subItemId as 'machinery' | 'maintenance');
    }
    setExpandedNavItems((items) => ({ ...items, [item.id]: true }));
    setExpandedNavSections((sections) => ({ ...sections, [group]: true }));
  };

  return (
    <div className="flex min-h-dvh min-w-0 w-full overflow-hidden bg-bg font-sans">
      {mobileNavOpen && <button type="button" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} className="fixed inset-0 z-30 bg-black/40 md:hidden" />}
      {/* SIDEBAR NAVIGATION */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-72 flex-shrink-0 flex-col justify-between border-r border-border-subtle bg-surface-1 text-text-1 shadow-sm transition-transform duration-300 ${mobileNavOpen ? 'translate-x-0' : '-translate-x-full'} md:relative md:z-auto md:translate-x-0 ${sidebarCollapsed ? 'md:w-20' : 'md:w-64'}`}
      >
        <div className="overflow-y-auto flex-1">
          <div
            className={`flex items-center justify-between border-b border-border-subtle ${
              sidebarCollapsed ? 'p-2' : 'p-4'
            }`}
          >
            <div className="flex items-center gap-3 overflow-hidden">
              <Image src="/yafra-logo.jpg" alt="YAFRA Engineering Solutions" width={56} height={56} className="h-10 w-10 shrink-0 object-contain" />
              {!sidebarCollapsed && (
                <div className="truncate">
                  <h1 className="text-sm font-semibold  text-brand">YAFRA</h1>
                  <p className="text-[10px] font-semibold  r text-text-3">Operations</p>
                </div>
              )}
            </div>

            <button
              onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
              className="hidden rounded-lg p-1.5 text-text-3 transition-colors hover:bg-surface-2 hover:text-brand md:block"
              title={sidebarCollapsed ? 'Expand Navigation' : 'Collapse Navigation'}
              aria-label={sidebarCollapsed ? 'Expand navigation' : 'Collapse navigation'}
            >
              {sidebarCollapsed ? <Menu className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            </button>
          </div>

          <nav aria-label="Main navigation" className="space-y-3 p-3 text-xs font-medium">
            {accessibleNavSections.map((section, sectionIndex) => {
              const GroupIcon = section.icon;
              const expanded = isSectionExpanded(section.group);
              const groupId = `nav-group-${sectionIndex}`;

              return (
                <section key={section.group} className="space-y-1">
                  <button
                    type="button"
                    onClick={() => toggleNavSection(section.group)}
                    title={sidebarCollapsed ? section.group : undefined}
                    aria-label={`Toggle ${section.group} navigation`}
                    aria-expanded={expanded}
                    aria-controls={groupId}
                    className={`flex w-full items-center rounded-lg text-[10px] font-semibold  r text-text-3 transition-colors hover:bg-bg hover:text-brand ${
                      sidebarCollapsed ? 'justify-center py-2' : 'justify-between px-3 py-2'
                    }`}
                  >
                    {sidebarCollapsed ? (
                      <GroupIcon className="h-4 w-4" />
                    ) : (
                      <>
                        <span>{section.group}</span>
                        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${expanded ? '' : '-rotate-90'}`} />
                      </>
                    )}
                  </button>

                  <div id={groupId} hidden={!expanded} className="space-y-1">
                    {section.items.map((item) => {
                      const Icon = item.icon;
                      const isActive = activeTab === item.id;
                      const itemExpanded = isNavItemExpanded(item);

                      return (
                        <div key={item.id}>
                          <button
                            type="button"
                            onClick={() => handleNavItemClick(item, section.group)}
                            title={sidebarCollapsed ? item.name : undefined}
                            aria-current={isActive && !item.children?.length ? 'page' : undefined}
                            aria-expanded={item.children?.length ? itemExpanded : undefined}
                            className={`flex w-full items-center rounded-lg border-l-2 transition-colors ${
                              sidebarCollapsed ? 'justify-center px-2 py-2.5' : 'justify-between gap-2 px-3 py-2'
                            } ${
                              isActive
                                ? 'border-brand bg-surface-2 font-semibold text-brand'
                                : 'border-transparent text-text-2 hover:bg-bg hover:text-brand'
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2.5">
                              <Icon className="h-4 w-4 flex-shrink-0" />
                              {!sidebarCollapsed && <span className="truncate">{item.name}</span>}
                            </span>

                            {!sidebarCollapsed && item.badge !== undefined && (
                              <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold text-warning">
                                {item.badge}
                              </span>
                            )}

                            {!sidebarCollapsed && item.count !== undefined && (
                              <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold text-text-2">
                                {item.count}
                              </span>
                            )}

                            {!sidebarCollapsed && item.children?.length ? (
                              <ChevronDown
                                className={`h-3.5 w-3.5 flex-shrink-0 text-text-3 transition-transform ${
                                  itemExpanded ? '' : '-rotate-90'
                                }`}
                              />
                            ) : null}
                          </button>

                          {!sidebarCollapsed && item.children?.length && itemExpanded && (
                            <div className="ml-5 mt-1 space-y-1 border-l border-border-subtle pl-3">
                              {item.children.map((child) => {
                                const isChildActive =
                                  item.id === 'users'
                                    ? activeTab === 'users' && effectiveAdminSubTab === child.id
                                    : item.id === 'fleet' && activeTab === 'fleet' && fleetViewMode === child.id;

                                return (
                                  <button
                                    key={child.id}
                                    type="button"
                                    onClick={() => handleSubNavClick(item, child.id, section.group)}
                                    aria-current={isChildActive ? 'page' : undefined}
                                    className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[11px] transition-colors ${
                                      isChildActive
                                        ? 'bg-surface-2 font-semibold text-brand'
                                        : 'text-text-2 hover:bg-bg hover:text-brand'
                                    }`}
                                  >
                                    <span
                                      className={`h-1.5 w-1.5 flex-shrink-0 rounded-md ${
                                        isChildActive ? 'bg-brand' : 'bg-border-strong'
                                      }`}
                                    />
                                    <span className="truncate">{child.name}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </nav>
        </div>

        <div className="border-t border-border-subtle bg-bg p-3 text-xs">
          {!sidebarCollapsed ? (
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <UserCog className="h-4 w-4 flex-shrink-0 text-brand" />
                <span className="truncate font-semibold text-text-1">{activeRole.name}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[10px] text-text-2">
                  L{activeRole.level} · {activeRole.wing}
                </span>
                <span className="flex items-center gap-1 text-[10px] font-medium text-text-2">
                  {isOnline ? <Wifi className="h-3 w-3 text-brand" /> : <WifiOff className="h-3 w-3 text-danger" />}
                  {isOnline ? 'Online' : 'Offline'}
                </span>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2" title={`${activeRole.name} · ${isOnline ? 'Online' : 'Offline'}`}>
              <UserCog className="h-4 w-4 text-brand" />
              <span className={`h-2 w-2 rounded-md ${isOnline ? 'bg-brand' : 'bg-danger'}`} />
            </div>
          )}
        </div>
      </aside>

      {/* MAIN CONTENT AREA */}
      <div className="min-w-0 flex-1 flex flex-col overflow-hidden">
        {/* TOP APP BAR */}
        <header className="min-h-16 bg-surface-1 border-b border-border-subtle px-3 sm:px-6 py-2 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 shadow-sm flex-shrink-0">
          <div className="hidden min-w-0 flex-col lg:flex">
            <span className="text-[9px] font-semibold   text-text-3">
              YAFRA Operations Workspace
            </span>
            <span className="truncate text-sm font-semibold text-brand">{activePageTitle}</span>
          </div>

          {/* MULTI-PROJECT SWITCHER & QUICK ACTIONS */}
          <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
            <ThemeToggle />
            {/* Project Switcher Dropdown */}
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <span className="hidden text-xs font-medium text-text-2 md:inline">Project</span>
              <div className="relative min-w-0 flex-1">
                <select
                  value={selectedProjectId}
                  onChange={(e) => changeSite(e.target.value)}
                  aria-label="Active project"
                  className="w-full min-w-[120px] max-w-[220px] cursor-pointer rounded-lg border border-border-subtle bg-surface-1 px-2 py-1.5 text-xs font-semibold text-brand focus:outline-none focus:ring-2 focus:ring-brand sm:max-w-[300px] sm:px-3"
                >
                  <option value="">{projects.length ? 'Select project' : 'No projects available'}</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.projectCode} — {p.projectName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Register New Project Modal Trigger */}
            {can('module.civil.create') && <button
              onClick={() => { setCreationError(''); setShowNewProjectModal(true); }}
              className="hidden sm:flex p-1.5 rounded-lg bg-surface-2 hover:bg-surface-3 text-text-1 transition-colors items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5"
              title="Register New Geotechnical Project"
            >
              <FolderPlus className="w-3.5 h-3.5 text-brand" />
              <span className="hidden sm:inline">New Site</span>
            </button>}

            {/* Offline Sync Status Button */}
            {offlineQueue.length > 0 && (
              <button
                onClick={triggerAutoSync}
                disabled={isSyncing}
                className="bg-warning text-on-brand font-semibold text-xs px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 transition-opacity hover:opacity-90 shadow-sm"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                <span>Sync ({offlineQueue.length})</span>
              </button>
            )}

            {/* Refresh Live Data */}
            <button
              onClick={loadData}
              title="Refresh live data from backend"
              className="p-1.5 rounded-lg border border-border-subtle text-text-2 hover:bg-surface-2 transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>

            {/* Signed-in identity above account actions */}
            <div className="flex min-w-0 flex-col items-end gap-1 border-l border-border-subtle pl-2 sm:pl-3">
              <div className="flex max-w-44 items-center gap-1.5 truncate text-xs font-semibold text-brand sm:max-w-56" title={`${activeRole.name} (@${activeRole.username})`}>
                <UserCog className="h-3.5 w-3.5 shrink-0 text-brand" />
                <span className="truncate">{activeRole.name}</span>
                <span className="shrink-0 rounded bg-brand px-1.5 py-0.5 text-[10px] font-semibold text-on-brand">L{activeRole.level}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => { setShowPasswordModal(true); setPasswordError(null); setPasswordSuccess(null); }}
                  className="flex items-center gap-1 rounded-lg border border-border-strong bg-surface-2 px-2 py-1.5 text-xs font-semibold text-text-1 transition-colors hover:bg-selected"
                  title="Change password"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Change Password</span>
                </button>
                <button
                  onClick={logout}
                  className="flex items-center gap-1.5 rounded-lg border border-border-strong bg-surface-2 px-2.5 py-1.5 text-xs font-semibold text-danger transition-colors hover:bg-selected"
                  title="Sign Out to Dedicated Login Screen"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Sign Out</span>
                </button>
              </div>
            </div>
          </div>
        </header>

        {/* Global Sync Notification Banner */}
        {syncMessage && (
          <div className="bg-brand text-on-brand font-semibold text-xs py-2 px-6 flex justify-between items-center shadow-md animate-in fade-in">
            <span role="status">{syncMessage}</span>
            <button onClick={() => setSyncMessage(null)} className="text-on-brand hover:text-on-brand-muted">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {actionError && (
          <div role="alert" className="flex items-start justify-between gap-3 border-b border-danger/30 bg-danger/5 px-6 py-2 text-xs font-semibold text-danger">
            <span>{actionError}</span>
            <button type="button" onClick={() => setActionError(null)} aria-label="Dismiss error" className="shrink-0 underline">Dismiss</button>
          </div>
        )}

        {/* MAIN BODY CONTAINER */}
        <main className="min-w-0 flex-1 overflow-y-auto bg-bg p-3 pb-24 sm:p-6 md:pb-6">
          {!permissionsReady && (
            <div role="status" className="mb-4 rounded-lg border border-border-strong bg-surface-2 p-3 text-sm text-text-1">
              Loading your role permissions…
            </div>
          )}
          {permissionError && (
            <div role="alert" className="mb-4 rounded-lg border border-border-strong bg-surface-2 p-3 text-sm text-danger">
              Could not load your role permissions: {permissionError}. Sign out and sign in again, or contact an administrator.
            </div>
          )}
          {permissionsReady && !permissionError && accessibleNavItems.length === 0 && (
            <div role="alert" className="mb-4 rounded-lg border border-border-strong bg-surface-2 p-3 text-sm text-warning">
              Your role has no menu access yet. Ask an administrator to configure your permissions.
            </div>
          )}
          {[...generalFailures, ...projectFailures].filter(issue => activeTab === issue.panel || activeTab === "executive").map((issue,index) => <p key={issue.name + index} role="alert" className="mb-2 rounded-lg border p-3 text-danger">{issue.name} unavailable. <button className="underline" onClick={() => { void loadData(); if (selectedProjectId) void loadProjectSpecificData(selectedProjectId); }}>Retry loading</button></p>)}
          {/* TAB 1: EXECUTIVE DASHBOARD */}
          {activeTab === 'executive' && (
            <div className="space-y-6">
              {/* Header Title & Date Banner */}
              <div className="flex justify-between items-center bg-brand text-on-brand p-5 rounded-xl shadow-sm relative overflow-hidden">
                <div className="relative z-10">
                  <div className="flex items-center gap-2">
                    <span className="bg-on-brand-tint text-on-brand font-semibold px-2 py-0.5 rounded text-[10px]">
                      PORTFOLIO OVERVIEW
                    </span>
                    <span className="text-xs text-on-brand-muted font-semibold">
                      Total Secured Sites: {projects.length} Projects
                    </span>
                  </div>
                  <h3 className="text-xl font-semibold  mt-1">CENTRAL MANAGEMENT EXECUTIVE OVERVIEW</h3>
                  <p className="text-xs text-on-brand-muted mt-1">
                    Synchronized Operational Intelligence Across Civil Projects & Mechanical Heavy Drilling Fleet
                  </p>
                </div>
                <div className="relative z-10 text-right text-xs">
                  <span className="bg-on-brand-tint text-on-brand font-semibold px-2.5 py-1 rounded-md text-[10px]">
                    ● YOS v1.0 Production
                  </span>
                  <div className="text-on-brand-muted mt-1.5">
                    <strong>{new Date().toLocaleDateString()}</strong>
                  </div>
                  {(can('module.daily_report.view') || can('module.incentives.view')) && (
                    <button
                      type="button"
                      onClick={() => setShowPresentationWalkthrough(true)}
                      aria-haspopup="dialog"
                      className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-on-brand-muted bg-on-brand-tint px-3 py-1.5 text-[10px] font-semibold text-on-brand transition-colors hover:border-on-brand"
                    >
                      <ArrowUpRight className="h-3.5 w-3.5 text-on-brand" />
                      Presentation walkthrough
                    </button>
                  )}
                </div>
              </div>

              {/* 4 Stat Cards */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="bg-surface-1 p-4 rounded-xl border border-border-subtle shadow-sm border-t border-brand">
                  <div className="text-xs font-semibold text-text-2  r">Active Site Portfolio</div>
                  <div className="text-2xl font-semibold text-brand mt-1">
                    {projects.length} Projects Active
                  </div>
                  <div className="text-[11px] text-brand font-semibold mt-1">
                    Total: ETB {(totalPortfolioSum / 1000000).toFixed(1)}M
                  </div>
                </div>

                <div className="bg-surface-1 p-4 rounded-xl border border-border-subtle shadow-sm border-t border-brand">
                  <div className="text-xs font-semibold text-text-2  r">Active Project Value</div>
                  <div className="text-2xl font-semibold text-brand mt-1">
                    {activeProject.contractAmount == null ? 'N/A' : `ETB ${(activeProject.contractAmount / 1000000).toFixed(1)}M`}
                  </div>
                  <div className="text-[11px] text-brand font-semibold mt-1">
                    CPI: {budgetData?.costPerformanceIndex ?? 'N/A'} | SPI: {budgetData?.schedulePerformanceIndex ?? 'N/A'}
                  </div>
                </div>

                <div className="bg-surface-1 p-4 rounded-xl border border-border-subtle shadow-sm border-t border-brand">
                  <div className="text-xs font-semibold text-text-2  r">Heavy Drilling Fleet</div>
                  <div className="text-2xl font-semibold text-brand mt-1">
                    {fleetList.length ? `${fleetList.length} Assets` : 'No fleet records'}
                  </div>
                  <div className="text-[11px] text-text-2 font-semibold mt-1">
                    {fleetList.length ? `${fleetList.filter((item) => String(item.status || item.operationalStatus || '').toUpperCase().includes('OPERAT')).length} operating` : 'Fleet status unavailable'}
                  </div>
                </div>

                <div className="bg-surface-1 p-4 rounded-xl border border-border-subtle shadow-sm border-t border-border-strong">
                  <div className="text-xs font-semibold text-text-2  r">Pending Requisitions</div>
                  <div className="text-2xl font-semibold text-brand mt-1">
                    {requisitions.filter(
                      (r) => (r.currentStatus || r.status) === 'SUBMITTED' || (r.currentStatus || r.status) === 'UNDER_REVIEW'
                    ).length} Requisitions
                  </div>
                  <div className="text-[11px] text-warning font-semibold mt-1">Threshold Escalation Active</div>
                </div>
              </div>

              <DashboardInsights
                activities={dashboardActivities}
                budgetCategories={dashboardBudgetCategories}
                reports={recentReports}
                showProgress={can('module.planning.view')}
                showBudget={can('module.budget.view')}
                showApprovals={can('module.daily_report.view')}
              />

              {/* Multi-Project Portfolio Table */}
              <div className="bg-surface-1 rounded-xl border border-border-subtle shadow-sm overflow-hidden">
                <div className="p-4 border-b border-border-subtle flex justify-between items-center bg-bg">
                  <div>
                    <h4 className="font-semibold text-brand text-sm  r">
                      Secured Deep Foundation & Shoring Portfolio ({projects.length} Sites)
                    </h4>
                    <p className="text-xs text-text-2">Click any project to switch operational context</p>
                  </div>
                  {can('module.civil.create') && <button
                    onClick={() => { setCreationError(''); setShowNewProjectModal(true); }}
                    className="bg-brand text-on-brand font-semibold text-xs px-3 py-1.5 rounded-lg flex items-center gap-1.5 hover:bg-brand-hover transition-colors"
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    <span>Register New Site</span>
                  </button>}
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="bg-surface-2 text-text-2 font-semibold  text-[10px] border-b border-border-subtle">
                    <tr>
                      <th className="py-3 px-4">Code</th>
                      <th className="py-3 px-4">Project Name</th>
                      <th className="py-3 px-4">Client</th>
                      <th className="py-3 px-4">Contract Sum</th>
                      <th className="py-3 px-4">Site Location</th>
                      <th className="py-3 px-4">Duration</th>
                      <th className="py-3 px-4">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {projects.map((proj) => {
                      const isSelected = proj.id === selectedProjectId;
                      return (
                        <tr
                          key={proj.id}
                          onClick={() => setSelectedProjectId(proj.id)}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'bg-surface-2/70 font-semibold' : 'hover:bg-bg'
                          }`}
                        >
                          <td className="py-3 px-4 font-semibold text-brand flex items-center gap-2">
                            {isSelected && <span className="w-2 h-2 rounded-md bg-brand" />}
                            {proj.projectCode}
                          </td>
                          <td className="py-3 px-4 text-text-1">{proj.projectName}</td>
                          <td className="py-3 px-4 text-text-2">{proj.clientName}</td>
                          <td className="py-3 px-4 font-semibold text-brand">
                            ETB {proj.contractAmount?.toLocaleString()}
                          </td>
                          <td className="py-3 px-4 text-text-2">{proj.locationAddress}</td>
                          <td className="py-3 px-4 text-text-2">
                            {new Date(proj.startDate).toLocaleDateString()} — {new Date(proj.endDate).toLocaleDateString()}
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`text-[10px] font-semibold px-2 py-0.5 rounded ${
                                isSelected ? 'bg-brand text-on-brand' : 'bg-surface-3 text-text-1'
                              }`}
                            >
                              {isSelected ? 'Active Context' : 'Select'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Quick Actions Bar */}
              {(can('module.planning.view') ||
                can('module.budget.view') ||
                (can('module.turnover.view') && can('module.turnover.export'))) && (
                <div className="flex gap-4">
                  {can('module.planning.view') && (
                    <button
                      onClick={() => setCurrentTab('planning')}
                      className="flex-1 p-4 bg-surface-1 rounded-xl border border-border-subtle hover:border-brand transition-all shadow-sm flex items-center justify-between group"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-surface-2 text-brand flex items-center justify-center">
                          <Calendar className="w-5 h-5" />
                        </div>
                        <div className="text-left">
                          <div className="text-sm font-semibold text-brand group-hover:text-brand">
                            Planning & S-Curve Progress
                          </div>
                          <div className="text-xs text-text-2">6 WBS geotechnical stages & weekly forecast</div>
                        </div>
                      </div>
                      <ChevronRight className="w-5 h-5 text-text-3 group-hover:text-brand" />
                    </button>
                  )}

                  {can('module.budget.view') && (
                    <button
                      onClick={() => setCurrentTab('budget')}
                      className="flex-1 p-4 bg-surface-1 rounded-xl border border-border-subtle hover:border-brand transition-all shadow-sm flex items-center justify-between group"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-surface-2 text-brand flex items-center justify-center">
                          <DollarSign className="w-5 h-5" />
                        </div>
                        <div className="text-left">
                          <div className="text-sm font-semibold text-brand group-hover:text-brand">
                            Budget & Cost Control
                          </div>
                          <div className="text-xs text-text-2">7 Cost buckets & equipment transfer ledger</div>
                        </div>
                      </div>
                      <ChevronRight className="w-5 h-5 text-text-3 group-hover:text-brand" />
                    </button>
                  )}

                  {can('module.turnover.view') && can('module.turnover.export') && (
                    <button
                      onClick={() => setCurrentTab('turnover')}
                      className="flex-1 p-4 bg-surface-1 rounded-xl border border-border-subtle hover:border-brand transition-all shadow-sm flex items-center justify-between group"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-surface-2 text-warning flex items-center justify-center">
                          <FileSpreadsheet className="w-5 h-5" />
                        </div>
                        <div className="text-left">
                          <div className="text-sm font-semibold text-brand group-hover:text-warning">
                            Export Turnover Report
                          </div>
                          <div className="text-xs text-text-2">Download daily, weekly, monthly, or yearly Excel (.xlsx)</div>
                        </div>
                      </div>
                      <ChevronRight className="w-5 h-5 text-text-3 group-hover:text-brand" />
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: PLANNING & S-CURVES */}
          {(activeTab === 'fleet' && can('module.fleet.create') || activeTab === 'planning' && can('module.planning.create')) && <DiaryCatalog key={selectedProjectId + activeTab} projectId={selectedProjectId} section={activeTab === 'fleet' ? 'fleet' : 'planning'} />}
          {activeTab === 'planning' && ![...generalFailures, ...projectFailures].some(issue => issue.panel === 'planning') && (
            <div className="space-y-6">
              <div className="bg-brand text-on-brand p-5 rounded-xl shadow-sm flex justify-between items-center">
                <div>
                  <span className="text-xs font-semibold text-brand  ">
                    Module 02: Project Engineering & Controls
                  </span>
                  <h3 className="text-lg font-semibold mt-0.5">GEOTECHNICAL WBS & S-CURVE FORECAST</h3>
                  <p className="text-xs text-text-2">
                    Project: {activeProject.projectCode} — Baseline Work Breakdown Structure & Earned Velocity Tracking
                  </p>
                </div>
                <div className="text-right">
                  <div className="text-xs text-text-2">Overall Progress</div>
                  <div className="text-2xl font-semibold text-brand">N/A</div>
                  <div className="text-[10px] text-text-2 font-semibold">No validated schedule baseline</div>
                </div>
              </div>

              <section className="rounded-xl border border-border-subtle bg-surface-1 p-5" aria-labelledby="scurve-title">
                <h4 id="scurve-title" className="text-sm font-semibold text-brand">Progress S-curve</h4>
                <p className="mt-2 text-sm text-text-2">A project schedule baseline is required before planned progress and forecast dates can be shown. The current forecast is not available from validated project data.</p>
              </section>

              {/* Geotechnical WBS Table */}
              <div className="bg-surface-1 rounded-xl border border-border-subtle shadow-sm overflow-hidden">
                <div className="p-4 bg-bg border-b border-border-subtle flex justify-between items-center">
                  <h4 className="font-semibold text-brand text-sm  r">
                    Geotechnical Work Breakdown Structure (WBS Baseline)
                  </h4>
                  <span className="text-xs text-text-2">{wbsActivities.length} saved activities</span>
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="bg-surface-2 text-text-2 font-semibold  text-[10px] border-b border-border-subtle">
                    <tr>
                      <th className="py-3 px-4">WBS Code</th>
                      <th className="py-3 px-4">Activity Description</th>
                      <th className="py-3 px-4">Category</th>
                      <th className="py-3 px-4">Unit</th>
                      <th className="py-3 px-4">Planned Qty</th>
                      <th className="py-3 px-4">Start Date</th>
                      <th className="py-3 px-4">End Date</th>
                      <th className="py-3 px-4">Status / Progress</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {wbsActivities.length ? wbsActivities.map((act: any) => (
                      <tr key={act.code} className="hover:bg-bg transition-colors">
                        <td className="py-3 px-4 font-semibold text-brand">{act.code}</td>
                        <td className="py-3 px-4 font-semibold text-text-1">{act.name}</td>
                        <td className="py-3 px-4">
                          <span className="bg-surface-2 text-text-1 px-2 py-0.5 rounded text-[10px] font-semibold">
                            {act.category}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-semibold text-text-2">{act.unit}</td>
                        <td className="py-3 px-4 font-semibold text-brand">{act.plannedQty}</td>
                        <td className="py-3 px-4 text-text-2">{new Date(act.startDate).toLocaleDateString()}</td>
                        <td className="py-3 px-4 text-text-2">{new Date(act.endDate).toLocaleDateString()}</td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <div className="w-16 bg-surface-3 rounded-md h-2 overflow-hidden">
                              <div
                                className={`h-2 rounded-md ${
                                  (act.progressPct || 0) >= 100 ? 'bg-brand' : 'bg-brand'
                                }`}
                                style={{ width: `${Math.min(act.progressPct || 0, 100)}%` }}
                              />
                            </div>
                            <span className="font-semibold text-text-1 text-[11px]">{act.progressPct || 0}%</span>
                          </div>
                        </td>
                      </tr>
                    )) : <tr><td colSpan={8} className="p-6 text-center text-sm text-text-2">No work breakdown activities are available for this project.</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 4: BUDGET & COST CONTROL */}
          {activeTab === 'budget' && ![...generalFailures, ...projectFailures].some(issue => issue.panel === 'budget') && (
            <div className="space-y-6">
              <div className="bg-brand text-on-brand p-5 rounded-xl shadow-sm flex justify-between items-center">
                <div>
                  <span className="text-xs font-semibold text-brand  ">
                    Module 03: Commercial Management & Earned Value
                  </span>
                  <h3 className="text-lg font-semibold mt-0.5">PROJECT BUDGET & COST CONTROL CENTER</h3>
                  <p className="text-xs text-text-2">
                    7 Cost Bucket Tracking, CPI/SPI Indices & Dual-Wing Equipment Transfer Ledger
                  </p>
                </div>
                <div className="text-right">
                  <div className="text-xs text-text-2">Active Contract Value</div>
                  <div className="text-2xl font-semibold text-brand">
                    {activeProject.contractAmount == null ? 'N/A' : `ETB ${activeProject.contractAmount.toLocaleString()}`}
                  </div>
                </div>
              </div>

              {/* Earned Value & KPI Metrics */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="bg-surface-1 p-4 rounded-xl border border-border-subtle shadow-sm border-t border-brand">
                  <div className="text-xs font-semibold text-text-2  r">Approved Budget</div>
                  <div className="text-2xl font-semibold text-brand mt-1">
                    {budgetData ? `ETB ${(budgetData.totalApprovedBudget / 1000000).toFixed(1)}M` : 'N/A'}
                  </div>
                  <div className="text-[11px] text-text-2 mt-1">Allocated across 7 cost buckets</div>
                </div>

                <div className="bg-surface-1 p-4 rounded-xl border border-border-subtle shadow-sm border-t border-brand">
                  <div className="text-xs font-semibold text-text-2  r">Actual Spend to Date</div>
                  <div className="text-2xl font-semibold text-brand mt-1">
                    {budgetData ? `ETB ${(budgetData.totalActualCost / 1000000).toFixed(2)}M` : 'N/A'}
                  </div>
                  <div className="text-[11px] text-brand font-semibold mt-1">
                    {budgetData?.budgetUtilizationPct == null ? 'No approved budget' : `${budgetData.budgetUtilizationPct}% Utilization Rate`}
                  </div>
                </div>

                <div className="bg-surface-1 p-4 rounded-xl border border-border-subtle shadow-sm border-t border-border-strong">
                  <div className="text-xs font-semibold text-text-2  r">Cost Performance (CPI)</div>
                  <div className="text-2xl font-semibold text-brand mt-1">
                    {budgetData?.costPerformanceIndex ?? 'N/A'}
                  </div>
                  <div className="text-[11px] text-brand font-semibold mt-1">
                    {budgetData?.metricAvailability?.costPerformanceIndex || 'Unavailable until a cost-loaded baseline is configured.'}
                  </div>
                </div>

                <div className="bg-surface-1 p-4 rounded-xl border border-border-subtle shadow-sm border-t border-brand">
                  <div className="text-xs font-semibold text-text-2  r">Cost Per Meter Drilled</div>
                  <div className="text-2xl font-semibold text-brand mt-1">
                    {budgetData?.costPerMeterDrilled == null ? 'N/A' : `ETB ${budgetData.costPerMeterDrilled.toLocaleString()}`}
                  </div>
                  <div className="text-[11px] text-text-2 mt-1">{budgetData?.metricAvailability?.costPerMeterDrilled || 'Requires costs allocated to compatible production quantities.'}</div>
                </div>
              </div>

              {/* 7 Cost Buckets Table */}
              <div className="bg-surface-1 rounded-xl border border-border-subtle shadow-sm overflow-hidden">
                <div className="p-4 bg-bg border-b border-border-subtle flex justify-between items-center">
                  <h4 className="font-semibold text-brand text-sm  r">
                    7-Category Project Direct Expenditures Breakdown
                  </h4>
                  <span className="text-xs text-text-2">Live Variance Tracking</span>
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="bg-surface-2 text-text-2 font-semibold  text-[10px] border-b border-border-subtle">
                    <tr>
                      <th className="py-3 px-4">Cost Category</th>
                      <th className="py-3 px-4">Approved Budget (ETB)</th>
                      <th className="py-3 px-4">Actual Cost (ETB)</th>
                      <th className="py-3 px-4">Variance Remaining</th>
                      <th className="py-3 px-4">Utilization %</th>
                      <th className="py-3 px-4">Commercial Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(budgetData?.categories || []).map((cat: any) => (
                      <tr key={cat.category} className="hover:bg-bg transition-colors">
                        <td className="py-3 px-4 font-semibold text-brand">{cat.category}</td>
                        <td className="py-3 px-4 font-semibold text-text-1">{cat.approved.toLocaleString()}</td>
                        <td className="py-3 px-4 font-semibold text-brand">{cat.actual.toLocaleString()}</td>
                        <td className="py-3 px-4 font-semibold text-brand">{cat.variance.toLocaleString()}</td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <div className="w-16 bg-surface-3 rounded-md h-2 overflow-hidden">
                              <div
                        className={`h-2 rounded-md ${
                          cat.status === 'OVER_BUDGET'
                            ? 'bg-danger'
                            : cat.status === 'WARNING'
                            ? 'bg-warning'
                            : 'bg-brand'
                        }`}
                                style={{ width: `${Math.min(cat.utilizationPct, 100)}%` }}
                              />
                            </div>
                            <span className="font-semibold text-text-1 text-[11px]">{cat.utilizationPct}%</span>
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`font-semibold px-2 py-0.5 rounded text-[10px] ${
                              cat.status === 'OVER_BUDGET'
                                ? 'bg-surface-2 text-danger'
                                : cat.status === 'WARNING'
                                ? 'bg-surface-2 text-warning'
                                : 'bg-surface-2 text-brand'
                            }`}
                          >
                            {cat.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Inter-Departmental Equipment Cost Transfer Ledger */}
              <div className="bg-surface-1 rounded-xl border border-border-subtle shadow-sm overflow-hidden">
                <div className="p-4 bg-bg border-b border-border-subtle flex justify-between items-center">
                  <div>
                    <h4 className="font-semibold text-brand text-sm  r">
                      Inter-Departmental Equipment Cost Transfer Ledger
                    </h4>
                    <p className="text-[11px] text-text-2">
                      3-State Allocation Rule: Operating & Idle charged to Civil; Breakdown Downtime strictly absorbed by Mechanical Wing.
                    </p>
                  </div>
                  <span className="bg-surface-2 text-brand text-[11px] font-semibold px-2.5 py-1 rounded">
                    Dual-Wing Harmonization
                  </span>
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="bg-surface-2 text-text-2 font-semibold  text-[10px] border-b border-border-subtle">
                    <tr>
                      <th className="py-3 px-4">Week</th>
                      <th className="py-3 px-4">Drilling Rig</th>
                      <th className="py-3 px-4">Operating Hours</th>
                      <th className="py-3 px-4">Idle Standby Hours</th>
                      <th className="py-3 px-4">Downtime Breakdown</th>
                      <th className="py-3 px-4">Civil Project Billed</th>
                      <th className="py-3 px-4">Mechanical Absorbed (Downtime)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(budgetData?.equipmentTransferLedger || []).map((row: any, idx: number) => (
                      <tr key={idx} className="hover:bg-bg transition-colors">
                        <td className="py-3 px-4 font-semibold text-brand">Week {row.week}</td>
                        <td className="py-3 px-4 font-semibold text-text-1">{row.rigCode}</td>
                        <td className="py-3 px-4 font-semibold text-brand">{row.operatingHours} hrs</td>
                        <td className="py-3 px-4 font-semibold text-warning">{row.idleHours} hrs</td>
                        <td className="py-3 px-4 font-semibold text-danger">{row.downtimeHours} hrs</td>
                        <td className="py-3 px-4 font-semibold text-brand">ETB {row.civilBilledAmount.toLocaleString()}</td>
                        <td className="py-3 px-4 font-semibold text-danger">
                          {row.mechAbsorbedDowntime > 0 ? `ETB ${row.mechAbsorbedDowntime.toLocaleString()} (Absorbed)` : '0 ETB'}
                        </td>
                      </tr>
                    ))}
                    {!budgetData?.equipmentTransferLedger?.length && <tr><td colSpan={7} className="p-6 text-center text-sm text-text-2">No equipment cost transfers are available for this project.</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 5: MECHANICAL FLEET, PREVENTIVE MAINTENANCE & JOB CARDS */}
          {activeTab === 'fleet' && ![...generalFailures, ...projectFailures].some(issue => issue.panel === 'fleet') && (
            <div className="space-y-6">
              <div className="bg-surface-1 p-5 rounded-xl border border-border-subtle shadow-sm flex flex-wrap justify-between items-center gap-4">
                <div>
                  <h3 className="font-semibold text-brand text-base">
                    MECHANICAL WING — HEAVY FLEET & PREVENTIVE MAINTENANCE
                  </h3>
                  <p className="text-xs text-text-2">
                    Dual-Rate Machinery Billing, 250h/500h Service Schedules & Digital Workshop Job Cards
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {/* View Mode Toggle */}
                  <div className="bg-surface-2 p-1 rounded-lg border border-border-subtle flex text-xs font-semibold">
                    <button
                      onClick={() => setFleetViewMode('machinery')}
                      className={`px-3 py-1.5 rounded-md transition-colors ${
                        fleetViewMode === 'machinery'
                          ? 'bg-brand text-on-brand shadow-sm'
                          : 'text-text-2 hover:text-brand'
                      }`}
                    >
                      Machinery Telemetry ({fleetList.length})
                    </button>
                    <button
                      onClick={() => setFleetViewMode('maintenance')}
                      className={`px-3 py-1.5 rounded-md transition-colors ${
                        fleetViewMode === 'maintenance'
                          ? 'bg-brand text-on-brand shadow-sm'
                          : 'text-text-2 hover:text-brand'
                      }`}
                    >
                      Maintenance & Job Cards ({jobCards.length})
                    </button>
                  </div>

                  {can('module.fleet.create') && <button
                    onClick={() => { setCreationError(''); setShowJobCardModal(true); }}
                    className="bg-brand hover:bg-brand-hover text-on-brand font-semibold text-xs px-3 py-2 rounded-lg flex items-center gap-1.5 transition-colors shadow-sm"
                  >
                    <Hammer className="w-3.5 h-3.5" />
                    <span>Open Job Card</span>
                  </button>}
                </div>
              </div>

              {fleetViewMode === 'machinery' ? (
                /* Equipment telemetry grid */
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {(fleetList.length > 0 ? fleetList : []).map((rig: any) => (
                    <div
                      key={rig.assetCode}
                      className="bg-surface-1 p-4 rounded-xl border border-border-subtle shadow-sm hover:border-brand transition-all"
                    >
                      <div className="flex justify-between items-start">
                        <span className="font-semibold text-brand text-sm">{rig.assetCode}</span>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded ${
                            rig.operationalStatus === 'ACTIVE' || rig.operationalStatus === 'AVAILABLE'
                              ? 'bg-surface-2 text-brand'
                              : rig.operationalStatus === 'STANDBY'
                              ? 'bg-surface-2 text-warning'
                              : 'bg-surface-2 text-danger'
                          }`}
                        >
                          {rig.operationalStatus}
                        </span>
                      </div>
                      <div className="text-xs font-semibold text-text-1 mt-1">{rig.modelName}</div>
                      <div className="text-[11px] text-text-2 mt-0.5">Category: {rig.category}</div>

                      <div className="mt-4 pt-3 border-t border-border-subtle flex justify-between text-xs">
                        <div>
                          <span className="text-[10px] text-text-3 block">Operating Rate</span>
                          <strong className="text-brand">ETB {rig.defaultHourlyOpRate?.toLocaleString()}/hr</strong>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-text-3 block">Idle Standby</span>
                          <strong className="text-text-2">ETB {rig.defaultHourlyIdleRate?.toLocaleString()}/hr</strong>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                /* Preventive Maintenance Schedule & Job Cards */
                <div className="space-y-6">
                  {/* Service Intervals Table */}
                  <div className="bg-surface-1 rounded-xl border border-border-subtle shadow-sm overflow-hidden">
                    <div className="p-4 bg-bg border-b border-border-subtle flex justify-between items-center">
                      <h4 className="font-semibold text-brand text-xs  r">
                        Preventive Service Schedule (250h Engine Lube / 500h Hydraulic System)
                      </h4>
                      <span className="text-xs text-text-2">Hour meter readings captured with job cards</span>
                    </div>
                    <table className="w-full text-left text-xs">
                      <thead className="bg-surface-2 text-text-2 font-semibold  text-[10px] border-b border-border-subtle">
                        <tr>
                          <th className="py-3 px-4">Equipment</th>
                          <th className="py-3 px-4">Hour Meter</th>
                          <th className="py-3 px-4">250h Engine Lube</th>
                          <th className="py-3 px-4">500h Hydraulic Filter</th>
                          <th className="py-3 px-4">Kelly Bar Wear</th>
                          <th className="py-3 px-4">Health Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {maintenanceList.map((m) => (
                          <tr key={m.assetCode} className="hover:bg-bg">
                            <td className="py-3 px-4 font-semibold text-brand">
                              {m.assetCode}
                              <span className="block font-normal text-text-2 text-[11px]">{m.modelName}</span>
                            </td>
                            <td className="py-3 px-4 font-semibold text-text-1">{m.currentHours > 0 ? `${m.currentHours} hrs` : 'Not recorded'}</td>
                            <td className="py-3 px-4">
                              <span
                                className={`font-semibold px-2 py-0.5 rounded text-[10px] ${
                                  ['DUE_SOON', 'OVERDUE'].includes(m.service250h.status)
                                    ? 'bg-surface-2 text-warning animate-pulse'
                                    : m.service250h.status === 'UNKNOWN' ? 'bg-surface-2 text-text-3' : 'bg-surface-2 text-brand'
                                }`}
                              >
                                {m.service250h.status === 'UNKNOWN' ? 'Service history unknown' : `${m.service250h.hoursRemaining} hrs to service`}
                              </span>
                            </td>
                            <td className="py-3 px-4">
                              <span
                                className={`font-semibold px-2 py-0.5 rounded text-[10px] ${
                                  ['DUE_SOON', 'OVERDUE'].includes(m.service500h.status)
                                    ? 'bg-surface-2 text-warning animate-pulse'
                                    : m.service500h.status === 'UNKNOWN' ? 'bg-surface-2 text-text-3' : 'bg-surface-2 text-brand'
                                }`}
                              >
                                {m.service500h.status === 'UNKNOWN' ? 'Service history unknown' : `${m.service500h.hoursRemaining} hrs remaining`}
                              </span>
                            </td>
                            <td className="py-3 px-4">
                              {m.kellyBarWearPct == null ? <span className="text-[10px] text-text-3">Not recorded</span> : <div className="flex items-center gap-2">
                                <div className="w-12 bg-surface-3 rounded-md h-1.5">
                                  <div
                                    className="bg-brand h-1.5 rounded-md"
                                    style={{ width: `${m.kellyBarWearPct}%` }}
                                  />
                                </div>
                                <span className="font-semibold text-text-2 text-[10px]">{m.kellyBarWearPct}%</span>
                              </div>}
                            </td>
                            <td className="py-3 px-4">
                              <span
                                className={`font-semibold px-2 py-0.5 rounded text-[10px] ${
                                  m.hydraulicFilterStatus === 'SERVICE_REQUIRED'
                                    ? 'bg-surface-2 text-warning'
                                    : m.hydraulicFilterStatus === 'UNKNOWN' ? 'bg-surface-2 text-text-3' : 'bg-surface-2 text-brand'
                                }`}
                              >
                                {m.hydraulicFilterStatus}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Digital Job Cards Table */}
                  <div className="bg-surface-1 rounded-xl border border-border-subtle shadow-sm overflow-hidden">
                    <div className="p-4 bg-bg border-b border-border-subtle flex justify-between items-center">
                      <div>
                        <h4 className="font-semibold text-brand text-xs  r">
                          Digital Workshop Job Cards & Work Orders
                        </h4>
                        <p className="text-[11px] text-text-2">
                          Tracks Mechanic Labor, Spare Parts Invoiced & Downtime Absorption
                        </p>
                      </div>
                      <span className="text-xs text-text-2">
                        Active Cards: {jobCards.filter((c) => c.status !== 'COMPLETED').length}
                      </span>
                    </div>
                    <table className="w-full text-left text-xs">
                      <thead className="bg-surface-2 text-text-2 font-semibold  text-[10px] border-b border-border-subtle">
                        <tr>
                          <th className="py-3 px-4">Job #</th>
                          <th className="py-3 px-4">Rig Code</th>
                          <th className="py-3 px-4">Service Type</th>
                          <th className="py-3 px-4">Reported Issue & Parts</th>
                          <th className="py-3 px-4">Assigned Mechanic</th>
                          <th className="py-3 px-4">Total Cost</th>
                          <th className="py-3 px-4">Status & Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {jobCards.map((card) => (
                          <tr key={card.id} className="hover:bg-bg">
                            <td className="py-3 px-4 font-semibold text-brand">{card.jobNumber}</td>
                            <td className="py-3 px-4 font-semibold text-text-1">{card.equipmentCode}</td>
                            <td className="py-3 px-4">
                              <span className="bg-surface-2 text-text-1 font-semibold px-2 py-0.5 rounded text-[10px]">
                                {card.serviceType}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-text-2 max-w-xs">
                              <div className="font-medium text-text-1">{card.reportedIssue}</div>
                              {card.partsUsed?.length > 0 && (
                                <div className="text-[10px] text-text-2 mt-0.5">
                                  Parts: {card.partsUsed.map((p: any) => `${p.partName} (x${p.qty})`).join(', ')}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 text-text-2">{card.assignedMechanic}</td>
                            <td className="py-3 px-4 font-semibold text-brand">
                              ETB {card.totalCost?.toLocaleString()}
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`font-semibold px-2 py-0.5 rounded text-[10px] ${
                                    card.status === 'COMPLETED'
                                      ? 'bg-surface-2 text-brand'
                                      : card.status === 'IN_PROGRESS'
                                      ? 'bg-surface-2 text-text-1'
                                      : 'bg-surface-2 text-warning'
                                  }`}
                                >
                                  {card.status}
                                </span>
                                {can('module.fleet.update') && card.status === 'OPEN' && (
                                  <button onClick={() => handleJobCardStatus(card.id, 'IN_PROGRESS')} className="bg-brand text-on-brand font-semibold px-2 py-1 rounded text-[10px]">Start work</button>
                                )}
                                {can('module.fleet.update') && card.status === 'IN_PROGRESS' && (
                                  <button onClick={() => handleJobCardStatus(card.id, 'AWAITING_PARTS')} className="bg-surface-2 text-warning font-semibold px-2 py-1 rounded text-[10px]">Await parts</button>
                                )}
                                {can('module.fleet.update') && card.status === 'AWAITING_PARTS' && (
                                  <button onClick={() => handleJobCardStatus(card.id, 'IN_PROGRESS')} className="bg-brand text-on-brand font-semibold px-2 py-1 rounded text-[10px]">Resume</button>
                                )}
                                {can('module.fleet.update') && ['IN_PROGRESS', 'AWAITING_PARTS'].includes(card.status) && (
                                  <button onClick={() => handleJobCardStatus(card.id, 'COMPLETED')} className="bg-brand text-on-brand font-semibold px-2 py-1 rounded text-[10px] flex items-center gap-1" title="Sign-off and return to site">
                                    <Check className="w-3 h-3" /><span>Sign-off</span>
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* DAILY SITE DIARY — the single civil operations screen */}
          {activeTab === 'daily_report' &&
            (can('module.daily_report.view') ? (
              <DailyReportModule key={selectedProjectId} projectId={selectedProjectId} onProjectChange={changeSite} onDirty={setDiaryDirty} />
            ) : (
              <div role="alert" className="rounded-xl border border-border-strong bg-surface-2 p-4 text-xs text-warning">
                <p className="font-semibold">Your role does not have Daily Site Diary access.</p>
                <p className="mt-1">
                  Civil Operations is the same screen as the Daily Site Diary and no longer has a separate page.
                  Ask an administrator to grant <strong>Daily Site Diary → View</strong> to this role.
                </p>
              </div>
            ))}

          {/* TAB 7: MANAGED TURNOVER REPORTING */}
          {activeTab === 'turnover' && ![...generalFailures, ...projectFailures].some(issue => issue.panel === 'turnover') && (
            <div className="space-y-6">
              <div className="bg-brand text-on-brand p-5 rounded-xl shadow-sm flex flex-wrap justify-between items-center gap-4">
                <div>
                  <span className="text-xs font-semibold text-brand ">
                    Managed Corporate Reporting
                  </span>
                  <h3 className="text-lg font-semibold mt-0.5">TURNOVER REPORT</h3>
                  <p className="text-xs text-text-2 mt-1">
                    {activeProject.projectCode} · {turnoverData?.periodLabel || reportingDate} · {turnoverData?.reportCount ?? 0} approved daily report(s)
                  </p>
                </div>
                <div className="flex flex-wrap items-end gap-3 text-xs">
                  <label className="grid gap-1">
                    Reporting period
                    <select className="rounded border border-border-subtle bg-surface-1 px-2 py-1 text-text-1" value={turnoverPeriod} onChange={event => setTurnoverPeriod(event.target.value as 'day' | 'week' | 'month' | 'year')}>
                      <option value="day">Daily</option>
                      <option value="week">Weekly (Monday–Sunday)</option>
                      <option value="month">Monthly</option>
                      <option value="year">Yearly</option>
                    </select>
                  </label>
                  <label className="grid gap-1">
                    Period date
                    <input className="rounded border border-border-subtle bg-surface-1 px-2 py-1 text-text-1" type="date" value={reportingDate} onChange={event => event.target.value && setReportingDate(event.target.value)} />
                  </label>
                  <div className="min-w-36 text-right">
                    <div className="text-xs text-text-2">Executed turnover value</div>
                    <div className="text-xl font-semibold text-brand">
                      {turnoverData?.turnoverValue == null ? 'N/A' : `ETB ${turnoverData.turnoverValue.toLocaleString()}`}
                    </div>
                  </div>
                </div>
              </div>

              <div className="bg-surface-1 p-4 rounded-xl border border-border-subtle shadow-sm flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h4 className="font-semibold text-brand text-sm">Download compiled turnover workbook</h4>
                  <p className="text-xs text-text-2">
                    Includes approved reports, production, manpower, equipment, materials, cost buckets, and missing-rate warnings.
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {can('module.turnover.export') && <button
                    onClick={handleTurnoverExport}
                    className="bg-brand hover:bg-brand-hover text-on-brand font-semibold text-xs px-4 py-2.5 rounded-lg flex items-center gap-2 transition-all shadow-md"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download {turnoverPeriod} report (.xlsx)</span>
                  </button>}
                  {can('module.turnover.export') && <button
                    onClick={() => window.print()}
                    className="bg-brand hover:bg-brand text-on-brand font-semibold text-xs px-4 py-2.5 rounded-lg flex items-center gap-2 transition-all shadow-md"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Print / Export PDF</span>
                  </button>}
                </div>
              </div>

              {turnoverData?.missingInputs?.length > 0 && (
                <div role="alert" className="rounded-xl border border-warning bg-surface-1 p-4 text-xs text-warning">
                  <h4 className="font-semibold">Configure project rates to complete this report</h4>
                  <p className="mt-1">Values requiring unconfigured rates are left blank, not estimated.</p>
                  <ul className="mt-2 list-disc pl-5">
                    {turnoverData.missingInputs.map((input: string) => <li key={input}>{input}</li>)}
                  </ul>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
                {[
                  ['A · Manpower', turnoverData?.costs?.manpower],
                  ['B · Equipment', turnoverData?.costs?.equipment],
                  ['C · Subcontract', turnoverData?.costs?.subcontract],
                  ['D · Construction materials', turnoverData?.costs?.constructionMaterials],
                  ['E · Accommodation', turnoverData?.costs?.accommodation],
                  ['F · Consumables', turnoverData?.costs?.consumables],
                  ['G · Overhead (10%)', turnoverData?.costs?.overhead],
                  ['H · Petty cash', turnoverData?.costs?.pettyCash],
                  ['I · Other indirect', turnoverData?.costs?.otherIndirect],
                ].map(([label, amount]) => (
                  <div key={String(label)} className="bg-surface-1 p-4 rounded-xl border border-border-subtle shadow-sm">
                    <div className="text-[10px] font-semibold text-text-2">{label}</div>
                    <div className="text-base font-semibold text-brand mt-1">
                      {amount == null ? 'N/A' : `ETB ${Number(amount).toLocaleString()}`}
                    </div>
                  </div>
                ))}
              </div>

              <div className="bg-surface-2 p-4 rounded-xl border border-border-strong flex flex-wrap justify-between gap-4 text-xs">
                <div>
                  <span className="font-semibold text-text-1">Total direct project cost:</span>
                  <span className="ml-2 font-semibold text-brand text-sm">
                    {turnoverData?.costs?.direct == null ? 'N/A' : `ETB ${turnoverData.costs.direct.toLocaleString()}`}
                  </span>
                </div>
                <div>
                  <span className="font-semibold text-text-1">Total indirect project cost:</span>
                  <span className="ml-2 font-semibold text-brand text-sm">
                    {turnoverData?.costs?.indirect == null ? 'N/A' : `ETB ${turnoverData.costs.indirect.toLocaleString()}`}
                  </span>
                </div>
                <div>
                  <span className="font-semibold text-text-1">Gross turnover after project costs:</span>
                  <span className="ml-2 font-semibold text-text-1 text-sm">
                    {turnoverData?.grossMargin == null ? 'N/A' : `ETB ${turnoverData.grossMargin.toLocaleString()}`}
                  </span>
                </div>
                <div>
                  <span className="font-semibold text-text-1">Gross margin:</span>
                  <span className="ml-2 font-semibold text-text-1 text-sm">
                    {turnoverData?.grossMarginPct == null ? 'N/A' : `${turnoverData.grossMarginPct}%`}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                <section className="bg-surface-1 p-4 rounded-xl border border-border-subtle shadow-sm">
                  <h4 className="font-semibold text-brand text-sm">Project rate card</h4>
                  <p className="text-xs text-text-2 mt-1">Rates are entered per project. Unconfigured financial inputs stay blank in reports.</p>
                  {can('module.turnover.update') && (
                    <form onSubmit={handleSaveTurnoverRate} className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <label className="grid gap-1 text-xs text-text-2">
                        Category
                        <select required value={newTurnoverRate.category} onChange={event => setNewTurnoverRate({ ...newTurnoverRate, category: event.target.value as typeof newTurnoverRate.category })} className="rounded border border-border-subtle bg-surface-1 p-2 text-text-1">
                          <option value="MANPOWER">Manpower</option>
                          <option value="PRODUCTION">Production / turnover</option>
                          <option value="CONSTRUCTION_MATERIAL">Construction material</option>
                          <option value="CONSUMABLE">Consumable</option>
                        </select>
                      </label>
                      <label className="grid gap-1 text-xs text-text-2">
                        Item / trade
                        <input required value={newTurnoverRate.itemName} onChange={event => setNewTurnoverRate({ ...newTurnoverRate, itemName: event.target.value })} className="rounded border border-border-subtle bg-surface-1 p-2 text-text-1" />
                      </label>
                      <label className="grid gap-1 text-xs text-text-2">
                        Unit (e.g. hour, ml, m², kg)
                        <input required value={newTurnoverRate.unit} onChange={event => setNewTurnoverRate({ ...newTurnoverRate, unit: event.target.value })} className="rounded border border-border-subtle bg-surface-1 p-2 text-text-1" />
                      </label>
                      <label className="grid gap-1 text-xs text-text-2">
                        Rate (ETB per unit)
                        <input required type="number" min="0" step="0.01" value={newTurnoverRate.rateEtb} onChange={event => setNewTurnoverRate({ ...newTurnoverRate, rateEtb: event.target.value })} className="rounded border border-border-subtle bg-surface-1 p-2 text-text-1" />
                      </label>
                      <button type="submit" className="sm:col-span-2 rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-on-brand">Save / update rate</button>
                    </form>
                  )}
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead><tr className="border-b border-border-subtle text-text-2"><th className="p-2">Category</th><th className="p-2">Item</th><th className="p-2">Unit</th><th className="p-2 text-right">ETB / unit</th></tr></thead>
                      <tbody>
                        {turnoverRates.map((rate: any) => (
                          <tr key={rate.id} className="border-b border-border-subtle">
                            <td className="p-2">{rate.category.replaceAll('_', ' ')}</td>
                            <td className="p-2">{rate.itemName}</td>
                            <td className="p-2">{rate.unit}</td>
                            <td className="p-2 text-right">{Number(rate.rateEtb).toLocaleString()}</td>
                          </tr>
                        ))}
                        {turnoverRates.length === 0 && <tr><td className="p-2 text-text-2" colSpan={4}>No project rates configured.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className="bg-surface-1 p-4 rounded-xl border border-border-subtle shadow-sm">
                  <h4 className="font-semibold text-brand text-sm">Executed production by activity</h4>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead><tr className="border-b border-border-subtle text-text-2"><th className="p-2">Activity</th><th className="p-2">Quantity</th><th className="p-2">Rate</th><th className="p-2 text-right">Value (ETB)</th></tr></thead>
                      <tbody>
                        {(turnoverData?.productionBreakdown || []).map((row: any) => (
                          <tr key={`${row.activity}-${row.unit}`} className="border-b border-border-subtle">
                            <td className="p-2">{row.activity}</td>
                            <td className="p-2">{row.quantity} {row.unit}</td>
                            <td className="p-2">{row.rateEtb == null ? 'Not configured' : `${Number(row.rateEtb).toLocaleString()} ETB/${row.unit}`}</td>
                            <td className="p-2 text-right">{row.value == null ? 'N/A' : Number(row.value).toLocaleString()}</td>
                          </tr>
                        ))}
                        {(!turnoverData?.productionBreakdown || turnoverData.productionBreakdown.length === 0) && <tr><td className="p-2 text-text-2" colSpan={4}>No approved production logs in this period.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className="bg-surface-1 p-4 rounded-xl border border-border-subtle shadow-sm">
                  <h4 className="font-semibold text-brand text-sm">Recorded indirect expenses</h4>
                  <p className="text-xs text-text-2 mt-1">Enter actuals for subcontract, accommodation, petty cash, mobilization, or other costs.</p>
                  {can('module.turnover.update') && (
                    <form onSubmit={handleSaveTurnoverExpense} className="mt-3 grid gap-2">
                      <label className="grid gap-1 text-xs text-text-2">
                        Category
                        <select required value={newTurnoverExpense.category} onChange={event => setNewTurnoverExpense({ ...newTurnoverExpense, category: event.target.value as typeof newTurnoverExpense.category })} className="rounded border border-border-subtle bg-surface-1 p-2 text-text-1">
                          <option value="SUBCONTRACT">Subcontract</option>
                          <option value="ACCOMMODATION">Accommodation</option>
                          <option value="PETTY_CASH">Petty cash</option>
                          <option value="MOBILIZATION">Mobilization</option>
                          <option value="OTHER">Other indirect</option>
                        </select>
                      </label>
                      <label className="grid gap-1 text-xs text-text-2">
                        Expense date
                        <input required type="date" value={newTurnoverExpense.expenseDate} onChange={event => setNewTurnoverExpense({ ...newTurnoverExpense, expenseDate: event.target.value })} className="rounded border border-border-subtle bg-surface-1 p-2 text-text-1" />
                      </label>
                      <label className="grid gap-1 text-xs text-text-2">
                        Amount (ETB)
                        <input required type="number" min="0" step="0.01" value={newTurnoverExpense.amount} onChange={event => setNewTurnoverExpense({ ...newTurnoverExpense, amount: event.target.value })} className="rounded border border-border-subtle bg-surface-1 p-2 text-text-1" />
                      </label>
                      <label className="grid gap-1 text-xs text-text-2">
                        Reference
                        <input required value={newTurnoverExpense.referenceNo} onChange={event => setNewTurnoverExpense({ ...newTurnoverExpense, referenceNo: event.target.value })} className="rounded border border-border-subtle bg-surface-1 p-2 text-text-1" />
                      </label>
                      <label className="grid gap-1 text-xs text-text-2">
                        Description
                        <input required value={newTurnoverExpense.description} onChange={event => setNewTurnoverExpense({ ...newTurnoverExpense, description: event.target.value })} className="rounded border border-border-subtle bg-surface-1 p-2 text-text-1" />
                      </label>
                      <div className="flex gap-2">
                        <button type="submit" className="flex-1 rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-on-brand">
                          {editingTurnoverExpenseId ? 'Update expense' : 'Record expense'}
                        </button>
                        {editingTurnoverExpenseId && <button type="button" onClick={() => setEditingTurnoverExpenseId(null)} className="rounded-lg border border-border-subtle px-3 py-2 text-xs">Cancel</button>}
                      </div>
                    </form>
                  )}
                  <div className="mt-3 max-h-52 overflow-auto">
                    <table className="w-full text-left text-xs">
                      <thead><tr className="border-b border-border-subtle text-text-2"><th className="p-2">Date / category</th><th className="p-2">Reference</th><th className="p-2 text-right">Amount</th><th className="p-2"></th></tr></thead>
                      <tbody>
                        {turnoverExpenses.map((expense: any) => (
                          <tr key={expense.id} className="border-b border-border-subtle">
                            <td className="p-2">{new Date(expense.expenseDate).toISOString().slice(0, 10)} · {expense.category.replaceAll('_', ' ')}</td>
                            <td className="p-2" title={expense.description}>{expense.referenceNo}</td>
                            <td className="p-2 text-right">{Number(expense.amount).toLocaleString()}</td>
                            <td className="p-2">{can('module.turnover.update') && <button type="button" className="text-brand underline" onClick={() => {
                              setEditingTurnoverExpenseId(expense.id);
                              setNewTurnoverExpense({
                                category: expense.category,
                                amount: String(expense.amount),
                                referenceNo: expense.referenceNo,
                                description: expense.description,
                                expenseDate: new Date(expense.expenseDate).toISOString().slice(0, 10),
                              });
                            }}>Edit</button>}</td>
                          </tr>
                        ))}
                        {turnoverExpenses.length === 0 && <tr><td className="p-2 text-text-2" colSpan={4}>No actual expense records for this period.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>
            </div>
          )}

          {/* TAB 8: REQUISITIONS & MULTI-TIER APPROVALS */}
          {activeTab === 'approvals' && ![...generalFailures, ...projectFailures].some(issue => issue.panel === 'approvals') && (
            <div className="space-y-6">
              <div className="bg-surface-1 p-5 rounded-xl border border-border-subtle shadow-sm flex justify-between items-center">
                <div>
                  <h3 className="font-semibold text-brand text-base">REQUISITIONS & AUTHORIZATION QUEUE</h3>
                  <p className="text-xs text-text-2">
                    Threshold-Based Conditional Routing with Strict SoD Enforcement (No Self-Approval)
                  </p>
                </div>
                <span className="bg-surface-2 text-brand font-semibold px-3 py-1 rounded text-xs">
                  Active User Clearance: Level {activeRole.level} ({activeRole.name})
                </span>
              </div>

              <div className="space-y-3">
                {requisitions.length === 0 && <p className="rounded-lg border border-border-subtle bg-surface-1 p-5 text-sm text-text-2">No requisitions are available for your account.</p>}
                {requisitions.map((req: any) => {
                  const reqStatus = req.currentStatus || req.status || 'SUBMITTED';
                  const reqRef = req.referenceNo || req.requestNumber || req.id;
                  const reqAmount = req.estimatedAmount ?? req.totalEstimatedCost ?? req.amount ?? 0;
                  const reqTitle =
                    req.justification ||
                    req.title ||
                    req.itemDescription ||
                    req.items?.[0]?.description ||
                    req.desc ||
                    'Procurement Requisition';
                  const reqTier = req.currentTierLevel
                    ? `Level ${req.currentTierLevel}+ Required`
                    : req.requiredTier || req.tier || 'Level 5+ Required';
                  const reqBy =
                    req.requestedBy?.fullName || (typeof req.requestedBy === 'string' ? req.requestedBy : 'Site Staff');

                  return (
                    <div
                      key={req.id}
                      className="bg-surface-1 p-4 rounded-xl border border-border-subtle shadow-sm flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 text-xs"
                    >
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-brand text-sm">{reqRef}</span>
                          <span className="bg-surface-2 text-text-1 font-semibold px-2 py-0.5 rounded text-[10px]">
                            {req.category}
                          </span>
                          <span className="bg-surface-2 text-warning font-semibold px-2 py-0.5 rounded text-[10px]">
                            {reqTier}
                          </span>
                        </div>
                        <div className="font-semibold text-text-1 mt-1">{reqTitle}</div>
                        <div className="text-[11px] text-text-2 mt-0.5">
                          Amount:{' '}
                          <strong className="text-brand">ETB {reqAmount.toLocaleString()}</strong>
                          {' '}| Requested By: {reqBy}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 self-end sm:self-center">
                        <span
                          className={`font-semibold px-2.5 py-1 rounded text-xs ${
                            reqStatus === 'APPROVED'
                              ? 'bg-surface-2 text-brand'
                              : reqStatus === 'REJECTED'
                              ? 'bg-surface-2 text-danger'
                              : 'bg-surface-2 text-warning'
                          }`}
                        >
                          {reqStatus}
                        </span>

                        {reqStatus !== 'APPROVED' && reqStatus !== 'REJECTED' && can('module.approvals.approve') && (
                          <div className="flex gap-1.5 ml-2">
                            <button
                              onClick={() => { setApprovalRemarks(''); setApprovalConfirmation({ reqId: req.id, action: 'APPROVE' }); }}
                              className="bg-brand hover:bg-brand text-on-brand font-semibold px-3 py-1.5 rounded transition-colors text-xs flex items-center gap-1 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Approve</span>
                            </button>
                            <button
                              onClick={() => { setApprovalRemarks(''); setApprovalConfirmation({ reqId: req.id, action: 'REJECT' }); }}
                              className="bg-danger hover:bg-danger text-on-brand font-semibold px-3 py-1.5 rounded transition-colors text-xs flex items-center gap-1 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>Reject</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 9: EMPLOYEE INCENTIVE STATEMENTS & APPROVALS */}
          {activeTab === 'incentives' && (
            <IncentiveManagementModule activeRole={activeRole} selectedProjectId={selectedProjectId} />
          )}

          {/* TAB 11: GEOTECHNICAL BOREHOLES & ANCHORS (ToR Sec 3.2.3) */}
          {activeTab === 'geotechnical' && (
            <GeotechnicalModule key={selectedProjectId} selectedProjectId={selectedProjectId} />
          )}

          {/* TAB 12: CENTRAL STORE & INVENTORY LEDGER (ToR Sec 3.5.2) */}
          {activeTab === 'store' && (
            <StoreInventoryModule selectedProjectId={selectedProjectId} />
          )}

          {/* TAB 13: ROLE-BASED ACCESS CONTROL (RBAC) USER MANAGEMENT */}
          {activeTab === 'users' && (
           <UserManagementModule
             activeRole={activeRole}
             projects={projects}
             activeSubTab={effectiveAdminSubTab}
             onActiveSubTabChange={setAdminSubTab}
           />
          )}

          {/* TAB 10: AUDIT TRAIL & DATABASE BACKUPS */}
          {activeTab === 'audit' && ![...generalFailures, ...projectFailures].some(issue => issue.panel === 'audit') && (
            <div className="space-y-6">
              {/* Header Title */}
              <div className="bg-brand text-on-brand p-5 rounded-xl shadow-sm flex justify-between items-center">
                <div>
                  <span className="text-xs font-semibold text-brand  ">
                    Compliance & System Governance
                  </span>
                  <h3 className="text-lg font-semibold mt-0.5">IMMUTABLE AUDIT TRAIL & DATABASE SNAPSHOTS</h3>
                  <p className="text-xs text-text-2">
                    Non-Repudiation Logging, Pre/Post State Inspection & Point-in-Time Database Archive
                  </p>
                </div>
                <div className="text-right">
                  <div className="text-xs text-text-2">Audited System Events</div>
                  <div className="text-2xl font-semibold text-brand">{auditLogs.length} Records</div>
                  <div className="text-[10px] text-text-2 font-semibold">Integrity Verified</div>
                </div>
              </div>

              {/* Database Snapshot Control Panel */}
              <div className="bg-surface-1 p-5 rounded-xl border border-border-subtle shadow-sm space-y-4">
                <div className="flex flex-wrap justify-between items-center gap-3">
                  <div>
                    <h4 className="font-semibold text-brand text-sm  r flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 text-brand" />
                      <span>Point-in-Time Database Snapshots ({backupsList.length} Archived)</span>
                    </h4>
                    <p className="text-xs text-text-2">
                      Automated SQLite archive preserving complete relational integrity across all 17 system entities
                    </p>
                  </div>
                  {can('module.audit.create') && <button
                    onClick={handleTriggerBackup}
                    disabled={isBackingUp}
                    className="bg-brand hover:bg-brand-hover text-on-brand font-semibold text-xs px-4 py-2.5 rounded-lg flex items-center gap-2 transition-all shadow-md"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isBackingUp ? 'animate-spin' : ''}`} />
                    <span>{isBackingUp ? 'Creating Snapshot...' : 'Create Immediate Database Snapshot'}</span>
                  </button>}
                </div>

                {/* Backups List */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
                  {backupsList.map((b) => (
                    <div key={b.fileName} className="p-3 bg-bg border border-border-subtle rounded-lg text-xs">
                      <div className="font-semibold text-brand truncate">{b.fileName}</div>
                      <div className="flex justify-between items-center text-[11px] text-text-2 mt-1">
                        <span>Size: <strong className="text-text-1">{b.sizeKb}</strong></span>
                        <span className="bg-surface-2 text-brand font-semibold px-1.5 py-0.2 rounded text-[10px]">VERIFIED</span>
                      </div>
                      <div className="text-[10px] text-text-3 mt-1">
                        Created: {new Date(b.createdAt).toLocaleString()}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Audit Stream with Action Filtering */}
              <div className="bg-surface-1 rounded-xl border border-border-subtle shadow-sm overflow-hidden space-y-4 p-5">
                <div className="flex flex-wrap justify-between items-center gap-3">
                  <div>
                    <h4 className="font-semibold text-brand text-sm  r">
                      Immutable Historical Audit Log Stream
                    </h4>
                    <p className="text-xs text-text-2">
                      Captures all site diary submissions, approval decisions, job cards, and project creations
                    </p>
                  </div>

                  {/* Filter Chips */}
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    {['ALL', 'REPORT_APPROVE', 'SUBMIT_REPORT', 'REQUEST_APPROVE', 'SUBMIT_REQUEST', 'SIGN_OFF', 'BACKUP_CREATED'].map((act) => (
                      <button
                        key={act}
                        onClick={() => setAuditFilter(act)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                          auditFilter === act
                            ? 'bg-brand text-on-brand'
                            : 'bg-surface-2 text-text-2 hover:bg-surface-3'
                        }`}
                      >
                        {act}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Audit Entries List */}
                <div className="divide-y divide-slate-100 text-xs">
                  {auditLogs
                    .filter((log) => auditFilter === 'ALL' || log.action === auditFilter)
                    .map((log) => {
                      const isExpanded = expandedAuditId === log.id;
                      return (
                        <div key={log.id} className="py-3 space-y-2 hover:bg-bg/70 p-2 rounded-lg transition-colors">
                          <div className="flex justify-between items-start">
                            <div className="flex items-center gap-2">
                              <span
                                className={`font-semibold text-[10px] px-2 py-0.5 rounded ${
                                  log.action.includes('APPROVE') || log.action.includes('SIGN_OFF')
                                    ? 'bg-surface-2 text-brand'
                                    : log.action.includes('SUBMIT')
                                    ? 'bg-surface-2 text-text-1'
                                    : log.action.includes('BACKUP')
                                    ? 'bg-surface-2 text-text-1'
                                    : 'bg-surface-3 text-text-1'
                                }`}
                              >
                                {log.action}
                              </span>
                              <span className="font-semibold text-brand text-xs">{log.entityType}</span>
                              <span className="text-[11px] text-text-2">ID: {log.entityId}</span>
                            </div>

                            <div className="text-right text-[11px] text-text-2">
                              <span>{new Date(log.timestamp).toLocaleString()}</span>
                              <span className="ml-2 bg-surface-2 px-1.5 py-0.5 rounded font-mono text-[10px]">
                                IP: {log.ipAddress || 'Not recorded'}
                              </span>
                            </div>
                          </div>

                          <div className="flex justify-between items-center text-[11px]">
                            <div className="text-text-2">
                              Operator:{' '}
                              <strong className="text-text-1">
                                {log.user?.fullName || log.user?.username || 'Authorized Operator'}
                              </strong>
                              {log.user?.role && (
                                <span className="ml-1.5 text-text-2">
                                  ({log.user.role.roleName} · L{log.user.role.hierarchyLevel} {log.user.role.wing})
                                </span>
                              )}
                            </div>

                            {(log.preState || log.postState) && (
                              <button
                                onClick={() => setExpandedAuditId(isExpanded ? null : log.id)}
                                className="text-brand font-semibold hover:underline text-[11px]"
                              >
                                {isExpanded ? 'Hide State Diff' : 'Inspect State Diff →'}
                              </button>
                            )}
                          </div>

                          {/* Expandable Pre/Post State Diff */}
                          {isExpanded && (
                            <div className="grid grid-cols-2 gap-2 pt-2 text-[10px] font-mono">
                              <div className="p-2 bg-surface-2 rounded border border-border-subtle overflow-x-auto">
                                <div className="font-semibold text-text-2 mb-1">Pre-State:</div>
                                <pre className="text-text-1 whitespace-pre-wrap">
                                  {log.preState ? JSON.stringify(JSON.parse(log.preState), null, 2) : 'null (Created)'}
                                </pre>
                              </div>
                              <div className="p-2 bg-surface-2 rounded border border-border-strong overflow-x-auto">
                                <div className="font-semibold text-brand mb-1">Post-State:</div>
                                <pre className="text-text-1 whitespace-pre-wrap">
                                  {log.postState ? JSON.stringify(JSON.parse(log.postState), null, 2) : 'null'}
                                </pre>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {showPresentationWalkthrough && (
        <PresentationWalkthrough
          showDailyReport={can('module.daily_report.view')}
          showIncentives={can('module.incentives.view')}
          onClose={() => setShowPresentationWalkthrough(false)}
          onOpenDailyReport={() => {
            setShowPresentationWalkthrough(false);
            setCurrentTab('daily_report');
          }}
          onOpenIncentives={() => {
            setShowPresentationWalkthrough(false);
            setCurrentTab('incentives');
          }}
        />
      )}

      {switchTo && <ModalOverlay className="fixed inset-0 flex items-center justify-center bg-black/50 p-4"><section className="rounded-xl bg-surface-1 p-5"><h2>Discard this report draft and switch project?</h2><div className="mt-4 flex gap-3"><button onClick={() => setSwitchTo('')}>Cancel</button><button onClick={() => { setDiaryDirty(false); setSelectedProjectId(switchTo); setSwitchTo(''); }}>Discard and switch</button></div></section></ModalOverlay>}
      {jobCardCompletionId && (
        <ModalOverlay className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4">
          <section role="dialog" aria-modal="true" aria-labelledby="job-card-signoff-title" className="w-full max-w-md rounded-xl border border-border-subtle bg-surface-1 p-5 shadow-xl">
            <h2 id="job-card-signoff-title" className="text-base font-semibold text-brand">Sign off {jobCards.find(card => card.id === jobCardCompletionId)?.jobNumber} ? {jobCards.find(card => card.id === jobCardCompletionId)?.equipmentCode}</h2>
            <p className="mt-2 text-sm text-text-2">Record the completed work before marking this job card complete.</p>
            <label className="mt-3 block text-xs font-semibold text-text-1">Work completed
              <textarea autoFocus required value={jobCardWorkDone} onChange={(event) => setJobCardWorkDone(event.target.value)} rows={4} className="mt-1 w-full rounded-lg border border-border-strong bg-surface-1 p-2 text-sm font-normal" />
            </label>
            {actionError && <p role="alert" className="mt-3 rounded-lg border border-danger/30 bg-danger/5 p-2 text-xs text-danger">{actionError}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" disabled={isUpdatingJobCard} onClick={() => setJobCardCompletionId(null)} className="rounded-lg border border-border-strong px-3 py-2 text-xs font-semibold text-text-1 disabled:opacity-50">Cancel</button>
              <button type="button" disabled={isUpdatingJobCard || !jobCardWorkDone.trim()} onClick={() => void confirmJobCardCompletion()} className="rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-on-brand disabled:opacity-50">{isUpdatingJobCard ? 'Signing off…' : 'Confirm completion'}</button>
            </div>
          </section>
        </ModalOverlay>
      )}

      {approvalConfirmation && (
        <ModalOverlay className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4">
          <section role="alertdialog" aria-modal="true" aria-labelledby="requisition-confirmation-title" className="w-full max-w-md rounded-xl border border-border-subtle bg-surface-1 p-5 shadow-xl">
            <h2 id="requisition-confirmation-title" className="text-base font-semibold text-brand">
              {approvalConfirmation.action === 'APPROVE' ? 'Confirm requisition approval' : 'Confirm requisition rejection'}
            </h2>
            <p className="mt-2 text-sm text-text-2">
              {approvalConfirmation.action === 'APPROVE'
                ? 'Approving this request advances it to the next approval step or completes its route.'
                : 'Rejecting this request returns it to the requester. Provide a reason for the audit trail.'}
            </p>
            <p className="my-2 font-semibold">{requisitions.find(r => r.id === approvalConfirmation.reqId)?.referenceNo || approvalConfirmation.reqId} ? ETB {(requisitions.find(r => r.id === approvalConfirmation.reqId)?.estimatedAmount ?? 0).toLocaleString()}</p>
            {approvalConfirmation.action === 'REJECT' && (
              <label className="mt-3 block text-xs font-semibold text-text-1">
                Rejection reason
                <textarea value={approvalRemarks} onChange={(event) => setApprovalRemarks(event.target.value)} rows={3} className="mt-1 w-full rounded-lg border border-border-strong bg-surface-1 p-2 text-sm font-normal" required />
              </label>
            )}
            {actionError && <p role="alert" className="mt-3 rounded-lg border border-danger/30 bg-danger/5 p-2 text-xs text-danger">{actionError}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" disabled={isProcessingApproval} onClick={() => setApprovalConfirmation(null)} className="rounded-lg border border-border-strong px-3 py-2 text-xs font-semibold text-text-1 disabled:opacity-50">Cancel</button>
              <button type="button" disabled={isProcessingApproval || (approvalConfirmation.action === 'REJECT' && !approvalRemarks.trim())} onClick={() => void handleApprovalAction(approvalConfirmation.reqId, approvalConfirmation.action, approvalRemarks)} className={`rounded-lg px-3 py-2 text-xs font-semibold text-on-brand disabled:opacity-50 ${approvalConfirmation.action === 'REJECT' ? 'bg-danger' : 'bg-brand'}`}>
                {isProcessingApproval ? 'Processing…' : approvalConfirmation.action === 'APPROVE' ? 'Confirm approval' : 'Confirm rejection'}
              </button>
            </div>
          </section>
        </ModalOverlay>
      )}

      {/* MODAL 2: REGISTER NEW GEOTECHNICAL PROJECT */}
      {showNewProjectModal && (
        <ModalOverlay className="fixed inset-0 bg-brand/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-surface-1 rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-border-subtle">
            <div className="flex justify-between items-center pb-3 border-b border-border-subtle">
              <div className="flex items-center gap-2">
                <FolderPlus className="w-5 h-5 text-brand" />
                <h3 className="font-semibold text-brand text-base">Register New Geotechnical Project</h3>
              </div>
              <button aria-label="Close dialog"
                onClick={() => setShowNewProjectModal(false)}
                className="text-text-3 hover:text-text-2"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {creationError && <p role="alert" className="mt-3 text-danger">{creationError}</p>}
            <form onSubmit={handleCreateProjectSubmit} aria-busy={creating} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="page-field-1" className="font-semibold text-text-1 block mb-1">Project Code:</label>
                  <input id="page-field-1"
                    type="text"
                    value={newProjectForm.projectCode}
                    onChange={(e) => setNewProjectForm({ ...newProjectForm, projectCode: e.target.value })}
                    className="w-full border border-border-strong rounded p-2 font-semibold text-brand"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="page-field-2" className="font-semibold text-text-1 block mb-1">Contract Sum (ETB):</label>
                  <input id="page-field-2"
                    type="number"
                    value={newProjectForm.contractAmount}
                    onChange={(e) =>
                      setNewProjectForm({ ...newProjectForm, contractAmount: parseFloat(e.target.value) || 0 })
                    }
                    className="w-full border border-border-strong rounded p-2 font-semibold text-brand"
                    required
                  />
                </div>
              </div>

              <div>
                <label htmlFor="page-field-3" className="font-semibold text-text-1 block mb-1">Project Name:</label>
                <input id="page-field-3"
                  type="text"
                  placeholder="e.g. Lideta Commercial Shoring & Deep Piling"
                  value={newProjectForm.projectName}
                  onChange={(e) => setNewProjectForm({ ...newProjectForm, projectName: e.target.value })}
                  className="w-full border border-border-strong rounded p-2 font-medium text-text-1"
                  required
                />
              </div>

              <div>
                <label htmlFor="page-field-4" className="font-semibold text-text-1 block mb-1">Client Name:</label>
                <input id="page-field-4"
                  type="text"
                  placeholder="e.g. MIDROC Construction Ethiopia"
                  value={newProjectForm.clientName}
                  onChange={(e) => setNewProjectForm({ ...newProjectForm, clientName: e.target.value })}
                  className="w-full border border-border-strong rounded p-2 font-medium text-text-1"
                  required
                />
              </div>

              <div>
                <label htmlFor="page-field-5" className="font-semibold text-text-1 block mb-1">Site Location / Address:</label>
                <input id="page-field-5"
                  type="text"
                  value={newProjectForm.locationAddress}
                  onChange={(e) => setNewProjectForm({ ...newProjectForm, locationAddress: e.target.value })}
                  className="w-full border border-border-strong rounded p-2 text-text-1"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="page-field-6" className="font-semibold text-text-1 block mb-1">Start Date:</label>
                  <input id="page-field-6"
                    type="date"
                    value={newProjectForm.startDate}
                    onChange={(e) => setNewProjectForm({ ...newProjectForm, startDate: e.target.value })}
                    className="w-full border border-border-strong rounded p-2 text-text-1"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="page-field-7" className="font-semibold text-text-1 block mb-1">End Date:</label>
                  <input id="page-field-7"
                    type="date"
                    value={newProjectForm.endDate}
                    onChange={(e) => setNewProjectForm({ ...newProjectForm, endDate: e.target.value })}
                    className="w-full border border-border-strong rounded p-2 text-text-1"
                    required
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={creating}
                className="w-full py-2.5 bg-brand text-on-brand font-semibold rounded-lg hover:bg-brand-hover transition-colors shadow-md mt-4 flex items-center justify-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>Initialize Project & Allocate Baseline Budget</span>
              </button>
            </form>
          </div>
        </ModalOverlay>
      )}

      {/* MODAL 3: OPEN WORKSHOP JOB CARD */}
      {showJobCardModal && (
        <ModalOverlay className="fixed inset-0 bg-brand/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-surface-1 rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-border-subtle">
            <div className="flex justify-between items-center pb-3 border-b border-border-subtle">
              <div className="flex items-center gap-2">
                <Hammer className="w-5 h-5 text-brand" />
                <h3 className="font-semibold text-brand text-base">Open Workshop Maintenance Job Card</h3>
              </div>
              <button aria-label="Close dialog"
                onClick={() => setShowJobCardModal(false)}
                className="text-text-3 hover:text-text-2"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {creationError && <p role="alert" className="mt-3 text-danger">{creationError}</p>}
            <form onSubmit={handleCreateJobCardSubmit} aria-busy={creating} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="page-field-8" className="font-semibold text-text-1 block mb-1">Equipment Code:</label>
                  <select id="page-field-8"
                    value={newJobCardForm.equipmentCode}
                    onChange={(e) => setNewJobCardForm({
                      ...newJobCardForm,
                      equipmentCode: e.target.value,
                      currentHours: fleetList.find((asset) => asset.assetCode === e.target.value)?.currentHours ?? 0,
                    })}
                    className="w-full border border-border-strong rounded p-2 font-semibold text-brand"
                  >
                    {fleetList.map((f) => (
                      <option key={f.assetCode} value={f.assetCode}>
                        {f.assetCode} — {f.modelName.substring(0, 24)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="page-field-9" className="font-semibold text-text-1 block mb-1">Service Type:</label>
                  <select id="page-field-9"
                    value={newJobCardForm.serviceType}
                    onChange={(e) => setNewJobCardForm({ ...newJobCardForm, serviceType: e.target.value as any })}
                    className="w-full border border-border-strong rounded p-2 font-semibold text-brand"
                  >
                    <option value="PREVENTIVE_250H">250h Engine Lube & Fuel Filter</option>
                    <option value="PREVENTIVE_500H">500h Hydraulic System & Filter</option>
                    <option value="EMERGENCY_REPAIR">Emergency Breakdown Repair</option>
                    <option value="OVERHAUL">Major Overhaul & Kelly Bar Rebuild</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="page-field-10" className="font-semibold text-text-1 block mb-1">Reported Issue / Work Description:</label>
                <textarea id="page-field-10"
                  rows={2}
                  value={newJobCardForm.reportedIssue}
                  onChange={(e) => setNewJobCardForm({ ...newJobCardForm, reportedIssue: e.target.value })}
                  className="w-full border border-border-strong rounded p-2 text-text-1 font-medium"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="page-field-11" className="font-semibold text-text-1 block mb-1">Assigned Master Mechanic:</label>
                  <select id="page-field-11"
                    value={newJobCardForm.assignedMechanicId}
                    onChange={(e) => setNewJobCardForm({ ...newJobCardForm, assignedMechanicId: e.target.value })}
                    className="w-full border border-border-strong rounded p-2 text-text-1"
                    required
                  >
                    <option value="">Select active MECH department user</option>
                    {fleetMechanics.map((mechanic) => <option key={mechanic.id} value={mechanic.id}>{mechanic.fullName}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="page-field-12" className="font-semibold text-text-1 block mb-1">Current Hour Meter:</label>
                  <input id="page-field-12"
                    type="number"
                    value={newJobCardForm.currentHours}
                    onChange={(e) =>
                      setNewJobCardForm({ ...newJobCardForm, currentHours: parseFloat(e.target.value) || 0 })
                    }
                    className="w-full border border-border-strong rounded p-2 text-text-1 font-semibold"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="page-field-13" className="font-semibold text-text-1 block mb-1">Estimated Labor Hours:</label>
                  <input id="page-field-13"
                    type="number"
                    value={newJobCardForm.laborHours}
                    onChange={(e) =>
                      setNewJobCardForm({ ...newJobCardForm, laborHours: parseFloat(e.target.value) || 0 })
                    }
                    className="w-full border border-border-strong rounded p-2 text-text-1"
                  />
                </div>
                <div>
                  <label htmlFor="page-field-14" className="font-semibold text-text-1 block mb-1">Estimated Parts Cost (ETB):</label>
                  <input id="page-field-14"
                    type="number"
                    value={newJobCardForm.totalCost}
                    onChange={(e) =>
                      setNewJobCardForm({ ...newJobCardForm, totalCost: parseFloat(e.target.value) || 0 })
                    }
                    className="w-full border border-border-strong rounded p-2 font-semibold text-brand"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={creating}
                className="w-full py-2.5 bg-brand text-on-brand font-semibold rounded-lg hover:bg-brand-hover transition-colors shadow-md mt-4 flex items-center justify-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>Dispatch Job Card to Central Workshop</span>
              </button>
            </form>
          </div>
        </ModalOverlay>
      )}

      {showPasswordModal && (
        <ModalOverlay className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4">
          <section role="dialog" aria-modal="true" aria-labelledby="change-password-title" className="w-full max-w-md rounded-2xl border border-border-subtle bg-surface-1 p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between border-b border-border-subtle pb-3">
              <div>
                <h2 id="change-password-title" className="text-base font-semibold text-brand">Change Password</h2>
                <p className="mt-1 text-xs text-text-2">Signed in as {activeRole.name}</p>
              </div>
              <button type="button" onClick={closePasswordModal} aria-label="Close password dialog" className="rounded-lg p-1.5 text-text-3 hover:bg-bg hover:text-text-1">
                <X className="h-4 w-4" />
              </button>
            </div>

            {passwordError && <p role="alert" className="mb-3 rounded-lg border border-danger/30 bg-danger/5 p-2 text-xs text-danger">{passwordError}</p>}
            {passwordSuccess && <p role="status" className="mb-3 rounded-lg border border-brand/30 bg-brand/5 p-2 text-xs font-semibold text-brand">{passwordSuccess}</p>}

            <form onSubmit={handleChangePassword} className="space-y-3">
              <label className="block text-xs font-semibold text-text-1">
                Current Password
                <input type="password" autoComplete="current-password" required value={passwordForm.currentPassword} onChange={(e) => setPasswordForm({ ...passwordForm, currentPassword: e.target.value })} className="mt-1 w-full rounded-lg border border-border-strong p-2.5 text-sm" />
              </label>
              <label className="block text-xs font-semibold text-text-1">
                New Password
                <input type="password" autoComplete="new-password" minLength={8} required value={passwordForm.newPassword} onChange={(e) => setPasswordForm({ ...passwordForm, newPassword: e.target.value })} className="mt-1 w-full rounded-lg border border-border-strong p-2.5 text-sm" />
              </label>
              <label className="block text-xs font-semibold text-text-1">
                Confirm New Password
                <input type="password" autoComplete="new-password" minLength={8} required value={passwordForm.confirmPassword} onChange={(e) => setPasswordForm({ ...passwordForm, confirmPassword: e.target.value })} className="mt-1 w-full rounded-lg border border-border-strong p-2.5 text-sm" />
              </label>
              <p className="text-[11px] text-text-3">Use at least 8 characters. Your current password is required to confirm the change.</p>
              <button type="submit" disabled={passwordSaving} className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-on-brand disabled:opacity-50">
                <KeyRound className="h-4 w-4" />
                {passwordSaving ? 'Updating…' : 'Update Password'}
              </button>
            </form>
          </section>
        </ModalOverlay>
      )}

      {/* MOBILE BOTTOM MENU */}
      <nav
        aria-label="Phone navigation"
        className="fixed inset-x-0 bottom-0 z-20 flex border-t border-border-subtle bg-surface-1 pb-[env(safe-area-inset-bottom)] shadow-[0_-2px_10px_rgba(0,0,0,0.08)] md:hidden"
      >
        {mobilePrimaryItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setCurrentTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 px-1 py-1.5 text-[10px] font-semibold transition-colors ${
                isActive ? 'text-brand' : 'text-text-3'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span className="w-full truncate text-center">{mobileLabel(item)}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileNavOpen(true)}
          aria-expanded={mobileNavOpen}
          aria-label="More sections"
          className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 px-1 py-1.5 text-[10px] font-semibold transition-colors ${
            mobileNavOpen ? 'text-brand' : 'text-text-3'
          }`}
        >
          <Menu className="h-5 w-5" />
          <span className="w-full truncate text-center">More</span>
        </button>
      </nav>
    </div>
  );
}

