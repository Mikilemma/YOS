'use client';
import { useState } from 'react';

export function useRegister<T>(rows: T[], filter: string, label: string, value: (row: T) => string | number) {
  const [position, setPosition] = useState({ filter, page: 1 });
  const [sort, setSort] = useState('');
  const pages = Math.max(1, Math.ceil(rows.length / 25));
  const page = Math.min(pages, position.filter === filter ? position.page : 1);
  const go = (next: number) => setPosition({ filter, page: next });
  const ordered = sort ? [...rows].sort((a,b) => {
    const x = value(a), y = value(b);
    const result = typeof x === 'number' && typeof y === 'number' ? x-y : String(x).localeCompare(String(y));
    return sort === 'desc' ? -result : result;
  }) : rows;
  const controls = <div className="my-2 flex flex-wrap items-center gap-3 text-sm">
    <label>Order <select value={sort} onChange={event => { setSort(event.target.value); go(1); }}>
      <option value="">Default</option><option value="asc">{label} ↑</option><option value="desc">{label} ↓</option>
    </select></label>
    {pages > 1 && <><button type="button" disabled={page === 1} onClick={() => go(page-1)}>Previous</button>
      <span role="status">Page {page} of {pages}</span>
      <button type="button" disabled={page === pages} onClick={() => go(page+1)}>Next</button></>}
  </div>;
  return { rows: ordered.slice((page-1)*25, page*25), controls };
}
