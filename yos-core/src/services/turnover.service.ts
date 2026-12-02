import { Prisma } from '@prisma/client';
import prisma from '../prisma';

export type TurnoverPeriod = 'day' | 'week' | 'month' | 'year';
export type TurnoverRateCategory =
  | 'MANPOWER'
  | 'PRODUCTION'
  | 'CONSTRUCTION_MATERIAL'
  | 'CONSUMABLE';
export type TurnoverExpenseCategory =
  | 'SUBCONTRACT'
  | 'ACCOMMODATION'
  | 'PETTY_CASH'
  | 'OTHER'
  | 'MOBILIZATION';

export interface PeriodRange {
  start: Date;
  end: Date;
  label: string;
  period: TurnoverPeriod;
}

const reportInclude = {
  preparedBy: { select: { fullName: true } },
  manpowerLogs: true,
  equipmentLogs: { include: { equipment: true } },
  productionLogs: true,
  materialLogs: true,
  constraints: true,
} satisfies Prisma.DailyReportInclude;

export type TurnoverReport = Prisma.DailyReportGetPayload<{ include: typeof reportInclude }>;

export interface TurnoverSummary {
  projectId: string;
  projectCode: string;
  projectName: string;
  clientName: string;
  period: TurnoverPeriod;
  periodLabel: string;
  periodStart: string;
  periodEnd: string;
  isoWeekNumber: number | null;
  reportCount: number;
  includedReportIds: string[];
  costs: {
    manpower: number | null;
    equipmentOwned: number | null;
    equipmentRented: number | null;
    equipment: number | null;
    subcontract: number | null;
    constructionMaterials: number | null;
    accommodation: number | null;
    consumables: number | null;
    overhead: number | null;
    pettyCash: number | null;
    otherIndirect: number | null;
    direct: number | null;
    indirect: number | null;
    total: number | null;
  };
  turnoverValue: number | null;
  grossMargin: number | null;
  grossMarginPct: number | null;
  missingInputs: string[];
  manpowerBreakdown: Array<{
    trade: string;
    totalHours: number;
    rateEtbPerHour: number | null;
    cost: number | null;
  }>;
  equipmentBreakdown: Array<{
    assetCode: string;
    model: string;
    ownershipType: string;
    workingHours: number;
    idleHours: number;
    downtimeHours: number;
    cost: number | null;
  }>;
  productionBreakdown: Array<{
    activity: string;
    quantity: number;
    unit: string;
    rateEtb: number | null;
    value: number | null;
  }>;
  materialBreakdown: Array<{
    material: string;
    category: 'constructionMaterials' | 'consumables';
    quantity: number;
    unit: string;
    rateEtb: number | null;
    cost: number | null;
  }>;
}

export interface TurnoverPeriodData {
  project: {
    projectCode: string;
    projectName: string;
    clientName: string;
    locationAddress: string;
    contractAmount: number;
  };
  range: PeriodRange;
  summary: TurnoverSummary;
  reports: TurnoverReport[];
}

const normalize = (value: string): string => value.trim().toLowerCase().replace(/\s+/g, ' ');

const canonicalUnit = (value: string): string => {
  const unit = normalize(value).replace(/[.\s_-]/g, '');
  if (['hr', 'hrs', 'hour', 'hours', 'manhour', 'manhours'].includes(unit)) return 'hour';
  if (['l', 'lt', 'liter', 'litre', 'liters', 'litres'].includes(unit)) return 'liter';
  if (['pc', 'pcs', 'piece', 'pieces', 'no', 'nos'].includes(unit)) return 'piece';
  return unit;
};

const toIsoDate = (date: Date): string => date.toISOString().slice(0, 10);

const assertDate = (value: string): Date => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Date must be in YYYY-MM-DD format.');
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || toIsoDate(date) !== value) throw new Error('Invalid reporting date.');
  return date;
};

