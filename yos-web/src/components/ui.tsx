'use client';

import React from 'react';
import { AlertCircle, Inbox, RefreshCw } from 'lucide-react';

// Shared state components. They use only the design tokens in
// design-tokens.css so every module keeps the same radius, border and type
// scale in both themes.

export function EmptyState({
  title,
  description,
  action,
  icon,
  className = '',
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border-strong bg-bg px-4 py-8 text-center ${className}`}>
      <span className="text-text-3" aria-hidden="true">
        {icon ?? <Inbox className="h-6 w-6" />}
      </span>
      <p className="text-sm font-semibold text-text-1">{title}</p>
      {description && <p className="max-w-sm text-xs leading-5 text-text-2">{description}</p>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}

export function ErrorNotice({
  message,
  onRetry,
  onDismiss,
  className = '',
}: {
  message: string;
  onRetry?: () => void;
  onDismiss?: () => void;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={`flex flex-wrap items-start justify-between gap-3 rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger ${className}`}
    >
      <span className="flex min-w-0 items-start gap-2">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="text-text-1">{message}</span>
      </span>
      <span className="flex shrink-0 items-center gap-3">
        {onRetry && (
          <button type="button" onClick={onRetry} className="inline-flex items-center gap-1 text-xs font-semibold underline">
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </button>
        )}
        {onDismiss && (
          <button type="button" onClick={onDismiss} className="text-xs font-semibold underline">
            Dismiss
          </button>
        )}
      </span>
    </div>
  );
}

/** Layout-preserving placeholder; `label` is announced to screen readers. */
export function Skeleton({ lines = 3, className = '', label = 'Loading' }: { lines?: number; className?: string; label?: string }) {
  return (
    <div className={`space-y-2 ${className}`} role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      {Array.from({ length: lines }).map((_, index) => (
        <div key={index} className="h-4 animate-pulse rounded-md bg-surface-2" style={{ width: `${90 - index * 8}%` }} />
      ))}
    </div>
  );
}

