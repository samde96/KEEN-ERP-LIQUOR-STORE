import { describe, expect, it } from 'vitest';
import { parseSupplierReceiptQr } from '../services/supplierReceiptQr';
import { testProducts, testSuppliers } from './fixtures';

const product = { ...testProducts[0], barcode: '12345678' };
const receipt = { supplierName: 'Keen Supplier', invoiceNumber: 'INV-123', items: [{ sku: product.sku, quantity: 2, unitCost: 1200.5 }] };

describe('supplier receipt QR', () => {
  it('matches an itemized receipt to active products and supplier', () => {
    expect(parseSupplierReceiptQr(JSON.stringify(receipt), [product], testSuppliers)).toEqual({
      supplierName: 'Keen Supplier', referenceNumber: 'INV-123',
      products: [{ productId: product.id, quantity: '2', unitCost: '1200.5' }],
    });
  });
  it('matches a barcode without guessing names', () => {
    const value = { ...receipt, items: [{ barcode: '12345678', quantity: 1, buyingPrice: 50 }] };
    expect(parseSupplierReceiptQr(JSON.stringify(value), [product], testSuppliers).products[0].productId).toBe(product.id);
  });
  it('matches an exact product name and verifies quantity times receipt price', () => {
    const value = { ...receipt, items: [{ productName: '  OXFORD   SHIRT ', quantity: 2, price: '1,200.50', amount: '2,401.00' }] };
    expect(parseSupplierReceiptQr(JSON.stringify(value), [product], testSuppliers).products).toEqual([
      { productId: product.id, quantity: '2', unitCost: '1200.50' },
    ]);
  });
  it('rejects incorrect amounts and ambiguous product names', () => {
    const value = { ...receipt, items: [{ name: product.name, quantity: 2, price: 1200, amount: 2000 }] };
    expect(() => parseSupplierReceiptQr(JSON.stringify(value), [product], testSuppliers)).toThrow(/amount does not match/);
    const ambiguous = { ...value, items: [{ ...value.items[0], amount: 2400 }] };
    expect(() => parseSupplierReceiptQr(JSON.stringify(ambiguous), [product, { ...product, id: 'other' }], testSuppliers)).toThrow(/does not match one active catalog item/);
  });
  it('rejects links, unknown suppliers, duplicate products and missing buying prices', () => {
    expect(() => parseSupplierReceiptQr('https://example.com/invoice/123', [product], testSuppliers)).toThrow(/receipt link/);
    expect(() => parseSupplierReceiptQr(JSON.stringify({ ...receipt, supplierName: 'Unknown' }), [product], testSuppliers)).toThrow(/active supplier/);
    expect(() => parseSupplierReceiptQr(JSON.stringify({ ...receipt, items: [receipt.items[0], receipt.items[0]] }), [product], testSuppliers)).toThrow(/appears more than once/);
    expect(() => parseSupplierReceiptQr(JSON.stringify({ ...receipt, items: [{ sku: product.sku, quantity: 1, price: 100 }] }), [product], testSuppliers)).toThrow(/buying price/);
  });
  it('rejects conflicting identifiers and invalid quantities', () => {
    expect(() => parseSupplierReceiptQr(JSON.stringify({ ...receipt, items: [{ sku: product.sku, barcode: 'WRONG', quantity: 2, unitCost: 5 }] }), [product], testSuppliers)).toThrow(/does not match/);
    expect(() => parseSupplierReceiptQr(JSON.stringify({ ...receipt, items: [{ sku: product.sku, quantity: 1.5, unitCost: 5 }] }), [product], testSuppliers)).toThrow(/whole number/);
  });
});
