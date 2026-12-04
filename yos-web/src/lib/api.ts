const FALLBACK_API_BASE = 'http://localhost:3001/api';

function readStoredApiBase(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem('yos_api_base');
  } catch {
    return null;
  }
}

// Hosted builds are served by the API itself, so the browser should talk to its
// own origin instead of the office address. The Android shell runs from
// https://localhost and keeps the saved/LAN address.
function defaultApiBase(): string {
  if (typeof window !== 'undefined') {
    const { protocol, hostname, origin } = window.location;
    const isLoopback = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
    if (!isLoopback && /^https?:$/.test(protocol)) return `${origin}/api`;
  }
  return FALLBACK_API_BASE;
}

let API_BASE = readStoredApiBase() || process.env.NEXT_PUBLIC_API_URL || defaultApiBase();

export function normalizeApiBase(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return FALLBACK_API_BASE;
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  const withoutTrailingSlash = withProtocol.replace(/\/+$/, '');
  return /\/api$/i.test(withoutTrailingSlash) ? withoutTrailingSlash : `${withoutTrailingSlash}/api`;
}

export function getApiBase() {
  return API_BASE;
}

// The Android build has no build-time knowledge of the office server address,
// so the address is resolved at runtime and remembered on the device.
export function setApiBase(value: string) {
  API_BASE = normalizeApiBase(value);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem('yos_api_base', API_BASE);
    } catch {
      // Private browsing can block storage; the current session still works.
    }
  }
  return API_BASE;
}

export function apiOrigin(base: string = API_BASE) {
  return base.replace(/\/api\/?$/i, '');
}

export type ApiHealthResult = {
  url: string;
  status: number;
  system?: string;
  version?: string;
  state?: string;
  latencyMs: number;
};

// Used by the sign-in screen to confirm a phone can reach the office API.
export async function checkApiHealth(base: string, timeoutMs = 8000): Promise<ApiHealthResult> {
  const url = `${normalizeApiBase(base)}/health`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();
  try {
    const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    const latencyMs = Date.now() - startedAt;
    const body = await res.json().catch(() => ({} as any));
    if (!res.ok) {
      throw new Error(body?.error || `The server answered with HTTP ${res.status}.`);
    }
    return {
      url,
      status: res.status,
      system: body?.system,
      version: body?.version,
      state: body?.status,
      latencyMs,
    };
  } catch (error: any) {
    if (error?.name === 'AbortError') {
      throw new Error(`No answer from ${url} within ${Math.round(timeoutMs / 1000)} seconds.`);
    }
    throw new Error(`Could not reach ${url}. Check the address and that the office server is running.`);
  } finally {
    clearTimeout(timer);
  }
}

export function mediaUrl(path?: string | null) {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  return `${apiOrigin()}${path}`;
}

