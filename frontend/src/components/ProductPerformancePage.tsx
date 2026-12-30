import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Organization } from '../data/types';
import { getInventory, getProducts, getSales } from '../services/api';
import { getSaleReversals } from '../services/posOperations';
import { usePlatform } from '../platform/PlatformContext';
import useOffline from '../hooks/useOffline';
import './productPerformance.css';

function businessDate(value: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(value);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function previousDate(date: string, days: number) {
  const result = new Date(`${date}T12:00:00Z`);
  result.setUTCDate(result.getUTCDate() - days);
  return result.toISOString().slice(0, 10);
}

export default function ProductPerformancePage({ organization }: { organization: Organization }) {
  const { branchId, selectedBranch } = usePlatform();
  const { connected } = useOffline();
  const [today] = useState(() => businessDate(new Date(), organization.timeZone));
  const [from, setFrom] = useState(() => previousDate(today, 29));
  const [to, setTo] = useState(today);
  const [order, setOrder] = useState<'best' | 'least'>('best');
  const [metric, setMetric] = useState<'quantity' | 'sales'>('quantity');
  const [search, setSearch] = useState('');
  const validRange = Boolean(from && to && from <= to);
  const products = useQuery({ queryKey: ['products'], queryFn: getProducts });
  const inventory = useQuery({ queryKey: ['inventory'], queryFn: getInventory });
  const sales = useQuery({
    queryKey: ['sales', 'product-performance', from, to],
    queryFn: () => getSales(new URLSearchParams({ fromDate: from, toDate: to, from, to })),
    enabled: validRange,
  });
  const reversals = useQuery({ queryKey: ['sale-reversals'], queryFn: getSaleReversals });
  const rows = useMemo(() => {
    if (!validRange) return [];
    const reversed = new Set((reversals.data ?? []).map((reversal) => reversal.sale_id));
    const totals = new Map<string, { quantity: number; sales: number }>();
    for (const sale of sales.data ?? []) {
      if (sale.status !== 'COMPLETED' || reversed.has(sale.id) || (branchId && sale.branchId !== branchId)) continue;
      const date = new Date(sale.soldAt);
      if (Number.isNaN(date.getTime())) continue;
      const day = businessDate(date, organization.timeZone);
      if (day < from || day > to) continue;
      for (const line of sale.lines) {
        const total = totals.get(line.productId) ?? { quantity: 0, sales: 0 };
        total.quantity += line.quantity;
        total.sales += line.lineTotal;
        totals.set(line.productId, total);
      }
    }
    const available = new Map<string, number>();
    for (const item of inventory.data ?? []) {
      if (branchId && item.branchId !== branchId) continue;
      available.set(item.productId, (available.get(item.productId) ?? 0) + item.quantityAvailable);
    }
    const term = search.trim().toLowerCase();
    return (products.data ?? [])
      .filter((product) => product.status === 'ACTIVE' && product.productType !== 'VARIABLE' && product.sellable !== false)
      .filter((product) => [product.name, product.sku, product.categoryName].some((value) => (value ?? '').toLowerCase().includes(term)))
      .map((product) => ({ product, quantity: totals.get(product.id)?.quantity ?? 0, sales: totals.get(product.id)?.sales ?? 0, available: available.get(product.id) }))
      .sort((a, b) => (order === 'best' ? b[metric] - a[metric] : a[metric] - b[metric]) || a.product.name.localeCompare(b.product.name));
  }, [branchId, from, to, order, metric, search, validRange, organization.timeZone, products.data, inventory.data, sales.data, reversals.data]);
  const loading = [products, inventory, sales, reversals].some((query) => query.isPending);
  const failed = [products, inventory, sales, reversals].some((query) => query.isError);
  const money = new Intl.NumberFormat('en-KE', { style: 'currency', currency: organization.currencyCode });
  return <section className="performance-page">
    <div className="page-header"><div><h1>Product performance</h1></div></div>
    <section className="panel-card performance-panel">
      <div className="performance-controls">
        <label className="field-stack"><span>From</span><input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
        <label className="field-stack"><span>To</span><input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
        <label className="field-stack"><span>Ranking</span><select value={order} onChange={(event) => setOrder(event.target.value as 'best' | 'least')}><option value="best">Best performing</option><option value="least">Least performing</option></select></label>
        <label className="field-stack"><span>Rank by</span><select value={metric} onChange={(event) => setMetric(event.target.value as 'quantity' | 'sales')}><option value="quantity">Units sold</option><option value="sales">Sales value</option></select></label>
        <label className="field-stack"><span>Search products</span><input type="search" placeholder="Search name, SKU or category" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      </div>
      <p className="performance-caption">{selectedBranch ? selectedBranch.name : 'All authorized locations'} · Ranked by units sold. Reversed sales are excluded. Sales value is before discounts and tax.</p>
      {!connected && <p role="status">Offline data may be incomplete.</p>}
      {!validRange ? <p role="alert">Choose a valid date range.</p>
        : loading ? <p role="status">Loading product performance...</p>
        : failed ? <p role="alert">Product performance could not be loaded. Check your connection and try again.</p>
        : rows.length === 0 ? <p>No matching active products.</p>
        : <div className="responsive-table performance-table"><table aria-label="Product performance">
          <thead><tr><th>Product</th><th>SKU</th><th>Category</th><th>Units sold</th><th>Sales value</th><th>Available stock</th></tr></thead>
          <tbody>{rows.map(({ product, quantity, sales: salesValue, available }) => <tr key={product.id}>
            <td data-label="Product"><strong>{product.name}</strong></td><td data-label="SKU">{product.sku}</td><td data-label="Category">{product.categoryName}</td>
            <td data-label="Units sold">{quantity.toLocaleString('en-KE')}</td><td data-label="Sales value">{money.format(salesValue)}</td><td data-label="Available stock">{available === undefined ? 'Not stocked' : available.toLocaleString('en-KE')}</td>
          </tr>)}</tbody>
        </table></div>}
    </section>
  </section>;
}