const isoWeekNumber = (date: Date): number => {
  const thursday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  thursday.setUTCDate(thursday.getUTCDate() + 3 - ((thursday.getUTCDay() + 6) % 7));
  const firstThursday = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 4));
  firstThursday.setUTCDate(firstThursday.getUTCDate() + 3 - ((firstThursday.getUTCDay() + 6) % 7));
  return 1 + Math.round((thursday.getTime() - firstThursday.getTime()) / (7 * 24 * 60 * 60 * 1000));
};

const weekStartFor = (year: number, week: number): Date => {
  if (!Number.isInteger(year) || year < 1900 || year > 9998) throw new Error('Invalid reporting year.');
  if (!Number.isInteger(week) || week < 1 || week > 53) throw new Error('Invalid reporting week.');
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const monday = new Date(Date.UTC(year, 0, 4 - ((jan4.getUTCDay() + 6) % 7)));
  monday.setUTCDate(monday.getUTCDate() + (week - 1) * 7);
  if (isoWeekNumber(monday) !== week || monday.getUTCFullYear() > year + 1) {
    throw new Error('Invalid ISO reporting week.');
  }
  return monday;
};

export class TurnoverService {
  static async listProjectRates(projectId: string) {
    const project = await prisma.project.findUnique({ where: { id: projectId }, select: { id: true } });
    if (!project) throw new Error('Project not found.');
    return prisma.projectTurnoverRate.findMany({
      where: { projectId },
      orderBy: [{ category: 'asc' }, { itemName: 'asc' }, { unit: 'asc' }],
    });
  }

  static async saveProjectRate(
    projectId: string,
    category: TurnoverRateCategory,
    itemName: string,
    unit: string,
    rateEtb: number
  ) {
    if (!itemName.trim() || !unit.trim()) throw new Error('Rate item name and unit are required.');
    if (!Number.isFinite(rateEtb) || rateEtb < 0) throw new Error('Rate must be a non-negative number.');
    const project = await prisma.project.findUnique({ where: { id: projectId }, select: { id: true } });
    if (!project) throw new Error('Project not found.');

    const existing = await prisma.projectTurnoverRate.findMany({
      where: { projectId, category },
      select: { id: true, itemName: true, unit: true },
    });
    const match = existing.find((rate) =>
      normalize(rate.itemName) === normalize(itemName) &&
      canonicalUnit(rate.unit) === canonicalUnit(unit)
    );
    if (match) {
      return prisma.projectTurnoverRate.update({
        where: { id: match.id },
        data: { itemName: itemName.trim(), unit: unit.trim(), rateEtb },
      });
    }

    return prisma.projectTurnoverRate.create({
      data: { projectId, category, itemName: itemName.trim(), unit: unit.trim(), rateEtb },
    });
  }

  static async listProjectExpenses(projectId: string, period: TurnoverPeriod, dateValue: string) {
    const range = this.getPeriodRange(period, dateValue);
    const project = await prisma.project.findUnique({ where: { id: projectId }, select: { id: true } });
    if (!project) throw new Error('Project not found.');
    return prisma.actualExpense.findMany({
      where: { projectId, expenseDate: { gte: range.start, lt: range.end } },
      orderBy: [{ expenseDate: 'asc' }, { createdAt: 'asc' }],
    });
  }

  static async saveProjectExpense(input: {
    projectId: string;
    expenseId?: string;
    category: TurnoverExpenseCategory;
    amount: number;
    referenceNo: string;
    description: string;
    expenseDate: string;
  }) {
    if (!Number.isFinite(input.amount) || input.amount < 0) throw new Error('Expense amount must be a non-negative number.');
    if (!input.referenceNo.trim() || !input.description.trim()) {
      throw new Error('Expense reference and description are required.');
    }
    const expenseDate = assertDate(input.expenseDate);
    const project = await prisma.project.findUnique({ where: { id: input.projectId }, select: { id: true } });
    if (!project) throw new Error('Project not found.');

    const data = {
      category: input.category,
      amount: input.amount,
      referenceNo: input.referenceNo.trim(),
      description: input.description.trim(),
      expenseDate,
    };
    if (input.expenseId) {
      const existing = await prisma.actualExpense.findFirst({
        where: { id: input.expenseId, projectId: input.projectId },
        select: { id: true },
      });
      if (!existing) throw new Error('Expense not found for this project.');
      return prisma.actualExpense.update({ where: { id: existing.id }, data });
    }
    return prisma.actualExpense.create({ data: { ...data, projectId: input.projectId } });
  }

