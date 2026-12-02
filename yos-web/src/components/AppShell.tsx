'use client';

import React, { useState } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { AuthProvider } from '../lib/authContext';
import { useAuth } from '../lib/authContext';
import Sidebar from './Sidebar';
import MobileDrawer from './MobileDrawer';
import NotificationBell from './NotificationBell';
import { Menu } from 'lucide-react';
import Image from 'next/image';
import ThemeToggle from './ThemeToggle';

export default function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <AppShellContent>{children}</AppShellContent>
    </AuthProvider>
  );
}

function AppShellContent({ children }: { children: React.ReactNode }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const pathname = usePathname();
  const { isAuthenticated, permissionsReady, permissionError, can } = useAuth();

  const protectedRoutes: Array<{ path: string; permission: string; scopeType?: 'COMPANY' }> = [
    { path: '/requests', permission: 'module.approvals.view' },
    { path: '/mechanical', permission: 'module.fleet.view' },
    { path: '/company', permission: 'module.executive.view' },
    { path: '/admin', permission: 'module.users.view', scopeType: 'COMPANY' },
  ];
  const matchedRoute = protectedRoutes.find(
    (route) => pathname === route.path || pathname.startsWith(`${route.path}/`)
  );
  const routePermission = matchedRoute?.permission;
  const routeScope = matchedRoute?.scopeType;

  return (
    pathname === '/' ? (
      children
    ) : !isAuthenticated ? (
      <main className="m-6 rounded-xl border border-border-strong bg-surface-2 p-5 text-warning">
        Sign in is required to access this page. <Link className="font-semibold underline" href="/">Go to sign in</Link>.
      </main>
    ) : !permissionsReady ? (
      <main role="status" className="m-6 rounded-xl border border-border-strong bg-surface-2 p-5 text-text-1">
        Loading your role permissions…
      </main>
    ) : permissionError ? (
      <main role="alert" className="m-6 rounded-xl border border-border-strong bg-surface-2 p-5 text-danger">
        Unable to load your permissions: {permissionError}. <Link className="font-semibold underline" href="/">Return to sign in</Link>.
      </main>
    ) : routePermission && !can(routePermission, routeScope) ? (
      <main role="alert" className="m-6 rounded-xl border border-border-strong bg-surface-2 p-5 text-danger">
        Your role does not have access to this page. <Link className="font-semibold underline" href="/">Return to dashboard</Link>.
      </main>
    ) : (
      <>
        <div className="md:hidden fixed top-0 left-0 right-0 bg-brand text-on-brand flex items-center justify-between px-4 py-2 z-20 h-12">
          <button onClick={() => setDrawerOpen(true)} className="p-1">
            <Menu className="w-5 h-5 text-on-brand" />
          </button>
          <Image src="/yafra-logo.jpg" alt="YAFRA" width={38} height={38} className="h-8 w-8 object-contain" />
          <NotificationBell />
        </div>
        <Sidebar />
        <MobileDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />
        <main className="min-w-0 flex-1 pt-14 md:pt-0 p-4 min-h-dvh">
          <div className="mb-4 flex justify-end"><ThemeToggle /></div>
          {children}
        </main>
      </>
    )
  );
}
