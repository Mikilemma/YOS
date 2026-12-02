'use client';

import React, { useState } from 'react';
import { HardHat, AlertTriangle, DollarSign } from 'lucide-react';
import { useAuth } from '../lib/authContext';

export default function MechanicalDashboard() {
  const { role } = useAuth();
  const kpis = [
    { label: 'Active Machines', value: 4, icon: <HardHat className="w-6 h-6" /> },
    { label: 'Pending Maintenance', value: 2, icon: <AlertTriangle className="w-6 h-6" /> },
    { label: 'Budget Used', value: '70%', icon: <DollarSign className="w-6 h-6" /> },
  ];

  return (
    <div className="p-4">
      <h1 className="text-2xl font-semibold mb-4">Mechanical Dashboard</h1>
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
