'use client';

import React from 'react';
import { X } from 'lucide-react';
import Link from 'next/link';
import { useAuth } from '../lib/authContext';

interface MobileDrawerProps {
  open: boolean;
  onClose: () => void;
}

export default function MobileDrawer({ open, onClose }: MobileDrawerProps) {
  const { can } = useAuth();
  if (!open) return null;

  // Only routes that exist may be linked. Planning, Budget, Incentives and the Daily
  // Site Diary are dashboard panels, addressed with ?tab= so the dashboard opens them.
  // Civil Operations is the same screen, so the diary has a single entry.
  const navItems: Array<{
    href: string;
    label: string;
    permission: string;
    scopeType?: 'COMPANY';
    // Civil Operations and the diary are one screen, so the old civil view also
    // reveals the diary entry.
    altPermission?: string;
  }> = [
    { href: '/', label: 'Dashboard', permission: 'module.executive.view' },
    { href: '/requests', label: 'Requests & Approvals', permission: 'module.approvals.view' },
    { href: '/?tab=planning', label: 'Planning', permission: 'module.planning.view' },
    { href: '/?tab=budget', label: 'Budget', permission: 'module.budget.view' },
    { href: '/?tab=incentives', label: 'Incentives', permission: 'module.incentives.view' },
    {
      href: '/?tab=daily_report',
      label: 'Daily Site Diary',
      permission: 'module.daily_report.view',
      altPermission: 'module.civil.view',
    },
    { href: '/mechanical', label: 'Mechanical Fleet', permission: 'module.fleet.view' },
    { href: '/admin', label: 'Admin', permission: 'module.users.view', scopeType: 'COMPANY' },
  ];

  return (
    <div className="fixed inset-0 z-30 bg-black bg-opacity-50 flex">
      <div className="w-64 bg-brand text-text-2 h-full p-4">
        <button onClick={onClose} className="mb-4">
          <X className="w-5 h-5" />
        </button>
        <nav>
          {navItems
            .filter(
              (item) =>
                can(item.permission, item.scopeType) ||
                (!!item.altPermission && can(item.altPermission, item.scopeType))
            )
            .map((item) => (
              <Link key={item.href} href={item.href} onClick={onClose} className="block py-2">
                {item.label}
              </Link>
            ))}
        </nav>
      </div>
      <div className="flex-1" onClick={onClose} />
    </div>
  );
}
