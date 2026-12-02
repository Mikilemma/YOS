import express, { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import cors from 'cors';
import { existsSync } from 'fs';
import path from 'path';
import * as bcrypt from 'bcryptjs';
import prisma from './prisma';
import { initializeDatabase } from './startup';
import {
  authenticateToken,
  optionalAuth,
  generateToken,
  requireMinRoleLevel,
  AuthenticatedRequest,
} from './middleware/auth';
import { ProjectService } from './services/project.service';
import { ReportingService } from './services/reporting.service';
import { DailyReportWorkflowService } from './services/daily-report-workflow.service';
import {
  TurnoverExpenseCategory,
  TurnoverPeriod,
  TurnoverRateCategory,
  TurnoverService,
} from './services/turnover.service';
import { RequestService } from './services/request.service';
import { IncentiveWorkflowService } from './services/incentive-workflow.service';
import { PlanningService } from './services/planning.service';
import { BudgetService } from './services/budget.service';
import { ExportService } from './services/export.service';
import { MaintenanceService } from './services/maintenance.service';
import { BackupService } from './services/backup.service';

import { geotechnicalService } from './services/geotechnical.service';
import { storeInventoryService } from './services/store.service';
import { NotFoundError, UserService } from './services/user.service';
import { PermissionService } from './services/permission.service';
import { ReportIncentiveService } from './services/report-incentive.service';
import { resolveProjectAssignmentRole } from './services/project-assignment-role';
import { removeStoredMedia, storeIncomingMedia } from './services/media.service';
import {
  requireAnyScopePermission,
  requirePermission,
  requirePermissionForRequest,
} from './middleware/permission';

import { diaryCatalog } from './diary-catalog';

const app = express();
app.use(cors());
app.use(express.json({ limit: '20mb' }));
app.use('/media', express.static(path.resolve(process.cwd(), 'uploads'), {
  dotfiles: 'deny',
  index: false,
  setHeaders: (res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');
  },
}));

app.use('/api/projects/:projectId/diary-catalog', diaryCatalog);

// Health Check
app.get('/api/health', (req: Request, res: Response) => {
  res.json({
    status: 'HEALTHY',
    system: 'YAFRA Operating System (YOS)',
    version: '1.0.0-rev01',
    timestamp: new Date().toISOString(),
  });
});

// ---------------------------------------------------------------------
// AUTHENTICATION ROUTES
// ---------------------------------------------------------------------

app.post('/api/auth/login', async (req: Request, res: Response) => {
  const { username, password } = req.body;
  if (!username || !password) {
    res.status(400).json({ error: 'Username and password required' });
    return;
  }

  const user = await prisma.user.findUnique({
    where: { username },
    include: { role: true, department: true },
  });

  if (!user || !user.isActive) {
    res.status(401).json({ error: 'Invalid username or account is deactivated' });
    return;
  }

  const isValid = await bcrypt.compare(password, user.passwordHash);
  if (!isValid) {
    res.status(401).json({ error: 'Invalid password' });
    return;
  }

  const token = generateToken({
    id: user.id,
    username: user.username,
    email: user.email,
    fullName: user.fullName,
    roleName: user.role.roleName,
    hierarchyLevel: user.role.hierarchyLevel,
    wing: user.role.wing,
    departmentCode: user.department.code,
  });

  res.json({
    token,
    user: {
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      roleName: user.role.roleName,
      hierarchyLevel: user.role.hierarchyLevel,
      wing: user.role.wing,
      department: user.department.name,
    },
  });
});

app.get('/api/auth/me', authenticateToken, (req: AuthenticatedRequest, res: Response) => {
  res.json({ user: req.user });
});

app.get('/api/auth/me/permissions', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const role = await prisma.role.findUnique({
      where: { roleName: req.user!.roleName },
      select: { id: true },
    });
    if (!role) {
      res.status(403).json({ error: `Role "${req.user!.roleName}" not found` });
      return;
    }

    const grants = await PermissionService.resolveGrants(role.id);
    res.json({
      user: req.user,
      permissions: PermissionService.effectivePermissionKeys(grants),
      grants,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to load permissions' });
  }
});

app.post('/api/auth/change-password', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    const result = await UserService.changeOwnPassword(req.user!.id, currentPassword, newPassword);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Unable to change password.' });
  }
});

// ---------------------------------------------------------------------
// MODULE 01: PROJECT REGISTRY ROUTES
// ---------------------------------------------------------------------

app.get('/api/projects', optionalAuth, requireAnyScopePermission(
  'module.executive.view',
  'module.fleet.create',
  'module.planning.create',
  'module.civil.view',
  'module.daily_report.view',
  'module.daily_report.create',
  'module.daily_report.submit',
  'module.approvals.configure',
), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const projects = await ProjectService.listProjects(req.user?.id, req.user?.hierarchyLevel);
    res.json({ projects });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post(
  '/api/projects',
  optionalAuth,
  requirePermission('module.civil.create', { scopeType: 'COMPANY', action: 'C' }),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const project = await ProjectService.createProject(req.body, req.user!.id);
      res.status(201).json({ project });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  }
);

