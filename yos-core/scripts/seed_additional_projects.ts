import prisma from '../src/prisma';

async function seedAdditionalProjects() {
  console.log('Seeding additional real YAFRA projects...');

  const projects = [
    {
      projectCode: 'YAF-2026-005',
      projectName: 'Bole International Airport Hotel Shoring (Deep Excavation & 3-Row Anchors)',
      clientName: 'Ethiopian Airlines Group',
      locationAddress: 'Bole Subcity, Airport Road, Addis Ababa',
      contractAmount: 38200000.0,
      startDate: new Date('2026-10-01'),
      endDate: new Date('2027-06-30'),
      status: 'ACTIVE',
    },
    {
      projectCode: 'YAF-2026-006',
      projectName: 'Mexico Square Commercial Bank Tower Underpinning & Jet Grouting',
      clientName: 'Commercial Bank of Ethiopia',
      locationAddress: 'Mexico Square Financial District, Kirkos Subcity, Addis Ababa',
      contractAmount: 24500000.0,
      startDate: new Date('2026-10-15'),
      endDate: new Date('2027-03-31'),
      status: 'ACTIVE',
    },
  ];

  for (const p of projects) {
    const proj = await prisma.project.upsert({
      where: { projectCode: p.projectCode },
      update: {},
      create: p,
    });

    // Seed budgets for the project
    const defaultCategories: Record<string, number> = {
      EQUIPMENT: proj.contractAmount * 0.32,
      MOBILIZATION: proj.contractAmount * 0.03,
      MANPOWER: proj.contractAmount * 0.15,
      MATERIALS: proj.contractAmount * 0.30,
      CONSUMABLES: proj.contractAmount * 0.08,
      SUBCONTRACT: proj.contractAmount * 0.07,
      OTHER: proj.contractAmount * 0.05,
    };

    for (const [category, approvedAmount] of Object.entries(defaultCategories)) {
      await prisma.projectBudget.upsert({
        where: { projectId_category: { projectId: proj.id, category } },
        update: {},
        create: { projectId: proj.id, category, approvedAmount },
      });
    }

    console.log(`Seeded project ${p.projectCode} (${p.projectName}) with budget.`);
  }

  console.log('Additional projects seeded successfully.');
}

seedAdditionalProjects()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
