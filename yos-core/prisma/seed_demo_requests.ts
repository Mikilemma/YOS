import prisma from '../src/prisma';
import { RequestService, CreateRequestDTO } from '../src/services/request.service';

/**
 * Seeds example requisitions that exercise every approval state so the
 * requisition list, approval history and notification views have data to show.
 * Requests are created through RequestService, so routes, approval instances,
 * histories, audit rows and notifications come from the real workflow.
 *
 * Re-running is safe: the script exits when its demo requests already exist.
 */

const MARKER = '[DEMO DATA]';

type DemoAction = {
  action: 'REVIEW' | 'RECOMMEND' | 'APPROVE' | 'RETURN' | 'REJECT';
  username: string;
  remarks?: string;
};

type DemoRequest = {
  category: CreateRequestDTO['category'];
  amount: number;
  justification: string;
  urgent?: boolean;
  items: CreateRequestDTO['items'];
  actions: DemoAction[];
  expectedStatus: 'SUBMITTED' | 'UNDER_REVIEW' | 'APPROVED' | 'RETURNED' | 'REJECTED';
};

const demos: DemoRequest[] = [
  {
    category: 'MATERIAL',
    amount: 45000,
    justification: `${MARKER} Cement and rebar for the tower core wall`,
    items: [
      { description: 'OPC 42.5R cement', quantity: 300, unit: 'bag', estimatedUnitCost: 110 },
      { description: 'Deformed rebar Ø16', quantity: 60, unit: 'qtl', estimatedUnitCost: 200 },
    ],
    actions: [],
    expectedStatus: 'SUBMITTED',
  },
  {
    category: 'MATERIAL',
    amount: 78500,
    justification: `${MARKER} Waterproofing membrane and drainage gravel for the basement`,
    items: [
      { description: 'HDPE waterproofing membrane', quantity: 900, unit: 'm2', estimatedUnitCost: 62 },
      { description: 'Crushed aggregate 20mm', quantity: 120, unit: 'm3', estimatedUnitCost: 180 },
    ],
    actions: [{ action: 'REVIEW', username: 'site_eng1', remarks: 'Quantities match the approved drawing.' }],
    expectedStatus: 'UNDER_REVIEW',
  },
  {
    category: 'MATERIAL',
    amount: 32000,
    justification: `${MARKER} Formwork plywood and timber for the raft slab`,
    items: [{ description: 'Film-faced plywood 18mm', quantity: 260, unit: 'sheet', estimatedUnitCost: 123 }],
    actions: [
      { action: 'REVIEW', username: 'site_eng1', remarks: 'Site requirement confirmed.' },
      { action: 'REVIEW', username: 'pm_kazanchis', remarks: 'Within the materials budget line.' },
    ],
    expectedStatus: 'UNDER_REVIEW',
  },
  {
    category: 'MATERIAL',
    amount: 19750,
    justification: `${MARKER} Safety consumables for the shoring crew`,
    items: [
      { description: 'Safety harness with lanyard', quantity: 15, unit: 'pcs', estimatedUnitCost: 850 },
      { description: 'High visibility vest', quantity: 25, unit: 'pcs', estimatedUnitCost: 250 },
    ],
    actions: [
      { action: 'REVIEW', username: 'site_eng1', remarks: 'Checked against the HSE stock count.' },
      { action: 'REVIEW', username: 'pm_kazanchis', remarks: 'Approved by the project manager for release.' },
      { action: 'APPROVE', username: 'civil_mgr', remarks: 'Approved for procurement.' },
    ],
    expectedStatus: 'APPROVED',
  },
  {
    category: 'MATERIAL',
    amount: 15000,
    justification: `${MARKER} Spare auger flights for the anchoring works`,
    items: [{ description: 'Auger flight section 600mm', quantity: 10, unit: 'pcs', estimatedUnitCost: 1500 }],
    actions: [
      { action: 'REVIEW', username: 'site_eng1', remarks: 'Sent forward for the price check.' },
      { action: 'RETURN', username: 'pm_kazanchis', remarks: 'Obtain two more quotations before resubmitting.' },
    ],
    expectedStatus: 'RETURNED',
  },
  {
    category: 'MATERIAL',
    amount: 88000,
    justification: `${MARKER} Grout plant spare mixing paddles`,
    items: [{ description: 'Grout mixer paddle assembly', quantity: 4, unit: 'set', estimatedUnitCost: 22000 }],
    actions: [
      { action: 'REVIEW', username: 'site_eng1', remarks: 'Item is not needed this phase.' },
      { action: 'REJECT', username: 'pm_kazanchis', remarks: 'Repair the existing paddles instead.' },
    ],
    expectedStatus: 'REJECTED',
  },
  {
    category: 'FUEL',
    amount: 40000,
    justification: `${MARKER} Urgent diesel top-up for the drilling rigs`,
    urgent: true,
    items: [{ description: 'Diesel fuel', quantity: 1200, unit: 'litre', estimatedUnitCost: 33 }],
    actions: [],
    expectedStatus: 'SUBMITTED',
  },
  {
    category: 'EQUIPMENT',
    amount: 245000,
    justification: `${MARKER} One month rig rental extension for the anchor works`,
    items: [{ description: 'MDL-150HE anchor rig rental', quantity: 1, unit: 'month', estimatedUnitCost: 245000 }],
    actions: [
      { action: 'REVIEW', username: 'site_eng1', remarks: 'Programme requires the rig for another month.' },
      { action: 'REVIEW', username: 'pm_kazanchis', remarks: 'Recommended for Civil Operations approval.' },
    ],
    expectedStatus: 'UNDER_REVIEW',
  },
];