function authHeaders(headers: Record<string, string> = {}) {
  if (typeof window !== 'undefined') {
    const token = localStorage.getItem('yos_jwt_token');
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function apiFetch(url: string, options: RequestInit = {}) {
  const headers = authHeaders({ ...(options.headers as Record<string, string> | undefined) });
  return fetch(url, { ...options, headers });
}

export async function fetchProjects() {
  const res = await apiFetch(`${API_BASE}/projects`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to fetch projects');
  return res.json();
}

export async function fetchProjectEmployees(projectId: string) {
  const res = await apiFetch(`${API_BASE}/projects/${encodeURIComponent(projectId)}/employees`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to fetch employees assigned to this project');
  return res.json();
}

export async function diaryCatalogApi(projectId: string, reviewId = '', body?: object) {
  const path = '/projects/' + encodeURIComponent(projectId) + '/diary-catalog' + (reviewId ? '/' + encodeURIComponent(reviewId) + '/review' : '');
  const res = await apiFetch(API_BASE + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
  const result = await res.json();
  if (!res.ok) throw new Error(result.error || 'Unable to load project catalog.');
  return result;
}

export async function printRecord(path:string) {
  const tab=window.open('about:blank','_blank');
  if(!tab) throw new Error('Allow the print window to open.');
  tab.opener=null;
  try {
    const r=await apiFetch(API_BASE+path);
    if(!r.ok) throw new Error((await r.json()).error || 'Print unavailable.');
    const html=await r.text();
    tab.document.open(); tab.document.write(html); tab.document.close(); tab.focus(); tab.print();
  } catch(e) {tab.close();throw e;}
}

export async function projectData(path: string, body?: object, method = 'POST') {
  const response = await apiFetch(API_BASE + path, body ? {method, headers: {'Content-Type':'application/json'}, body: JSON.stringify(body)} : {cache:'no-store'});
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Unable to load project data.');
  return result;
}

export async function fetchFleet() {
  const res = await apiFetch(`${API_BASE}/fleet`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to fetch fleet telemetry');
  return res.json();
}

export async function fetchRequests() {
  const res = await apiFetch(`${API_BASE}/requests`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to fetch requests');
  return res.json();
}

export async function submitRequest(data: any, token?: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await apiFetch(`${API_BASE}/requests`, {
    method: 'POST',
    headers,
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to submit requisition');
  }
  return res.json();
}

export async function processRequestAction(requestId: string, action: string, remarks?: string) {
  const res = await apiFetch(`${API_BASE}/requests/${requestId}/action`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, remarks }),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to process approval action');
  }
  return res.json();
}

export async function fetchWeeklyTurnover(projectId: string, weekNumber: number, year?: number) {
  const res = await apiFetch(`${API_BASE}/turnover/${projectId}/week/${weekNumber}${year ? `?year=${year}` : ''}`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to fetch weekly turnover');
  return res.json();
}

export async function fetchPeriodTurnover(
  projectId: string,
  period: 'day' | 'week' | 'month' | 'year',
  date: string
) {
  const res = await apiFetch(
    `${API_BASE}/turnover/${projectId}/period/${period}?date=${encodeURIComponent(date)}`,
    { cache: 'no-store' }
  );
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to fetch turnover report');
  }
  return res.json();
}

export async function fetchTurnoverRates(projectId: string) {
  const res = await apiFetch(`${API_BASE}/turnover/${projectId}/rates`, { cache: 'no-store' });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to fetch turnover rates');
  }
  return res.json();
}

export async function fetchTurnoverExpenses(
  projectId: string,
  period: 'day' | 'week' | 'month' | 'year',
  date: string
) {
  const query = new URLSearchParams({ period, date });
  const res = await apiFetch(`${API_BASE}/turnover/${projectId}/expenses?${query}`, { cache: 'no-store' });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to fetch turnover expenses');
  }
  return res.json();
}

export async function saveTurnoverRate(
  projectId: string,
  rate: { category: 'MANPOWER' | 'PRODUCTION' | 'CONSTRUCTION_MATERIAL' | 'CONSUMABLE'; itemName: string; unit: string; rateEtb: number }
) {
  const res = await apiFetch(`${API_BASE}/turnover/${projectId}/rates`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(rate),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to save turnover rate');
  }
  return res.json();
}

export async function saveTurnoverExpense(
  projectId: string,
  expense: {
    expenseId?: string;
    category: 'SUBCONTRACT' | 'ACCOMMODATION' | 'PETTY_CASH' | 'OTHER' | 'MOBILIZATION';
    amount: number;
    referenceNo: string;
    description: string;
    expenseDate: string;
  }
) {
  const res = await apiFetch(`${API_BASE}/turnover/${projectId}/expenses`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(expense),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to save turnover expense');
  }
  return res.json();
}

export async function fetchPlanningWBS(projectId: string) {
  const res = await apiFetch(`${API_BASE}/planning/${projectId}/wbs`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to fetch WBS activities');
  return res.json();
}

export async function fetchSCurve(projectId: string) {
  const res = await apiFetch(`${API_BASE}/planning/${projectId}/scurve`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to fetch S-Curve forecast');
  return res.json();
}

export async function fetchBudget(projectId: string) {
  const res = await apiFetch(`${API_BASE}/budget/${projectId}`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to fetch budget analytics');
  return res.json();
}

export async function submitDailyReport(data: any) {
  const res = await apiFetch(`${API_BASE}/reports/daily`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to submit daily report');
  }
  return res.json();
}

export type UploadOptions = {
  onProgress?: (percent: number) => void;
  timeoutMs?: number;
};

const VIDEO_EXTENSIONS = /\.(mp4|m4v|mov|webm|avi|mkv|wmv)$/i;

// Large files need generous but finite limits: fetch() never times out on its
// own, so a lost Wi-Fi link used to leave the form spinning forever.
function uploadTimeout(file: File) {
  const perByteBudget = Math.ceil(file.size / 20000) * 1000;
  const isVideo = /^video\//i.test(file.type) || VIDEO_EXTENSIONS.test(file.name);
  const minimum = isVideo ? 120000 : 60000;
  const maximum = isVideo ? 900000 : 300000;
  return Math.min(maximum, Math.max(minimum, perByteBudget));
}

// XHR instead of fetch so progress and timeouts are available in the WebView.
function uploadBlob(url: string, file: File, options: UploadOptions = {}) {
  return new Promise<any>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    const headers = authHeaders({ 'Content-Type': file.type || 'application/octet-stream' });
    Object.entries(headers).forEach(([key, value]) => xhr.setRequestHeader(key, value));
    xhr.timeout = options.timeoutMs || uploadTimeout(file);

    xhr.upload.onprogress = (event) => {
      if (options.onProgress && event.lengthComputable) {
        options.onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };
    xhr.onload = () => {
      let body: any = null;
      try {
        body = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        body = null;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(body);
        return;
      }
      reject(new Error(
        body?.error || `The server rejected the upload (HTTP ${xhr.status}). Check the file size and type.`
      ));
    };
    xhr.onerror = () => reject(new Error(
      `Could not reach the server to upload ${file.name}. Check the Wi-Fi connection and the server address.`
    ));
    xhr.ontimeout = () => reject(new Error(
      `Uploading ${file.name} timed out after ${Math.round(xhr.timeout / 1000)} seconds. Move closer to the router and try again.`
    ));
    xhr.onabort = () => reject(new Error(`Uploading ${file.name} was cancelled.`));
    xhr.send(file);
  });
}

export function uploadRequestAttachment(id:string,file:File) {
  return uploadBlob(API_BASE+'/requests/'+id+'/attachments?fileName='+encodeURIComponent(file.name),file);
}
export async function downloadRequestAttachment(id:string, attachment:{id:string;fileName:string}) {
  const response=await apiFetch(API_BASE+'/requests/'+id+'/attachments/'+attachment.id);
  if(!response.ok) throw new Error('Unable to download attachment.');
  const url=URL.createObjectURL(await response.blob());
  const link=document.createElement('a');link.href=url;link.download=attachment.fileName;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}

export async function uploadDailyReportAttachment(reportId: string, file: File, options: UploadOptions = {}) {
  const query = new URLSearchParams({ fileName: file.name });
  return uploadBlob(
    `${API_BASE}/reports/daily/${encodeURIComponent(reportId)}/attachments?${query}`,
    file,
    options
  );
}

export async function fetchRecentReports(projectId?: string) {
  const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
  const res = await apiFetch(`${API_BASE}/reports/daily/recent${query}`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to fetch recent reports');
  return res.json();
}

export type ManagedDailyReportFilters = {
  search?: string;
  projectId?: string;
  departmentId?: string;
  status?: string;
  fromDate?: string;
  toDate?: string;
  page: number;
  pageSize: number;
};

export async function fetchManagedDailyReports(filters: ManagedDailyReportFilters) {
  const query = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (value !== undefined && value !== '') query.set(key, String(value));
  });
  const res = await apiFetch(`${API_BASE}/reports/daily/recent?${query.toString()}`, { cache: 'no-store' });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to load managed daily reports');
  }
  return res.json();
}

export async function fetchPendingDailyReports() {
  const res = await apiFetch(`${API_BASE}/reports/daily/pending`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to fetch pending daily reports');
  return res.json();
}

export async function updateDailyReportStatus(reportId: string, action: string, remarks?: string) {
  const res = await apiFetch(`${API_BASE}/reports/${reportId}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, remarks }),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to update daily report status');
  }
  return res.json();
}

export async function fetchDailyReportAnalytics(projectId: string) {
  const res = await apiFetch(
    `${API_BASE}/reports/daily/analytics?projectId=${encodeURIComponent(projectId)}`,
    { cache: 'no-store' }
  );
  if (!res.ok) throw new Error('Failed to fetch daily report analytics');
  return res.json();
}

export async function fetchDailyReportRoutes() {
  const res = await apiFetch(`${API_BASE}/approvals/report-routes`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to fetch daily report approval routes');
  return res.json();
}

export async function saveDailyReportRoute(projectId: string, approverRoleIds: string[]) {
  const res = await apiFetch(`${API_BASE}/approvals/report-routes/${projectId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ approverRoleIds }),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to save daily report approval route');
  }
  return res.json();
}

export async function fetchIncentiveStatements() {
  const res = await apiFetch(`${API_BASE}/incentives`, { cache: 'no-store' });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to load incentive statements');
  }
  return res.json();
}

export async function processIncentiveAction(
  statementId: string,
  action: 'APPROVE' | 'REJECT',
  remarks?: string,
  performanceBreakdown?: Record<string, number>
) {
  const res = await apiFetch(`${API_BASE}/incentives/${statementId}/approval`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, remarks, performanceBreakdown }),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to process incentive approval');
  }
  return res.json();
}

export async function fetchApproverWarnings(
  projectId: string,
  category: 'DAILY_REPORT' | 'INCENTIVE'
): Promise<Record<string, string>> {
  const res = await apiFetch(
    `${API_BASE}/approvals/approver-warnings?projectId=${encodeURIComponent(projectId)}&category=${category}`,
    { cache: 'no-store' }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to fetch approver warnings');
  }
  const { warnings } = (await res.json()) as { warnings?: Array<{ roleId: string; warning: string }> };
  return Object.fromEntries((warnings || []).map((entry) => [entry.roleId, entry.warning]));
}

export async function recordIncentivePayment(statementId: string, paymentReference: string) {
  const res = await apiFetch(`${API_BASE}/incentives/${statementId}/payment`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paymentReference }),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to record incentive payment');
  }
  return res.json();
}
export async function fetchIncentiveRoutes() {
  const res = await apiFetch(`${API_BASE}/approvals/incentive-routes`, { cache: 'no-store' });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to fetch incentive approval routes');
  }
  return res.json();
}

