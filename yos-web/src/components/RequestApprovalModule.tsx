'use client';

import React, { useState } from 'react';
import { FileSpreadsheet, CheckCircle2, XCircle } from 'lucide-react';
import { useAuth } from '../lib/authContext';

const mockRequests = [
  { id: 'REQ-001', title: 'Excavation Equipment Rental', status: 'PENDING' },
  { id: 'REQ-002', title: 'Concrete Pump', status: 'APPROVED' },
  { id: 'REQ-003', title: 'Safety Gear Purchase', status: 'PENDING' },
];

export default function RequestApprovalModule() {
  const { can } = useAuth();
  const [requests, setRequests] = useState(mockRequests);
  const [feedback, setFeedback] = useState<string | null>(null);

  const canApprove = can('module.approvals.approve');

  const handleApprove = (id: string) => {
    if (!canApprove) {
      setFeedback('Error: You do not have permission to approve requests.');
      return;
    }
    setRequests((prev) =>
      prev.map((r) => (r.id === id ? { ...r, status: 'APPROVED' } : r))
    );
    setFeedback('Request approved successfully.');
  };

  return (
    <div className="p-4 max-w-3xl mx-auto">
      <h1 className="text-2xl font-semibold mb-4">Request Approval</h1>
      {feedback && <p role={feedback.startsWith('Error:') ? 'alert' : 'status'} className={`mb-3 rounded-lg border p-3 text-sm ${feedback.startsWith('Error:') ? 'border-danger/30 bg-danger/5 text-danger' : 'border-border-strong bg-surface-2 text-brand'}`}>{feedback.startsWith('Error:') ? feedback.slice(7) : feedback}</p>}
      <ul className="space-y-3">
        {requests.map((req) => (
          <li key={req.id} className="flex items-center justify-between bg-surface-1 p-3 rounded shadow">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-brand" />
              <span>{req.title}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className={`px-2 py-1 text-xs rounded ${req.status === 'APPROVED' ? 'bg-surface-2 text-text-1' : 'bg-surface-2 text-text-1'}`}> {req.status} </span>
              {req.status === 'PENDING' && canApprove && (
                <button onClick={() => handleApprove(req.id)} className="text-text-2 hover:text-text-1">
                  <CheckCircle2 className="w-5 h-5" />
                </button>
              )}
              {req.status === 'PENDING' && !canApprove && (
                <XCircle className="w-5 h-5 text-text-2" />
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