  static getPeriodRange(period: TurnoverPeriod, dateValue: string): PeriodRange {
    const date = assertDate(dateValue);
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth();
    let start: Date;
    let end: Date;
    let label: string;

    switch (period) {
      case 'day':
        start = date;
        end = new Date(Date.UTC(year, month, date.getUTCDate() + 1));
        label = toIsoDate(date);
        break;
      case 'week': {
        start = new Date(Date.UTC(year, month, date.getUTCDate()));
        start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
        end = new Date(start);
        end.setUTCDate(end.getUTCDate() + 7);
        label = `${toIsoDate(start)} to ${toIsoDate(new Date(end.getTime() - 86400000))}`;
        break;
      }
      case 'month':
        start = new Date(Date.UTC(year, month, 1));
        end = new Date(Date.UTC(year, month + 1, 1));
        label = `${year}-${String(month + 1).padStart(2, '0')}`;
        break;
      case 'year':
        start = new Date(Date.UTC(year, 0, 1));
        end = new Date(Date.UTC(year + 1, 0, 1));
        label = String(year);
        break;
      default:
        throw new Error('Unsupported reporting period.');
    }

    return { start, end, label, period };
  }

  static async getPeriodData(
    projectId: string,
    period: TurnoverPeriod,
    dateValue: string
  ): Promise<TurnoverPeriodData> {
    return this.getRangeData(projectId, this.getPeriodRange(period, dateValue));
  }

  static async getComparisonData(projectId: string, period: TurnoverPeriod, dateValue: string): Promise<{
    previousToDate: TurnoverSummary | null;
    cumulative: TurnoverSummary;
  }> {
    const selectedRange = this.getPeriodRange(period, dateValue);
    const project = await prisma.project.findUnique({
      where: { id: projectId },
      select: { startDate: true },
    });
    if (!project) throw new Error('Project not found.');

    const projectStart = new Date(Date.UTC(
      project.startDate.getUTCFullYear(),
      project.startDate.getUTCMonth(),
      project.startDate.getUTCDate()
    ));
    const [previousToDate, cumulative] = await Promise.all([
      selectedRange.start > projectStart
        ? this.getRangeData(projectId, {
          start: projectStart,
          end: selectedRange.start,
          label: `Through ${toIsoDate(new Date(selectedRange.start.getTime() - 86400000))}`,
          period,
        })
        : Promise.resolve(null),
      this.getRangeData(projectId, {
        start: projectStart,
        end: selectedRange.end,
        label: `Through ${toIsoDate(new Date(selectedRange.end.getTime() - 86400000))}`,
        period,
      }),
    ]);

    return { previousToDate: previousToDate?.summary ?? null, cumulative: cumulative.summary };
  }

