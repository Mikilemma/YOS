import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import prisma from './prisma';
import { authenticateToken, AuthenticatedRequest } from './middleware/auth';
import { PermissionService } from './services/permission.service';

export const diaryCatalog = Router({ mergeParams: true });
const label = z.string().trim().min(1).max(120);
const item = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('ACTIVITY'), name: label, unit: label }),
  z.object({ kind: z.literal('TRANSFER'), code: label }),
  z.object({ kind: z.literal('EQUIPMENT'), code: label, name: label, category: label, ownership: z.enum(['OWNED','RENTED']) }),
]);
const rates = z.object({ operating: z.number().finite().nonnegative(), idle: z.number().finite().nonnegative() });
type Item = z.infer<typeof item>;
class Conflict extends Error {}

async function register(tx: Prisma.TransactionClient, projectId: string, data: Item, pricing: unknown) {
  if (data.kind === 'ACTIVITY') {
    await tx.diaryActivity.create({ data: { projectId, name: data.name, nameKey: data.name.toLowerCase(), unit: data.unit } });
    return;
  }
  const code = data.code.toUpperCase();
  let asset = await tx.equipmentMaster.findFirst({ where: { assetCode: { equals: code } } });
  if (data.kind === 'EQUIPMENT') {
    if (asset) throw new Conflict('This asset already exists. Use Transfer equipment.');
    const { operating, idle } = rates.parse(pricing);
    asset = await tx.equipmentMaster.create({ data: { assetCode: code, modelName: data.name, category: data.category, ownershipType: data.ownership, defaultHourlyOpRate: operating, defaultHourlyIdleRate: idle } });
  }
  if (!asset) throw new Conflict('No equipment has that asset code.');
  const now = new Date();
  const current = await tx.equipmentAllocation.findFirst({ where: { equipmentId: asset.id, status: 'ACTIVE', projectId } });
  if (current) throw new Conflict('This asset is already assigned to the project.');
  await tx.equipmentAllocation.updateMany({ where: { equipmentId: asset.id, status: 'ACTIVE' }, data: { endDate: now, status: 'RELEASED' } });
  await tx.equipmentAllocation.create({ data: { equipmentId: asset.id, projectId, startDate: now, status: 'ACTIVE' } });
}

diaryCatalog.use(authenticateToken, async (req: AuthenticatedRequest, res, next) => {
  try {
    const u = req.user!;
    const role = await prisma.role.findUniqueOrThrow({ where: { roleName: u.roleName } });
    const projectId = req.params.projectId;
    if (!await prisma.project.findUnique({ where: { id: projectId }, select: { id: true } })) { res.status(404).json({ error: 'Project not found.' }); return; }
    const assignment = await prisma.projectAssignment.findUnique({ where: { userId_projectId: { userId: u.id, projectId } } });
    async function allowed(key: string, company = false) {
      const access = await PermissionService.effectiveAccess(u.id, role.id, u.hierarchyLevel, u.wing, u.departmentCode, key, 'C', company ? 'COMPANY' : 'PROJECT', company ? null : projectId);
      return access.allowed && (access.scope !== 'PROJECT' || u.hierarchyLevel >= 5 || !!assignment?.isActive);
    }
    const [request, equipment, activity] = await Promise.all([allowed('module.daily_report.create'), allowed('module.fleet.create', true), allowed('module.planning.create')]);
    if (!request && !equipment && !activity) { res.status(403).json({ error: 'Project catalog access denied.' }); return; }
    res.locals.access = { request, equipment, activity };
    next();
  } catch (error) { next(error); }
});

diaryCatalog.get('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    const projectId = req.params.projectId;
    const access = res.locals.access;
    const [fleet, activities, requests] = await Promise.all([
      prisma.equipmentMaster.findMany({ where: { OR: [{ allocations: { some: { projectId, status: 'ACTIVE' } } }, { allocations: { none: {} } }] }, select: { id: true, modelName: true, assetCode: true, ownershipType: true }, orderBy: { assetCode: 'asc' } }),
      prisma.diaryActivity.findMany({ where: { projectId }, orderBy: { name: 'asc' } }),
      prisma.diaryCatalogRequest.findMany({ where: { projectId, OR: [{ requesterId: req.user!.id }, { status: 'PENDING', kind: { in: [...(access.activity ? ['ACTIVITY'] : []), ...(access.equipment ? ['EQUIPMENT','TRANSFER'] : [])] } }] }, orderBy: { createdAt: 'desc' } }),
    ]);
    res.json({ access, fleet, activities, requests: requests.map(r => ({ id: r.id, status: r.status, item: JSON.parse(r.payload) })) });
  } catch (err) { next(err); }
});

diaryCatalog.post('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    const data = item.parse(req.body.item);
    const projectId = req.params.projectId;
    const manage = res.locals.access[data.kind === 'ACTIVITY' ? 'activity' : 'equipment'];
    if (!manage && !res.locals.access.request) { res.status(403).json({ error: 'Registration permission required.' }); return; }
    if (manage) await prisma.$transaction(tx => register(tx, projectId, data, req.body.rates));
    else await prisma.diaryCatalogRequest.create({ data: { projectId, requesterId: req.user!.id, kind: data.kind, payload: JSON.stringify(data) } });
    res.status(201).json({ message: manage ? 'Registered for this project.' : 'Request sent for review.' });
  } catch (err) { next(err); }
});

diaryCatalog.post('/:id/review', async (req: AuthenticatedRequest, res, next) => {
  try {
    const decision = z.enum(['APPROVED','REJECTED']).parse(req.body.decision);
    await prisma.$transaction(async tx => {
      const record = await tx.diaryCatalogRequest.findFirst({ where: { id: req.params.id, projectId: req.params.projectId } });
      if (!record || !res.locals.access[record.kind === 'ACTIVITY' ? 'activity' : 'equipment']) { throw new AccessError(); }
      const claimed = await tx.diaryCatalogRequest.updateMany({ where: { id: record.id, status: 'PENDING' }, data: { status: decision, reviewerId: req.user!.id } });
      if (!claimed.count) throw new Conflict('This request has already been reviewed.');
      if (decision === 'APPROVED') await register(tx, record.projectId, item.parse(JSON.parse(record.payload)), req.body.rates);
    });
    res.json({ message: decision === 'APPROVED' ? 'Approved and registered.' : 'Request rejected.' });
  } catch (err) { next(err); }
});
class AccessError extends Error {}
diaryCatalog.use(((err, _req, res, _next) => {
  if (err instanceof AccessError) return res.status(403).json({ error: 'Review permission required.' });
  if (err instanceof z.ZodError) return res.status(400).json({ error: 'Check the required fields and hourly rates.' });
  if (err instanceof Conflict || err.code === 'P2002') return res.status(409).json({ error: err instanceof Conflict ? err.message : 'This item already exists.' });
  console.error('Diary catalog operation failed', err);
  res.status(500).json({ error: 'Could not complete the catalog operation.' });
}) as import('express').ErrorRequestHandler);
