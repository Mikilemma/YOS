import { submitDailyReport } from './api';

export interface QueuedDailyReport {
  id: string;
  queuedAt: string;
  data: any;
  status: 'PENDING' | 'SYNCED' | 'FAILED';
  error?: string;
}

const STORAGE_KEY = 'yos_offline_daily_reports';

export function getOfflineReportsQueue(): QueuedDailyReport[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    console.error('Failed to read offline queue:', e);
    return [];
  }
}

export function saveOfflineReportsQueue(queue: QueuedDailyReport[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(queue));
  } catch (e) {
    console.error('Failed to save offline queue:', e);
  }
}

export function enqueueOfflineReport(data: any): QueuedDailyReport {
  const queue = getOfflineReportsQueue();
  const newEntry: QueuedDailyReport = {
    id: `OFFLINE-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
    queuedAt: new Date().toISOString(),
    data,
    status: 'PENDING',
  };
  queue.push(newEntry);
  saveOfflineReportsQueue(queue);
  return newEntry;
}

export async function syncOfflineReportsQueue(): Promise<{
  successCount: number;
  failCount: number;
  remainingQueue: QueuedDailyReport[];
}> {
  const queue = getOfflineReportsQueue();
  if (queue.length === 0) {
    return { successCount: 0, failCount: 0, remainingQueue: [] };
  }

  let successCount = 0;
  let failCount = 0;
  const remainingQueue: QueuedDailyReport[] = [];

  for (const item of queue) {
    if (item.status === 'SYNCED') continue;
    try {
      await submitDailyReport(item.data);
      successCount++;
    } catch (err: any) {
      failCount++;
      remainingQueue.push({
        ...item,
        status: 'FAILED',
        error: err.message || 'Sync failed',
      });
    }
  }

  saveOfflineReportsQueue(remainingQueue);
  return { successCount, failCount, remainingQueue };
}