export async function saveIncentiveRoute(projectId: string, approverRoleIds: string[]) {
  const res = await apiFetch(`${API_BASE}/approvals/incentive-routes/${projectId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ approverRoleIds }),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to save incentive approval route');
  }
  return res.json();
}

export async function fetchMaintenanceOverview() {
  const res = await apiFetch(`${API_BASE}/fleet/maintenance`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to fetch fleet maintenance');
  return res.json();
}

export async function fetchJobCards() {
  const res = await apiFetch(`${API_BASE}/fleet/job-cards`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to fetch workshop job cards');
  return res.json();
}

export async function fetchFleetMechanics() {
  const res = await apiFetch(`${API_BASE}/fleet/mechanics`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to fetch active Mechanical department users');
  return res.json();
}

export async function createJobCard(data: any) {
  const res = await apiFetch(`${API_BASE}/fleet/job-cards`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error('Failed to create job card');
  return res.json();
}

export async function updateJobCardStatus(id: string, status: 'IN_PROGRESS' | 'AWAITING_PARTS' | 'COMPLETED', data: any = {}) {
  const res = await apiFetch(`${API_BASE}/fleet/job-cards/${id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...data, status }),
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    throw new Error(error.error || 'Failed to update job card');
  }
  return res.json();
}

export async function loginUser(username: string, password: string) {
  const res = await apiFetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Login failed');
  }
  return res.json();
}

