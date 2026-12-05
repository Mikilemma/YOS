'use client';

import React, { useEffect, useState } from 'react';
import Image from 'next/image';
import ThemeToggle from './ThemeToggle';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  HardHat,
  KeyRound,
  LockKeyhole,
  LogIn,
  Server,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { checkApiHealth, getApiBase, loginUser, setApiBase } from '../lib/api';

interface LoginPageProps {
  onLoginSuccess: (user: any, token: string) => void;
}

const DEMO_ACCOUNTS = [
  {
    username: 'admin',
    password: 'Yafra2026!',
    name: 'System Administrator',
    level: 11,
    wing: 'CENTRAL',
    description: 'User, role, audit, and system administration',
  },
  {
    username: 'finance1',
    password: 'Yafra2026!',
    name: 'Sara Hailu (Finance Head)',
    level: 10,
    wing: 'CENTRAL',
    description: 'Financial review and daily, weekly, monthly, and yearly turnover reporting',
  },
  {
    username: 'md',
    password: 'Yafra2026!',
    name: 'Managing Director (MD)',
    level: 9,
    wing: 'CENTRAL',
    description: 'Executive oversight and final commercial decisions',
  },
  {
    username: 'gm',
    password: 'Yafra2026!',
    name: 'General Manager (GM)',
    level: 8,
    wing: 'CENTRAL',
    description: 'Cross-department operational oversight',
  },
  {
    username: 'td',
    password: 'Yafra2026!',
    name: 'Technical Director (TD)',
    level: 7,
    wing: 'CENTRAL',
    description: 'Technical review and project approvals',
  },
  {
    username: 'mech_mgr',
    password: 'Yafra2026!',
    name: 'Mechanical Fleet Manager',
    level: 6,
    wing: 'MECH',
    description: 'Fleet, workshop, and preventive maintenance',
  },
  {
    username: 'civil_mgr',
    password: 'Yafra2026!',
    name: 'Civil Operations Manager',
    level: 5,
    wing: 'CIVIL',
    description: 'Civil project and site operations oversight',
  },
  {
    username: 'pm_kazanchis',
    password: 'Yafra2026!',
    name: 'Alemayehu Tadesse (PM)',
    level: 3,
    wing: 'CIVIL',
    description: 'Project coordination and site approvals',
  },
  {
    username: 'site_eng1',
    password: 'Yafra2026!',
    name: 'Dawit Bekele (Site Engineer)',
    level: 2,
    wing: 'CIVIL',
    description: 'Daily site reports and field records',
  },
  {
    username: 'foreman1',
    password: 'Yafra2026!',
    name: 'Tewodros Girma (Foreman)',
    level: 1,
    wing: 'CIVIL',
    description: 'Crew supervision and field production',
  },
];

type DemoAccount = (typeof DEMO_ACCOUNTS)[number];

