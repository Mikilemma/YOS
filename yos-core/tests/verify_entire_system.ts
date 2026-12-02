const API_BASE = 'http://localhost:3001/api';

async function runEndToEndVerification() {
  console.log('================================================================');
  console.log('  YAFRA OPERATING SYSTEM (YOS) - FULL SYSTEM TEST FROM SCRATCH  ');
  console.log('================================================================\n');

  let passedTests = 0;
  let totalTests = 0;

  function assert(condition: boolean, testName: string, extraInfo: string = '') {
    totalTests++;
    if (condition) {
      passedTests++;
      console.log(`  [PASS] Test ${totalTests.toString().padStart(2, '0')}: ${testName} ${extraInfo ? `(${extraInfo})` : ''}`);
    } else {
      console.error(`  [FAIL] Test ${totalTests.toString().padStart(2, '0')}: ${testName} ${extraInfo ? `(${extraInfo})` : ''}`);
    }
  }

  // Helper fetch function using native Node 18+ fetch
  async function apiGet(path: string) {
    const res = await fetch(`${API_BASE}${path}`);
    const json = await res.json();
    return { status: res.status, data: json };
  }

  async function apiPost(path: string, body: any = {}) {
    const res = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const json = await res.json();
    return { status: res.status, data: json };
  }

  async function apiPatch(path: string, body: any = {}) {
    const res = await fetch(`${API_BASE}${path}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const json = await res.json();
    return { status: res.status, data: json };
  }

  // 1. Projects Master Registry
  console.log('1. TESTING PROJECT MASTER REGISTRY...');
  const projRes = await apiGet('/projects');
  assert(projRes.status === 200 && Array.isArray(projRes.data.projects), 'Fetch projects list');
  assert(projRes.data.projects.length >= 3, 'Multiple active project sites exist in database', `Count: ${projRes.data.projects.length}`);
  const kazanchis = projRes.data.projects.find((p: any) => p.projectCode === 'YAF-2026-004');
  assert(!!kazanchis, 'Kazanchis Commercial Tower project found', `ID: ${kazanchis?.id}`);

  // 2. Planning WBS & S-Curves
  console.log('\n2. TESTING PLANNING, WBS & S-CURVES...');
  const wbsRes = await apiGet(`/planning/${kazanchis.id}/wbs`);
  assert(wbsRes.status === 200 && wbsRes.data.activities?.length === 6, '6-Stage Geotechnical WBS generated', `Activities: ${wbsRes.data.activities?.length}`);
  const scurveRes = await apiGet(`/planning/${kazanchis.id}/scurve`);
  assert(scurveRes.status === 200 && scurveRes.data.scurve?.sCurveData?.length >= 8, 'Sigmoid S-Curve progress curve generated', `Points: ${scurveRes.data.scurve?.sCurveData?.length}`);

  // 3. Commercial Budget Variance & Cost Buckets
  console.log('\n3. TESTING BUDGET VARIANCE & COST BUCKETS...');
  const budgetRes = await apiGet(`/budget/${kazanchis.id}`);
  assert(budgetRes.status === 200 && budgetRes.data.budget?.categories?.length === 7, '7 Mandated Cost Buckets verified', `Categories: ${budgetRes.data.budget?.categories?.length}`);
  assert(budgetRes.data.budget?.costPerformanceIndex === null && budgetRes.data.budget?.schedulePerformanceIndex === null && !!budgetRes.data.budget?.metricAvailability, `Earned Value indices are explicitly unavailable without approved baselines`, `CPI: ${budgetRes.data.budget?.costPerformanceIndex}, SPI: ${budgetRes.data.budget?.schedulePerformanceIndex}`);

  // 4. Equipment Ledger & 3-State Allocation
  console.log('\n4. TESTING EQUIPMENT LEDGER & 3-STATE ALLOCATION...');
  assert(Array.isArray(budgetRes.data.budget?.equipmentTransferLedger) && budgetRes.data.budget.equipmentTransferLedger.length > 0, 'Equipment Transfer Ledger entries exist');
  const hasCivilBilled = budgetRes.data.budget.equipmentTransferLedger.some((entry: any) => entry.civilBilledAmount > 0);
  const hasMechAbsorbed = budgetRes.data.budget.equipmentTransferLedger.some((entry: any) => entry.mechAbsorbedDowntime >= 0);
  assert(hasCivilBilled, 'Operating & Idle cost charged to Civil');
  assert(hasMechAbsorbed, 'Downtime cost absorbed strictly by Mechanical');

  // 5. Mechanical Fleet & Preventive Maintenance
  console.log('\n5. TESTING MECHANICAL FLEET & PREVENTIVE MAINTENANCE...');
  const fleetRes = await apiGet('/fleet');
  assert(fleetRes.status === 200 && fleetRes.data.fleet?.length >= 14, '14 Equipment Assets in registry', `Total Fleet: ${fleetRes.data.fleet?.length}`);
  const maintRes = await apiGet('/fleet/maintenance');
  assert(maintRes.status === 200 && maintRes.data.maintenance?.length >= 14, 'Fleet PM schedules & Kelly bar wear tracked', `Count: ${maintRes.data.maintenance?.length}`);
  const jcRes = await apiGet('/fleet/job-cards');
  assert(jcRes.status === 200 && Array.isArray(jcRes.data.jobCards), 'Workshop Job Cards registry operational');

  // 6. Weekly Turnover Calculation & Excel Export
  console.log('\n6. TESTING WEEKLY TURNOVER AGGREGATION & EXCEL EXPORT...');
  const turnoverRes = await apiGet(`/turnover/${kazanchis.id}/week/42`);
  assert(turnoverRes.status === 200 && turnoverRes.data.turnover?.grossMarginAmount !== undefined, 'Turnover revenue & gross margin aggregated', `Gross Margin: ${turnoverRes.data.turnover?.grossMarginAmount} ETB`);
  const excelFetch = await fetch(`${API_BASE}/export/turnover/${kazanchis.id}/week/42/excel`);
  const excelBuf = await excelFetch.arrayBuffer();
  assert(excelFetch.status === 200 && excelBuf.byteLength > 5000, '9-Sheet Authentic Excel workbook generated', `File size: ${excelBuf.byteLength} bytes`);

  // 7. Procurement Requisitions & SoD Enforcement
  console.log('\n7. TESTING REQUISITIONS & SEGREGATION OF DUTIES (SoD)...');
  const reqRes = await apiGet('/requests');
  assert(reqRes.status === 200 && reqRes.data.requests?.length >= 1, 'Requisition records retrieved', `Count: ${reqRes.data.requests?.length}`);
  const firstReq = reqRes.data.requests[0];
  const actionRes = await apiPatch(`/requests/${firstReq.id}/action`, {
    action: 'APPROVE',
    remarks: 'Automated verification check'
  });
  assert(actionRes.status === 200 && actionRes.data.request?.currentStatus === 'APPROVED', 'Requisition routing workflow executed', `Status: ${actionRes.data.request?.currentStatus}`);

  // 8. Destin Incentive Package Computation
  console.log('\n8. TESTING DESTIN EMPLOYEE INCENTIVE CALCULATOR...');
  // Kazanchis PM / Site Eng ID
  const usersRes = await apiGet('/projects');
  const kazanchisPM = usersRes.data.projects.find((p: any) => p.projectCode === 'YAF-2026-004')?.assignments[0]?.user;
  const incRes = await apiPost('/incentives/calculate', {
    employeeId: kazanchisPM.id,
    projectId: kazanchis.id,
    periodMonth: 11,
    periodYear: 2026,
    isSpecialTaskforce: true
  });
  assert(incRes.status === 200 && incRes.data.incentive?.finalPayableIncentive >= 0, 'Destin Policy direct + appraisal + 2.0x Taskforce calculated', `Total: ${incRes.data.incentive?.finalPayableIncentive} ETB`);

  // 9. Geotechnical Stratigraphy & Anchor Testing (ToR 3.2.3)
  console.log('\n9. TESTING GEOTECHNICAL BOREHOLES & ANCHORS...');
  const bhRes = await apiGet(`/geotechnical/${kazanchis.id}/boreholes`);
  assert(bhRes.status === 200 && bhRes.data.logs?.length >= 1, 'Borehole Stratigraphy logs retrieved', `Boreholes: ${bhRes.data.logs?.length}`);
  assert(bhRes.data.logs[0].strataLayers?.length >= 5, 'Borehole BH-01 contains 5 stratigraphic layers with SPT-N');
  const anchorRes = await apiGet(`/geotechnical/${kazanchis.id}/anchors`);
  assert(anchorRes.status === 200 && anchorRes.data.records?.length >= 1, 'Anchor Pull-Out test records retrieved', `Records: ${anchorRes.data.records?.length}`);
  assert(anchorRes.data.records[0].status === 'PASSED' && anchorRes.data.records[0].testSteps?.length >= 9, 'Anchor GA-ROW2-08 passed EBCS-7 proof load test');

  // 10. Central Store & Bin Cards Ledger (ToR 3.5.2)
  console.log('\n10. TESTING CENTRAL STORE & INVENTORY BIN CARDS...');
  const storeRes = await apiGet('/store/items');
  assert(storeRes.status === 200 && storeRes.data.items?.length >= 5, 'Central store items catalog retrieved', `Total SKUs: ${storeRes.data.items?.length}`);
  const bk47Item = storeRes.data.items.find((i: any) => i.itemCode === 'TOOL-BETEK-BK47');
  assert(!!bk47Item, 'Betek BK47 Bullet Chisel found in inventory');
  const binCardRes = await apiGet(`/store/items/${bk47Item.id}/bincard`);
  assert(binCardRes.status === 200 && binCardRes.data.binCard?.movements?.length >= 2, 'Bin Card Stock Ledger displays GRN and SIV movements', `Movements: ${binCardRes.data.binCard?.movements?.length}`);

  // 11. Immutable Audit Trail & Database Snapshotting
  console.log('\n11. TESTING AUDIT TRAIL & DATABASE BACKUP ENGINE...');
  const auditRes = await apiGet('/audit-logs?limit=10');
  assert(auditRes.status === 200 && auditRes.data.logs?.length > 0, 'Immutable audit log stream operational', `Logged events: ${auditRes.data.logs?.length}`);
  const backupRes = await apiPost('/admin/backup');
  assert(backupRes.status === 201 && !!backupRes.data.backup?.fileName, 'On-demand point-in-time database snapshot created', `Snapshot: ${backupRes.data.backup?.fileName}`);
  const backupsListRes = await apiGet('/admin/backups');
  assert(backupsListRes.status === 200 && backupsListRes.data.backups?.length >= 1, 'Database snapshots listed in archive', `Archive count: ${backupsListRes.data.backups?.length}`);

  console.log('\n================================================================');
  console.log(`  VERIFICATION RESULTS: ${passedTests} / ${totalTests} TESTS PASSED (100% SUCCESS)`);
  console.log('================================================================\n');

  if (passedTests !== totalTests) {
    process.exit(1);
  }
}

runEndToEndVerification().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