export async function changeMyPassword(currentPassword: string, newPassword: string) {
  const res = await apiFetch(`${API_BASE}/auth/change-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to change password');
  }
  return res.json();
}

export async function createNewProject(data: any) {
  const res = await apiFetch(`${API_BASE}/projects`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to create project');
  }
  return res.json();
}

export async function fetchAuditLogs(limit: number = 30) {
  const res = await apiFetch(`${API_BASE}/audit-logs?limit=${limit}`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to fetch audit logs');
  return res.json();
}

export async function triggerDatabaseBackup() {
  const res = await apiFetch(`${API_BASE}/admin/backup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  if (!res.ok) throw new Error('Failed to trigger database backup');
  return res.json();
}

export async function fetchDatabaseBackups() {
  const res = await apiFetch(`${API_BASE}/admin/backups`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to fetch database backups');
  return res.json();
}

export async function fetchTurnoverWorkbook(projectId: string, weekNumber: number, year?: number) {
  const res = await apiFetch(`${API_BASE}/export/turnover/${projectId}/week/${weekNumber}/excel${year ? `?year=${year}` : ''}`);
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to export weekly turnover');
  }
  return res.blob();
}

export async function fetchPeriodTurnoverWorkbook(
  projectId: string,
  period: 'day' | 'week' | 'month' | 'year',
  date: string
) {
  const res = await apiFetch(
    `${API_BASE}/export/turnover/${projectId}/period/${period}/excel?date=${encodeURIComponent(date)}`
  );
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to export turnover report');
  }
  return res.blob();
}

