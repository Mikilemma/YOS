'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, FileText, TrendingUp, AlertCircle, Info } from 'lucide-react';
import { useAuth } from '../lib/authContext';
import { fetchNotifications, markNotificationRead, markAllNotificationsRead } from '../lib/api';

type Notification = {
  id: string;
  type: string;
  message: string;
  linkEntityType: string | null;
  linkEntityId: string | null;
  read: boolean;
  createdAt: string;
};

const TYPE_ICON: Record<string, React.ReactNode> = {
  INCENTIVE_TRIGGERED: <TrendingUp className="w-3.5 h-3.5 text-brand" />,
  INCENTIVE_APPROVAL_NEEDED: <TrendingUp className="w-3.5 h-3.5 text-warning" />,
  INCENTIVE_AMENDMENT: <TrendingUp className="w-3.5 h-3.5 text-text-2" />,
  INCENTIVE_SKIPPED: <AlertCircle className="w-3.5 h-3.5 text-text-3" />,
  REPORT_APPROVED: <FileText className="w-3.5 h-3.5 text-brand" />,
  REQUEST_APPROVAL_NEEDED: <AlertCircle className="w-3.5 h-3.5 text-warning" />,
};

function timeAgo(iso: string) {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export default function NotificationBell() {
  const { isAuthenticated } = useAuth();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [open, setOpen] = useState(false);
  const [notificationError, setNotificationError] = useState<string | null>(null);
  const [updatingReadState, setUpdatingReadState] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  const unread = notifications.filter((n) => !n.read).length;

  const load = async () => {
    if (!isAuthenticated) return;
    try {
      const { notifications: data } = await fetchNotifications();
      setNotifications(data || []);
      setNotificationError(null);
    } catch (error) {
      setNotificationError(error instanceof Error ? error.message : 'Unable to load notifications.');
      // silent — bell is non-critical
    }
  };

  useEffect(() => {
    load();
    const interval = setInterval(load, 60_000);
    return () => clearInterval(interval);
  }, [isAuthenticated]);

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const handleOpen = () => setOpen((v) => !v);

  const handleRead = async (n: Notification) => {
    if (!n.read) {
      setUpdatingReadState(true);
      setNotificationError(null);
      try {
        await markNotificationRead(n.id);
        setNotifications((prev) => prev.map((x) => x.id === n.id ? { ...x, read: true } : x));
      } catch (error) {
        setNotificationError(error instanceof Error ? error.message : 'Unable to mark notification as read.');
      } finally {
        setUpdatingReadState(false);
      }
    }
  };

  const handleReadAll = async () => {
    setUpdatingReadState(true);
    setNotificationError(null);
    try {
      await markAllNotificationsRead();
      setNotifications((prev) => prev.map((x) => ({ ...x, read: true })));
    } catch (error) {
      setNotificationError(error instanceof Error ? error.message : 'Unable to mark notifications as read.');
    } finally {
      setUpdatingReadState(false);
    }
  };

  if (!isAuthenticated) return null;

  return (
    <div className="relative" ref={panelRef}>
      <button
        onClick={handleOpen}
        aria-label={`Notifications${unread ? ` — ${unread} unread` : ''}`}
        className="relative p-1"
      >
        <Bell className="w-5 h-5 text-on-brand" />
        {unread > 0 && (
          <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-md bg-surface-20 text-[10px] font-semibold text-on-brand">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-80 rounded-2xl border border-border-subtle bg-surface-1 shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between border-b border-border-subtle px-4 py-3">
            <span className="text-xs font-semibold text-text-1">Notifications</span>
            {unread > 0 && (
              <button
                onClick={handleReadAll}
                disabled={updatingReadState}
                className="flex items-center gap-1 text-[11px] font-semibold text-brand hover:underline"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                Mark all read
              </button>
            )}
          </div>

          {notificationError && <p role="alert" className="border-b border-danger/30 bg-danger/5 px-4 py-2 text-[11px] text-danger">{notificationError}</p>}

          <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
            {!notificationError && notifications.length === 0 && (
              <li className="p-4 text-center text-xs text-text-3">No notifications yet.</li>
            )}
            {notifications.map((n) => (
              <li key={n.id}><button type="button" disabled={updatingReadState}
                onClick={() => handleRead(n)}
                className={`flex w-full cursor-pointer items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-bg ${
                  n.read ? 'opacity-60' : 'bg-surface-2/40'
                }`}
              >
                <span className="mt-0.5 shrink-0">
                  {TYPE_ICON[n.type] ?? <Info className="w-3.5 h-3.5 text-text-3" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs leading-snug text-text-1">{n.message}</p>
                  <p className="mt-0.5 text-[10px] text-text-3">{timeAgo(n.createdAt)}</p>
                </div>
                {!n.read && (
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-md bg-brand" />
                )}
              </button></li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
