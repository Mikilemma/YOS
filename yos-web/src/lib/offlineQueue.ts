import { submitDailyReport } from './api';

export interface QueuedDailyReport {
  id: string;
  queuedAt: string;
  data: any;
  status: 'PENDING' | 'SYNCED' | 'FAILED';
  error?: string;
}

function storageKey() {
  const user = JSON.parse(localStorage.getItem('yos_current_user') || 'null');
  return user?.id ? 'yos_offline_daily_reports:'+user.id : '';
}

export function getOfflineReportsQueue(): QueuedDailyReport[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(storageKey());
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    console.error('Failed to read offline queue:', e);
    return [];
  }
}

export function saveOfflineReportsQueue(queue: QueuedDailyReport[]): void {
  if (typeof window === 'undefined') return;
  try {
    const key=storageKey();
    if(!key) throw new Error('Sign in to save a report for synchronization.');
    localStorage.setItem(key, JSON.stringify(queue));
    window.dispatchEvent(new Event('yos-queue-updated'));
  } catch (e) {
    throw new Error('Unable to save the offline report on this device.');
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
  const key=storageKey();
  const remainingQueue: QueuedDailyReport[] = [];

  for (const item of queue) {
    if (storageKey()!==key) throw new Error('User changed during synchronization.');
    if (item.status === 'SYNCED') continue;
    try {
      const result = await submitDailyReport(item.data);
      if (!result.report?.id) throw new Error('The server has not confirmed this report.');
      if(storageKey()!==key) throw new Error('User changed during synchronization.');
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

  if(storageKey()!==key) throw new Error('User changed during synchronization.');
  remainingQueue.push(...getOfflineReportsQueue().filter(r=>!queue.some(item=>item.id===r.id)));
  saveOfflineReportsQueue(remainingQueue);
  return { successCount, failCount, remainingQueue };
}