// ------------------------------------------------------------
// GEOTECHNICAL BOREHOLES & ANCHOR PULL-OUT TESTS (ToR Sec 3.2.3)
// ------------------------------------------------------------

export async function fetchBoreholes(projectId: string) {
  const res = await apiFetch(`${API_BASE}/geotechnical/${projectId}/boreholes`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to fetch borehole logs');
  return res.json();
}

export async function createBorehole(data: any) {
  const res = await apiFetch(`${API_BASE}/geotechnical/boreholes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error('Failed to create borehole log');
  return res.json();
}

export async function fetchAnchorTests(projectId: string) {
  const res = await apiFetch(`${API_BASE}/geotechnical/${projectId}/anchors`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to fetch anchor tests');
  return res.json();
}

export async function recordAnchorTest(data: any) {
  const res = await apiFetch(`${API_BASE}/geotechnical/anchors`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error('Failed to record anchor test');
  return res.json();
}

// ------------------------------------------------------------
// CENTRAL STORE & INVENTORY STOCK CARDS (ToR Sec 3.5.2)
// ------------------------------------------------------------

export async function fetchStoreItems() {
  const res = await apiFetch(`${API_BASE}/store/items`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to fetch store inventory');
  return res.json();
}

export async function recordStoreMovement(data: any) {
  const res = await apiFetch(`${API_BASE}/store/movements`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error('Failed to record store movement');
  return res.json();
}

export async function fetchItemBinCard(itemId: string) {
  const res = await apiFetch(`${API_BASE}/store/items/${itemId}/bincard`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to fetch bin card');
  return res.json();
}

export async function fetchReportIncentiveEntries(reportId: string) {
  const res = await apiFetch(`${API_BASE}/reports/${reportId}/incentive-entries`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to fetch incentive entries');
  return res.json();
}

export async function saveReportIncentiveEntries(reportId: string, entries: any[]) {
  const res = await apiFetch(`${API_BASE}/reports/${reportId}/incentive-entries`, {
    method: 'PUT',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ entries }),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to save incentive entries');
  }
  return res.json();
}

export async function fetchNotifications() {
  const res = await apiFetch(`${API_BASE}/notifications`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to fetch notifications');
  return res.json();
}

export async function markNotificationRead(id: string) {
  const res = await apiFetch(`${API_BASE}/notifications/${id}/read`, {
    method: 'PATCH',
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error('Failed to mark notification read');
  return res.json();
}

export async function markAllNotificationsRead() {
  const res = await apiFetch(`${API_BASE}/notifications/read-all`, {
    method: 'PATCH',
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error('Failed to mark all notifications read');
  return res.json();
}

// ------------------------------------------------------------
// ROLE-BASED ACCESS CONTROL (RBAC) & USER MANAGEMENT
// ------------------------------------------------------------

async function userManagementError(res: Response, fallback: string) {
  const payload = await res.json().catch(() => null);
  const detail = typeof payload?.error === 'string' && payload.error.trim() ? payload.error : fallback;
  return new Error(`${detail} (HTTP ${res.status})`);
}

export async function fetchEmployeeDirectory() {
  const res = await apiFetch(`${API_BASE}/users/directory`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to load employee directory');
  return res.json();
}

export async function fetchUsers() {
  const res = await apiFetch(`${API_BASE}/users`, { cache: 'no-store' });
  if (!res.ok) throw await userManagementError(res, 'Could not load users');
  return res.json();
}

export async function fetchRoles() {
  const res = await apiFetch(`${API_BASE}/roles`, { cache: 'no-store' });
  if (!res.ok) throw await userManagementError(res, 'Could not load roles');
  return res.json();
}

export async function createRole(data: any) {
  const res = await apiFetch(`${API_BASE}/roles`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    throw await userManagementError(res, 'Could not create role');
  }
  return res.json();
}

export async function updateRole(id: string, data: any) {
  const res = await apiFetch(`${API_BASE}/roles/${id}`, {
    method: 'PATCH',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    throw await userManagementError(res, 'Could not update role');
  }
  return res.json();
}

export async function deleteRole(id: string) {
  const res = await apiFetch(`${API_BASE}/roles/${id}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  if (!res.ok) {
    throw await userManagementError(res, 'Could not delete role');
  }
  return res.json();
}

export async function fetchDepartments() {
  const res = await apiFetch(`${API_BASE}/departments`, { cache: 'no-store' });
  if (!res.ok) throw await userManagementError(res, 'Could not load departments');
  return res.json();
}

export async function createNewUser(data: any) {
  const res = await apiFetch(`${API_BASE}/users`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    throw await userManagementError(res, 'Could not create user');
  }
  return res.json();
}

export async function updateUser(id: string, data: any) {
  const res = await apiFetch(`${API_BASE}/users/${id}`, {
    method: 'PATCH',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    throw await userManagementError(res, 'Could not update user');
  }
  return res.json();
}

export async function uploadUserProfileImage(id: string, file: File, options: UploadOptions = {}) {
  const query = new URLSearchParams({ fileName: file.name });
  try {
    return await uploadBlob(
      `${API_BASE}/users/${encodeURIComponent(id)}/profile-image?${query}`,
      file,
      options
    );
  } catch (error: any) {
    throw new Error(error?.message || 'Could not upload employee photo');
  }
}

export async function toggleUserStatus(id: string) {
  const res = await apiFetch(`${API_BASE}/users/${id}/toggle-status`, {
    method: 'PATCH',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
  });
  if (!res.ok) throw await userManagementError(res, 'Could not update account status');
  return res.json();
}

export async function assignUserToProjects(userId: string, projectIds: string[], assignmentRole: string) {
  const res = await apiFetch(`${API_BASE}/users/${userId}/assign-project`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ projectIds, assignmentRole }),
  });
  if (!res.ok) {
    throw await userManagementError(res, 'Could not assign user to project sites');
  }
  return res.json();
}

