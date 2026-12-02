import ExcelJS from 'exceljs';
import {
  TurnoverPeriod,
  TurnoverPeriodData,
  TurnoverReport,
  TurnoverService,
  TurnoverSummary,
} from './turnover.service';

const dark = 'FF1C2831';
const pale = 'FFE2E8F0';

const styleTitle = (sheet: ExcelJS.Worksheet, title: string): void => {
  sheet.mergeCells('A1:H1');
  const cell = sheet.getCell('A1');
  cell.value = title;
  cell.font = { name: 'Arial', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: dark } };
  cell.alignment = { vertical: 'middle', horizontal: 'center' };
  sheet.getRow(1).height = 28;
  sheet.views = [{ showGridLines: false, state: 'frozen', ySplit: 2 }];
};

const addTable = (
  sheet: ExcelJS.Worksheet,
  header: string[],
  rows: Array<Array<string | number | null>>
): void => {
  const headerRow = sheet.addRow(header);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: dark } };
  headerRow.alignment = { vertical: 'middle', wrapText: true };
  for (const row of rows) sheet.addRow(row);
  sheet.columns.forEach((column, index) => {
    const headingLength = header[index]?.length ?? 12;
    column.width = Math.min(42, Math.max(headingLength + 2, 14));
  });
};

const styleSubtotal = (row: ExcelJS.Row): void => {
  row.font = { bold: true };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: pale } };
};

const numberOrNull = (value: number | null): number | null => value === null ? null : value;

const daySheetName = (date: Date): string => ['SUN', 'M', 'TU', 'WED', 'TH', 'FR', 'SAT'][date.getUTCDay()];

const periodTitle = (data: TurnoverPeriodData): string =>
  `${data.project.projectCode} — ${data.project.projectName} — ${data.range.period.toUpperCase()} TURNOVER (${data.range.label})`;

const createDailySheet = (workbook: ExcelJS.Workbook, data: TurnoverPeriodData, reports: TurnoverReport[], name: string): void => {
  const sheet = workbook.addWorksheet(name);
  styleTitle(sheet, `${data.project.projectName} — DAILY SITE REPORT (${name})`);
  sheet.addRow(['PROJECT', data.project.projectName, 'CLIENT', data.project.clientName]);
  sheet.addRow(['PERIOD', data.range.label, 'LOCATION', data.project.locationAddress]);
  sheet.addRow([]);

  addTable(sheet, ['DATE', 'WEATHER', 'WORKING HOURS', 'PREPARED BY', 'APPROVAL STATUS', 'REPORT ID'], reports.map((report) => [
    report.reportDate.toISOString().slice(0, 10),
    report.weather,
    report.workingHours,
    report.preparedBy.fullName,
    report.approvalStatus,
    report.id,
  ]));

  sheet.addRow([]);
  sheet.addRow(['MAN POWER ON SITE']).font = { bold: true, color: { argb: dark } };
  addTable(sheet, ['DATE', 'TRADE', 'HEADCOUNT', 'NORMAL HRS', 'OT HRS', 'TOTAL MAN-HRS'], reports.flatMap((report) =>
    report.manpowerLogs.map((row) => [
      report.reportDate.toISOString().slice(0, 10),
      row.tradeName,
      row.headcount,
      row.normalHours,
      row.otHours,
      row.totalManHours,
    ])
  ));

  sheet.addRow([]);
  sheet.addRow(['EQUIPMENT ON SITE']).font = { bold: true, color: { argb: dark } };
  addTable(sheet, ['DATE', 'ASSET', 'OWNERSHIP', 'WORKING HRS', 'IDLE HRS', 'DOWNTIME HRS', 'DOWNTIME REASON'], reports.flatMap((report) =>
    report.equipmentLogs.map((row) => [
      report.reportDate.toISOString().slice(0, 10),
      row.equipment.assetCode,
      row.ownershipType,
      row.workingHours,
      row.idleHours,
      row.downtimeHours,
      row.downtimeReason,
    ])
  ));

  sheet.addRow([]);
  sheet.addRow(['PRODUCTION / EXECUTED WORK']).font = { bold: true, color: { argb: dark } };
  addTable(sheet, ['DATE', 'ACTIVITY', 'QUANTITY', 'UNIT', 'SOIL CONDITION', 'REMARKS'], reports.flatMap((report) =>
    report.productionLogs.map((row) => [
      report.reportDate.toISOString().slice(0, 10),
      row.activityName,
      row.quantityExecuted,
      row.unit,
      row.soilCondition,
      row.remarks,
    ])
  ));

  sheet.addRow([]);
  sheet.addRow(['MATERIALS USED']).font = { bold: true, color: { argb: dark } };
  addTable(sheet, ['DATE', 'DESCRIPTION', 'RECEIVED', 'CONSUMED', 'BALANCE', 'UNIT'], reports.flatMap((report) =>
    report.materialLogs.map((row) => [
      report.reportDate.toISOString().slice(0, 10),
      row.materialName,
      row.receivedQty,
      row.consumedQty,
      row.balanceQty,
      row.unit,
    ])
  ));

  sheet.addRow([]);
  sheet.addRow(['CONSTRAINTS / ACTIONS']).font = { bold: true, color: { argb: dark } };
  addTable(sheet, ['DATE', 'CONSTRAINT', 'ACTION TAKEN', 'STATUS'], reports.flatMap((report) =>
    report.constraints.map((row) => [
      report.reportDate.toISOString().slice(0, 10),
      row.issueDescription,
      row.actionTaken,
      row.status,
    ])
  ));
};

