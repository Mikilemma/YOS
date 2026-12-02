'use client';

import React, { useEffect, useState } from 'react';
import UserManagementModule from './UserManagementModule';
import { useAuth } from '../lib/authContext';
import { fetchProjects } from '../lib/api';

export default function AdminModule() {
  const { role, isAuthenticated } = useAuth();
  const [projects, setProjects] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAuthenticated) return;
    fetchProjects()
      .then((result) => setProjects(result.projects || []))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load project list.'));
  }, [isAuthenticated]);

  if (!isAuthenticated || !role) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-border-subtle bg-surface-1 p-6 text-center shadow-sm">
        <h1 className="text-xl font-semibold text-text-1">Sign in required</h1>
        <p className="mt-2 text-sm text-text-2">Sign in with an authorized management account to administer roles and users.</p>
      </div>
    );
  }

  if (error) {
    return (
      <div role="alert" className="mx-auto max-w-xl rounded-xl border border-border-strong bg-surface-2 p-4 text-sm text-danger">
        Unable to load administration workspace: {error}
      </div>
    );
  }

  return <UserManagementModule activeRole={role} projects={projects} />;
}
