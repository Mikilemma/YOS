'use client';
import { useCallback, useEffect, useState } from 'react';
import { diaryCatalogApi } from '../lib/api';
import ModalOverlay from './ModalOverlay';

type Kind = 'EQUIPMENT' | 'TRANSFER' | 'ACTIVITY';
type Entry = { kind: Kind; code?: string; name?: string; category?: string; ownership?: string; unit?: string };
export type Catalog = {
  fleet: { id: string; assetCode: string; modelName: string; ownershipType: string }[];
  activities: { name: string; unit: string }[];
  access: { equipment: boolean; activity: boolean; request: boolean };
  requests: { id: string; status: string; item: Entry }[];
};
const titles = { EQUIPMENT: 'New equipment', TRANSFER: 'Transfer equipment', ACTIVITY: 'New production activity' };

export default function DiaryCatalog({ projectId, onLoad, section }: {
  projectId: string; onLoad?: (data: Catalog) => void; section?: 'fleet' | 'planning';
}) {
  const [data, setData] = useState<Catalog>();
  const [entry, setEntry] = useState<Entry>();
  const [reviewId, setReviewId] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const retry = useCallback(() => setRefresh(x => x + 1), []);
  useEffect(() => {
    let active = true;
    if (projectId) diaryCatalogApi(projectId).then((result: Catalog) => {
      if (active) { setData(result); onLoad?.(result); setError(''); }
    }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [projectId, refresh, onLoad]);
  if (!projectId) return null;
  function open(item: Entry, id = '') { setEntry(item); setReviewId(id); setError(''); setFeedback(''); }
  const manage = entry?.kind === 'ACTIVITY' ? data?.access.activity : data?.access.equipment;
  const relevant = (kind: Kind) => !section || (section === 'fleet' ? kind !== 'ACTIVITY' : kind === 'ACTIVITY');
  async function save(form: HTMLFormElement, reject = false) {
    if (!entry || busy) return;
    const values = new FormData(form);
    const fields = Object.fromEntries(values);
    const rates = { operating: Number(fields.operating), idle: Number(fields.idle) };
    setBusy(true); setError('');
    try {
      const result = await diaryCatalogApi(projectId, reviewId, { item: { ...entry, ...fields }, rates, decision: reject ? 'REJECTED' : 'APPROVED' });
      setFeedback(result.message); setEntry(undefined); retry();
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to save.'); }
    finally { setBusy(false); }
  }
  return <section className="rounded-xl border border-border-subtle bg-surface-1 p-4">
    <h3 className="font-semibold">Project equipment and activities</h3>
    <div className="my-2 flex flex-wrap gap-3">{data && (Object.keys(titles) as Kind[]).filter(relevant).filter(k => data.access.request || (k === 'ACTIVITY' ? data.access.activity : data.access.equipment)).map(k =>
      <button key={k} type="button" className="text-sm font-semibold text-brand underline" onClick={() => open({ kind: k })}>{titles[k]}</button>)}</div>
    {!!data?.requests.length && <button type="button" className="text-sm underline" onClick={retry}>Refresh requests</button>}
    {data?.requests.filter(r => relevant(r.item.kind)).map(r => <div key={r.id} className="my-2 flex flex-wrap items-center gap-3 text-sm">
      <span>{titles[r.item.kind]} · {[r.item.code, r.item.name].filter(Boolean).join(' · ')} · {r.status.toLowerCase()}</span>
      {r.status === 'PENDING' && (r.item.kind === 'ACTIVITY' ? data.access.activity : data.access.equipment) && <button type="button" className="text-brand underline" onClick={() => open(r.item, r.id)}>Review</button>}
    </div>)}
    {feedback && <p role="status">{feedback}</p>}
    {error && !entry && <p role="alert">{error} <button type="button" className="underline" onClick={retry}>Retry</button></p>}
    {entry && <ModalOverlay className="rounded-xl bg-surface-1 p-5 text-text-1"><form className="grid gap-3" onSubmit={event => { event.preventDefault(); void save(event.currentTarget); }}>
      <h3 className="font-semibold">{reviewId ? 'Review' : manage ? 'Register' : 'Request'} · {titles[entry.kind]}</h3>
      {entry.kind === 'TRANSFER' && <p className="text-sm">Approval will move this asset from its current assignment to the selected project.</p>}
      {([...(entry.kind !== 'ACTIVITY' ? [['code','Asset code']] : []), ...(entry.kind !== 'TRANSFER' ? [['name',entry.kind === 'ACTIVITY' ? 'Activity name' : 'Model name']] : []), ...(entry.kind === 'ACTIVITY' ? [['unit','Default unit']] : entry.kind === 'EQUIPMENT' ? [['category','Equipment category']] : [])]).map(([key,title]) =>
        <label key={key} className="grid text-sm">{title}<input name={key} required maxLength={120} readOnly={!!reviewId} defaultValue={entry[key as keyof Entry]} className="rounded border p-2" /></label>)}
      {entry.kind === 'EQUIPMENT' && <label className="grid text-sm">Ownership<select name="ownership" disabled={!!reviewId} defaultValue={entry.ownership || 'OWNED'}><option value="OWNED">Owned</option><option value="RENTED">Rented</option></select></label>}
      {manage && entry.kind === 'EQUIPMENT' && ['operating','idle'].map(rate => <label key={rate} className="grid text-sm">Hourly {rate} rate (ETB)<input className="rounded border p-2" type="number" name={rate} min="0" step="any" required /></label>)}
      {error && <p role="alert">{error}</p>}
      <div className="flex gap-4"><button type="submit" disabled={busy} className="font-semibold text-brand">{reviewId ? 'Approve' : manage ? 'Register' : 'Send request'}</button>
      {reviewId && <button type="button" disabled={busy} onClick={event => void save(event.currentTarget.form!, true)}>Reject</button>}
      <button type="button" disabled={busy} onClick={() => { setEntry(undefined); setError(''); }}>Cancel</button></div>
    </form></ModalOverlay>}
  </section>;
}
