import type { Product, Supplier } from '../data/types';
import type { StockReceiptProduct } from '../components/StockReceiptProducts';

export type ScannedReceipt = {
  supplierName: string;
  referenceNumber: string;
  products: StockReceiptProduct[];
};

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}
function text(value: unknown) { return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''; }
function normalized(value: string) { return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase(); }

function moneyText(value: unknown) {
  const input = text(value);
  return /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(input) ? input.replaceAll(',', '') : '';
}
function cents(value: string) {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

/** Accept itemized JSON only. QR links, payment codes and unrecognized invoice formats are not fetched or guessed. */
export function parseSupplierReceiptQr(raw: string, products: Product[], suppliers: Supplier[]): ScannedReceipt {
  if (!raw.trim() || raw.length > 100_000) throw new Error('The QR code is empty or too large.');
  if (/^https?:\/\//i.test(raw.trim()))
    throw new Error('This QR contains a receipt link, not itemized product data. The supplier format must be connected before it can be imported.');
  let decoded: unknown;
  try { decoded = JSON.parse(raw); } catch { throw new Error('This QR code does not contain supported itemized receipt data.'); }
  const receipt = object(decoded);
  if (!receipt) throw new Error('This QR code does not contain supported itemized receipt data.');
  const entries = receipt.items ?? receipt.lines ?? receipt.products;
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > 500)
    throw new Error('The QR receipt must contain 1 to 500 item lines.');
  const supplierField = receipt.supplierName ?? receipt.supplier;
  const supplierText = text(object(supplierField)?.name ?? supplierField);
  const supplierMatches = suppliers.filter((supplier) => supplier.status === 'ACTIVE' &&
    [supplier.name, supplier.supplierCode].some((value) => value && normalized(value) === normalized(supplierText)));
  if (supplierMatches.length !== 1) throw new Error('The receipt supplier must match one active supplier.');
  const referenceNumber = text(receipt.referenceNumber ?? receipt.invoiceNumber ?? receipt.reference);
  if (referenceNumber.length > 80) throw new Error('The receipt reference is longer than 80 characters.');
  const seen = new Set<string>();
  const matched = entries.map((entry, index): StockReceiptProduct => {
    const row = object(entry);
    if (!row) throw new Error(`Line ${index + 1}: invalid product details.`);
    const id = text(row.productId), sku = text(row.sku), barcode = text(row.barcode);
    const name = text(row.productName ?? row.name);
    if (!id && !sku && !barcode && !name) throw new Error(`Line ${index + 1}: product name, ID, SKU or barcode is required.`);
    const matches = products.filter((product) => product.status === 'ACTIVE' && product.productType !== 'VARIABLE' && product.sellable !== false &&
      (!id || product.id === id) && (!sku || normalized(product.sku) === normalized(sku)) &&
      (!barcode || normalized(product.barcode ?? '') === normalized(barcode)) &&
      (!name || normalized(product.name) === normalized(name)));
    if (matches.length !== 1) throw new Error(`Line ${index + 1}: product does not match one active catalog item.`);
    const product = matches[0];
    if (seen.has(product.id)) throw new Error(`Line ${index + 1}: product appears more than once.`);
    seen.add(product.id);
    const quantity = text(row.quantity ?? row.qty);
    const explicitCost = row.unitCost ?? row.unit_cost ?? row.buyingPrice;
    const amountValue = row.amount ?? row.lineTotal;
    // An ambiguous "price" is accepted only when the receipt also supplies a verifiable line amount.
    const cost = moneyText(explicitCost ?? (amountValue == null ? undefined : row.unitPrice ?? row.price));
    if (!/^\d+$/.test(quantity) || !Number.isSafeInteger(Number(quantity)) || Number(quantity) < 1 || Number(quantity) > 2147483647)
      throw new Error(`Line ${index + 1}: quantity must be a positive whole number.`);
    if (!cost || !Number.isFinite(Number(cost)) || Number(cost) >= 1_000_000_000_000)
      throw new Error(`Line ${index + 1}: a valid buying price is required.`);
    if (amountValue != null) {
      const amount = moneyText(amountValue);
      if (!amount || cents(amount) !== cents(cost) * BigInt(quantity))
        throw new Error(`Line ${index + 1}: amount does not match quantity and buying price.`);
    }
    return { productId: product.id, quantity, unitCost: cost };
  });
  return { supplierName: supplierMatches[0].name, referenceNumber, products: matched };
}
