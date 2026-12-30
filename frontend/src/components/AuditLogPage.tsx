import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AuditEvent } from '../data/types';
import { requestJson } from '../services/api';
import { usePlatform } from '../platform/PlatformContext';
import { formatDateTime } from '../services/receiptFormatting';
import '../styles/audit.css';

type Filters = { query: string; branchId: string; from: string; to: string; category: string; outcome: string; role: string };
type AuditPage = { events: AuditEvent[]; total: number; stockChanges: number; sales: number; failures: number; page: number; pageSize: number };
const empty: Filters = { query: '', branchId: '', from: '', to: '', category: '', outcome: '', role: '' };
const categories = [['', 'All activity'], ['transfers', 'Transfers'], ['sales', 'Sales'], ['inventory', 'Inventory'], ['products', 'Products'], ['security', 'Security'], ['administration', 'Administration']];
function localDate(value: string, nextDay = false) {
  const date = new Date(`${value}T00:00:00`);
  if (nextDay) date.setDate(date.getDate() + 1);
  return date.toISOString();
}
function paramsFor(filters: Filters, page: number) {
  const params = new URLSearchParams({ page: String(page) });
  if (filters.query.trim()) params.set('query', filters.query.trim());
  if (filters.branchId) params.set('branchId', filters.branchId);
  if (filters.from) params.set('from', localDate(filters.from));
  if (filters.to) params.set('to', localDate(filters.to, true));
  if (filters.category) params.set('category', filters.category);
  if (filters.outcome) params.set('outcome', filters.outcome);
  if (filters.role) params.set('role', filters.role);
  return params;
}
function fetchPage(filters: Filters, page: number) {
  return requestJson<AuditPage>(`/api/v1/audit-events/search?${paramsFor(filters, page)}`);
}
function label(value: string) { return value.replace(/[_-]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase()); }
function actor(event: AuditEvent) { return event.actorName || (event.outcome === 'FAILURE' ? 'Unauthenticated' : 'System'); }
function outcome(event: AuditEvent) { return event.outcome === 'SUCCESS' ? 'Success' : event.outcome === 'FAILURE' ? 'Failed' : 'Not recorded'; }
function metadata(event: AuditEvent): [string, string][] {
  try {
    const parsed: unknown = JSON.parse(event.metadataJson || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
    return Object.entries(parsed).map(([key, value]) => [key, typeof value === 'object' ? JSON.stringify(value) : String(value ?? '')]);
  } catch { return event.metadataJson ? [['Details', event.metadataJson]] : []; }
}
function csvCell(value: unknown) {
  let text = String(value ?? '');
  if (/^[\s]*[=+@\-\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}
export default function AuditLogPage() {
  const { branches } = usePlatform();
  const [draft, setDraft] = useState<Filters>(empty);
  const [filters, setFilters] = useState<Filters>(empty);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<AuditEvent | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [filterError, setFilterError] = useState('');
  const result = useQuery({ queryKey: ['audit-search', filters, page], queryFn: () => fetchPage(filters, page) });
  const data = result.data;
  const setField = (field: keyof Filters, value: string) => setDraft(previous => ({ ...previous, [field]: value }));
  const apply = () => {
    if (draft.from && draft.to && draft.from > draft.to) { setFilterError('The start date must be before the end date.'); return; }
    setFilterError(''); setFilters(draft); setPage(0);
  };
  const reset = () => { setDraft(empty); setFilters(empty); setPage(0); setFilterError(''); };
  const chooseCategory = (category: string) => { setDraft(d => ({ ...d, category })); setFilters(f => ({ ...f, category })); setPage(0); };
  const exportLogs = async () => {
    setExporting(true); setExportError('');
    try {
      const rows: AuditEvent[] = [];
      let current = 0;
      let total = 0;
      do { const response = await fetchPage(filters, current++); rows.push(...response.events); total = response.total; if (!response.events.length) break; } while (rows.length < total);
      const csv = [['User', 'Action', 'Target', 'Target ID', 'Location', 'Time', 'Outcome', 'Reason', 'Details'], ...rows.map(e => [actor(e), e.action, e.targetType, e.targetId || '', e.branchName || 'Organization-wide', e.createdAt, outcome(e), e.reason || '', e.metadataJson || ''])].map(row => row.map(csvCell).join(',')).join('\r\n');
      const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a'); link.href = url; link.download = 'audit-logs.csv'; link.click(); URL.revokeObjectURL(url);
    } catch { setExportError('Export failed. Please try again.'); } finally { setExporting(false); }
  };
  return <section className="audit-page">
    <header className="audit-heading"><div><h1>Audit logs</h1><p>Review recorded activity across your business.</p></div><div className="audit-actions"><button type="button" onClick={() => result.refetch()} disabled={result.isFetching}><i className="bi bi-arrow-clockwise" /> Refresh</button><button type="button" className="audit-primary" onClick={exportLogs} disabled={exporting || !data?.total}><i className="bi bi-download" /> {exporting ? 'Exporting…' : 'Export filtered logs'}</button></div></header>
    {exportError && <p role="alert" className="audit-error">{exportError}</p>}
    <div className="audit-metrics" aria-label="Activity summary">
      <div><span>Recorded activities</span><strong>{data?.total ?? '—'}</strong></div>
      <div><span>Stock activity</span><strong>{data?.stockChanges ?? '—'}</strong></div>
      <div><span>Sales activity</span><strong>{data?.sales ?? '—'}</strong></div>
      <div><span>Failed actions</span><strong>{data?.failures ?? '—'}</strong></div>
    </div>
    <section className="audit-card audit-filters"><h2>Find activity</h2><div className="audit-filter-grid">
      <label>Person, product, reference, or action<input value={draft.query} onChange={e => setField('query', e.target.value)} placeholder="Search activity" /></label>
      <label>Location<select value={draft.branchId} onChange={e => setField('branchId', e.target.value)}><option value="">All permitted locations</option>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      <label>Outcome<select value={draft.outcome} onChange={e => setField('outcome', e.target.value)}><option value="">All outcomes</option><option value="SUCCESS">Success</option><option value="FAILURE">Failed</option><option value="UNKNOWN">Not recorded</option></select></label>
      <label>Role at time of activity<select value={draft.role} onChange={e => setField('role', e.target.value)}><option value="">All roles</option><option value="ADMIN">Admin</option><option value="SHOP_MANAGER">Shop manager</option><option value="CASHIER">Cashier</option></select></label>
      <label>From<input type="date" value={draft.from} onChange={e => setField('from', e.target.value)} /></label>
      <label>To<input type="date" value={draft.to} onChange={e => setField('to', e.target.value)} /></label>
    </div>{filterError && <p role="alert" className="audit-error">{filterError}</p>}<div className="audit-filter-actions"><button type="button" onClick={reset}>Reset filters</button><button type="button" className="audit-primary" onClick={apply}><i className="bi bi-funnel" /> Apply filters</button></div></section>
    <section className="audit-card audit-results"><nav className="audit-tabs" aria-label="Activity category">{categories.map(([value, title]) => <button type="button" key={value} aria-pressed={filters.category === value} onClick={() => chooseCategory(value)}>{title}</button>)}</nav>
      <div className="audit-results-heading"><div><h2>Activity log</h2><p>{data ? `${data.total} matching ${data.total === 1 ? 'event' : 'events'} · newest first` : 'Recorded events'}</p></div></div>
      {result.isPending ? <p className="audit-message">Loading audit events…</p> : result.isError ? <p role="alert" className="audit-message">Audit logs could not be loaded. Try refreshing.</p> : !data?.events.length ? <p className="audit-message">No activity matches these filters.</p> : <div className="audit-table-wrap"><table><thead><tr><th>User</th><th>Activity &amp; affected products</th><th>Location</th><th>When</th><th>Outcome</th><th><span className="audit-sr-only">Details</span></th></tr></thead><tbody>{data.events.map(event => <tr key={event.id}><td data-label="User"><strong>{actor(event)}</strong></td><td data-label="Activity"><strong>{label(event.action)}</strong><small>{label(event.targetType)}</small>{metadata(event).slice(0, 2).map(([k, v]) => <small key={k}>{label(k)}: {v}</small>)}</td><td data-label="Location">{event.branchName || 'Organization-wide'}</td><td data-label="When">{formatDateTime(event.createdAt)}</td><td data-label="Outcome">{outcome(event)}</td><td><button type="button" onClick={() => setSelected(event)}>Details</button></td></tr>)}</tbody></table></div>}
      <footer className="audit-pagination"><span>{data?.total ? `${page * data.pageSize + 1}–${page * data.pageSize + data.events.length} of ${data.total}` : '0 events'}</span><div><button type="button" disabled={page === 0 || result.isFetching} onClick={() => setPage(p => p - 1)}>Previous</button><span>Page {page + 1}</span><button type="button" disabled={!data || (page + 1) * data.pageSize >= data.total || result.isFetching} onClick={() => setPage(p => p + 1)}>Next</button></div></footer>
    </section>
    {selected && <div className="dialog-backdrop" role="presentation" onClick={() => setSelected(null)}><section className="audit-detail" role="dialog" aria-modal="true" aria-labelledby="audit-detail-title" onClick={e => e.stopPropagation()}><div className="audit-detail-heading"><h2 id="audit-detail-title">Activity details</h2><button type="button" aria-label="Close" onClick={() => setSelected(null)}>×</button></div><dl>{[['Action', label(selected.action)], ['User', actor(selected)], ['Outcome', outcome(selected)], ['Location', selected.branchName || 'Organization-wide'], ['When', formatDateTime(selected.createdAt)], ['Target', label(selected.targetType)], ['Reference', selected.targetId || 'Not recorded'], ...(selected.reason ? [['Reason', selected.reason]] : []), ...metadata(selected).map(([k,v]) => [label(k),v])].map(([key,value], i) => <div key={`${key}-${i}`}><dt>{key}</dt><dd>{value}</dd></div>)}</dl><button type="button" onClick={() => setSelected(null)}>Close</button></section></div>}
  </section>;
}
