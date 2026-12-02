'use client';

import React from 'react';
import { DollarSign, TrendingUp, Users } from 'lucide-react';
import { useAuth } from '../lib/authContext';

export default function CompanyDashboard() {
  const { role } = useAuth();
  // Mock KPI data – replace with real API calls later
  const kpis = [
    { label: 'Total Projects', value: 12, icon: <Users className="w-6 h-6" /> },
    { label: 'Budget Utilisation', value: '78%', icon: <DollarSign className="w-6 h-6" /> },
    { label: 'Quarterly Growth', value: '12%', icon: <TrendingUp className="w-6 h-6" /> },
  ];

  return (
    <div className="p-4">
      <h1 className="text-2xl font-semibold mb-4">Company Dashboard</h1>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {kpis.map((kpi) => (
          <div key={kpi.label} className="bg-surface-1 rounded shadow p-4 flex items-center">
            <div className="mr-3 text-brand">{kpi.icon}</div>
            <div>
              <div className="text-lg font-semibold">{kpi.value}</div>
              <div className="text-sm text-text-2">{kpi.label}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