async function main() {
  const existing = await prisma.request.count({ where: { justification: { startsWith: MARKER } } });
  if (existing > 0) {
    console.log(`[DEMO] ${existing} demo requisition(s) already present. Nothing to do.`);
    return;
  }

  const usernames = Array.from(new Set(['foreman1', ...demos.flatMap((d) => d.actions.map((a) => a.username))]));
  const users = await prisma.user.findMany({
    where: { username: { in: usernames }, isActive: true },
    select: { id: true, username: true, departmentId: true },
  });
  const userByName = new Map(users.map((u) => [u.username, u]));
  const requester = userByName.get('foreman1');
  if (!requester) throw new Error('Demo requester foreman1 is missing. Run the main seed first.');
  const missing = usernames.filter((name) => !userByName.has(name));
  if (missing.length) throw new Error(`Demo approvers are missing: ${missing.join(', ')}`);

  const project = await prisma.project.findUnique({ where: { projectCode: 'YAF-2026-004' } });
  if (!project) throw new Error('Demo project YAF-2026-004 is missing. Run the main seed first.');

  console.log(`[DEMO] Seeding ${demos.length} requisitions for ${project.projectCode}...`);
  for (const demo of demos) {
    const request = await RequestService.createRequest(
      {
        projectId: project.id,
        departmentId: requester.departmentId,
        category: demo.category,
        estimatedAmount: demo.amount,
        justification: demo.justification,
        isUrgent: demo.urgent,
        items: demo.items,
      },
      requester.id
    );

    for (const step of demo.actions) {
      const approver = userByName.get(step.username)!;
      await RequestService.processApprovalAction(request.id, step.action, approver.id, step.remarks);
    }

    const final = await prisma.request.findUniqueOrThrow({
      where: { id: request.id },
      select: { referenceNo: true, currentStatus: true, currentTierLevel: true },
    });
    if (final.currentStatus !== demo.expectedStatus) {
      throw new Error(
        `${final.referenceNo} ended as ${final.currentStatus}, expected ${demo.expectedStatus}.`
      );
    }
    console.log(
      `[DEMO] ${final.referenceNo} ${demo.category} ETB ${demo.amount.toLocaleString()} -> ${final.currentStatus} (tier ${final.currentTierLevel})`
    );
  }
  console.log('[DEMO] Demo requisition data seeded.');
}

main()
  .catch((error) => {
    console.error('[DEMO] Error:', error instanceof Error ? error.message : error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
