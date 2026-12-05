'use client';

import React, { useState, useEffect } from 'react';
import {
  Layers,
  Activity,
  CheckCircle2,
  AlertTriangle,
  PlusCircle,
  FileCheck2,
  TrendingDown,
  Info,
  Calendar,
  Compass,
} from 'lucide-react';
import { fetchBoreholes, fetchAnchorTests } from '../lib/api';
import { EmptyState, ErrorNotice, Skeleton } from './ui';

interface GeotechnicalModuleProps {
  selectedProjectId: string;
}

export default function GeotechnicalModule({ selectedProjectId }: GeotechnicalModuleProps) {
  const [subTab, setSubTab] = useState<'stratigraphy' | 'anchortests'>('stratigraphy');
  const [boreholes, setBoreholes] = useState<any[]>([]);
  const [anchorTests, setAnchorTests] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedBorehole, setSelectedBorehole] = useState<any | null>(null);
  const [selectedAnchor, setSelectedAnchor] = useState<any | null>(null);

  useEffect(() => {
    if (selectedProjectId) {
      loadGeotechData(selectedProjectId);
    }
  }, [selectedProjectId]);

  const loadGeotechData = async (projId: string) => {
    setLoading(true);
    setBoreholes([]);
    setAnchorTests([]);
    setSelectedAnchor(null);
    setSelectedBorehole(null);
    setLoadError(null);
    try {
      const [bhRes, gaRes] = await Promise.all([
        fetchBoreholes(projId),
        fetchAnchorTests(projId),
      ]);
      setBoreholes(bhRes.logs || []);
      if (bhRes.logs?.length > 0) setSelectedBorehole(bhRes.logs[0]);
      setAnchorTests(gaRes.records || []);
      if (gaRes.records?.length > 0) setSelectedAnchor(gaRes.records[0]);
    } catch (e) {
      console.error('Error fetching geotech data:', e);
      setLoadError(e instanceof Error ? e.message : 'Unable to load geotechnical records.');
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6" role="status" aria-live="polite">
        <span className="sr-only">Loading geotechnical records…</span>
        <div className="rounded-2xl border border-border-subtle bg-surface-1 p-6">
          <div className="h-4 w-40 animate-pulse rounded-md bg-surface-2" />
          <div className="mt-3 h-6 w-80 max-w-full animate-pulse rounded-md bg-surface-2" />
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="rounded-2xl border border-border-subtle bg-surface-1 p-6">
            <Skeleton lines={6} label="Loading borehole logs" />
          </div>
          <div className="rounded-2xl border border-border-subtle bg-surface-1 p-6 lg:col-span-2">
            <Skeleton lines={8} label="Loading stratigraphy" />
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-6">
      {loadError && (
        <ErrorNotice
          message={`Could not load geotechnical records: ${loadError}`}
          onRetry={() => selectedProjectId && void loadGeotechData(selectedProjectId)}
        />
      )}
      {/* Top Banner */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-border-strong bg-brand p-6 text-on-brand shadow-[var(--shadow-1)] md:flex-row md:items-center">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-on-brand-muted">Site investigations</span>
          </div>
          <h2 className="text-xl font-semibold text-on-brand mt-1">Geotechnical Stratigraphy & Ground Anchor Testing</h2>
          <p className="text-xs text-text-2 mt-1 max-w-2xl">
            Real-time subsurface borehole profile visualizer and multi-stage anchor pull-out test validation with automated
            elastic elongation compliance checks.
          </p>
        </div>

        <div className="flex items-center gap-2 bg-brand p-1.5 rounded-xl border border-border-strong">
          <button
            onClick={() => setSubTab('stratigraphy')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-all ${
              subTab === 'stratigraphy'
                ? 'bg-on-brand-tint font-semibold text-on-brand ring-1 ring-on-brand-muted'
                : 'text-on-brand-muted hover:bg-on-brand-tint hover:text-on-brand'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>Borehole Stratigraphy</span>
          </button>
          <button
            onClick={() => setSubTab('anchortests')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-all ${
              subTab === 'anchortests'
                ? 'bg-on-brand-tint font-semibold text-on-brand ring-1 ring-on-brand-muted'
                : 'text-on-brand-muted hover:bg-on-brand-tint hover:text-on-brand'
            }`}
          >
            <Activity className="w-4 h-4" />
            <span>Anchor Pull-Out Tests</span>
          </button>
        </div>
      </div>

      {subTab === 'stratigraphy' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Borehole Selection & Metadata */}
          <div className="bg-surface-1 rounded-2xl p-6 border border-border-subtle shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b pb-3 border-border-subtle">
              <h3 className="font-semibold text-brand text-sm flex items-center gap-2">
                <Compass className="w-4 h-4 text-brand" />
                <span>Borehole Soundings</span>
              </h3>
              <span className="text-xs font-semibold text-text-2 bg-surface-2 px-2 py-0.5 rounded">
                {boreholes.length} Logs
              </span>
            </div>

            <div className="space-y-2">
              {boreholes.length === 0 && (
                <EmptyState
                  className="px-3 py-5"
                  title="No borehole logs yet"
                  description="Logs are stored per project. Open the Kazanchis project (YAF-2026-004) to see a worked example."
                />
              )}
              {boreholes.map((bh) => (
                <button
                  key={bh.id}
                  onClick={() => setSelectedBorehole(bh)}
                  className={`w-full text-left p-3 rounded-xl border transition-all ${
                    selectedBorehole?.id === bh.id
                      ? 'border-brand bg-surface-2/60 shadow-sm'
                      : 'border-border-subtle hover:bg-bg'
                  }`}
                >
                  <div className="flex justify-between items-center">
                    <span className="font-semibold text-brand text-sm">{bh.boreholeId}</span>
                    <span className="text-xs font-mono font-semibold text-text-1 bg-surface-1 px-2 py-0.5 rounded border border-border-subtle">
                      {bh.totalDepthM} m Depth
                    </span>
                  </div>
                  <div className="text-[11px] text-text-2 mt-1 flex justify-between">
                    <span>Rig: {bh.rigModel}</span>
                    <span>GW: {bh.waterTableM ? `${bh.waterTableM}m` : 'Dry'}</span>
                  </div>
                </button>
              ))}
            </div>

            {selectedBorehole && (
              <div className="pt-4 border-t border-border-subtle text-xs space-y-2 text-text-2">
                <div className="flex justify-between">
                  <span className="font-semibold text-text-2">Drilling Date:</span>
                  <span className="font-semibold text-text-1">
                    {new Date(selectedBorehole.drillingDate).toLocaleDateString()}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="font-semibold text-text-2">Coordinates:</span>
                  <span className="font-mono text-text-1">{selectedBorehole.coordinates || 'N/A'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-semibold text-text-2">Water Table Level:</span>
                  <span className="font-semibold text-text-2">▼ -{selectedBorehole.waterTableM} m bgl</span>
                </div>
                <div className="mt-3 p-3 bg-bg rounded-xl border border-border-subtle text-[11px] text-text-2 italic">
                  &ldquo;{selectedBorehole.remarks}&rdquo;
                </div>
              </div>
            )}
          </div>

          {/* Visual Stratigraphic Column & Strata Details */}
          <div className="lg:col-span-2 bg-surface-1 rounded-2xl p-6 border border-border-subtle shadow-sm space-y-6">
            <div className="flex items-center justify-between border-b pb-3 border-border-subtle">
              <div>
                <h3 className="font-semibold text-brand text-base">
                  Subsurface lithology · {selectedBorehole?.boreholeId || 'No record selected'}
                </h3>
                <p className="text-xs text-text-2">
                  Standard Penetration Test (SPT N-Value) & Lithological Succession
                </p>
              </div>
              <span className="bg-surface-2 text-brand text-xs px-2.5 py-1 rounded-md font-semibold">
                {selectedBorehole ? 'Recorded sounding' : 'No sounding selected'}
              </span>
            </div>

            {selectedBorehole && (
              <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
                {/* Visual Soil Column */}
                <div className="md:col-span-3 flex flex-col items-center">
                  <div className="text-[11px] font-semibold text-text-2  r mb-2">
                    Lithology Column
                  </div>
                  <div className="w-28 sm:w-32 border-2 border-border-strong rounded-lg overflow-hidden flex flex-col shadow-inner bg-surface-2">
                    {selectedBorehole.strataLayers?.map((layer: any) => {
                      const thickness = layer.depthToM - layer.depthFromM;
                      const heightPx = Math.max(40, Math.round(thickness * 12));
                      return (
                        <div
                          key={layer.id}
                          style={{
                            backgroundColor: layer.colorHex,
                            height: `${heightPx}px`,
                          }}
                          title={`${layer.soilType.replace(/_/g, ' ')} (${layer.depthFromM} - ${layer.depthToM}m)`}
                          className="w-full flex flex-col items-center justify-center text-[10px] text-on-brand font-semibold border-b border-black/20 hover:opacity-95 transition-opacity px-1 py-0.5 text-center relative group cursor-help"
                        >
                          <span className="truncate w-full drop-shadow-md text-[9px] leading-tight">
                            {layer.soilType.replace(/_/g, ' ')}
                          </span>
                          <span className="text-[9px] text-warning font-mono drop-shadow-md">
                            -{layer.depthToM}m
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Strata Table */}
                <div className="md:col-span-9 overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-surface-2 text-text-1  font-semibold text-[10px]">
                      <tr>
                        <th className="p-2.5 rounded-l">Depth (m)</th>
                        <th className="p-2.5">Lithology</th>
                        <th className="p-2.5">SPT-N</th>
                        <th className="p-2.5">Consistency / Rock Mass</th>
                        <th className="p-2.5 rounded-r">Description</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle font-medium">
                      {selectedBorehole.strataLayers?.map((layer: any) => (
                        <tr key={layer.id} className="hover:bg-bg transition-colors">
                          <td className="p-2.5 font-mono font-semibold text-brand whitespace-nowrap">
                            {layer.depthFromM.toFixed(1)} – {layer.depthToM.toFixed(1)} m
                          </td>
                          <td className="p-2.5">
                            <span
                              className="inline-block px-2 py-0.5 rounded text-[11px] font-semibold text-on-brand shadow-sm"
                              style={{ backgroundColor: layer.colorHex }}
                            >
                              {layer.soilType}
                            </span>
                          </td>
                          <td className="p-2.5 font-semibold font-mono text-text-1">
                            {layer.sptNValue ? (
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] ${
                                  layer.sptNValue > 50
                                    ? 'bg-surface-2 text-text-1 font-semibold'
                                    : 'bg-surface-3 text-text-1'
                                }`}
                              >
                                N = {layer.sptNValue}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="p-2.5 text-text-1">{layer.consistency || 'Dense'}</td>
                          <td className="p-2.5 text-text-2 text-[11px] leading-relaxed">
                            {layer.description}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'anchortests' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Anchor Test List */}
          <div className="bg-surface-1 rounded-2xl p-6 border border-border-subtle shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b pb-3 border-border-subtle">
              <h3 className="font-semibold text-brand text-sm flex items-center gap-2">
                <FileCheck2 className="w-4 h-4 text-brand" />
                <span>Pull-Out Test Records</span>
              </h3>
              <span className="text-xs font-semibold text-text-2 bg-surface-2 px-2 py-0.5 rounded">
                {anchorTests.length} Tests
              </span>
            </div>

            <div className="space-y-2">
              {anchorTests.length === 0 && (
                <EmptyState
                  className="px-3 py-5"
                  title="No anchor tests yet"
                  description="Open the Kazanchis project (YAF-2026-004) to see a passed Eurocode 7 pull-out test."
                />
              )}
              {anchorTests.map((at) => (
                <button
                  key={at.id}
                  onClick={() => setSelectedAnchor(at)}
                  className={`w-full text-left p-3 rounded-xl border transition-all ${
                    selectedAnchor?.id === at.id
                      ? 'border-brand bg-surface-2/60 shadow-sm'
                      : 'border-border-subtle hover:bg-bg'
                  }`}
                >
                  <div className="flex justify-between items-center">
                    <span className="font-semibold text-brand text-sm">{at.anchorId}</span>
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-md ${
                        at.status === 'PASSED'
                          ? 'bg-surface-2 text-brand'
                          : 'bg-surface-2 text-danger'
                      }`}
                    >
                      {at.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-text-2 mt-1 flex justify-between">
                    <span>Target: {at.designLoadKn} kN</span>
                    <span className="font-mono font-semibold text-text-1">Proof: {at.maxProofLoadKn} kN</span>
                  </div>
                </button>
              ))}
            </div>

            {selectedAnchor && (
              <div className="pt-4 border-t border-border-subtle text-xs space-y-2 text-text-2">
                <div className="flex justify-between">
                  <span className="font-semibold text-text-2">Test Date:</span>
                  <span className="font-semibold text-text-1">
                    {new Date(selectedAnchor.testDate).toLocaleDateString()}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="font-semibold text-text-2">Test Type:</span>
                  <span className="font-semibold text-brand">{selectedAnchor.testType} (Eurocode 7)</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-semibold text-text-2">Lengths:</span>
                  <span className="font-mono text-text-1">
                    Total: {selectedAnchor.anchorLengthM}m (Free: {selectedAnchor.freeLengthM}m, Bond: {selectedAnchor.bondLengthM}m)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="font-semibold text-text-2">Creep Rate:</span>
                  <span className="font-semibold text-brand">
                    {selectedAnchor.creepRateMmHr} mm/hr (Limit &le; 2.0 mm/hr)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="font-semibold text-text-2">Lead Geotech Eng:</span>
                  <span className="font-semibold text-text-1">{selectedAnchor.testedBy}</span>
                </div>
              </div>
            )}
          </div>

          {/* Load vs. Displacement Graph & Load Stages */}
          <div className="lg:col-span-2 bg-surface-1 rounded-2xl p-6 border border-border-subtle shadow-sm space-y-6">
            <div className="flex items-center justify-between border-b pb-3 border-border-subtle">
              <div>
                <h3 className="font-semibold text-brand text-base">
                  Load and displacement · {selectedAnchor?.anchorId || 'No test selected'}
                </h3>
                <p className="text-xs text-text-2">
                  {selectedAnchor && `Design load: ${selectedAnchor.designLoadKn} kN`}
                </p>
              </div>
              <span className="bg-surface-2 text-brand text-xs px-3 py-1 rounded-md font-semibold flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{selectedAnchor?.status || 'No test result'}</span>
              </span>
            </div>

            {selectedAnchor && (
              <div className="space-y-6">
                {/* SVG Load-Displacement Curve */}
                <div className="bg-brand rounded-xl p-4 text-on-brand">
                  <div className="flex justify-between items-center mb-2 text-xs">
                    <span className="text-text-3 font-semibold  r">
                      Proof Load vs. Elongation Curve (kN vs mm)
                    </span>
                    <span className="text-brand font-mono font-semibold">
                      Max Proof Load: {selectedAnchor.maxProofLoadKn} kN
                    </span>
                  </div>

                  <div className="h-56 w-full flex items-center justify-center">
                    <svg viewBox="0 0 600 220" className="w-full h-full">
                      {/* Grid Lines */}
                      <line x1="50" y1="20" x2="50" y2="180" stroke="var(--border-strong)" strokeWidth="1" />
                      <line x1="50" y1="180" x2="560" y2="180" stroke="var(--border-strong)" strokeWidth="1" />
                      <line x1="50" y1="100" x2="560" y2="100" stroke="var(--border-strong)" strokeWidth="1" strokeDasharray="3,3" />
                      <line x1="50" y1="40" x2="560" y2="40" stroke="var(--border-strong)" strokeWidth="1" strokeDasharray="3,3" />

                      {/* Y-Axis Labels (kN) */}
                      <text x="15" y="185" fill="var(--text-3)" fontSize="10" fontFamily="sans-serif">0</text>
                      <text x="10" y="105" fill="var(--text-3)" fontSize="10" fontFamily="sans-serif">300</text>
                      <text x="10" y="45" fill="var(--text-3)" fontSize="10" fontFamily="sans-serif">600</text>

                      {/* X-Axis Labels (mm) */}
                      <text x="50" y="200" fill="var(--text-3)" fontSize="10" fontFamily="sans-serif">0 mm</text>
                      <text x="200" y="200" fill="var(--text-3)" fontSize="10" fontFamily="sans-serif">5 mm</text>
                      <text x="350" y="200" fill="var(--text-3)" fontSize="10" fontFamily="sans-serif">10 mm</text>
                      <text x="500" y="200" fill="var(--text-3)" fontSize="10" fontFamily="sans-serif">15 mm</text>

                      {/* Plot Load-Displacement Points */}
                      {(() => {
                        const steps = selectedAnchor.testSteps || [];
                        const pts = steps.map((s: any) => {
                          const x = 50 + (s.gaugeReadingMm / 16.0) * 480;
                          const y = 180 - (s.loadStageKn / 600.0) * 140;
                          return `${x},${y}`;
                        }).join(' ');

                        return (
                          <>
                            <polyline
                              fill="none"
                              stroke="var(--brand)"
                              strokeWidth="3"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              points={pts}
                            />
                            {steps.map((s: any, idx: number) => {
                              const cx = 50 + (s.gaugeReadingMm / 16.0) * 480;
                              const cy = 180 - (s.loadStageKn / 600.0) * 140;
                              return (
                                <g key={s.id || idx}>
                              <circle cx={cx} cy={cy} r="4" fill="var(--brand)" />
                                  <text
                                    x={cx}
                                    y={cy - 8}
                                    fill="var(--surface-1)"
                                    fontSize="8"
                                    textAnchor="middle"
                                    fontFamily="monospace"
                                  >
                                    {s.loadStageKn}kN
                                  </text>
                                </g>
                              );
                            })}
                          </>
                        );
                      })()}
                    </svg>
                  </div>

                  <div className="flex justify-between items-center text-[11px] text-text-3 mt-2 border-t border-border-strong pt-2">
                    <span className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-md bg-brand inline-block"></span>
                      <span>Loading stage</span>
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-md bg-sky-400 inline-block"></span>
                      <span>Unloading stage</span>
                    </span>
                  </div>
                </div>

                {/* Test Multi-Stage Load Schedule Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-surface-2 text-text-1  font-semibold text-[10px]">
                      <tr>
                        <th className="p-2.5 rounded-l">Step</th>
                        <th className="p-2.5">Load Stage (kN)</th>
                        <th className="p-2.5">Gauge Reading (mm)</th>
                        <th className="p-2.5">Elastic Elongation (mm)</th>
                        <th className="p-2.5">Plastic Deform (mm)</th>
                        <th className="p-2.5 rounded-r">Hold Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle font-medium">
                      {selectedAnchor.testSteps?.map((step: any) => (
                        <tr key={step.id} className="hover:bg-bg transition-colors">
                          <td className="p-2.5 font-semibold font-mono text-text-1">#{step.stepOrder}</td>
                          <td className="p-2.5 font-mono font-semibold text-brand">
                            {step.loadStageKn.toFixed(1)} kN
                            {step.isUnloading && (
                              <span className="ml-1 text-[10px] text-sky-600 font-semibold">(Unload)</span>
                            )}
                          </td>
                          <td className="p-2.5 font-mono font-semibold text-text-1">{step.gaugeReadingMm.toFixed(2)} mm</td>
                          <td className="p-2.5 font-mono text-brand font-semibold">{step.elasticElongMm.toFixed(2)} mm</td>
                          <td className="p-2.5 font-mono text-text-2">{step.plasticDeformMm.toFixed(2)} mm</td>
                          <td className="p-2.5 text-text-2">{step.holdTimeMin} min</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
