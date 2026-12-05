'use client';
import { useRegister } from './RegisterControls';
import ModalOverlay from './ModalOverlay';

import React, { useState, useEffect } from 'react';
import {
  Package,
  Layers,
  ArrowDownRight,
  ArrowUpRight,
  AlertTriangle,
  CheckCircle2,
  Search,
  PlusCircle,
  FileSpreadsheet,
  Clock,
  Warehouse,
  History,
  X,
  Check,
} from 'lucide-react';
import { fetchStoreItems, recordStoreMovement, fetchItemBinCard } from '../lib/api';
import { useAuth } from '../lib/authContext';

interface StoreInventoryModuleProps {
  selectedProjectId: string;
}

export default function StoreInventoryModule({ selectedProjectId }: StoreInventoryModuleProps) {
  const { can } = useAuth();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savingMovement, setSavingMovement] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [selectedItemForBinCard, setSelectedItemForBinCard] = useState<any | null>(null);
  const [binCardHistory, setBinCardHistory] = useState<any | null>(null);
  const [showIssueModal, setShowIssueModal] = useState(false);
  const [issueForm, setIssueForm] = useState({
    itemId: '',
    movementType: 'ISSUE' as 'ISSUE' | 'RECEIPT',
    quantity: 0,
    referenceDoc: '',
    issuedTo: '',
    remarks: '',
  });
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  useEffect(() => {
    loadInventory();
  }, []);

  const loadInventory = async () => {
    setLoading(true);
    try {
      const res = await fetchStoreItems();
      setItems(res.items || []);
    } catch (e) {
      console.error('Error fetching store inventory:', e);
      setLoadError(e instanceof Error ? e.message : 'Unable to load store inventory.');
    } finally {
      setLoading(false);
    }
  };

  const handleOpenBinCard = async (item: any) => {
    setSelectedItemForBinCard(item);
    setBinCardHistory(null);
    try {
      const res = await fetchItemBinCard(item.id);
      setBinCardHistory(res.binCard);
    } catch (e) {
      console.error('Error loading bin card:', e);
      setActionFeedback(`Error: ${e instanceof Error ? e.message : 'Unable to load the bin card.'}`);
    }
  };

  const handleStockActionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingMovement) return;
    setActionFeedback(null);
    setSavingMovement(true);
    try {
      await recordStoreMovement({
        itemId: issueForm.itemId,
        movementType: issueForm.movementType,
        quantity: issueForm.quantity,
        projectId: selectedProjectId,
        referenceDoc: issueForm.referenceDoc,
        issuedTo: issueForm.issuedTo,
        remarks: issueForm.remarks,
      });

      setActionFeedback(`✓ Successfully recorded ${issueForm.movementType} for ${issueForm.quantity} units!`);
      setShowIssueModal(false);
      loadInventory();

      if (selectedItemForBinCard?.id === issueForm.itemId) {
        handleOpenBinCard(selectedItemForBinCard);
      }
      setTimeout(() => setActionFeedback(null), 4000);
    } catch (err: any) {
      setActionFeedback(`Error: Stock transaction failed: ${err.message}`);
    } finally {
      setSavingMovement(false);
    }
  };

  const filteredItems = items.filter((item) => {
    const matchesSearch =
      item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.itemCode.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.binLocation.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCat = selectedCategory === 'ALL' || item.category === selectedCategory;
    return matchesSearch && matchesCat;
  });

  const register = useRegister(filteredItems, searchQuery + selectedCategory, "Item code", row => row.itemCode);
  const totalInventoryValue = items.reduce((acc, curr) => acc + (curr.totalValuationEtb || 0), 0);
  const lowStockCount = items.filter((i) => i.status === 'LOW_STOCK' || i.status === 'CRITICAL').length;

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-brand border border-border-strong rounded-2xl p-6 text-on-brand flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xl">
        <div>
          <div className="flex items-center gap-2">

            <span className="text-xs text-on-brand-muted">Akaki Central Yard & Site Consumables</span>
          </div>
          <h2 className="text-xl font-semibold text-on-brand mt-1">Central Store & Warehouse Inventory Ledger</h2>
          <p className="text-xs text-on-brand-muted mt-1 max-w-2xl">
            Real-time stock card tracking for tungsten carbide drill tooling (Betek BK47), heavy fleet lubricants,
            caterpillar filters, and OPC cement bags with automated bin card audit ledger.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {can('module.store.update') && <button
            onClick={() => {
              if (items.length > 0) {
                setIssueForm({ itemId: items[0].id, movementType: 'ISSUE', quantity: 0, referenceDoc: '', issuedTo: '', remarks: '' });
                setActionFeedback(null);
              }
              setShowIssueModal(true);
            }}
            className="flex items-center gap-2 px-4 py-2 bg-brand text-on-brand font-semibold rounded-xl hover:bg-brand-hover transition-colors shadow-lg text-xs"
          >
            <PlusCircle className="w-4 h-4" />
            <span>Record GRN / SIV Movement</span>
          </button>}
        </div>
      </div>

      {actionFeedback && (
        <div role={actionFeedback.startsWith('Error:') ? 'alert' : 'status'} className={`p-3 border rounded-xl text-xs font-semibold flex items-center gap-2 shadow-sm ${actionFeedback.startsWith('Error:') ? 'bg-danger/5 border-danger/30 text-danger' : 'bg-surface-2 border-border-strong text-brand'}`}>
          {actionFeedback.startsWith('Error:') ? <AlertTriangle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
          <span>{actionFeedback.startsWith('Error:') ? actionFeedback.slice(7) : actionFeedback}</span>
        </div>
      )}
      {loadError && <div role="alert" className="rounded-xl border border-danger/30 bg-danger/5 p-3 text-xs text-danger">Unable to load inventory: {loadError} <button type="button" onClick={() => { setLoadError(null); void loadInventory(); }} className="ml-2 font-semibold underline">Retry</button></div>}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-surface-1 p-5 rounded-2xl border border-border-subtle shadow-sm">
          <div className="text-text-2 text-xs font-semibold ">Total Tracked SKUs</div>
          <div className="text-2xl font-semibold text-brand mt-1">{items.length} Items</div>
          <div className="text-[11px] text-text-3 mt-1">Active tooling & consumables</div>
        </div>

        <div className="bg-surface-1 p-5 rounded-2xl border border-border-subtle shadow-sm">
          <div className="text-text-2 text-xs font-semibold ">Total Valuation (ETB)</div>
          <div className="text-2xl font-semibold text-brand mt-1">
            {totalInventoryValue.toLocaleString()} ETB
          </div>
          <div className="text-[11px] text-text-3 mt-1">Warehouse stock valuation</div>
        </div>

        <div className="bg-surface-1 p-5 rounded-2xl border border-border-subtle shadow-sm">
          <div className="text-text-2 text-xs font-semibold ">Stock Health Alerts</div>
          <div className="text-2xl font-semibold text-warning mt-1">{lowStockCount} Reorders</div>
          <div className="text-[11px] text-warning font-semibold mt-1">Below minimum safety stock</div>
        </div>

        <div className="bg-surface-1 p-5 rounded-2xl border border-border-subtle shadow-sm">
          <div className="text-text-2 text-xs font-semibold ">Central Yard Hub</div>
          <div className="text-xl font-semibold text-text-1 mt-1 flex items-center gap-1.5">
            <Warehouse className="w-5 h-5 text-brand" />
            <span>Akaki Yard</span>
          </div>
          <div className="text-[11px] text-text-3 mt-1">Main storage & distribution point</div>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col md:flex-row justify-between items-center gap-3 bg-surface-1 p-4 rounded-xl border border-border-subtle shadow-sm">
        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-text-3 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder="Search SKU code, item name, or bin location..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 border border-border-subtle rounded-lg text-xs font-medium text-text-1 focus:outline-none focus:border-brand"
          />
        </div>

        <div className="flex items-center gap-2 overflow-x-auto w-full md:w-auto">
          {['ALL', 'CONSUMABLE_TOOLING', 'LUBRICANT', 'FILTERS', 'RAW_MATERIAL', 'SPARE_PARTS'].map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors ${
                selectedCategory === cat
                  ? 'bg-brand text-on-brand'
                  : 'bg-surface-2 text-text-2 hover:bg-surface-3'
              }`}
            >
              {cat.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>

          {register.controls}
      {/* Inventory Table */}
      <div className="bg-surface-1 rounded-2xl border border-border-subtle shadow-sm overflow-hidden">
        <div className="p-4 border-b border-border-subtle flex justify-between items-center bg-bg">
          <h3 className="font-semibold text-brand text-sm">Store Catalog & Bin Inventory</h3>
          <span className="text-xs text-text-2 font-medium">Showing {filteredItems.length} SKUs</span>
        </div>

        <ul className="divide-y divide-border-subtle md:hidden">{register.rows.map(item => <li key={item.id} className="p-3"><strong>{item.itemCode} ? {item.name}</strong><p>{item.currentStock} {item.unit} ? {item.status}</p><button className="min-h-11 text-brand underline" onClick={() => handleOpenBinCard(item)}>View ledger</button></li>)}</ul>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-xs text-left">
            <thead className="bg-surface-2 text-text-1  font-semibold text-[10px]">
              <tr>
                <th className="p-3">Item Code & Name</th>
                <th className="p-3">Category</th>
                <th className="p-3">Bin Location</th>
                <th className="p-3 text-right">Unit Price</th>
                <th className="p-3 text-center">Available Stock</th>
                <th className="p-3 text-right">Total Valuation</th>
                <th className="p-3 text-center">Health Status</th>
                <th className="p-3 text-center">Bin Card</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle font-medium">
              {register.rows.map((item) => (
                <tr key={item.id} className="hover:bg-bg transition-colors">
                  <td className="p-3">
                    <div className="font-semibold text-brand">{item.itemCode}</div>
                    <div className="text-text-2 text-[11px] font-medium max-w-xs">{item.name}</div>
                  </td>
                  <td className="p-3">
                    <span className="bg-surface-2 text-text-1 px-2 py-0.5 rounded text-[10px] font-semibold">
                      {item.category.replace('_', ' ')}
                    </span>
                  </td>
                  <td className="p-3 font-mono text-text-1 text-[11px]">{item.binLocation}</td>
                  <td className="p-3 text-right font-mono font-semibold text-text-1">
                    {item.unitPriceEtb.toLocaleString()} ETB / {item.unit}
                  </td>
                  <td className="p-3 text-center font-mono font-semibold text-text-1">
                    {item.currentStock.toFixed(1)} {item.unit}
                    <div className="text-[9px] text-text-3 font-normal">
                      Reorder &le; {item.reorderLevel}
                    </div>
                  </td>
                  <td className="p-3 text-right font-mono font-semibold text-brand">
                    {(item.totalValuationEtb || 0).toLocaleString()} ETB
                  </td>
                  <td className="p-3 text-center">
                    <span
                      className={`inline-block px-2.5 py-0.5 rounded-md text-[10px] font-semibold ${
                        item.status === 'HEALTHY'
                          ? 'bg-surface-2 text-brand'
                          : item.status === 'LOW_STOCK'
                          ? 'bg-surface-2 text-warning'
                          : 'bg-surface-2 text-danger animate-pulse'
                      }`}
                    >
                      {item.status}
                    </span>
                  </td>
                  <td className="p-3 text-center">
                    <button
                      onClick={() => handleOpenBinCard(item)}
                      className="px-2.5 py-1 bg-surface-2 text-brand border border-border-strong rounded-lg hover:bg-surface-2 font-semibold text-[11px] flex items-center gap-1 mx-auto"
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>Ledger</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bin Card Modal */}
      {selectedItemForBinCard && binCardHistory && (
        <ModalOverlay className="fixed inset-0 bg-brand/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-surface-1 rounded-2xl max-w-3xl w-full p-6 shadow-2xl border border-border-subtle max-h-[85vh] flex flex-col">
            <div className="flex justify-between items-center pb-3 border-b border-border-subtle">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-brand" />
                <div>
                  <h3 className="font-semibold text-brand text-base">
                    Bin Card Stock Ledger: {binCardHistory.itemCode}
                  </h3>
                  <p className="text-[11px] text-text-2">{binCardHistory.name}</p>
                </div>
              </div>
              <button
                onClick={() => {
                  setSelectedItemForBinCard(null);
                  setBinCardHistory(null);
                }}
                className="text-text-3 hover:text-text-2"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3 my-4 p-3 bg-bg rounded-xl text-xs border border-border-subtle">
              <div>
                <span className="text-text-2">Bin Location:</span>{' '}
                <strong className="text-text-1">{binCardHistory.binLocation}</strong>
              </div>
              <div>
                <span className="text-text-2">Current Balance:</span>{' '}
                <strong className="text-brand">
                  {binCardHistory.currentStock} {binCardHistory.unit}
                </strong>
              </div>
              <div>
                <span className="text-text-2">Unit Valuation:</span>{' '}
                <strong className="text-text-1">{binCardHistory.unitPriceEtb} ETB</strong>
              </div>
            </div>

            <div className="overflow-y-auto overflow-x-auto flex-1 border border-border-subtle rounded-xl">
              <table className="w-full text-xs text-left min-w-[720px]">
                <thead className="bg-surface-2 text-text-1  font-semibold text-[10px] sticky top-0">
                  <tr>
                    <th className="p-2.5 whitespace-nowrap">Date & Time</th>
                    <th className="p-2.5 whitespace-nowrap">Movement</th>
                    <th className="p-2.5 whitespace-nowrap min-w-[110px]">Reference Doc</th>
                    <th className="p-2.5 text-right whitespace-nowrap">Quantity</th>
                    <th className="p-2.5 text-right whitespace-nowrap">Balance After</th>
                    <th className="p-2.5 whitespace-nowrap">Issued To / Recipient</th>
                    <th className="p-2.5 whitespace-nowrap min-w-[120px]">Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle font-medium">
                  {binCardHistory.movements?.map((m: any) => (
                    <tr key={m.id} className="hover:bg-bg transition-colors">
                      <td className="p-2.5 text-text-2 text-[11px] whitespace-nowrap">
                        {new Date(m.movementDate).toLocaleString()}
                      </td>
                      <td className="p-2.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold ${
                            m.movementType === 'RECEIPT'
                              ? 'bg-surface-2 text-brand'
                              : 'bg-surface-2 text-warning'
                          }`}
                        >
                          {m.movementType === 'RECEIPT' ? (
                            <ArrowDownRight className="w-3 h-3 text-brand" />
                          ) : (
                            <ArrowUpRight className="w-3 h-3 text-warning" />
                          )}
                          <span>{m.movementType}</span>
                        </span>
                      </td>
                      <td className="p-2.5 font-mono font-semibold text-brand whitespace-nowrap">{m.referenceDoc}</td>
                      <td className="p-2.5 text-right font-mono font-semibold text-text-1 whitespace-nowrap">
                        {m.quantity.toFixed(1)}
                      </td>
                      <td className="p-2.5 text-right font-mono font-semibold text-brand whitespace-nowrap">
                        {m.balanceAfter.toFixed(1)}
                      </td>
                      <td className="p-2.5 text-text-1 whitespace-nowrap">{m.issuedTo || '—'}</td>
                      <td className="p-2.5 text-text-2 text-[11px] italic min-w-[120px]">{m.remarks || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </ModalOverlay>
      )}

      {/* Stock Issue/Receipt Modal */}
      {showIssueModal && (
        <ModalOverlay className="fixed inset-0 bg-brand/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-surface-1 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-border-subtle">
            <div className="flex justify-between items-center pb-3 border-b border-border-subtle">
              <div className="flex items-center gap-2">
                <Warehouse className="w-5 h-5 text-brand" />
                <h3 className="font-semibold text-brand text-base">Record Stock Movement (GRN / SIV)</h3>
              </div>
              <button aria-label="Close dialog" onClick={() => setShowIssueModal(false)} className="text-text-3 hover:text-text-2">
                <X className="w-5 h-5" />
              </button>
            </div>

            {actionFeedback?.startsWith('Error:') && <p role="alert" className="mt-3 text-sm text-danger">{actionFeedback.slice(7)}</p>}
            <form onSubmit={handleStockActionSubmit} className="mt-4 space-y-3 text-xs">
              <div>
                <label htmlFor="StoreInventoryModule-field-1" className="font-semibold text-text-1 block mb-1">Select Store SKU:</label>
                <select id="StoreInventoryModule-field-1"
                  value={issueForm.itemId}
                  onChange={(e) => setIssueForm({ ...issueForm, itemId: e.target.value })}
                  className="w-full border border-border-strong rounded p-2 font-semibold text-brand"
                  required
                >
                  {items.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.itemCode} — {i.name} (Stock: {i.currentStock} {i.unit})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="StoreInventoryModule-field-2" className="font-semibold text-text-1 block mb-1">Movement Type:</label>
                  <select id="StoreInventoryModule-field-2"
                    value={issueForm.movementType}
                    onChange={(e) =>
                      setIssueForm({ ...issueForm, movementType: e.target.value as any })
                    }
                    className="w-full border border-border-strong rounded p-2 font-semibold text-brand"
                  >
                    <option value="ISSUE">Issue to Site (SIV)</option>
                    <option value="RECEIPT">Stock Intake (GRN)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="StoreInventoryModule-field-3" className="font-semibold text-text-1 block mb-1">Quantity:</label>
                  <input id="StoreInventoryModule-field-3"
                    type="number"
                    min="1"
                    step="any"
                    value={issueForm.quantity || ''}
                    onChange={(e) =>
                      setIssueForm({ ...issueForm, quantity: parseFloat(e.target.value) || 0 })
                    }
                    className="w-full border border-border-strong rounded p-2 font-semibold text-brand"
                    required
                  />
                </div>
              </div>

              <div>
                <label htmlFor="StoreInventoryModule-field-4" className="font-semibold text-text-1 block mb-1">Reference Document:</label>
                <input id="StoreInventoryModule-field-4"
                  type="text"
                  placeholder="e.g. SIV-2026-KZ-043 or GRN-2026-089"
                  value={issueForm.referenceDoc}
                  onChange={(e) => setIssueForm({ ...issueForm, referenceDoc: e.target.value })}
                  className="w-full border border-border-strong rounded p-2 text-text-1 font-mono font-semibold"
                  required
                />
              </div>

              <div>
                <label htmlFor="StoreInventoryModule-field-5" className="font-semibold text-text-1 block mb-1">Recipient / Issued To:</label>
                <input id="StoreInventoryModule-field-5"
                  type="text"
                  value={issueForm.issuedTo}
                  onChange={(e) => setIssueForm({ ...issueForm, issuedTo: e.target.value })}
                  className="w-full border border-border-strong rounded p-2 text-text-1"
                  required
                />
              </div>

              <div>
                <label htmlFor="StoreInventoryModule-field-6" className="font-semibold text-text-1 block mb-1">Remarks / Application:</label>
                <input id="StoreInventoryModule-field-6"
                  type="text"
                  value={issueForm.remarks}
                  onChange={(e) => setIssueForm({ ...issueForm, remarks: e.target.value })}
                  className="w-full border border-border-strong rounded p-2 text-text-1"
                />
              </div>

              {issueForm.quantity > 0 && <p className="rounded-lg bg-bg p-3 text-sm">{issueForm.movementType} ? {issueForm.quantity} {items.find(item => item.id === issueForm.itemId)?.unit} ? {items.find(item => item.id === issueForm.itemId)?.itemCode} ? {issueForm.referenceDoc} ? {issueForm.issuedTo}</p>}
              <button
                type="submit"
                disabled={savingMovement}
                className="w-full py-2.5 bg-brand text-on-brand font-semibold rounded-lg hover:bg-brand-hover transition-colors shadow-md mt-4 flex items-center justify-center gap-1.5"
              >
                {savingMovement ? <span>Posting movement…</span> : <><Check className="w-4 h-4" /><span>Confirm & Post to Bin Card</span></>}
              </button>
            </form>
          </div>
        </ModalOverlay>
      )}
    </div>
  );
}
