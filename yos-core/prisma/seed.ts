import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import path from 'path';

function getDatabaseUrl(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  if (process.env.YOS_DATABASE_URL) return process.env.YOS_DATABASE_URL;
  const databasePath = path.resolve(process.cwd(), 'prisma', 'yos_dev.db').replace(/\\/g, '/');
  return `file:${databasePath}`;
}

const prisma = new PrismaClient({ datasourceUrl: getDatabaseUrl() });

async function main() {
  console.log('[SEED] Starting YOS Core System Data seeding...');
  console.log('[SEED] Database URL:', getDatabaseUrl());

  // 1. ROLES (11 Hierarchy Levels)
  const rolesData = [
    { roleName: 'FOREMAN', hierarchyLevel: 1, wing: 'CIVIL', description: 'Site Supervisor / Foreman' },
    { roleName: 'SITE_ENGINEER', hierarchyLevel: 2, wing: 'CIVIL', description: 'Assigned Site Engineer' },
    { roleName: 'PROJECT_MANAGER', hierarchyLevel: 3, wing: 'CIVIL', description: 'Assigned Project Manager' },
    { roleName: 'OFFICE_ENGINEER', hierarchyLevel: 4, wing: 'CIVIL', description: 'Department Officer / Office Engineer' },
    { roleName: 'CIVIL_OPS_MANAGER', hierarchyLevel: 5, wing: 'CIVIL', description: 'Civil Operations Manager' },
    { roleName: 'MECH_OPS_MANAGER', hierarchyLevel: 6, wing: 'MECH', description: 'Mechanical Operations & Fleet Manager' },
    { roleName: 'TECHNICAL_DIRECTOR', hierarchyLevel: 7, wing: 'CENTRAL', description: 'Technical Director (Civil & Mech Oversight)' },
    { roleName: 'GENERAL_MANAGER', hierarchyLevel: 8, wing: 'CENTRAL', description: 'General Manager' },
    { roleName: 'MANAGING_DIRECTOR', hierarchyLevel: 9, wing: 'CENTRAL', description: 'Managing Director (Executive Authority)' },
    { roleName: 'FINANCE_OFFICER', hierarchyLevel: 10, wing: 'CENTRAL', description: 'Finance & Administration Officer' },
    { roleName: 'SYSTEM_ADMIN', hierarchyLevel: 11, wing: 'CENTRAL', description: 'System Administrator' },
  ];

  const roleMap: Record<string, string> = {};
  for (const r of rolesData) {
    const role = await prisma.role.upsert({
      where: { roleName: r.roleName },
      update: {},
      create: r,
    });
    roleMap[r.roleName] = role.id;
  }
  console.log('[SEED] Roles seeded.');

  // 2. DEPARTMENTS
  const deptsData = [
    { code: 'CIVIL_OPS', name: 'Civil Operations & Site Execution', nameAm: 'ስራ ክልል ሲቪል እና የስዕል ስራዎች', wing: 'CIVIL' },
    { code: 'MECH_OPS', name: 'Mechanical Operations & Machinery Fleet', nameAm: 'ስራ ክልል መኪና እና የገበሬዎች ፌሌት', wing: 'MECH' },
    { code: 'DESIGN', name: 'Geotechnical & Structural Design', nameAm: 'የዝርዝር ምርመራ እና የምክር ቤት ዲዛዝዕን', wing: 'CIVIL' },
    { code: 'ESTIMATION', name: 'Tender & Cost Estimation', nameAm: 'የማስታወሻ እና ዋጋ አስቀድመት', wing: 'CIVIL' },
    { code: 'FINANCE', name: 'Finance, Accounting & Payroll', nameAm: 'ገቢያ ባህላዊ እና ሂደት', wing: 'CENTRAL' },
    { code: 'HR_ADMIN', name: 'Human Resources & Administration', nameAm: 'ሰውንታዊ መረጃ እና መተግበሪያ', wing: 'CENTRAL' },
    { code: 'PROC_STORE', name: 'Procurement, Logistics & Central Store', nameAm: 'የማግኘት ማስታወሻ እና የመንገድ መረጃዎች', wing: 'CENTRAL' },
  ];

  const deptMap: Record<string, string> = {};
  for (const d of deptsData) {
    const dept = await prisma.department.upsert({
      where: { code: d.code },
      update: {},
      create: d,
    });
    deptMap[d.code] = dept.id;
  }
  console.log('[SEED] Departments seeded.');

  // 3. CORE USERS
  const defaultPassword = await bcrypt.hash('Yafra2026!', 10);
  const usersData = [
    { username: 'admin', email: 'admin@yafra.com', fullName: 'System Administrator', fullNameAm: 'መሪያ መተግበሪያ', employeeNo: 'EMP-0001', roleName: 'SYSTEM_ADMIN', deptCode: 'HR_ADMIN' },
    { username: 'md', email: 'md@yafra.com', fullName: 'Managing Director', fullNameAm: 'የአድራሻት መርመሪያ', employeeNo: 'EMP-0002', roleName: 'MANAGING_DIRECTOR', deptCode: 'CIVIL_OPS' },
    { username: 'td', email: 'td@yafra.com', fullName: 'Technical Director', fullNameAm: 'የቴክኒክ መርመሪያ', employeeNo: 'EMP-0003', roleName: 'TECHNICAL_DIRECTOR', deptCode: 'CIVIL_OPS' },
    { username: 'gm', email: 'gm@yafra.com', fullName: 'General Manager', fullNameAm: 'ጉንራል መርመሪያ', employeeNo: 'EMP-0004', roleName: 'GENERAL_MANAGER', deptCode: 'CIVIL_OPS' },
    { username: 'civil_mgr', email: 'civil.manager@yafra.com', fullName: 'Civil Operations Manager', fullNameAm: 'የሲቪል ስራ አስተዳዳሪ', employeeNo: 'EMP-0005', roleName: 'CIVIL_OPS_MANAGER', deptCode: 'CIVIL_OPS' },
    { username: 'mech_mgr', email: 'mech.manager@yafra.com', fullName: 'Mechanical Fleet Manager', fullNameAm: 'የመኪና ገበሬ አስተዳዳሪ', employeeNo: 'EMP-0006', roleName: 'MECH_OPS_MANAGER', deptCode: 'MECH_OPS' },
    { username: 'pm_kazanchis', email: 'pm.kazanchis@yafra.com', fullName: 'Alemayehu Tadesse (PM)', fullNameAm: 'አለማዬሁ ታደሰ (ፒይኤም)', employeeNo: 'EMP-0007', roleName: 'PROJECT_MANAGER', deptCode: 'CIVIL_OPS' },
    { username: 'site_eng1', email: 'site.engineer@yafra.com', fullName: 'Dawit Bekele (Site Eng)', fullNameAm: 'ዳዊት በቀለ (የስዕል ምርመሪያ)', employeeNo: 'EMP-0008', roleName: 'SITE_ENGINEER', deptCode: 'CIVIL_OPS' },
    { username: 'foreman1', email: 'foreman@yafra.com', fullName: 'Tewodros Girma (Foreman)', fullNameAm: 'ቴዎድሮስ ግርማ (ፎርማን)', employeeNo: 'EMP-0009', roleName: 'FOREMAN', deptCode: 'CIVIL_OPS' },
    { username: 'finance1', email: 'finance@yafra.com', fullName: 'Sara Hailu (Finance Head)', fullNameAm: 'ሳራ ኃይሉ (የገቢያ ሚኒስቴር)', employeeNo: 'EMP-0010', roleName: 'FINANCE_OFFICER', deptCode: 'FINANCE' },
  ];

  const userMap: Record<string, string> = {};
  for (const u of usersData) {
    const user = await prisma.user.upsert({
      where: { username: u.username },
      update: {
        employeeNo: u.employeeNo,
        fullNameAm: u.fullNameAm,
      },
      create: {
        username: u.username,
        email: u.email,
        employeeNo: u.employeeNo,
        fullName: u.fullName,
        fullNameAm: u.fullNameAm,
        passwordHash: defaultPassword,
        roleId: roleMap[u.roleName],
        departmentId: deptMap[u.deptCode],
        isActive: true,
      },
    });
    userMap[u.username] = user.id;
  }
  console.log('[SEED] Users seeded with credentials (default password: Yafra2026!).');

  // 4. YAFRA ACTUAL EQUIPMENT FLEET (From Company Profile)
  const fleetData = [
    { assetCode: 'RIG-XR150', modelName: 'XCMG XR150 DRILLING RIG', category: 'PILING_RIG', defaultHourlyOpRate: 4200.0, defaultHourlyIdleRate: 2100.0 },
    { assetCode: 'RIG-XR200', modelName: 'XCMG XR200 DRILLING RIG', category: 'PILING_RIG', defaultHourlyOpRate: 4800.0, defaultHourlyIdleRate: 2400.0 },
    { assetCode: 'RIG-XR240', modelName: 'XCMG XR240 DRILLING RIG', category: 'PILING_RIG', defaultHourlyOpRate: 5500.0, defaultHourlyIdleRate: 2750.0 },
    { assetCode: 'RIG-MDL135D', modelName: 'MDL-135D ANCHOR DRILLING RIG', category: 'ANCHOR_RIG', defaultHourlyOpRate: 2800.0, defaultHourlyIdleRate: 1400.0 },
    { assetCode: 'RIG-MDL150HE', modelName: 'MDL-150HE ANCHOR DRILLING RIG', category: 'ANCHOR_RIG', defaultHourlyOpRate: 3200.0, defaultHourlyIdleRate: 1600.0 },
    { assetCode: 'RIG-MGL135D', modelName: 'MGL-135D DRILLING RIG', category: 'ANCHOR_RIG', defaultHourlyOpRate: 2800.0, defaultHourlyIdleRate: 1400.0 },
    { assetCode: 'GROUT-01', modelName: 'GROUTING STATION 120BAR #1', category: 'GROUT_STATION', defaultHourlyOpRate: 1500.0, defaultHourlyIdleRate: 750.0 },
    { assetCode: 'GROUT-02', modelName: 'GROUTING STATION 120BAR #2', category: 'GROUT_STATION', defaultHourlyOpRate: 1500.0, defaultHourlyIdleRate: 750.0 },
    { assetCode: 'SHOT-01', modelName: 'SHOTCRETE MACHINE 9m3/hr #1', category: 'SHOTCRETE_PUMP', defaultHourlyOpRate: 2200.0, defaultHourlyIdleRate: 1100.0 },
    { assetCode: 'SHOT-02', modelName: 'SHOTCRETE MACHINE 9m3/hr #2', category: 'SHOTCRETE_PUMP', defaultHourlyOpRate: 2200.0, defaultHourlyIdleRate: 1100.0 },
    { assetCode: 'COMP-01', modelName: 'ATLAS COPCO AIR COMPRESSOR XAVS206C', category: 'COMPRESSOR', defaultHourlyOpRate: 1800.0, defaultHourlyIdleRate: 900.0 },
    { assetCode: 'COMP-02', modelName: 'ZGE AIR COMPRESSOR 110SCY10S', category: 'COMPRESSOR', defaultHourlyOpRate: 1600.0, defaultHourlyIdleRate: 800.0 },
    { assetCode: 'GEN-01', modelName: 'YANGZHOU 33KW DIESEL GENERATOR #1', category: 'GENERATOR', defaultHourlyOpRate: 900.0, defaultHourlyIdleRate: 450.0 },
    { assetCode: 'BACKHOE-01', modelName: 'NEW HOLLAND NH75FORD BACKHOE', category: 'EXCAVATION', defaultHourlyOpRate: 2500.0, defaultHourlyIdleRate: 1250.0 },
  ];

  for (const f of fleetData) {
    await prisma.equipmentMaster.upsert({
      where: { assetCode: f.assetCode },
      update: {},
      create: {
        ...f,
        ownershipType: 'OWNED',
        operationalStatus: 'AVAILABLE',
      },
    });
  }
  console.log('[SEED] Equipment fleet assets seeded.');

  // 5. INCENTIVE RATES (Direct from Destin / Yafra Guideline)
  const ratesData = [
    { activityType: 'PILING', soilCondition: 'SOIL_WEATHERED_ROCK', productionTier: null, roleName: 'Site Manager', rateEtb: 3.50, unitType: 'PER_METER', distributionBasis: 'INDIVIDUAL', appraisalFactor: 1.0 },
    { activityType: 'PILING', soilCondition: 'SOIL_WEATHERED_ROCK', productionTier: null, roleName: 'Site Engineer', rateEtb: 6.00, unitType: 'PER_METER', distributionBasis: 'INDIVIDUAL', appraisalFactor: 1.0 },
    { activityType: 'PILING', soilCondition: 'SOIL_WEATHERED_ROCK', productionTier: null, roleName: 'Foreman', rateEtb: 5.00, unitType: 'PER_METER', distributionBasis: 'INDIVIDUAL', appraisalFactor: 1.0 },
    { activityType: 'PILING', soilCondition: 'SOIL_WEATHERED_ROCK', productionTier: null, roleName: 'Rig Operator', rateEtb: 13.00, unitType: 'PER_METER', distributionBasis: 'INDIVIDUAL', appraisalFactor: 0.5 },
    { activityType: 'PILING', soilCondition: 'SOIL_WEATHERED_ROCK', productionTier: null, roleName: 'Rig Assistant Crew', rateEtb: 7.00, unitType: 'PER_METER', distributionBasis: 'TEAM', appraisalFactor: 0.5 },
    { activityType: 'PILING', soilCondition: 'SOIL_WEATHERED_ROCK', productionTier: null, roleName: 'Senior Mechanic', rateEtb: 1.80, unitType: 'PER_METER', distributionBasis: 'INDIVIDUAL', appraisalFactor: 1.0 },
    { activityType: 'PILING', soilCondition: 'SOIL_WEATHERED_ROCK', productionTier: null, roleName: 'Mechanic', rateEtb: 1.50, unitType: 'PER_METER', distributionBasis: 'INDIVIDUAL', appraisalFactor: 1.0 },
    { activityType: 'PILING', soilCondition: 'SOIL_WEATHERED_ROCK', productionTier: null, roleName: 'Welder', rateEtb: 2.00, unitType: 'PER_METER', distributionBasis: 'INDIVIDUAL', appraisalFactor: 1.0 },
    { activityType: 'PILING', soilCondition: 'HARD_ROCK', productionTier: null, roleName: 'Site Manager', rateEtb: 3.50, unitType: 'PER_METER', distributionBasis: 'INDIVIDUAL', appraisalFactor: 1.0 },
    { activityType: 'PILING', soilCondition: 'HARD_ROCK', productionTier: null, roleName: 'Site Engineer', rateEtb: 6.00, unitType: 'PER_METER', distributionBasis: 'INDIVIDUAL', appraisalFactor: 1.0 },
    { activityType: 'PILING', soilCondition: 'HARD_ROCK', productionTier: null, roleName: 'Foreman', rateEtb: 5.00, unitType: 'PER_METER', distributionBasis: 'INDIVIDUAL', appraisalFactor: 1.0 },
    { activityType: 'PILING', soilCondition: 'HARD_ROCK', productionTier: null, roleName: 'Rig Operator', rateEtb: 15.00, unitType: 'PER_METER', distributionBasis: 'INDIVIDUAL', appraisalFactor: 0.5 },
    { activityType: 'PILING', soilCondition: 'HARD_ROCK', productionTier: null, roleName: 'Rig Assistant Crew', rateEtb: 9.00, unitType: 'PER_METER', distributionBasis: 'TEAM', appraisalFactor: 0.5 },
    { activityType: 'PILING', soilCondition: 'HARD_ROCK', productionTier: null, roleName: 'Senior Mechanic', rateEtb: 2.50, unitType: 'PER_METER', distributionBasis: 'INDIVIDUAL', appraisalFactor: 1.0 },
    { activityType: 'PILING', soilCondition: 'HARD_ROCK', productionTier: null, roleName: 'Mechanic', rateEtb: 2.00, unitType: 'PER_METER', distributionBasis: 'INDIVIDUAL', appraisalFactor: 1.0 },
    { activityType: 'PILING', soilCondition: 'HARD_ROCK', productionTier: null, roleName: 'Welder', rateEtb: 3.00, unitType: 'PER_METER', distributionBasis: 'INDIVIDUAL', appraisalFactor: 1.0 },
    { activityType: 'ANCHORING', soilCondition: 'FLIGHT_AUGER_DTH', productionTier: null, roleName: 'Site Engineer', rateEtb: 7.00, unitType: 'PER_METER', distributionBasis: 'INDIVIDUAL', appraisalFactor: 1.0 },
    { activityType: 'ANCHORING', soilCondition: 'FLIGHT_AUGER_DTH', productionTier: null, roleName: 'Rig Operator', rateEtb: 14.00, unitType: 'PER_METER', distributionBasis: 'INDIVIDUAL', appraisalFactor: 0.5 },
    { activityType: 'ANCHORING', soilCondition: 'FLIGHT_AUGER_DTH', productionTier: null, roleName: 'Rig Assistant Crew', rateEtb: 7.00, unitType: 'PER_METER', distributionBasis: 'TEAM', appraisalFactor: 0.5 },
    { activityType: 'SHOTCRETE', soilCondition: null, productionTier: '<100', roleName: 'Shotcrete Crew', rateEtb: 20.00, unitType: 'PER_M2', distributionBasis: 'TEAM', appraisalFactor: 0.5 },
    { activityType: 'SHOTCRETE', soilCondition: null, productionTier: '100-150', roleName: 'Shotcrete Crew', rateEtb: 40.00, unitType: 'PER_M2', distributionBasis: 'TEAM', appraisalFactor: 0.5 },
    { activityType: 'SHOTCRETE', soilCondition: null, productionTier: '>150', roleName: 'Shotcrete Crew', rateEtb: 60.00, unitType: 'PER_M2', distributionBasis: 'TEAM', appraisalFactor: 0.5 },
  ];

  for (const rate of ratesData) {
    await prisma.incentiveRate.upsert({
      where: {
        activityType_soilCondition_productionTier_roleName: {
          activityType: rate.activityType,
          soilCondition: rate.soilCondition,
          productionTier: rate.productionTier,
          roleName: rate.roleName,
        },
      },
      update: {},
      create: rate,
    });
  }
  console.log('[SEED] Incentive rate tables seeded.');

  // 6. APPROVAL ROUTING THRESHOLDS (Configurable Engine)
  const approvalConfigs = [
    { category: 'MATERIAL', minAmount: 0, maxAmount: 50000, isSequential: true, requiredRoleLevel: 3, departmentWing: 'CIVIL' },
    { category: 'MATERIAL', minAmount: 50000.01, maxAmount: 300000, isSequential: true, requiredRoleLevel: 5, departmentWing: 'CIVIL' },
    { category: 'MATERIAL', minAmount: 300000.01, maxAmount: 750000, isSequential: true, requiredRoleLevel: 7, departmentWing: 'CENTRAL' },
    { category: 'MATERIAL', minAmount: 750000.01, maxAmount: 2000000, isSequential: true, requiredRoleLevel: 8, departmentWing: 'CENTRAL' },
    { category: 'MATERIAL', minAmount: 2000000.01, maxAmount: Number.MAX_SAFE_INTEGER, isSequential: true, requiredRoleLevel: 9, departmentWing: 'CENTRAL' },
    { category: 'SPARE_PARTS', minAmount: 0, maxAmount: 300000, isSequential: true, requiredRoleLevel: 6, departmentWing: 'MECH' },
    { category: 'SPARE_PARTS', minAmount: 300000.01, maxAmount: 750000, isSequential: true, requiredRoleLevel: 7, departmentWing: 'CENTRAL' },
    { category: 'SPARE_PARTS', minAmount: 750000.01, maxAmount: 2000000, isSequential: true, requiredRoleLevel: 8, departmentWing: 'CENTRAL' },
    { category: 'SPARE_PARTS', minAmount: 2000000.01, maxAmount: Number.MAX_SAFE_INTEGER, isSequential: true, requiredRoleLevel: 9, departmentWing: 'CENTRAL' },
  ];

  for (const ac of approvalConfigs) {
    const existing = await prisma.approvalRoutingConfig.findFirst({
      where: { category: ac.category, minAmount: ac.minAmount, maxAmount: ac.maxAmount },
    });
    if (existing) {
      await prisma.approvalRoutingConfig.update({ where: { id: existing.id }, data: ac });
    } else {
      await prisma.approvalRoutingConfig.create({ data: ac });
    }
  }
  console.log('[SEED] Approval routing configs seeded.');

  // 7. SAMPLE PILOT PROJECT (Kazanchis Deep Foundation)
  const sampleProject = await prisma.project.upsert({
    where: { projectCode: 'YAF-2026-004' },
    update: {},
    create: {
      projectCode: 'YAF-2026-004',
      projectName: 'Kazanchis Mixed-Use Commercial Tower (Deep Shoring & Foundation)',
      clientName: 'Sunshine Investment Group',
      locationAddress: 'Kazanchis Business District, Kirkos Subcity, Addis Ababa',
      latitude: 9.0142,
      longitude: 38.7634,
      contractAmount: 48500000.0,
      startDate: new Date('2026-09-01'),
      endDate: new Date('2027-04-30'),
      status: 'ACTIVE',
    },
  });

  // Assign Team to Project
  await prisma.projectAssignment.upsert({
    where: { userId_projectId: { userId: userMap['pm_kazanchis'], projectId: sampleProject.id } },
    update: { isActive: true },
    create: { userId: userMap['pm_kazanchis'], projectId: sampleProject.id, assignmentRole: 'PROJECT_MANAGER', isActive: true },
  });
  await prisma.projectAssignment.upsert({
    where: { userId_projectId: { userId: userMap['site_eng1'], projectId: sampleProject.id } },
    update: { isActive: true },
    create: { userId: userMap['site_eng1'], projectId: sampleProject.id, assignmentRole: 'SITE_ENGINEER', isActive: true },
  });
  await prisma.projectAssignment.upsert({
    where: { userId_projectId: { userId: userMap['foreman1'], projectId: sampleProject.id } },
    update: { isActive: true },
    create: { userId: userMap['foreman1'], projectId: sampleProject.id, assignmentRole: 'FOREMAN', isActive: true },
  });

  // 8. SEED BASELINE BUDGET (7 Mandatory Categories)
  const budgetData = [
    { category: 'EQUIPMENT', approvedAmount: 14500000.0 },
    { category: 'MOBILIZATION', approvedAmount: 1200000.0 },
    { category: 'MANPOWER', approvedAmount: 6800000.0 },
    { category: 'MATERIALS', approvedAmount: 15400000.0 },
    { category: 'CONSUMABLES', approvedAmount: 4200000.0 },
    { category: 'SUBCONTRACT', approvedAmount: 2800000.0 },
    { category: 'OTHER', approvedAmount: 1600000.0 },
  ];

  for (const b of budgetData) {
    await prisma.projectBudget.upsert({
      where: { projectId_category: { projectId: sampleProject.id, category: b.category } },
      update: {},
      create: { projectId: sampleProject.id, category: b.category, approvedAmount: b.approvedAmount },
    });
  }
  console.log('[SEED] Sample project & 7-category budget seeded.');
  console.log('[SEED] YOS Initial Seed Complete!');
}

main()
  .catch((e) => {
    console.error('[SEED] Error:', e.message || e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
