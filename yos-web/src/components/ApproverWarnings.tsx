'use client';

import { useEffect, useState } from 'react';
import { fetchApproverWarnings } from '../lib/api';

type ApproverWarningCategory = 'DAILY_REPORT' | 'INCENTIVE';

// Advisory only: roles on a route that currently have nobody able to act for
// the selected project. It never blocks saving the route.
export function useApproverWarnings(projectId: string, category: ApproverWarningCategory) {
  const [warnings, setWarnings] = useState<Record<string, string>>({});
  const [refreshCount, setRefreshCount] = useState(0);
  const [availabilityError, setAvailabilityError] = useState(false);

  useEffect(() => {
    setAvailabilityError(false);
    if (!projectId) {
      setWarnings({});
      return;
    }
    let cancelled = false;
    fetchApproverWarnings(projectId, category)
      .then((next) => {
        if (!cancelled) setWarnings(next);
      })
      .catch(() => {
        if (!cancelled) { setWarnings({}); setAvailabilityError(true); }
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, category, refreshCount]);

  return {
    warnings,
    availabilityError,
    refreshWarnings: () => setRefreshCount((count) => count + 1),
  };
}

export function ApproverWarning({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p className="mt-1 text-[11px] font-semibold text-warning">
      ⚠ {message} Saving is still allowed, but this step will stall until an eligible approver exists.
    </p>
  );
}