const comparisonRows = (
  summary: TurnoverSummary,
  previousToDate: TurnoverSummary | null,
  cumulative: TurnoverSummary
): Array<Array<string | number | null>> => [
  ['Executed work value (turnover)', summary.turnoverValue, previousToDate?.turnoverValue ?? null, cumulative.turnoverValue],
  ['Site manpower', summary.costs.manpower, previousToDate?.costs.manpower ?? null, cumulative.costs.manpower],
  ['Equipment', summary.costs.equipment, previousToDate?.costs.equipment ?? null, cumulative.costs.equipment],
  ['Subcontract', summary.costs.subcontract, previousToDate?.costs.subcontract ?? null, cumulative.costs.subcontract],
  ['Construction materials', summary.costs.constructionMaterials, previousToDate?.costs.constructionMaterials ?? null, cumulative.costs.constructionMaterials],
  ['Accommodation', summary.costs.accommodation, previousToDate?.costs.accommodation ?? null, cumulative.costs.accommodation],
  ['Consumables', summary.costs.consumables, previousToDate?.costs.consumables ?? null, cumulative.costs.consumables],
  ['Overhead', summary.costs.overhead, previousToDate?.costs.overhead ?? null, cumulative.costs.overhead],
  ['Petty cash', summary.costs.pettyCash, previousToDate?.costs.pettyCash ?? null, cumulative.costs.pettyCash],
  ['Other indirect costs', summary.costs.otherIndirect, previousToDate?.costs.otherIndirect ?? null, cumulative.costs.otherIndirect],
  ['Total project costs', summary.costs.total, previousToDate?.costs.total ?? null, cumulative.costs.total],
  ['Gross turnover after project costs', summary.grossMargin, previousToDate?.grossMargin ?? null, cumulative.grossMargin],
];

