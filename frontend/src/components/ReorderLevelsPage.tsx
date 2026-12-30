import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { InventoryItem, Product } from '../data/types';
import { getInventory, getProducts, setProductReorderLevel } from '../services/api';
import { usePlatform } from '../platform/PlatformContext';
import './reorderLevels.css';

export default function ReorderLevelsPage() {
  const { branches, branchId, changeBranch } = usePlatform();
  const products = useQuery({ queryKey: ['products'], queryFn: getProducts });
  const inventory = useQuery({ queryKey: ['inventory'], queryFn: getInventory, enabled: Boolean(branchId) });
  const [search, setSearch] = useState('');
  const rows = (products.data ?? [])
    .filter((product) => product.status === 'ACTIVE' && product.productType !== 'VARIABLE' && product.sellable !== false)
    .filter((product) => [product.name, product.sku, product.barcode, product.categoryName]
      .some((value) => (value ?? '').toLowerCase().includes(search.trim().toLowerCase())));
  const inventoryByProduct = new Map((inventory.data ?? []).filter((item) => item.branchId === branchId).map((item) => [item.productId, item]));
  return (
    <section className="reorder-page">
      <div className="page-header"><div><h1>Reorder levels</h1></div></div>
      <section className="panel-card reorder-panel">
        <div className="reorder-controls">
          <label className="field-stack"><span>Location</span><select value={branchId} onChange={(event) => void changeBranch(event.target.value)}>
            <option value="">Select a location</option>
            {branches.map((branch) => <option value={branch.id} key={branch.id}>{branch.name}</option>)}
          </select></label>
          <label className="field-stack"><span>Search products</span><input type="search" placeholder="Search name, SKU or category" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        </div>
        {!branchId ? <p>Select a location to set reorder levels.</p>
          : products.isPending || inventory.isPending ? <p role="status">Loading products...</p>
          : products.isError || inventory.isError ? <p role="alert">Products or inventory could not be loaded. Try refreshing the page.</p>
          : rows.length === 0 ? <p>No matching products.</p>
          : <div className="responsive-table reorder-table"><table aria-label="Product reorder levels">
            <thead><tr><th>Product</th><th>SKU</th><th>Category</th><th>Available</th><th>Reorder level</th></tr></thead>
            <tbody>{rows.map((product) => <ReorderRow key={`${branchId}:${product.id}`} branchId={branchId} product={product} item={inventoryByProduct.get(product.id)} />)}</tbody>
          </table></div>}
      </section>
    </section>
  );
}

function ReorderRow({ branchId, product, item }: { branchId: string; product: Product; item?: InventoryItem }) {
  const client = useQueryClient();
  const savedLevel = item?.reorderLevel ?? product.reorderLevel ?? 0;
  const [value, setValue] = useState(String(savedLevel));
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { setValue(String(savedLevel)); setError(''); setMessage(''); }, [savedLevel]);
  const mutation = useMutation({
    mutationFn: (level: number) => setProductReorderLevel(branchId, product.id, level),
    onSuccess: async (updated) => {
      client.setQueryData<InventoryItem[]>(['inventory'], (items) => [...(items ?? []).filter((item) => item.id !== updated.id), updated]);
      await client.invalidateQueries({ queryKey: ['inventory'] });
      setMessage('Saved');
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : 'Unable to save reorder level.'),
  });
  const level = Number(value);
  const valid = value.trim() !== '' && Number.isSafeInteger(level) && level >= 0 && level <= 2147483647;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setMessage('');
    if (!valid) { setError('Enter a non-negative whole number.'); return; }
    if (level !== savedLevel) mutation.mutate(level);
  }
  return <tr>
    <td data-label="Product"><strong>{product.name}</strong></td>
    <td data-label="SKU">{product.sku}</td>
    <td data-label="Category">{product.categoryName}</td>
    <td data-label="Available">{(item?.quantityAvailable ?? 0).toLocaleString('en-KE')}</td>
    <td data-label="Reorder level"><form className="reorder-row-form" onSubmit={submit}>
      <input aria-label={`Reorder level for ${product.name}`} type="number" min="0" max="2147483647" step="1" inputMode="numeric" value={value} onChange={(event) => { setValue(event.target.value); setError(''); setMessage(''); }} />
      <button type="submit" className="secondary-action compact-action" aria-label={`Save reorder level for ${product.name}`} disabled={!valid || level === savedLevel || mutation.isPending}>{mutation.isPending ? 'Saving...' : 'Save'}</button>
      {error && <small role="alert">{error}</small>}{message && <small role="status">{message}</small>}
    </form></td>
  </tr>;
}