app.get(
  '/api/projects/:projectId/employees',
  optionalAuth,
  async (req: AuthenticatedRequest, res: Response, next) => {
    try {
      if (!req.user) { res.status(401).json({ error: 'User not authenticated' }); return; }
      const role = await prisma.role.findUnique({
        where: { roleName: req.user.roleName },
        select: { id: true },
      });
      if (!role) { res.status(403).json({ error: 'Role not found' }); return; }
      const accessChecks = await Promise.all([
        ['module.daily_report.view', 'V'],
        ['module.daily_report.create', 'C'],
        ['module.daily_report.submit', 'S'],
        ['module.daily_report.update', 'U'],
      ].map(([permissionKey, action]) => PermissionService.effectiveAccess(
        req.user!.id,
        role.id,
        req.user!.hierarchyLevel,
        req.user!.wing,
        req.user!.departmentCode,
        permissionKey,
        action as any,
        'PROJECT',
        req.params.projectId
      )));
      if (!accessChecks.some((access) => access.allowed)) {
        res.status(403).json({ error: 'Insufficient project daily-report permission' });
        return;
      }
      const requiresAssignment = accessChecks.some((access) => access.allowed && access.scope === 'PROJECT');
      if (requiresAssignment && req.user.hierarchyLevel < 5) {
        const assignment = await prisma.projectAssignment.findUnique({
          where: { userId_projectId: { userId: req.user.id, projectId: req.params.projectId } },
          select: { isActive: true },
        });
        if (!assignment?.isActive) {
          res.status(403).json({ error: 'You are not assigned to this project' });
          return;
        }
      }
      next();
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Project employee access check failed' });
    }
  },
  async (req: Request, res: Response) => {
    try {
      const employees = await prisma.projectAssignment.findMany({
        where: {
          projectId: req.params.projectId,
          isActive: true,
          user: { isActive: true },
        },
        select: {
          assignmentRole: true,
          user: {
            select: { id: true, employeeNo: true, fullName: true, profileImageUrl: true, role: { select: { roleName: true } } },
          },
        },
        orderBy: { user: { fullName: 'asc' } },
      });
      res.json({
        employees: employees.map(({ user, assignmentRole }) => ({
          ...user,
          assignmentRole: resolveProjectAssignmentRole(assignmentRole, user.role.roleName),
        })),
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  }
);

app.get('/api/projects/:id', optionalAuth, requirePermission('module.civil.view', {
  scopeValueFrom: 'params',
  scopeValueParam: 'id',
}), async (req: Request, res: Response) => {
  try {
    const project = await ProjectService.getProjectDetails(req.params.id);
    res.json({ project });
  } catch (err: any) {
    res.status(404).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------
// MODULE 01: DAILY SITE REPORTING & OFFLINE SYNC ROUTES
// ---------------------------------------------------------------------

app.get(
  '/api/reports/daily/recent',
  optionalAuth,
  requireAnyScopePermission('module.daily_report.view'),
  async (req: AuthenticatedRequest, res: Response) => {
  try {
    const role = await prisma.role.findUnique({
      where: { roleName: req.user!.roleName },
      select: { id: true },
    });
    if (!role) {
      res.status(403).json({ error: 'Role not found' });
      return;
    }
    const scopeFilter = await PermissionService.dailyReportScopeFilter(req.user!.id, role.id);
    if (!scopeFilter) {
      res.status(403).json({ error: 'Daily-report viewing is not permitted' });
      return;
    }
    const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const departmentId = typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const fromDate = typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined;
    const toDate = typeof req.query.toDate === 'string' ? req.query.toDate : undefined;
    const allowedStatuses = new Set(['DRAFT', 'SUBMITTED', 'REVIEWED', 'APPROVED', 'REJECTED']);
    const isValidDate = (value?: string) => {
      if (!value) return true;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
      const parsed = new Date(`${value}T00:00:00.000Z`);
      return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
    };
    if (status && status !== 'ALL' && !allowedStatuses.has(status)) {
      res.status(400).json({ error: 'Unsupported report status filter.' });
      return;
    }
    if (!isValidDate(fromDate) || !isValidDate(toDate) || (fromDate && toDate && fromDate > toDate)) {
      res.status(400).json({ error: 'Enter a valid report date range.' });
      return;
    }
    const pageValue = req.query.page === undefined ? 1 : Number(req.query.page);
    const pageSizeValue = req.query.pageSize === undefined ? 10 : Number(req.query.pageSize);
    if (!Number.isSafeInteger(pageValue) || pageValue < 1 ||
      !Number.isSafeInteger(pageSizeValue) || pageSizeValue < 1 || pageSizeValue > 100) {
      res.status(400).json({ error: 'Report page and page size must be valid positive numbers.' });
      return;
    }
    const conditions: Prisma.DailyReportWhereInput[] = [scopeFilter];
    if (projectId) conditions.push({ projectId });
    if (status && status !== 'ALL') conditions.push({ approvalStatus: status });
    if (departmentId) conditions.push({ preparedBy: { departmentId } });
    if (fromDate || toDate) {
      const dateRange: Prisma.DateTimeFilter<'DailyReport'> = {};
      if (fromDate) dateRange.gte = new Date(`${fromDate}T00:00:00.000Z`);
      if (toDate) dateRange.lt = new Date(new Date(`${toDate}T00:00:00.000Z`).getTime() + 86400000);
      conditions.push({ reportDate: dateRange });
    }
    if (search) {
      conditions.push({
        OR: [
          { project: { projectCode: { contains: search } } },
          { project: { projectName: { contains: search } } },
          { preparedBy: { fullName: { contains: search } } },
        ],
      });
    }
    const where: Prisma.DailyReportWhereInput = { AND: conditions };
    const [reports, total, departmentUsers] = await Promise.all([
      prisma.dailyReport.findMany({
        where,
        skip: (pageValue - 1) * pageSizeValue,
        take: pageSizeValue,
        orderBy: [{ reportDate: 'desc' }, { revisionNo: 'desc' }],
        include: {
          project: true,
          preparedBy: {
            select: {
              id: true,
              fullName: true,
              username: true,
              profileImageUrl: true,
              roleId: true,
              departmentId: true,
              department: { select: { id: true, name: true } },
            },
          },
          attachments: { orderBy: { createdAt: 'asc' } },
          productionLogs: true,
          manpowerLogs: true,
          employeeLogs: { include: { employee: { select: { id: true, fullName: true, employeeNo: true, profileImageUrl: true } } } },
          equipmentLogs: { include: { equipment: true } },
          approvalInstances: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            include: {
              route: {
                include: {
                  steps: { include: { approverRole: { select: { id: true, roleName: true } } }, orderBy: { stepNo: 'asc' } },
                },
              },
              actions: { include: { approver: { select: { fullName: true } } }, orderBy: { actedAt: 'asc' } },
            },
          },
        },
      }),
      prisma.dailyReport.count({ where }),
      prisma.user.findMany({
        where: { dailyReports: { some: scopeFilter } },
        select: { department: { select: { id: true, name: true } } },
        distinct: ['departmentId'],
      }),
    ]);
    const departments = Array.from(
      new Map(departmentUsers.map(({ department }) => [department.id, department])).values()
    ).sort((a, b) => a.name.localeCompare(b.name));
    res.json({ reports, total, page: pageValue, pageSize: pageSizeValue, departments });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get(
  '/api/reports/daily/pending',
  optionalAuth,
  requireAnyScopePermission('module.daily_report.view'),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const reports = await DailyReportWorkflowService.listPendingForUser(req.user!.id);
      res.json({ reports });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  }
);

app.get(
  '/api/reports/daily/analytics',
  optionalAuth,
  requireAnyScopePermission('module.daily_report.view'),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : '';
      if (!projectId) {
        res.status(400).json({ error: 'projectId is required' });
        return;
      }
      const role = await prisma.role.findUnique({
        where: { roleName: req.user!.roleName },
        select: { id: true },
      });
      if (!role) {
        res.status(403).json({ error: 'Role not found' });
        return;
      }
      const analytics = await ReportingService.getDailyReportAnalytics(
        projectId,
        req.user!.id,
        role.id
      );
      res.json(analytics);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  }
);

app.post(
  '/api/reports/daily',
  optionalAuth,
  requirePermission('module.daily_report.create', {
    action: 'C',
    scopeValueFrom: 'body',
    scopeValueParam: 'projectId',
  }),
  requirePermission('module.daily_report.submit', {
    action: 'S',
    scopeValueFrom: 'body',
    scopeValueParam: 'projectId',
  }),
  async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const report = await ReportingService.submitDailyReport(req.body, userId);
    res.status(201).json({ report });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post(
  '/api/reports/daily/:id/attachments',
  optionalAuth,
  requireAnyScopePermission('module.daily_report.create'),
  async (req: AuthenticatedRequest, res: Response) => {
    let stored: Awaited<ReturnType<typeof storeIncomingMedia>> | undefined;
    try {
      const report = await prisma.dailyReport.findUnique({
        where: { id: req.params.id },
        select: { id: true, preparedById: true },
      });
      if (!report) { res.status(404).json({ error: 'Daily report not found.' }); return; }
      if (report.preparedById !== req.user!.id) {
        res.status(403).json({ error: 'Only the report author can add attachments.' });
        return;
      }

      const name = typeof req.query.fileName === 'string' ? req.query.fileName : '';
      if (!name) { res.status(400).json({ error: 'A file name is required.' }); return; }
      stored = await storeIncomingMedia(req, name, 'reports');
      const attachment = await prisma.dailyReportAttachment.create({
        data: {
          dailyReportId: report.id,
          uploadedById: req.user!.id,
          fileName: stored.fileName,
          mimeType: stored.mimeType,
          storagePath: stored.storagePath,
          byteSize: stored.byteSize,
        },
      });
      res.status(201).json({ attachment: { ...attachment, url: stored.url } });
    } catch (err: any) {
      if (stored) await removeStoredMedia(stored.storagePath);
      const tooLarge = String(err.message || '').includes('too large');
      res.status(tooLarge ? 413 : 400).json({ error: err.message || 'Unable to save report attachment.' });
    }
  }
);

app.post('/api/reports/offline-sync', optionalAuth, requirePermission('module.daily_report.create', { action: 'C' }), requirePermission('module.daily_report.submit', { action: 'S' }), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const results = await ReportingService.processOfflineSyncQueue(req.body.queue, userId);
    res.json({ syncResults: results });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.patch(
  '/api/reports/:id/status',
  optionalAuth,
  requireAnyScopePermission('module.daily_report.view'),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { action, remarks } = req.body;
      const userId = req.user!.id;
      const updated = await ReportingService.updateReportStatus(
        req.params.id,
        action,
        userId,
        remarks
      );
      res.json({ report: updated });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  }
);

// ---------------------------------------------------------------------
// MODULE 01/03: WEEKLY TURNOVER AGGREGATOR
// ---------------------------------------------------------------------

app.get('/api/turnover/:projectId/week/:weekNumber', optionalAuth, requirePermission('module.turnover.view', {
  scopeValueFrom: 'params', scopeValueParam: 'projectId',
}), async (req: Request, res: Response) => {
  try {
    const summary = await TurnoverService.calculateWeeklyTurnover(
      req.params.projectId,
      parseInt(req.params.weekNumber, 10),
      req.query.year === undefined ? undefined : Number(req.query.year)
    );
    res.json({ turnover: summary });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/turnover/:projectId/period/:period', optionalAuth, requirePermission('module.turnover.view', {
  scopeValueFrom: 'params', scopeValueParam: 'projectId',
}), async (req: Request, res: Response) => {
  try {
    const period = req.params.period;
    if (!['day', 'week', 'month', 'year'].includes(period)) {
      res.status(400).json({ error: 'Period must be day, week, month, or year.' });
      return;
    }
    if (typeof req.query.date !== 'string') {
      res.status(400).json({ error: 'A reporting date in YYYY-MM-DD format is required.' });
      return;
    }
    const turnover = await TurnoverService.calculatePeriodTurnover(
      req.params.projectId,
      period as TurnoverPeriod,
      req.query.date
    );
    res.json({ turnover });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/turnover/:projectId/rates', optionalAuth, requirePermission('module.turnover.view', {
  scopeValueFrom: 'params', scopeValueParam: 'projectId',
}), async (req: Request, res: Response) => {
  try {
    const rates = await TurnoverService.listProjectRates(req.params.projectId);
    res.json({ rates });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.put('/api/turnover/:projectId/rates', optionalAuth, requirePermission('module.turnover.update', {
  action: 'U', scopeValueFrom: 'params', scopeValueParam: 'projectId',
}), async (req: Request, res: Response) => {
  try {
    const { category, itemName, unit, rateEtb } = req.body as {
      category?: unknown;
      itemName?: unknown;
      unit?: unknown;
      rateEtb?: unknown;
    };
    const allowedCategories = ['MANPOWER', 'PRODUCTION', 'CONSTRUCTION_MATERIAL', 'CONSUMABLE'];
    if (typeof category !== 'string' || !allowedCategories.includes(category)) {
      res.status(400).json({ error: 'Invalid turnover rate category.' });
      return;
    }
    if (typeof itemName !== 'string' || typeof unit !== 'string' || typeof rateEtb !== 'number') {
      res.status(400).json({ error: 'Item name, unit, and numeric ETB rate are required.' });
      return;
    }
    const rate = await TurnoverService.saveProjectRate(
      req.params.projectId,
      category as TurnoverRateCategory,
      itemName,
      unit,
      rateEtb
    );
    res.json({ rate });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/turnover/:projectId/expenses', optionalAuth, requirePermission('module.turnover.view', {
  scopeValueFrom: 'params', scopeValueParam: 'projectId',
}), async (req: Request, res: Response) => {
  try {
    const period = req.query.period;
    const date = req.query.date;
    if (typeof period !== 'string' || !['day', 'week', 'month', 'year'].includes(period)) {
      res.status(400).json({ error: 'Period must be day, week, month, or year.' });
      return;
    }
    if (typeof date !== 'string') {
      res.status(400).json({ error: 'A reporting date in YYYY-MM-DD format is required.' });
      return;
    }
    const expenses = await TurnoverService.listProjectExpenses(
      req.params.projectId,
      period as TurnoverPeriod,
      date
    );
    res.json({ expenses });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.put('/api/turnover/:projectId/expenses', optionalAuth, requirePermission('module.turnover.update', {
  action: 'U', scopeValueFrom: 'params', scopeValueParam: 'projectId',
}), async (req: Request, res: Response) => {
  try {
    const { expenseId, category, amount, referenceNo, description, expenseDate } = req.body as {
      expenseId?: unknown;
      category?: unknown;
      amount?: unknown;
      referenceNo?: unknown;
      description?: unknown;
      expenseDate?: unknown;
    };
    const allowedCategories = ['SUBCONTRACT', 'ACCOMMODATION', 'PETTY_CASH', 'OTHER', 'MOBILIZATION'];
    if (typeof category !== 'string' || !allowedCategories.includes(category)) {
      res.status(400).json({ error: 'Invalid turnover expense category.' });
      return;
    }
    if (
      (expenseId !== undefined && typeof expenseId !== 'string') ||
      typeof amount !== 'number' ||
      typeof referenceNo !== 'string' ||
      typeof description !== 'string' ||
      typeof expenseDate !== 'string'
    ) {
      res.status(400).json({ error: 'Expense amount, reference, description, and date are required.' });
      return;
    }
    const expense = await TurnoverService.saveProjectExpense({
      projectId: req.params.projectId,
      ...(typeof expenseId === 'string' ? { expenseId } : {}),
      category: category as TurnoverExpenseCategory,
      amount,
      referenceNo,
      description,
      expenseDate,
    });
    res.json({ expense });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------
// MODULE 02: PLANNING & S-CURVES
// ---------------------------------------------------------------------

app.get('/api/planning/:projectId/wbs', optionalAuth, requirePermission('module.planning.view', {
  scopeValueFrom: 'params', scopeValueParam: 'projectId',
}), async (req: Request, res: Response) => {
  try {
    const activities = await PlanningService.getProjectWBS(req.params.projectId);
    res.json({ activities });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/planning/:projectId/scurve', optionalAuth, requirePermission('module.planning.view', {
  scopeValueFrom: 'params', scopeValueParam: 'projectId',
}), async (req: Request, res: Response) => {
  try {
    const scurve = await PlanningService.getSCurveForecast(req.params.projectId);
    res.json({ scurve });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------
// MODULE 03: BUDGETING & COST CONTROL
// ---------------------------------------------------------------------

app.get('/api/budget/:projectId', optionalAuth, requirePermission('module.budget.view', {
  scopeValueFrom: 'params', scopeValueParam: 'projectId',
}), async (req: Request, res: Response) => {
  try {
    const budget = await BudgetService.getBudgetAnalytics(req.params.projectId);
    res.json({ budget });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------
// MODULE 04: REQUESTS & APPROVALS
// ---------------------------------------------------------------------

app.get('/api/requests', optionalAuth, requirePermission('module.approvals.view'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const requests = await RequestService.listRequests(req.user?.id, req.user?.hierarchyLevel);
    res.json({ requests });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/requests', optionalAuth, requirePermission('module.approvals.create', { action: 'C' }), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const request = await RequestService.createRequest(req.body, userId);
    res.status(201).json({ request });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.patch(
  '/api/requests/:id/action',
  optionalAuth,
  requirePermission('module.approvals.approve', { action: 'A' }),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { action, remarks } = req.body;
      const userId = req.user!.id;
      const updated = await RequestService.processApprovalAction(
        req.params.id,
        action,
        userId,
        remarks
      );
      res.json({ request: updated });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  }
);

// ---------------------------------------------------------------------
// MODULE 05: EMPLOYEE INCENTIVES
// ---------------------------------------------------------------------

app.get('/api/incentives', optionalAuth, requireAnyScopePermission('module.incentives.view'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const statements = await IncentiveWorkflowService.listStatementsForUser(req.user!.id);
    res.json({ statements });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Programmatic statement entry (used by integrations and the workflow verification
// suite). The dashboard creates statements from report tagging instead.
app.post(
  '/api/incentives',
  optionalAuth,
  requirePermission('module.incentives.create', {
    scopeType: 'PROJECT',
    scopeValueFrom: 'body',
    scopeValueParam: 'projectId',
    action: 'C',
  }),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const statement = await IncentiveWorkflowService.createStatement(req.body, req.user!.id);
      res.status(201).json({ statement });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  }
);

app.patch(
  '/api/incentives/:id/approval',
  optionalAuth,
  requireAnyScopePermission('module.incentives.view'),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { action, remarks, appraisalScorePercent } = req.body;
      const statement = await IncentiveWorkflowService.actOnStatement(
        req.params.id,
        req.user!.id,
        action,
        remarks,
        appraisalScorePercent
      );
      res.json({ statement });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  }
);

app.patch(
  '/api/incentives/:id/payment',
  optionalAuth,
  requirePermission('module.incentives.update', { action: 'U' }),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const statement = await IncentiveWorkflowService.recordPayment(
        req.params.id,
        req.user!.id,
        String(req.body.paymentReference || '')
      );
      res.json({ statement });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  }
);
// ---------------------------------------------------------------------
// FLEET TELEMETRY & MASTER ASSETS
// ---------------------------------------------------------------------

app.get('/api/fleet', optionalAuth, requirePermission('module.fleet.view'), async (req: Request, res: Response) => {
  try {
    const fleet = await prisma.equipmentMaster.findMany({
      orderBy: { assetCode: 'asc' },
    });
    res.json({ fleet });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/fleet/mechanics', optionalAuth, requirePermission('module.fleet.view', { scopeType: 'COMPANY' }), async (_req: Request, res: Response) => {
  try {
    const mechanics = await MaintenanceService.listMechanics();
    res.json({ mechanics });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------
// FLEET PREVENTIVE MAINTENANCE & WORKSHOP JOB CARDS
// ---------------------------------------------------------------------

app.get('/api/fleet/maintenance', optionalAuth, requirePermission('module.fleet.view', { scopeType: 'COMPANY' }), async (req: Request, res: Response) => {
  try {
    const maintenance = await MaintenanceService.getFleetMaintenanceOverview();
    res.json({ maintenance });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/fleet/job-cards', optionalAuth, requirePermission('module.fleet.view', { scopeType: 'COMPANY' }), async (req: Request, res: Response) => {
  try {
    const jobCards = await MaintenanceService.listJobCards();
    res.json({ jobCards });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/fleet/job-cards', optionalAuth, requirePermission('module.fleet.create', { scopeType: 'COMPANY', action: 'C' }), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const card = await MaintenanceService.createJobCard(req.body, req.user!.id);
    res.status(201).json({ jobCard: card });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.patch('/api/fleet/job-cards/:id/status', optionalAuth, requirePermission('module.fleet.update', { scopeType: 'COMPANY', action: 'U' }), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { status, workDone, laborHours, additionalCost } = req.body;
    const card = await MaintenanceService.updateJobCardStatus(
      req.params.id,
      status,
      workDone,
      laborHours,
      additionalCost,
      req.user!.id
    );
    res.json({ jobCard: card });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------
// EXPORT ENGINE (EXCEL & PDF)
// ---------------------------------------------------------------------

app.get('/api/export/turnover/:projectId/week/:weekNumber/excel', optionalAuth, requirePermission('module.turnover.export', {
  action: 'P', scopeValueFrom: 'params', scopeValueParam: 'projectId',
}), async (req: Request, res: Response) => {
  try {
    const weekNumber = parseInt(req.params.weekNumber, 10);
    const buffer = await ExportService.generateWeeklyTurnoverExcel(req.params.projectId, weekNumber, req.query.year === undefined ? undefined : Number(req.query.year));

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="YAFRA_Turnover_Project_${req.params.projectId}_W${weekNumber}.xlsx"`
    );
    res.send(buffer);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/export/turnover/:projectId/period/:period/excel', optionalAuth, requirePermission('module.turnover.export', {
  action: 'P', scopeValueFrom: 'params', scopeValueParam: 'projectId',
}), async (req: Request, res: Response) => {
  try {
    const period = req.params.period;
    if (!['day', 'week', 'month', 'year'].includes(period)) {
      res.status(400).json({ error: 'Period must be day, week, month, or year.' });
      return;
    }
    if (typeof req.query.date !== 'string') {
      res.status(400).json({ error: 'A reporting date in YYYY-MM-DD format is required.' });
      return;
    }
    const buffer = await ExportService.generatePeriodTurnoverExcel(
      req.params.projectId,
      period as TurnoverPeriod,
      req.query.date
    );
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="YAFRA_Turnover_${period}_${req.query.date}.xlsx"`
    );
    res.send(buffer);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------
// AUDIT TRAILS & AUTOMATED DATABASE BACKUPS
// ---------------------------------------------------------------------

app.get('/api/audit-logs', optionalAuth, requirePermission('module.audit.view'), async (req: Request, res: Response) => {
  try {
    const limit = parseInt(req.query.limit as string, 10) || 30;
    const logs = await BackupService.getAuditLogs(limit);
    res.json({ logs });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/backup', optionalAuth, requirePermission('module.audit.create', { action: 'C' }), async (req: Request, res: Response) => {
  try {
    const snapshot = await BackupService.createDatabaseBackup();
    res.status(201).json({ backup: snapshot });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/backups', optionalAuth, requirePermission('module.audit.view'), async (req: Request, res: Response) => {
  try {
    const backups = BackupService.listBackups();
    res.json({ backups });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------
// GEOTECHNICAL BOREHOLE STRATIGRAPHY & ANCHOR PULL-OUT TESTING (ToR Sec 3.2.3)
// ---------------------------------------------------------------------

app.get('/api/geotechnical/:projectId/boreholes', optionalAuth, requirePermission('module.geotechnical.view', {
  scopeValueFrom: 'params', scopeValueParam: 'projectId',
}), async (req: Request, res: Response) => {
  try {
    const logs = await geotechnicalService.getBoreholeLogsByProject(req.params.projectId);
    res.json({ logs });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/geotechnical/boreholes', optionalAuth, requirePermission('module.geotechnical.create', {
  action: 'C', scopeValueFrom: 'body', scopeValueParam: 'projectId',
}), async (req: Request, res: Response) => {
  try {
    const log = await geotechnicalService.createBoreholeLog(req.body);
    res.status(201).json({ log });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/geotechnical/:projectId/anchors', optionalAuth, requirePermission('module.geotechnical.view', {
  scopeValueFrom: 'params', scopeValueParam: 'projectId',
}), async (req: Request, res: Response) => {
  try {
    const records = await geotechnicalService.getAnchorTestsByProject(req.params.projectId);
    res.json({ records });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/geotechnical/anchors', optionalAuth, requirePermission('module.geotechnical.create', {
  action: 'C', scopeValueFrom: 'body', scopeValueParam: 'projectId',
}), async (req: Request, res: Response) => {
  try {
    const record = await geotechnicalService.recordAnchorTest(req.body);
    res.status(201).json({ record });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------
// CENTRAL STORE & INVENTORY STOCK CARD LEDGER (ToR Sec 3.5.2)
// ---------------------------------------------------------------------

app.get('/api/store/items', optionalAuth, requirePermission('module.store.view'), async (req: Request, res: Response) => {
  try {
    const items = await storeInventoryService.getInventoryList();
    res.json({ items });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/store/items', optionalAuth, requirePermission('module.store.create', { action: 'C' }), async (req: Request, res: Response) => {
  try {
    const item = await storeInventoryService.createItem(req.body);
    res.status(201).json({ item });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/store/movements', optionalAuth, requirePermission('module.store.update', { action: 'U' }), async (req: Request, res: Response) => {
  try {
    const result = await storeInventoryService.recordMovement(req.body);
    res.status(201).json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/store/items/:id/bincard', optionalAuth, requirePermission('module.store.view'), async (req: Request, res: Response) => {
  try {
    const binCard = await storeInventoryService.getItemBinCard(req.params.id);
    res.json({ binCard });
  } catch (err: any) {
    res.status(404).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------
// ROLE-BASED ACCESS CONTROL (RBAC) & USER MANAGEMENT
// ---------------------------------------------------------------------

// Minimal active-employee list for tagging work (report incentive entries).
// Any signed-in user may read names and roles; no contact or HR data is exposed.
app.get('/api/users/directory', optionalAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) { res.status(401).json({ error: 'User not authenticated' }); return; }
    const users = await prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, fullName: true, profileImageUrl: true, role: { select: { roleName: true } } },
      orderBy: { fullName: 'asc' },
    });
    res.json({ users });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/users', optionalAuth, requirePermission('module.users.view', { scopeType: 'COMPANY' }), async (req: Request, res: Response) => {
  try {
    const users = await UserService.listUsers();
    res.json({ users });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/users', optionalAuth, requirePermission('module.users.create', { scopeType: 'COMPANY', action: 'C' }), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = await UserService.createUser(req.body, req.user!.id);
    res.status(201).json({ user });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.patch('/api/users/:id', optionalAuth, requirePermission('module.users.update', { scopeType: 'COMPANY', action: 'U' }), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = await UserService.updateUser(req.params.id, req.body, req.user!.id);
    res.json({ user });
  } catch (err: any) {
    res.status(err instanceof NotFoundError ? 404 : 400).json({ error: err.message });
  }
});

app.post('/api/users/:id/profile-image', optionalAuth, requirePermission('module.users.update', { scopeType: 'COMPANY', action: 'U' }), async (req: AuthenticatedRequest, res: Response) => {
  let stored: Awaited<ReturnType<typeof storeIncomingMedia>> | undefined;
  try {
    const name = typeof req.query.fileName === 'string' ? req.query.fileName : '';
    if (!name) { res.status(400).json({ error: 'A photo file name is required.' }); return; }
    const current = await prisma.user.findUnique({ where: { id: req.params.id }, select: { profileImageUrl: true } });
    if (!current) { res.status(404).json({ error: 'User not found.' }); return; }

    stored = await storeIncomingMedia(req, name, 'profiles', true);
    const user = await UserService.updateUser(req.params.id, { profileImageUrl: stored.url }, req.user!.id);
    const oldPath = current.profileImageUrl?.startsWith('/media/') ? current.profileImageUrl.slice('/media/'.length) : null;
    if (oldPath) await removeStoredMedia(oldPath);
    res.status(201).json({ user });
  } catch (err: any) {
    if (stored) await removeStoredMedia(stored.storagePath);
    const tooLarge = String(err.message || '').includes('too large');
    res.status(tooLarge ? 413 : 400).json({ error: err.message || 'Unable to save profile photo.' });
  }
});

app.patch('/api/users/:id/toggle-status', optionalAuth, requirePermission('module.users.update', { scopeType: 'COMPANY', action: 'U' }), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = await UserService.toggleUserStatus(req.params.id, req.user!.id);
    res.json({ user });
  } catch (err: any) {
    res.status(err instanceof NotFoundError ? 404 : 400).json({ error: err.message });
  }
});

app.get('/api/roles', optionalAuth, requirePermission('module.users.view', { scopeType: 'COMPANY' }), async (req: Request, res: Response) => {
  try {
    const roles = await UserService.listRoles();
    res.json({ roles });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/roles', optionalAuth, requirePermission('module.users.create', { scopeType: 'COMPANY', action: 'C' }), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const role = await UserService.createRole(req.body, req.user!.id);
    res.status(201).json({ role });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.patch('/api/roles/:id', optionalAuth, requirePermission('module.users.update', { scopeType: 'COMPANY', action: 'U' }), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const role = await UserService.updateRole(req.params.id, req.body, req.user!.id);
    res.json({ role });
  } catch (err: any) {
    res.status(err instanceof NotFoundError ? 404 : 400).json({ error: err.message });
  }
});

app.delete('/api/roles/:id', optionalAuth, requirePermission('module.users.delete', { scopeType: 'COMPANY', action: 'D' }), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const deleted = await UserService.deleteRole(req.params.id, req.user!.id);
    res.json({ success: true, deleted });
  } catch (err: any) {
    res.status(err instanceof NotFoundError ? 404 : 400).json({ error: err.message });
  }
});

app.get('/api/permissions', optionalAuth, requirePermission('module.users.view', { scopeType: 'COMPANY' }), async (_req: Request, res: Response) => {
  try {
    const permissions = await prisma.permission.findMany({
      orderBy: [{ module: 'asc' }, { key: 'asc' }],
    });
    res.json({ permissions });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/roles/:id/permissions', optionalAuth, requirePermission('module.users.view', { scopeType: 'COMPANY' }), async (req: Request, res: Response) => {
  try {
    const role = await prisma.role.findUnique({ where: { id: req.params.id }, select: { id: true } });
    if (!role) {
      res.status(404).json({ error: 'Role not found' });
      return;
    }
    const grants = await PermissionService.resolveGrants(role.id);
    res.json({ grants });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/roles/:id/permissions', optionalAuth, requirePermission('module.users.configure', { scopeType: 'COMPANY', action: 'X' }), async (req: AuthenticatedRequest, res: Response) => {
  try {
      const grants = await PermissionService.replaceRoleGrants(
        req.params.id,
        req.body.grants,
        req.user!.id,
        req.ip
      );
    res.json({ grants });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/departments', optionalAuth, requirePermission('module.users.view', { scopeType: 'COMPANY' }), async (req: Request, res: Response) => {
  try {
    const departments = await UserService.listDepartments();
    res.json({ departments });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/users/:id/assign-project', optionalAuth, requirePermission('module.users.update', { scopeType: 'COMPANY', action: 'U' }), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { projectIds, projectId, assignmentRole, assignments: projectAssignments } = req.body;
    const assignments = Array.isArray(projectAssignments)
      ? await UserService.setUserProjectAssignments(req.params.id, projectAssignments, req.user!.id)
      : await UserService.assignUserToProjects(
          req.params.id,
          Array.isArray(projectIds) ? projectIds : (projectId ? [projectId] : []),
          assignmentRole,
          req.user!.id
        );
    res.status(201).json({ assignments });
  } catch (err: any) {
    res.status(err instanceof NotFoundError ? 404 : 400).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------
// ADDITIVE: YOS-DEL-001-26 permission & workflow endpoints.
// These routes are purely additive; no existing endpoint is modified.
// §4 Roles & Access, §8 Request & Approval, §7 Budgeting workflow.
// ---------------------------------------------------------------------

// Permission grants for a role. Role grants drive every authorization decision,
// so this is administration data and requires the same COMPANY-scoped view
// permission as GET /api/roles/:id/permissions.
app.get(
  '/api/permissions/grants/:roleName',
  optionalAuth,
  requirePermission('module.users.view', { scopeType: 'COMPANY' }),
  async (req: Request, res: Response) => {
    try {
      const role = await prisma.role.findUnique({
        where: { roleName: req.params.roleName },
        select: { id: true, roleName: true },
      });
      if (!role) {
        res.status(404).json({ error: 'Role not found' });
        return;
      }
      res.json({ role: role.roleName, grants: await PermissionService.resolveGrants(role.id) });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  }
);

// Check effective permission for a role/key/scope
app.get(
  '/api/permissions/check',
  optionalAuth,
  requirePermission('module.executive.view'),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { key, scopeType, scopeValue } = req.query as any;
      const role = await prisma.role.findUnique({
        where: { roleName: req.user!.roleName },
        select: { id: true },
      });
      if (!role) {
        res.status(404).json({ error: 'Role not found' });
        return;
      }
      const allowed = await PermissionService.hasPermission(
        role.id,
        key,
        scopeType,
        scopeValue
      );
      res.json({ role: role.id, key, allowed });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  }
);

// Approval routes (versioned, §8)
app.get(
  '/api/approvals/report-routes',
  optionalAuth,
  requirePermission('module.approvals.configure', { scopeType: 'COMPANY', action: 'X' }),
  async (_req: Request, res: Response) => {
    try {
      const [routes, roles] = await Promise.all([
        DailyReportWorkflowService.listRoutes(),
        prisma.role.findMany({
          orderBy: { hierarchyLevel: 'asc' },
          select: { id: true, roleName: true, hierarchyLevel: true },
        }),
      ]);
      res.json({ routes, roles });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  }
);

app.put(
  '/api/approvals/report-routes/:projectId',
  optionalAuth,
  requirePermission('module.approvals.configure', { scopeType: 'COMPANY', action: 'X' }),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { approverRoleIds } = req.body;
      const route = await DailyReportWorkflowService.configureRoute(
        req.params.projectId,
        approverRoleIds,
        req.user!.id
      );
      res.json({ route });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  }
);

app.get(
  '/api/approvals/incentive-routes',
  optionalAuth,
  requirePermission('module.approvals.configure', { scopeType: 'COMPANY', action: 'X' }),
  async (_req: Request, res: Response) => {
    try {
      const [routes, roles] = await Promise.all([
        IncentiveWorkflowService.listRoutes(),
        prisma.role.findMany({
          orderBy: { hierarchyLevel: 'asc' },
          select: { id: true, roleName: true, hierarchyLevel: true },
        }),
      ]);
      res.json({ routes, roles });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  }
);

app.put(
  '/api/approvals/incentive-routes/:projectId',
  optionalAuth,
  requirePermission('module.approvals.configure', { scopeType: 'COMPANY', action: 'X' }),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const route = await IncentiveWorkflowService.configureRoute(
        req.params.projectId,
        req.body.approverRoleIds,
        req.user!.id
      );
      res.json({ route });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  }
);

app.get(
  '/api/approvals/approver-warnings',
  optionalAuth,
  requirePermission('module.approvals.configure', { scopeType: 'COMPANY', action: 'X' }),
  async (req: Request, res: Response) => {
    try {
      const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : '';
      if (!projectId) {
        res.status(400).json({ error: 'Project ID is required' });
        return;
      }
      const category = req.query.category === 'INCENTIVE' ? 'INCENTIVE' : 'DAILY_REPORT';
      const warnings = await PermissionService.approverWarnings(
        projectId,
        category === 'INCENTIVE' ? 'module.incentives.approve' : 'module.daily_report.approve',
        category
      );
      res.json({ warnings });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  }
);

app.get('/api/approvals/routes', optionalAuth, requirePermission('module.approvals.view'), async (_req: Request, res: Response) => {
  try {
    const routes = await prisma.approvalRoute.findMany({
      where: { active: true },
      orderBy: [{ category: 'asc' }, { minAmount: 'asc' }],
      include: { steps: { orderBy: { stepNo: 'asc' } } },
    });
    res.json({ routes });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/approvals/routes', optionalAuth, requirePermission('module.approvals.configure', { scopeType: 'COMPANY', action: 'X' }), async (req: Request, res: Response) => {
  try {
    const { code, category, departmentId, wing, minAmount, maxAmount, priority, steps } =
      req.body;
    const route = await prisma.approvalRoute.create({
      data: {
        code,
        category,
        departmentId,
        wing,
        minAmount: minAmount ?? 0,
        maxAmount,
        priority: priority ?? 0,
        steps: steps
          ? {
              create: steps.map((s: any, i: number) => ({
                stepNo: i + 1,
                mode: s.mode || 'SEQUENTIAL',
                approverRoleId: s.approverRoleId,
                approvalLimit: s.approvalLimit,
                slaHours: s.slaHours,
                onTimeout: s.onTimeout || 'ESCALATE',
              })),
            }
          : undefined,
      },
      include: { steps: true },
    });
    res.status(201).json({ route });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Approval instance for a request (additive to Request.approvalHistory)
app.post('/api/approvals/instances', optionalAuth, requirePermission('module.approvals.create', { action: 'C' }), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { requestId, routeId } = req.body;
    const instance = await prisma.approvalInstance.create({
      data: {
        requestId,
        routeId,
        routeVersion: 1,
        status: 'SUBMITTED',
        currentStep: 1,
      },
    });
    res.status(201).json({ instance });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get(
  '/api/approvals/instances/:requestId',
  optionalAuth,
  requirePermission('module.approvals.view'),
  async (req: Request, res: Response) => {
    try {
      const instance = await prisma.approvalInstance.findFirst({
        where: { requestId: req.params.requestId },
        include: { actions: { orderBy: { actedAt: 'asc' } } },
      });
    res.json({ instance });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  }
);

app.patch(
  '/api/approvals/instances/:instanceId/action',
  optionalAuth,
  requirePermission('module.approvals.approve', { action: 'A' }),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { stepNo, action, comment } = req.body;
      const actionRecord = await prisma.approvalStepAction.create({
        data: {
          instanceId: req.params.instanceId,
          stepNo,
          approverId: req.user!.id,
          action,
          comment,
        },
      });
      res.json({ action: actionRecord });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  }
);

// Financial limits (§4.6)
app.get('/api/financial-limits', optionalAuth, requirePermission('module.users.view', { scopeType: 'COMPANY' }), async (_req: Request, res: Response) => {
  try {
    const limits = await prisma.financialLimit.findMany({
      where: {
        effectiveFrom: { lte: new Date() },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: new Date() } }],
      },
      include: { role: { select: { id: true, roleName: true, hierarchyLevel: true, wing: true } } },
      orderBy: [{ category: 'asc' }, { maxAmount: 'asc' }],
    });
    res.json({ limits });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/financial-limits', optionalAuth, requirePermission('module.users.configure', { scopeType: 'COMPANY', action: 'X' }), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { roleId, category, maxAmount, currency, effectiveFrom, effectiveTo } = req.body;
    if (!roleId || !category || typeof maxAmount !== 'number') {
      res.status(400).json({ error: 'roleId, category, and numeric maxAmount are required' });
      return;
    }
    const effectiveDate = effectiveFrom ? new Date(effectiveFrom) : new Date();
    if (Number.isNaN(effectiveDate.getTime())) {
      res.status(400).json({ error: 'effectiveFrom must be a valid date' });
      return;
    }
    if (effectiveTo) {
      res.status(400).json({ error: 'New financial limits are effective immediately; prior limits remain in history' });
      return;
    }
    const priorLimit = await prisma.financialLimit.findFirst({
      where: {
        roleId,
        category,
        effectiveFrom: { lte: effectiveDate },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: effectiveDate } }],
      },
      orderBy: { effectiveFrom: 'desc' },
    });
    const limit = await PermissionService.setFinancialLimit(roleId, category, maxAmount, currency || 'ETB', effectiveDate);
    await prisma.auditLog.create({
      data: {
        userId: req.user!.id,
        action: 'UPDATE_FINANCIAL_LIMIT',
        entityType: 'FinancialLimit',
        entityId: limit.id,
        preState: priorLimit ? JSON.stringify(priorLimit) : null,
        postState: JSON.stringify(limit),
        ipAddress: req.ip,
      },
    });
    res.status(201).json({ limit });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Budget categories (§7)
app.get('/api/budget-categories', optionalAuth, requirePermission('module.budget.view'), async (_req: Request, res: Response) => {
  try {
    const cats = await prisma.budgetCategory.findMany({ orderBy: { code: 'asc' } });
    res.json({ categories: cats });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/budget-categories', optionalAuth, requirePermission('module.budget.create', { action: 'C' }), async (req: Request, res: Response) => {
  try {
    const { code, name, parentId, kind } = req.body;
    const cat = await prisma.budgetCategory.create({ data: { code, name, parentId, kind } });
    res.status(201).json({ category: cat });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Company targets (§7)
app.get('/api/company-targets', optionalAuth, requirePermission('module.budget.view'), async (_req: Request, res: Response) => {
  try {
    const targets = await prisma.companyTarget.findMany({
      orderBy: [{ year: 'asc' }, { metric: 'asc' }],
    });
    res.json({ targets });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/company-targets', optionalAuth, requirePermission('module.budget.update', { action: 'U' }), async (req: Request, res: Response) => {
  try {
    const { year, metric, wing, targetValue, unit, approvedById } = req.body;
    const target = await prisma.companyTarget.create({
      data: { year, metric, wing, targetValue, unit, approvedById },
    });
    res.status(201).json({ target });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Report incentive entries
app.get(
  '/api/reports/:id/incentive-entries',
  optionalAuth,
  requireAnyScopePermission('module.daily_report.view'),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const entries = await ReportIncentiveService.getEntriesForReport(req.params.id);
      res.json({ entries });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  }
);

app.put(
  '/api/reports/:id/incentive-entries',
  optionalAuth,
  requireAnyScopePermission('module.daily_report.update'),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const report = await prisma.dailyReport.findUnique({
        where: { id: req.params.id },
        select: { projectId: true, approvalStatus: true },
      });
      if (!report) { res.status(404).json({ error: 'Report not found' }); return; }

      // Site-scoped users must be actively assigned to the report's project
      const assignment = await prisma.projectAssignment.findUnique({
        where: { userId_projectId: { userId: req.user!.id, projectId: report.projectId } },
        select: { isActive: true },
      });
      if (!assignment?.isActive && req.user!.hierarchyLevel < 5) {
        res.status(403).json({ error: 'You must be assigned to this project to edit its incentives' });
        return;
      }

      const { entries } = req.body;
      if (report.approvalStatus === 'APPROVED') {
        const statements = await ReportIncentiveService.addAmendmentEntries(req.params.id, entries, req.user!.id);
        res.json({ statements, amended: true });
      } else {
        const saved = await ReportIncentiveService.saveEntries(req.params.id, entries, req.user!.id);
        res.json({ entries: saved, amended: false });
      }
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  }
);

// In-app notifications
app.get(
  '/api/notifications',
  optionalAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (!req.user) { res.status(401).json({ error: 'User not authenticated' }); return; }
      const notifications = await prisma.notification.findMany({
        where: { userId: req.user!.id },
        orderBy: { createdAt: 'desc' },
        take: 50,
      });
      res.json({ notifications });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  }
);

app.patch(
  '/api/notifications/:id/read',
  optionalAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (!req.user) { res.status(401).json({ error: 'User not authenticated' }); return; }
      await prisma.notification.updateMany({
        where: { id: req.params.id, userId: req.user!.id },
        data: { read: true },
      });
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  }
);

app.patch(
  '/api/notifications/read-all',
  optionalAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (!req.user) { res.status(401).json({ error: 'User not authenticated' }); return; }
      await prisma.notification.updateMany({
        where: { userId: req.user!.id, read: false },
        data: { read: true },
      });
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  }
);

// Delegations (§4.8)
app.post('/api/delegations', optionalAuth, requirePermission('module.users.configure', { scopeType: 'COMPANY', action: 'X' }), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const delegation = await PermissionService.createDelegation({
      fromUserId: req.body.fromUserId,
      toUserId: req.body.toUserId,
      scope: req.body.scope,
      startsAt: req.body.startsAt,
      endsAt: req.body.endsAt,
      reason: req.body.reason,
      approvedById: req.user!.id,
    });
    res.status(201).json({ delegation });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------
// STATIC PORTAL (single-origin deployments)
// When the portal has been exported (yos-web/out, see scripts/render-build.sh)
// serve it from this same server so the browser talks to /api on its own
// origin. Local development without an export is unaffected.
// ---------------------------------------------------------------------

function resolvePortalDir(): string | null {
  const candidates = [
    process.env.YOS_WEB_DIR,
    path.resolve(__dirname, '../../public'),
    path.resolve(__dirname, '../public'),
    path.resolve(__dirname, 'public'),
    path.resolve(process.cwd(), 'public'),
  ].filter((dir): dir is string => Boolean(dir));

  return candidates.find((dir) => existsSync(path.join(dir, 'index.html'))) || null;
}

const portalDir = resolvePortalDir();
if (portalDir) {
  app.use(express.static(portalDir, { index: 'index.html', extensions: ['html'] }));
  // Client-side routes are exported as directories, so this only catches deep
  // links that have no file of their own.
  app.get('*', (req: Request, res: Response, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/media/')) {
      next();
      return;
    }
    res.sendFile(path.join(portalDir, 'index.html'));
  });
  console.log(`[YOS CORE API] Serving portal from ${portalDir}`);
}

const PORT = process.env.PORT || 3001;

function listen() {
  return app.listen(PORT, () => {
    console.log(`[YOS CORE API] Server active on http://localhost:${PORT}`);
  });
}

// Embedded workflow tests supply their own initialized database.
let server: ReturnType<typeof listen>;
if (require.main === module) {
  initializeDatabase().then(() => { server = listen(); }).catch((error) => {
    console.error('[YOS CORE API] Failed to initialize database:', error);
    process.exit(1);
  });
} else {
  server = listen();
}

export { server };
export default app;