export default function LoginPage({ onLoginSuccess }: LoginPageProps) {
  const [selectedUsername, setSelectedUsername] = useState(DEMO_ACCOUNTS[0].username);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [serverUrl, setServerUrl] = useState(() => getApiBase());
  const [serverMessage, setServerMessage] = useState<string | null>(null);
  const [serverCheck, setServerCheck] = useState<{
    state: 'idle' | 'checking' | 'ok' | 'error';
    message?: string;
  }>({ state: 'idle' });

  // A session that ended because its token expired leaves a one-time notice.
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem('yos_session_notice');
      if (saved) {
        setNotice(saved);
        sessionStorage.removeItem('yos_session_notice');
      }
    } catch {
      // Storage can be blocked; signing in still works.
    }
  }, []);

  const handleServerSave = (event: React.FormEvent) => {
    event.preventDefault();
    const saved = setApiBase(serverUrl);
    setServerUrl(saved);
    setServerMessage(`Requests now go to ${saved}`);
  };

  const handleServerTest = async () => {
    setServerCheck({ state: 'checking' });
    try {
      const result = await checkApiHealth(serverUrl);
      const saved = setApiBase(serverUrl);
      setServerUrl(saved);
      setServerMessage(`Requests now go to ${saved}`);
      setServerCheck({
        state: 'ok',
        message: `${result.system || 'YOS API'}${result.version ? ` (build ${result.version})` : ''} reports ${result.state || 'healthy'} and answered in ${result.latencyMs} ms.`,
      });
    } catch (error: unknown) {
      setServerCheck({
        state: 'error',
        message: error instanceof Error ? error.message : 'The connection test failed.',
      });
    }
  };

  const selectedDemo = DEMO_ACCOUNTS.find((account) => account.username === selectedUsername) || DEMO_ACCOUNTS[0];

  const handleLoginSubmit = async (event?: React.FormEvent, demoAccount?: DemoAccount) => {
    event?.preventDefault();
    const loginUsername = demoAccount?.username || username.trim();
    const loginPassword = demoAccount?.password || password;

    if (!loginUsername || !loginPassword) {
      setError('Enter your username and password to continue.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const data = await loginUser(loginUsername, loginPassword);
      localStorage.setItem('yos_jwt_token', data.token);
      localStorage.setItem('yos_current_user', JSON.stringify(data.user));
      onLoginSuccess(data.user, data.token);
    } catch (loginError: unknown) {
      setError(loginError instanceof Error ? loginError.message : 'Sign-in failed. Check your credentials and try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-dvh bg-bg text-text-1">
      <div className="grid min-h-dvh lg:grid-cols-[1.02fr_0.98fr]">
        <aside className="relative hidden overflow-hidden bg-brand px-10 py-10 text-on-brand lg:flex lg:flex-col lg:justify-between xl:px-16 xl:py-14">
          <div className="pointer-events-none absolute -right-32 -top-32 h-96 w-96 rounded-md border border-border-subtle" />
          <div className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-md border border-on-brand-muted" />

          <div className="relative flex items-center gap-3">
            <Image src="/yafra-logo.jpg" alt="YAFRA Engineering Solutions" width={112} height={112} className="h-24 w-24 object-contain" />
            <div>
              <p className="text-sm font-semibold ">YAFRA</p>
              <p className="text-xs text-on-brand-muted">Engineering Solutions</p>
            </div>
          </div>

          <div className="relative max-w-xl py-12">
            <span className="inline-flex items-center gap-2 rounded-md border border-on-brand-muted bg-on-brand-tint px-3 py-1.5 text-xs font-semibold text-on-brand">
              <ShieldCheck className="h-4 w-4 text-on-brand" />
              One workspace. Clear responsibilities.
            </span>
            <h1 className="mt-7 text-4xl font-semibold leading-tight tracking-tight xl:text-5xl">
              Project work,
              <br />
              <span className="text-brand-lime">working together.</span>
            </h1>
            <p className="mt-5 max-w-lg text-base leading-7 text-on-brand-muted">
              YOS connects field reporting, project delivery, equipment, and approvals for YAFRA teams.
              Sign in to continue to the work assigned to you.
            </p>

            <div className="mt-10 grid gap-3 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
              {[
                { icon: Building2, label: 'Project operations' },
                { icon: HardHat, label: 'Site reporting' },
                { icon: Wrench, label: 'Fleet and workshop' },
              ].map(({ icon: Icon, label }) => (
                <div key={label} className="flex items-center gap-3 rounded-xl border border-on-brand-muted bg-on-brand-tint px-4 py-3">
                  <Icon className="h-5 w-5 shrink-0 text-on-brand" />
                  <span className="text-sm font-semibold text-on-brand">{label}</span>
                </div>
              ))}
            </div>
          </div>

          <p className="relative text-xs text-on-brand-muted">
            YAFRA Engineering Solutions Plc <span className="mx-1">/</span> YOS Operations Portal
          </p>
        </aside>

        <section className="flex min-h-dvh flex-col px-4 py-5 sm:px-8 sm:py-8 lg:px-10 xl:px-16">
          <header className="mx-auto flex w-full max-w-xl items-center justify-between gap-3 pb-6">
            <div className="flex items-center gap-3 lg:hidden">
            <Image src="/yafra-logo.jpg" alt="YAFRA Engineering Solutions" width={64} height={64} className="h-14 w-14 shrink-0 object-contain" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold  text-brand">YAFRA ENGINEERING SOLUTIONS</p>
              <p className="text-xs text-text-2">YOS Operations Portal</p>
            </div>
            </div><ThemeToggle />
          </header>

          <div className="flex flex-1 items-center justify-center py-3">
            <div className="w-full max-w-xl">
              <div className="rounded-2xl border border-border-subtle bg-surface-1 p-5 shadow-[0_20px_60px_-32px_rgba(16,43,61,0.28)] sm:rounded-3xl sm:p-8">
                <div className="mb-7">
                  <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-surface-2 text-brand">
                    <KeyRound className="h-5 w-5" />
                  </div>
                  <p className="text-xs font-semibold   text-text-2">Welcome back</p>
                  <h2 className="mt-1 text-2xl font-semibold tracking-tight text-brand sm:text-3xl">Sign in to YOS</h2>
                  <p className="mt-2 text-sm leading-6 text-text-2">
                    Use your assigned account to access your projects and tools.
                  </p>
                </div>

                <form onSubmit={(event) => handleLoginSubmit(event)} className="space-y-4">
                  <label className="block">
                    <span className="text-sm font-semibold text-text-1">Username</span>
                    <input
                      type="text"
                      autoComplete="username"
                      autoCapitalize="none"
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                      placeholder="Enter your username"
                      className="mt-1.5 w-full rounded-xl border border-border-strong bg-surface-1 px-4 py-3 text-base text-text-1 outline-none transition placeholder:text-text-3 focus:border-brand focus:ring-4 focus:ring-border-subtle"
                      required
                    />
                  </label>

                  <label className="block">
                    <span className="text-sm font-semibold text-text-1">Password</span>
                    <input
                      type="password"
                      autoComplete="current-password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder="Enter your password"
                      className="mt-1.5 w-full rounded-xl border border-border-strong bg-surface-1 px-4 py-3 text-base text-text-1 outline-none transition placeholder:text-text-3 focus:border-brand focus:ring-4 focus:ring-border-subtle"
                      required
                    />
                  </label>

                  {notice && (
                    <div role="status" aria-live="polite" className="rounded-xl border border-warning/40 bg-surface-2 px-4 py-3 text-sm text-warning">
                      {notice}
                    </div>
                  )}

                  {error && (
                    <div role="alert" className="rounded-xl border border-border-strong bg-surface-2 px-4 py-3 text-sm text-danger">
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={loading}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3.5 text-sm font-semibold text-on-brand shadow-sm transition hover:bg-brand-hover focus:outline-none focus:ring-4 focus:ring-border-strong disabled:cursor-wait disabled:opacity-60"
                  >
                    {loading ? (
                      <span>Signing in...</span>
                    ) : (
                      <>
                        <LogIn className="h-4 w-4" />
                        <span>Sign in securely</span>
                        <ArrowRight className="ml-auto h-4 w-4 text-on-brand" />
                      </>
                    )}
                  </button>
                </form>

                <details className="group mt-6 rounded-xl border border-border-subtle bg-bg">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 text-sm font-semibold text-text-1 marker:hidden">
                    <span className="flex items-center gap-2">
                      <Sparkles className="h-4 w-4 text-brand" />
                      Training demo account
                    </span>
                    <ChevronDown className="h-4 w-4 shrink-0 text-text-2 transition group-open:rotate-180" />
                  </summary>
                  <div className="space-y-3 border-t border-border-subtle px-4 py-4">
                    <label className="block">
                      <span className="text-xs font-semibold text-text-2">Choose a demo role</span>
                      <select
                        value={selectedUsername}
                        onChange={(event) => {
                          setSelectedUsername(event.target.value);
                          setError(null);
                        }}
                        className="mt-1.5 w-full rounded-lg border border-border-strong bg-surface-1 px-3 py-2.5 text-sm text-text-1 outline-none focus:border-brand focus:ring-4 focus:ring-border-subtle"
                      >
                        {DEMO_ACCOUNTS.map((account) => (
                          <option key={account.username} value={account.username}>
                            Level {account.level} · {account.wing} · {account.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="flex flex-col gap-3 rounded-lg bg-surface-1 p-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-text-1">{selectedDemo.name}</p>
                        <p className="mt-0.5 text-xs text-text-2">{selectedDemo.description}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleLoginSubmit(undefined, selectedDemo)}
                        disabled={loading}
                        className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-brand px-3.5 py-2.5 text-xs font-semibold text-on-brand transition hover:bg-brand-hover disabled:opacity-60"
                      >
                        Sign in as demo
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <p className="text-xs leading-5 text-text-2">
                      Demo accounts are for training only. Use your assigned credentials for normal work.
                    </p>
                  </div>
                </details>

                <details className="group mt-3 rounded-xl border border-border-subtle bg-bg">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 text-sm font-semibold text-text-1 marker:hidden">
                    <span className="flex items-center gap-2">
                      <Server className="h-4 w-4 text-brand" />
                      Server connection
                    </span>
                    <ChevronDown className="h-4 w-4 shrink-0 text-text-2 transition group-open:rotate-180" />
                  </summary>
                  <form onSubmit={handleServerSave} className="space-y-3 border-t border-border-subtle px-4 py-4">
                    <label className="block">
                      <span className="text-xs font-semibold text-text-2">API server address</span>
                      <input
                        type="text"
                        inputMode="url"
                        autoCapitalize="none"
                        spellCheck={false}
                        value={serverUrl}
                        onChange={(event) => {
                          setServerUrl(event.target.value);
                          setServerMessage(null);
                          setServerCheck({ state: 'idle' });
                        }}
                        placeholder="http://192.168.1.20:3001/api"
                        className="mt-1.5 w-full rounded-lg border border-border-strong bg-surface-1 px-3 py-2.5 text-sm text-text-1 outline-none focus:border-brand focus:ring-4 focus:ring-border-subtle"
                      />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="submit"
                        className="inline-flex items-center justify-center gap-2 rounded-lg bg-brand px-3.5 py-2.5 text-xs font-semibold text-on-brand transition hover:bg-brand-hover"
                      >
                        Save server address
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleServerTest()}
                        disabled={serverCheck.state === 'checking'}
                        className="inline-flex items-center justify-center gap-2 rounded-lg border border-border-strong px-3.5 py-2.5 text-xs font-semibold text-text-1 transition hover:bg-surface-2 disabled:cursor-wait disabled:opacity-60"
                      >
                        {serverCheck.state === 'checking' ? 'Testing connection…' : 'Test connection'}
                      </button>
                    </div>
                    {serverCheck.state !== 'idle' && (
                      <div
                        role="status"
                        aria-live="polite"
                        className={`rounded-lg border px-3 py-2 text-xs leading-5 ${
                          serverCheck.state === 'ok'
                            ? 'border-border-strong bg-surface-2 text-brand'
                            : serverCheck.state === 'error'
                            ? 'border-border-strong bg-surface-2 text-danger'
                            : 'border-border-subtle bg-surface-2 text-text-2'
                        }`}
                      >
                        {serverCheck.state === 'checking'
                          ? 'Contacting the server…'
                          : serverCheck.message}
                      </div>
                    )}
                    {serverMessage && <p className="text-xs text-text-2">{serverMessage}</p>}
                    <p className="text-xs leading-5 text-text-2">
                      On the office Wi-Fi, enter the address of the computer running YOS, for example
                      {' '}http://192.168.1.20:3001/api.
                    </p>
                  </form>
                </details>

                <div className="mt-6 flex items-start gap-2.5 border-t border-border-subtle pt-5 text-xs leading-5 text-text-2">
                  <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
                  <p>Access is based on your role and project permissions. If you need help signing in, contact your system administrator.</p>
                </div>
              </div>

              <footer className="mt-6 text-center text-xs text-text-2">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-brand" />
                  Secure access for YAFRA teams
                </span>
              </footer>
            </div>
          </div>

          <p className="mx-auto w-full max-w-xl pt-4 text-center text-[11px] text-text-3">
            © 2026 YAFRA Engineering Solutions Plc · Addis Ababa, Ethiopia
          </p>
        </section>
      </div>
    </main>
  );
}
