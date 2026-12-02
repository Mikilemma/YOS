'use client';

import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useAuth } from '../lib/authContext';

type NavEntry = {
  href: string;
  label: string;
  permission: string;
  scopeType?: 'COMPANY';
  // Civil Operations and the diary are one screen, so the old civil view also
  // reveals the diary entry.
  altPermission?: string;
};

// Only routes that exist may be linked. Planning, Budget, Incentives and the Daily
// Site Diary are panels of the dashboard, so they are addressed with ?tab= and the
// dashboard selects that panel on load. Civil Operations is the same screen as the
// diary, so it has a single entry (/civil forwards to the diary panel).
const navItems: NavEntry[] = [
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

export default function Sidebar() {
  const { role, isAuthenticated, can } = useAuth();

  if (!isAuthenticated || !role) return null;

  return (
    <nav aria-label="Main navigation" className="hidden md:flex w-64 shrink-0 flex-col border-r border-border-subtle bg-surface-1 text-text-1 min-h-dvh p-4">
      <Link href="/" className="mb-6 flex items-center gap-3 border-b border-border-subtle pb-4">
        <Image src="/yafra-logo.jpg" alt="YAFRA Engineering Solutions" width={56} height={56} className="h-14 w-14 object-contain" />
        <span className="text-sm font-semibold">YOS Operations</span>
      </Link>
      <ul className="space-y-2">
        {navItems
          .filter(
            (item) =>
              can(item.permission, item.scopeType) ||
              (!!item.altPermission && can(item.altPermission, item.scopeType))
          )
          .map((item) => (
            <li key={item.href}>
              <Link href={item.href} className="flex items-center gap-2 p-2 rounded hover:bg-selected block">
                <span aria-hidden="true" className="h-2 w-2 rounded-sm bg-brand" />
                {item.label}
              </Link>
            </li>
          ))}
      </ul>
      <div className="mt-8 text-sm text-text-3">
        Logged in as: {role.name} ({role.wing})
      </div>
    </nav>
  );
}