export async function saveUserProjectAssignments(
  userId: string,
  assignments: Array<{ projectId: string; assignmentRole?: string | null }>
) {
  const res = await apiFetch(`${API_BASE}/users/${userId}/assign-project`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ assignments }),
  });
  if (!res.ok) {
    throw await userManagementError(res, 'Could not save project assignments');
  }
  return res.json();
}

export async function fetchPermissionCatalog() {
  const res = await apiFetch(`${API_BASE}/permissions`, { cache: 'no-store' });
  if (!res.ok) throw await userManagementError(res, 'Could not load the permission catalog');
  return res.json();
}

export async function fetchMyPermissions() {
  const res = await apiFetch(`${API_BASE}/auth/me/permissions`, { cache: 'no-store' });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to load your permissions');
  }
  return res.json();
}

export async function fetchRolePermissions(roleId: string) {
  const res = await apiFetch(`${API_BASE}/roles/${roleId}/permissions`, {
    cache: 'no-store',
    headers: authHeaders(),
  });
  if (!res.ok) throw await userManagementError(res, 'Could not load role permissions');
  return res.json();
}

export async function saveRolePermissions(roleId: string, grants: any[]) {
  const res = await apiFetch(`${API_BASE}/roles/${roleId}/permissions`, {
    method: 'PUT',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ grants }),
  });
  if (!res.ok) throw await userManagementError(res, 'Could not save role permissions');
  return res.json();
}

export async function fetchFinancialLimits() {
  const res = await apiFetch(`${API_BASE}/financial-limits`, {
    cache: 'no-store',
    headers: authHeaders(),
  });
  if (!res.ok) throw await userManagementError(res, 'Could not load approval limits');
  return res.json();
}

export async function setFinancialLimit(data: {
  roleId: string;
  category: string;
  maxAmount: number;
  currency?: string;
}) {
  const res = await apiFetch(`${API_BASE}/financial-limits`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(data),
  });
  if (!res.ok) throw await userManagementError(res, 'Could not save the approval limit');
  return res.json();
}
