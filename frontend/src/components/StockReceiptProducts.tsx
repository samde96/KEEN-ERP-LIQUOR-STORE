import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Product } from '../data/types';
import { formatMoney } from '../services/receiptFormatting';
import '../styles/stock-receipt-products.css';

export type StockReceiptProduct = {
  productId: string;
  quantity: string;
  unitCost: string;
};

export default function StockReceiptProducts({ products, value, currencyCode, disabled, onChange }: {
  products: Product[];
  value: StockReceiptProduct[];
  currencyCode: string;
  disabled: boolean;
  onChange: (lines: StockReceiptProduct[]) => void;
}) {
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const searchPanel = useRef<HTMLElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const matchingProducts = useMemo(() => {
    const search = query.trim().toLowerCase();
    return products.filter((product) => [product.name, product.sku, product.barcode ?? '',
      product.categoryName, product.department ?? '', product.description ?? '', ...product.sizes,
      ...product.colors].join(' ').toLowerCase().includes(search));
  }, [products, query]);
  const selectedIds = new Set(value.map((line) => line.productId));
  const productById = new Map(products.map((product) => [product.id, product]));

  useEffect(() => {
    if (!searchOpen) return;
    searchInput.current?.focus();
    const handleKeys = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); setSearchOpen(false); }
      if (event.key !== 'Tab') return;
      const targets = [...(searchPanel.current?.querySelectorAll<HTMLElement>('input:not([disabled]), button:not([disabled])') ?? [])];
      if (!targets.length) return;
      if (event.shiftKey && document.activeElement === targets[0]) { event.preventDefault(); targets[targets.length - 1].focus(); }
      else if (!event.shiftKey && document.activeElement === targets[targets.length - 1]) { event.preventDefault(); targets[0].focus(); }
    };
    document.addEventListener('keydown', handleKeys);
    return () => { document.removeEventListener('keydown', handleKeys); searchButton.current?.focus(); };
  }, [searchOpen]);

  function addProducts(nextProducts: Product[]) {
    onChange([...value, ...nextProducts.filter((product) => !selectedIds.has(product.id)).map((product) => ({
      productId: product.id, quantity: '', unitCost: product.costPrice == null ? '' : String(product.costPrice),
    }))]);
  }
  function removeProduct(productId: string) { onChange(value.filter((line) => line.productId !== productId)); }
  function updateProduct(productId: string, changes: Partial<StockReceiptProduct>) {
    onChange(value.map((line) => line.productId === productId ? { ...line, ...changes } : line));
  }

  return <div className="stock-receipt-products wide-field">
    <div className="stock-receipt-search-card">
      <span className="stock-receipt-section-label">Search product</span>
      <button ref={searchButton} className="stock-receipt-search-trigger" type="button" disabled={disabled || products.length === 0} onClick={() => setSearchOpen(true)}>
        <i className="bi bi-search" aria-hidden="true" />
        <span>{products.length ? 'Search products by name, SKU or barcode' : 'No active products available'}</span>
      </button>
    </div>
    <div className="stock-receipt-selected-products" role="group" aria-label="Selected products">
      <div className="stock-receipt-section-heading"><strong>Received stock lines</strong><small>{value.length} selected</small></div>
      {value.length === 0 ? <p className="stock-receipt-product-hint">Search and select products to add stock lines.</p> :
        <div className="stock-receipt-lines-scroll"><table className="stock-receipt-lines-table" aria-label="Selected stock products">
          <thead><tr><th>Product</th><th>Quantity</th><th>Buying price</th><th>Retail price</th><th>Line total</th><th>Action</th></tr></thead>
          <tbody>{value.map((line) => {
            const product = productById.get(line.productId);
            const name = product ? `${product.name} (${product.sku})` : 'Unavailable product';
            return <tr key={line.productId}>
              <td data-label="Product"><strong>{name}</strong></td>
              <td data-label="Quantity"><input aria-label={value.length === 1 ? 'Quantity' : `Quantity for ${name}`} disabled={disabled} min="1" required step="1" type="number" value={line.quantity} onChange={(event) => updateProduct(line.productId, { quantity: event.target.value })} /></td>
              <td data-label="Buying price"><input aria-label={value.length === 1 ? 'Unit Cost' : `Unit Cost for ${name}`} disabled={disabled} min="0" required step="0.01" type="number" value={line.unitCost} onChange={(event) => updateProduct(line.productId, { unitCost: event.target.value })} /></td>
              <td data-label="Retail price">{product ? formatMoney(product.unitPrice, currencyCode) : '—'}</td>
              <td data-label="Line total">{formatMoney(Number(line.quantity) * Number(line.unitCost), currencyCode)}</td>
              <td data-label="Action"><button aria-label={`Remove ${name}`} title={`Remove ${name}`} className="stock-receipt-remove" disabled={disabled} type="button" onClick={() => removeProduct(line.productId)}><i className="bi bi-trash3" aria-hidden="true" /></button></td>
            </tr>;
          })}</tbody>
        </table></div>}
    </div>
    {searchOpen && createPortal(<div className="stock-product-search-backdrop">
      <section ref={searchPanel} className="stock-product-search-dialog" role="dialog" aria-modal="true" aria-labelledby="stock-product-search-title">
        <div className="stock-product-search-header"><h2 id="stock-product-search-title">Search products</h2><button type="button" className="icon-button" aria-label="Close product search" onClick={() => setSearchOpen(false)}><i className="bi bi-x-lg" aria-hidden="true" /></button></div>
        <label className="field-stack"><span>Product name, SKU or barcode</span><input ref={searchInput} aria-label="Search products" type="search" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }} placeholder="Search products" /></label>
        <div className="stock-receipt-product-actions"><span aria-live="polite">{value.length} selected</span><button className="text-button" disabled={disabled || matchingProducts.length === 0 || matchingProducts.every((product) => selectedIds.has(product.id))} type="button" onClick={() => addProducts(matchingProducts)}>Select all results</button><button className="text-button" disabled={disabled || value.length === 0} type="button" onClick={() => onChange([])}>Clear selection</button></div>
        <div className="stock-receipt-product-results" role="group" aria-label="Available products">
          {matchingProducts.length === 0 ? <p>No matching products</p> : matchingProducts.map((product) => <label className="stock-receipt-product-option" key={product.id}><input aria-label={`Select ${product.name} (${product.sku})`} checked={selectedIds.has(product.id)} disabled={disabled} type="checkbox" onChange={(event) => event.target.checked ? addProducts([product]) : removeProduct(product.id)} /><span><strong>{product.name}</strong><small>{[product.sku, ...product.sizes, ...product.colors].join(' · ')}</small></span></label>)}
        </div>
        <div className="stock-product-search-footer"><button className="primary-action compact-action" type="button" onClick={() => setSearchOpen(false)}>Done</button></div>
      </section>
    </div>, document.body)}
  </div>;
}