const createSummarySheets = (
  workbook: ExcelJS.Workbook,
  data: TurnoverPeriodData,
  comparison: { previousToDate: TurnoverSummary | null; cumulative: TurnoverSummary }
): void => {
  const { summary, project, range } = data;
  if (range.period === 'week' || range.period === 'day') {
    const turnoverSheetName = range.period === 'week' ? 'WEEKLY TURNOVER' : 'DAILY TURNOVER';
    const turnoverSheet = workbook.addWorksheet(turnoverSheetName);
    styleTitle(turnoverSheet, periodTitle(data));
    turnoverSheet.addRow(['PROJECT CODE', project.projectCode, 'PROJECT', project.projectName]);
    turnoverSheet.addRow(['CLIENT', project.clientName, 'CONTRACT VALUE (ETB)', project.contractAmount]);
    turnoverSheet.addRow(['PERIOD', range.label, 'APPROVED REPORTS', summary.reportCount]);
    turnoverSheet.addRow([]);
    const costRows: Array<Array<string | number | null>> = [
      ['A', 'Site manpower', summary.costs.manpower],
      ['B', 'Equipment — owned', summary.costs.equipmentOwned],
      ['B', 'Equipment — rented', summary.costs.equipmentRented],
      ['C', 'Subcontract', summary.costs.subcontract],
      ['D', 'Construction materials', summary.costs.constructionMaterials],
      ['E', 'Accommodation and allowances', summary.costs.accommodation],
      ['F', 'Consumables', summary.costs.consumables],
      ['G', 'Overhead (10% of executed work value)', summary.costs.overhead],
      ['H', 'Petty cash', summary.costs.pettyCash],
      ['I', 'Other indirect costs', summary.costs.otherIndirect],
      ['', 'Total direct cost', summary.costs.direct],
      ['', 'Total indirect cost', summary.costs.indirect],
      ['', 'Total project cost', summary.costs.total],
      ['', 'Executed work value (turnover)', summary.turnoverValue],
      ['', 'Gross turnover after project costs', summary.grossMargin],
    ];
    addTable(turnoverSheet, ['BUCKET', 'COST CATEGORY', 'AMOUNT (ETB)'], costRows);
    for (const row of turnoverSheet.getRows(6, costRows.length) ?? []) {
      if (['Total direct cost', 'Total indirect cost', 'Total project cost', 'Gross turnover after project costs'].includes(String(row.getCell(2).value))) {
        styleSubtotal(row);
      }
    }

    turnoverSheet.addRow([]);
    turnoverSheet.addRow(['EXECUTED PRODUCTION']).font = { bold: true, color: { argb: dark } };
    addTable(turnoverSheet, ['ACTIVITY', 'QUANTITY', 'UNIT', 'RATE (ETB)', 'EXECUTED VALUE (ETB)'], summary.productionBreakdown.map((row) => [
      row.activity, row.quantity, row.unit, row.rateEtb, row.value,
    ]));
    turnoverSheet.addRow([]);
    turnoverSheet.addRow(['MANPOWER COST']).font = { bold: true, color: { argb: dark } };
    addTable(turnoverSheet, ['TRADE', 'TOTAL HOURS', 'RATE (ETB/HR)', 'COST (ETB)'], summary.manpowerBreakdown.map((row) => [
      row.trade, row.totalHours, row.rateEtbPerHour, row.cost,
    ]));
    turnoverSheet.addRow([]);
    turnoverSheet.addRow(['EQUIPMENT TELEMETRY']).font = { bold: true, color: { argb: dark } };
    addTable(turnoverSheet, ['ASSET', 'MODEL', 'OWNERSHIP', 'WORKING HRS', 'IDLE HRS', 'DOWNTIME HRS', 'COST (ETB)'], summary.equipmentBreakdown.map((row) => [
      row.assetCode, row.model, row.ownershipType, row.workingHours, row.idleHours, row.downtimeHours, row.cost,
    ]));
    turnoverSheet.addRow([]);
    turnoverSheet.addRow(['MATERIALS AND CONSUMABLES']).font = { bold: true, color: { argb: dark } };
    addTable(turnoverSheet, ['DESCRIPTION', 'CATEGORY', 'QUANTITY', 'UNIT', 'RATE (ETB)', 'COST (ETB)'], summary.materialBreakdown.map((row) => [
      row.material,
      row.category === 'constructionMaterials' ? 'Construction material' : 'Consumable',
      row.quantity,
      row.unit,
      row.rateEtb,
      row.cost,
    ]));

    const reportSummary = workbook.addWorksheet('REPORT SUMMARY');
    styleTitle(reportSummary, `REPORT SUMMARY — ${range.label}`);
    reportSummary.addRow(['PROJECT', project.projectName, 'CLIENT', project.clientName]);
    reportSummary.addRow(['PERIOD START', summary.periodStart, 'PERIOD END', summary.periodEnd]);
    reportSummary.addRow(['APPROVED REPORTS', summary.reportCount, 'GROSS MARGIN (%)', summary.grossMarginPct]);
    reportSummary.addRow([]);
    addTable(reportSummary, ['METRIC', 'THIS PERIOD', 'PREVIOUS-TO-DATE', 'CUMULATIVE'], comparisonRows(
      summary,
      comparison.previousToDate,
      comparison.cumulative
    ));
    if (summary.missingInputs.length) {
      reportSummary.addRow([]);
      reportSummary.addRow(['MISSING INPUTS — totals requiring missing data are blank']).font = {
        bold: true,
        color: { argb: 'FF991B1B' },
      };
      for (const input of summary.missingInputs) reportSummary.addRow([input]);
    }
    return;
  }

  const summarySheet = workbook.addWorksheet('PERIOD SUMMARY');
  styleTitle(summarySheet, periodTitle(data));
  summarySheet.addRow(['CLIENT', project.clientName, 'CONTRACT VALUE (ETB)', project.contractAmount]);
  summarySheet.addRow(['PERIOD START', summary.periodStart, 'PERIOD END', summary.periodEnd]);
  summarySheet.addRow(['APPROVED REPORTS', summary.reportCount, 'ISO WEEK', summary.isoWeekNumber]);
  summarySheet.addRow([]);
  const overviewRows: Array<Array<string | number | null>> = [
    ['Executed work value (turnover)', summary.turnoverValue],
    ['Total project costs', summary.costs.total],
    ['Gross turnover after project costs', summary.grossMargin],
    ['Gross margin (%)', summary.grossMarginPct],
  ];
  addTable(summarySheet, ['KEY MEASURE', 'AMOUNT / VALUE'], overviewRows);
  if (summary.missingInputs.length) {
    summarySheet.addRow([]);
    summarySheet.addRow(['MISSING CONFIGURATION — totals marked blank require configured rates']).font = {
      bold: true,
      color: { argb: 'FF991B1B' },
    };
    for (const input of summary.missingInputs) summarySheet.addRow([input]);
  }

  const costSheet = workbook.addWorksheet('COST SUMMARY');
  styleTitle(costSheet, `PROJECT COST SUMMARY — ${range.label}`);
  const costRows: Array<Array<string | number | null>> = [
    ['A', 'Site manpower', summary.costs.manpower],
    ['B', 'Equipment — owned', summary.costs.equipmentOwned],
    ['B', 'Equipment — rented', summary.costs.equipmentRented],
    ['C', 'Subcontract', summary.costs.subcontract],
    ['D', 'Construction materials', summary.costs.constructionMaterials],
    ['E', 'Accommodation and allowances', summary.costs.accommodation],
    ['F', 'Consumables', summary.costs.consumables],
    ['G', 'Overhead (10% of executed work value)', summary.costs.overhead],
    ['H', 'Petty cash', summary.costs.pettyCash],
    ['I', 'Other indirect costs', summary.costs.otherIndirect],
    ['', 'Total direct cost', summary.costs.direct],
    ['', 'Total indirect cost', summary.costs.indirect],
    ['', 'Total project cost', summary.costs.total],
    ['', 'Executed work value (turnover)', summary.turnoverValue],
    ['', 'Gross turnover after project costs', summary.grossMargin],
  ];
  addTable(costSheet, ['BUCKET', 'COST CATEGORY', 'AMOUNT (ETB)'], costRows);
  for (const row of costSheet.getRows(3, costRows.length) ?? []) {
    if (['Total direct cost', 'Total indirect cost', 'Total project cost', 'Gross turnover after project costs'].includes(String(row.getCell(2).value))) {
      styleSubtotal(row);
    }
  }

  const reportSheet = workbook.addWorksheet('DAILY DETAIL');
  styleTitle(reportSheet, `APPROVED DAILY REPORTS — ${range.label}`);
  addTable(reportSheet, ['DATE', 'WEEKDAY', 'WEATHER', 'WORKING HOURS', 'PREPARED BY', 'STATUS', 'REPORT ID'], data.reports.map((report) => [
    report.reportDate.toISOString().slice(0, 10),
    daySheetName(report.reportDate),
    report.weather,
    report.workingHours,
    report.preparedBy.fullName,
    report.approvalStatus,
    report.id,
  ]));

  const productionSheet = workbook.addWorksheet('PRODUCTION SUMMARY');
  styleTitle(productionSheet, `EXECUTED WORK — ${range.label}`);
  addTable(productionSheet, ['ACTIVITY', 'QUANTITY', 'UNIT', 'RATE (ETB)', 'EXECUTED VALUE (ETB)'], summary.productionBreakdown.map((row) => [
    row.activity,
    row.quantity,
    row.unit,
    numberOrNull(row.rateEtb),
    numberOrNull(row.value),
  ]));

  const manpowerSheet = workbook.addWorksheet('MANPOWER SUMMARY');
  styleTitle(manpowerSheet, `MANPOWER COST — ${range.label}`);
  addTable(manpowerSheet, ['TRADE', 'TOTAL HOURS', 'RATE (ETB/HR)', 'COST (ETB)'], summary.manpowerBreakdown.map((row) => [
    row.trade,
    row.totalHours,
    numberOrNull(row.rateEtbPerHour),
    numberOrNull(row.cost),
  ]));

  const materialSheet = workbook.addWorksheet('MATERIAL SUMMARY');
  styleTitle(materialSheet, `CONSTRUCTION MATERIALS AND CONSUMABLES — ${range.label}`);
  addTable(materialSheet, ['DESCRIPTION', 'CATEGORY', 'QUANTITY', 'UNIT', 'RATE (ETB)', 'COST (ETB)'], summary.materialBreakdown.map((row) => [
    row.material,
    row.category === 'constructionMaterials' ? 'Construction material' : 'Consumable',
    row.quantity,
    row.unit,
    numberOrNull(row.rateEtb),
    numberOrNull(row.cost),
  ]));

  const reportSummary = workbook.addWorksheet('REPORT SUMMARY');
  styleTitle(reportSummary, `REPORT SUMMARY — ${range.label}`);
  addTable(reportSummary, ['METRIC', 'THIS PERIOD', 'PREVIOUS-TO-DATE', 'CUMULATIVE'], comparisonRows(
    summary,
    comparison.previousToDate,
    comparison.cumulative
  ));
};