  private static async getRangeData(projectId: string, range: PeriodRange): Promise<TurnoverPeriodData> {
    const project = await prisma.project.findUnique({
      where: { id: projectId },
      include: { rateOverrides: true, turnoverRates: true },
    });
    if (!project) throw new Error('Project not found.');

    const [reportsFound, expenses] = await Promise.all([
      prisma.dailyReport.findMany({
        where: {
          projectId,
          approvalStatus: 'APPROVED',
          reportDate: { gte: range.start, lt: range.end },
        },
        include: reportInclude,
        orderBy: [{ reportDate: 'asc' }, { revisionNo: 'desc' }],
      }),
      prisma.actualExpense.findMany({
        where: { projectId, expenseDate: { gte: range.start, lt: range.end } },
        select: { category: true, amount: true },
      }),
    ]);

    const latestApprovedByDate = new Map<string, TurnoverReport>();
    for (const report of reportsFound) {
      const reportDate = toIsoDate(report.reportDate);
      if (!latestApprovedByDate.has(reportDate)) latestApprovedByDate.set(reportDate, report);
    }
    const reports = Array.from(latestApprovedByDate.values());
    const rateByKey = new Map(
      project.turnoverRates.map((rate) => [
        `${rate.category}|${normalize(rate.itemName)}|${canonicalUnit(rate.unit)}`,
        rate.rateEtb,
      ])
    );
    const missing = new Set<string>();
    const rateFor = (category: string, itemName: string, unit: string): number | null => {
      const rate = rateByKey.get(`${category}|${normalize(itemName)}|${canonicalUnit(unit)}`);
      return typeof rate === 'number' && Number.isFinite(rate) && rate >= 0 ? rate : null;
    };

    const manpower = new Map<string, { trade: string; hours: number; rate: number | null; cost: number | null }>();
    const equipment = new Map<string, TurnoverSummary['equipmentBreakdown'][number]>();
    const production = new Map<string, {
      activity: string;
      quantity: number;
      unit: string;
      rate: number | null;
      value: number | null;
    }>();
    const materials = new Map<string, {
      material: string;
      category: 'constructionMaterials' | 'consumables';
      quantity: number;
      unit: string;
      rate: number | null;
      cost: number | null;
    }>();

    for (const report of reports) {
      for (const row of report.manpowerLogs) {
        const key = normalize(row.tradeName);
        const rate = rateFor('MANPOWER', row.tradeName, 'hour');
        const current = manpower.get(key) ?? { trade: row.tradeName, hours: 0, rate, cost: 0 };
        current.hours += row.totalManHours;
        if (rate === null) {
          current.rate = null;
          current.cost = null;
          missing.add(`Manpower: ${row.tradeName} (hour)`);
        } else if (current.cost !== null) {
          current.cost += row.totalManHours * rate;
        }
        manpower.set(key, current);
      }

      for (const row of report.equipmentLogs) {
        const master = row.equipment;
        const override = project.rateOverrides.find((rate) => rate.equipmentId === master.id);
        const operatingRate = override?.hourlyOpRate ?? master.defaultHourlyOpRate;
        const idleRate = override?.hourlyIdleRate ?? master.defaultHourlyIdleRate;
        const ratesValid = Number.isFinite(operatingRate) && operatingRate >= 0 &&
          Number.isFinite(idleRate) && idleRate >= 0;
        const cost = ratesValid ? row.workingHours * operatingRate + row.idleHours * idleRate : null;
        if (!ratesValid) missing.add(`Equipment: ${master.assetCode} (hourly operating/idle rate)`);
        const key = `${normalize(master.assetCode)}|${row.ownershipType}`;
        const current = equipment.get(key) ?? {
          assetCode: master.assetCode,
          model: master.modelName,
          ownershipType: row.ownershipType,
          workingHours: 0,
          idleHours: 0,
          downtimeHours: 0,
          cost: 0,
        };
        current.workingHours += row.workingHours;
        current.idleHours += row.idleHours;
        current.downtimeHours += row.downtimeHours;
        current.cost = current.cost === null || cost === null ? null : current.cost + cost;
        equipment.set(key, current);
      }

      for (const row of report.productionLogs) {
        const rate = rateFor('PRODUCTION', row.activityName, row.unit);
        const key = `${normalize(row.activityName)}|${canonicalUnit(row.unit)}`;
        const current = production.get(key) ?? {
          activity: row.activityName,
          quantity: 0,
          unit: row.unit,
          rate,
          value: 0,
        };
        current.quantity += row.quantityExecuted;
        if (rate === null) {
          current.rate = null;
          current.value = null;
          missing.add(`Production: ${row.activityName} (${row.unit})`);
        } else if (current.value !== null) {
          current.value += row.quantityExecuted * rate;
        }
        production.set(key, current);
      }

      for (const row of report.materialLogs) {
        const constructionMaterial = /reinforcement|rebar|concrete/i.test(row.materialName);
        const category: 'constructionMaterials' | 'consumables' =
          constructionMaterial ? 'constructionMaterials' : 'consumables';
        const rate = rateFor(
          constructionMaterial ? 'CONSTRUCTION_MATERIAL' : 'CONSUMABLE',
          row.materialName,
          row.unit
        );
        const key = `${normalize(row.materialName)}|${category}|${canonicalUnit(row.unit)}`;
        const current = materials.get(key) ?? {
          material: row.materialName,
          category,
          quantity: 0,
          unit: row.unit,
          rate,
          cost: 0,
        };
        current.quantity += row.consumedQty;
        if (rate === null) {
          current.rate = null;
          current.cost = null;
          missing.add(`${constructionMaterial ? 'Construction material' : 'Consumable'}: ${row.materialName} (${row.unit})`);
        } else if (current.cost !== null) {
          current.cost += row.consumedQty * rate;
        }
        materials.set(key, current);
      }
    }

    const expensesByCategory = new Map<string, number>();
    for (const expense of expenses) {
      const category = normalize(expense.category);
      expensesByCategory.set(category, (expensesByCategory.get(category) ?? 0) + expense.amount);
    }
    const expenseTotal = (...categories: string[]): number | null => {
      const recorded = categories.flatMap((category) => {
        const amount = expensesByCategory.get(category);
        return amount === undefined ? [] : [amount];
      });
      return recorded.length ? recorded.reduce((total, amount) => total + amount, 0) : null;
    };

    const manpowerCost = sumNullable(Array.from(manpower.values(), (row) => row.cost));
    const unknownEquipmentOwnership = Array.from(equipment.values()).some(
      (row) => row.ownershipType !== 'OWNED' && row.ownershipType !== 'RENTED'
    );
    if (unknownEquipmentOwnership) missing.add('Equipment: ownership type must be OWNED or RENTED');
    const ownedEquipmentCost = sumNullable(
      Array.from(equipment.values()).filter((row) => row.ownershipType === 'OWNED').map((row) => row.cost)
    );
    const rentedEquipmentCost = sumNullable(
      Array.from(equipment.values()).filter((row) => row.ownershipType === 'RENTED').map((row) => row.cost)
    );
    const equipmentCost = unknownEquipmentOwnership
      ? null
      : sumNullable([ownedEquipmentCost, rentedEquipmentCost]);
    const constructionMaterialsCost = sumNullable(
      Array.from(materials.values())
        .filter((row) => row.category === 'constructionMaterials')
        .map((row) => row.cost)
    );
    const consumablesCost = sumNullable(
      Array.from(materials.values()).filter((row) => row.category === 'consumables').map((row) => row.cost)
    );
    const turnoverValue = sumNullable(Array.from(production.values(), (row) => row.value));
    const subcontract = expenseTotal('subcontract', 'subcontracts');
    const accommodation = expenseTotal('accommodation', 'accommodation and allowances', 'accomodation');
    const pettyCash = expenseTotal('petty cash', 'petty_cash');
    const overhead = turnoverValue === null ? null : turnoverValue * 0.1;
    const otherIndirect = expenseTotal('other', 'others', 'mobilization', 'mobilisation');
    if (subcontract === null) missing.add('Actual expenses: subcontract');
    if (accommodation === null) missing.add('Actual expenses: accommodation and allowances');
    if (pettyCash === null) missing.add('Actual expenses: petty cash');
    if (otherIndirect === null) missing.add('Actual expenses: other indirect costs');
    const directCost = sumNullable([
      manpowerCost,
      equipmentCost,
      constructionMaterialsCost,
      consumablesCost,
      subcontract,
    ]);
    const indirectCost = sumNullable([overhead, accommodation, pettyCash, otherIndirect]);
    const totalCost = sumNullable([directCost, indirectCost]);
    const grossMargin =
      turnoverValue === null || totalCost === null ? null : turnoverValue - totalCost;

    const week = range.period === 'week' ? isoWeekNumber(range.start) : null;
    const summary: TurnoverSummary = {
      projectId: project.id,
      projectCode: project.projectCode,
      projectName: project.projectName,
      clientName: project.clientName,
      period: range.period,
      periodLabel: range.label,
      periodStart: toIsoDate(range.start),
      periodEnd: toIsoDate(new Date(range.end.getTime() - 86400000)),
      isoWeekNumber: week,
      reportCount: reports.length,
      includedReportIds: reports.map((report) => report.id),
      costs: {
        manpower: roundNullable(manpowerCost),
        equipmentOwned: roundNullable(ownedEquipmentCost),
        equipmentRented: roundNullable(rentedEquipmentCost),
        equipment: roundNullable(equipmentCost),
        subcontract: roundNullable(subcontract),
        constructionMaterials: roundNullable(constructionMaterialsCost),
        accommodation: roundNullable(accommodation),
        consumables: roundNullable(consumablesCost),
        overhead: roundNullable(overhead),
        pettyCash: roundNullable(pettyCash),
        otherIndirect: roundNullable(otherIndirect),
        direct: roundNullable(directCost),
        indirect: roundNullable(indirectCost),
        total: roundNullable(totalCost),
      },
      turnoverValue: roundNullable(turnoverValue),
      grossMargin: roundNullable(grossMargin),
      grossMarginPct: grossMargin === null || turnoverValue === null || turnoverValue === 0
        ? null
        : round((grossMargin / turnoverValue) * 100),
      missingInputs: Array.from(missing).sort(),
      manpowerBreakdown: Array.from(manpower.values()).map((row) => {
        return {
          trade: row.trade,
          totalHours: round(row.hours),
          rateEtbPerHour: row.rate,
          cost: roundNullable(row.cost),
        };
      }),
      equipmentBreakdown: Array.from(equipment.values()).map((row) => ({
        ...row,
        cost: roundNullable(row.cost),
      })),
      productionBreakdown: Array.from(production.values()).map((row) => {
        return {
          activity: row.activity,
          quantity: round(row.quantity),
          unit: row.unit,
          rateEtb: row.rate,
          value: roundNullable(row.value),
        };
      }),
      materialBreakdown: Array.from(materials.values()).map((row) => ({
        ...row,
        quantity: round(row.quantity),
        rate: row.rate,
        cost: roundNullable(row.cost),
      })).map(({ rate, ...row }) => ({ ...row, rateEtb: rate })),
    };

    return {
      project: {
        projectCode: project.projectCode,
        projectName: project.projectName,
        clientName: project.clientName,
        locationAddress: project.locationAddress,
        contractAmount: project.contractAmount,
      },
      range,
      summary,
      reports,
    };
  }

  static async calculatePeriodTurnover(
    projectId: string,
    period: TurnoverPeriod,
    dateValue: string
  ): Promise<TurnoverSummary> {
    return (await this.getPeriodData(projectId, period, dateValue)).summary;
  }

  static async calculateWeeklyTurnover(projectId: string, weekNumber: number, year?: number): Promise<TurnoverSummary> {
    const resolvedYear = year ?? new Date().getUTCFullYear();
    const start = weekStartFor(resolvedYear, weekNumber);
    return this.calculatePeriodTurnover(projectId, 'week', toIsoDate(start));
  }
}

const sumNullable = (values: Array<number | null>): number | null =>
  values.some((value) => value === null) ? null : values.reduce<number>((sum, value) => sum + (value ?? 0), 0);

const round = (value: number): number => Math.round(value * 100) / 100;
const roundNullable = (value: number | null): number | null => value === null ? null : round(value);