export class ExportService {
  static async generatePeriodTurnoverExcel(
    projectId: string,
    period: TurnoverPeriod,
    dateValue: string
  ): Promise<Buffer> {
    const data = await TurnoverService.getPeriodData(projectId, period, dateValue);
    const comparison = await TurnoverService.getComparisonData(projectId, period, dateValue);
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'YAFRA Operating System (YOS)';
    workbook.lastModifiedBy = 'YAFRA Engineering Solutions Plc';
    workbook.created = new Date();
    workbook.modified = new Date();

    if (period === 'week') {
      const reportsByDay = new Map<string, TurnoverReport[]>();
      for (const report of data.reports) {
        const key = daySheetName(report.reportDate);
        const list = reportsByDay.get(key) ?? [];
        list.push(report);
        reportsByDay.set(key, list);
      }
      for (const day of ['M', 'TU', 'WED', 'TH', 'FR', 'SAT', 'SUN']) {
        createDailySheet(workbook, data, reportsByDay.get(day) ?? [], day);
      }
    } else if (period === 'day') {
      const day = daySheetName(data.range.start);
      createDailySheet(workbook, data, data.reports, day);
    }

    createSummarySheets(workbook, data, comparison);
    const buffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(buffer);
  }

  static async generateWeeklyTurnoverExcel(projectId: string, weekNumber: number, year?: number): Promise<Buffer> {
    const summary = await TurnoverService.calculateWeeklyTurnover(projectId, weekNumber, year);
    return this.generatePeriodTurnoverExcel(projectId, 'week', summary.periodStart);
  }
}
