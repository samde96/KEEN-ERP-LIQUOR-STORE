import { useLegacyOperationFixtures } from './legacyOperationFixtures';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '../App';
import { testBranches, testInventory, testOrganization, testProducts, testUser } from './fixtures';
import type { MpesaPayment } from '../services/mpesa';
import type { SaleRequest } from '../data/types';

let transaction: MpesaPayment | undefined;
let pushes: { key: string; phoneNumber: string; sale: SaleRequest }[];
let completed: { key: string; sale: SaleRequest }[];
let configFails: boolean;
let tillEnabled: boolean;
let tillSaleFailsOnce: boolean;
const storageKey = `keen:mpesa:${testOrganization.id}:${testUser.userId}:${testBranches[0].id}`;
const reply = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
function open() {
  window.history.pushState({}, '', '/pos');
  render(<App />);
}
beforeEach(() => {
  useLegacyOperationFixtures();
  transaction = undefined;
  pushes = [];
  completed = [];
  configFails = false;
  tillEnabled = false;
  tillSaleFailsOnce = false;
  localStorage.clear();
  document.cookie = 'XSRF-TOKEN=test-token; path=/';
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input), 'http://localhost').pathname;
      const records: Record<string, unknown> = {
        '/api/v1/me': testUser,
        '/api/v1/organization/current': testOrganization,
        '/api/v1/branches': testBranches,
        '/api/v1/catalog/products': testProducts.map((product, index) => index === 0 ? { ...product, barcode: '1234567890123' } : product),
        '/api/v1/inventory': testInventory.length
          ? testInventory
          : [
              {
                id: 'stock',
                branchId: testBranches[0].id,
                productId: testProducts[0].id,
                quantityOnHand: 10,
                quantityAvailable: 10,
              },
            ],
        '/api/v1/sales': [],
        '/api/v1/sale-reversals': [],
      };
      if (path === '/api/v1/mpesa/till/config') return reply({ enabled: tillEnabled });
      if (path === '/api/v1/mpesa/till/payments') return reply([
        { id: 'a', receiptNumber: 'CUSTOMER001', amount: 3248, payerMask: '***126', paidAt: '2026-12-30T12:00:00Z' },
        { id: 'b', receiptNumber: 'CUSTOMER002', amount: 3248, payerMask: '***789', paidAt: '2026-12-30T12:00:01Z' },
        { id: 'c', receiptNumber: 'MISMATCH03', amount: 2000, payerMask: '***456', paidAt: '2026-12-30T12:00:02Z' },
        { id: 'd', receiptNumber: 'REVIEW0001', amount: 3248, payerMask: '***999', paidAt: '2026-12-30T12:00:03Z', reviewRequired: true },
      ]);
      if (path === '/api/v1/mpesa/config')
        return configFails ? reply({ detail: 'Unavailable' }, 503) : reply({ enabled: true });
      if (path.startsWith('/api/v1/mpesa/transactions/by-key/'))
        return transaction ? reply(transaction) : reply({ detail: 'Payment not found' }, 404);
      if (path === '/api/v1/mpesa/stkpush') {
        pushes.push({
          key: new Headers(init?.headers).get('Idempotency-Key') ?? '',
          ...JSON.parse(String(init?.body)),
        });
        transaction = {
          id: 'transaction-1',
          status: 'PENDING',
          phoneMask: '254***5678',
          amount: 3248,
          message: 'Enter your M-Pesa PIN on your phone',
          createdAt: new Date().toISOString(),
        };
        return reply(transaction, 202);
      }
      if (path === '/api/v1/sales' && init?.method === 'POST') {
        if (tillSaleFailsOnce) { tillSaleFailsOnce = false; throw new TypeError('Connection lost'); }
        const sale: SaleRequest = JSON.parse(String(init.body));
        completed.push({ key: new Headers(init.headers).get('Idempotency-Key') ?? '', sale });
        return reply(
          {
            id: 'sale-mpesa',
            saleNumber: 'MPESA-001',
            branchId: testBranches[0].id,
            branchName: testBranches[0].name,
            customerName: '',
            subtotalAmount: 2800,
            discountAmount: 0,
            taxAmount: 448,
            totalAmount: 3248,
            status: 'COMPLETED',
            soldAt: new Date().toISOString(),
            lines: [
              {
                ...testProducts[0],
                productId: testProducts[0].id,
                productName: testProducts[0].name,
                quantity: 1,
                lineTotal: 2800,
              },
            ],
            payments: sale.payments?.map((p, i) => ({
              ...p,
              id: 'payment-' + i,
              status: 'SETTLED',
              reference: p.paymentReference,
            })),
          },
          201,
        );
      }
      if (path in records) return reply(records[path]);
      throw new Error('Unexpected API request ' + path);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  window.history.pushState({}, '', '/');
});

async function checkout(split = false) {
  const user = userEvent.setup();
  open();
  await user.click(await screen.findByRole('button', { name: /Oxford Shirt/i }));
  await user.click(screen.getByRole('button', { name: /Pay KSh 3,248/i }));
  if (split) {
    await user.click(screen.getByRole('button', { name: 'Split Payment' }));
    await user.type(screen.getByLabelText('Payment 1 amount'), '1248');
  } else await user.selectOptions(screen.getByLabelText('Payment method'), 'MPESA');
  await user.type(await screen.findByLabelText('Customer M-Pesa phone number'), '0712345678');
  return user;
}
function succeed() {
  transaction = {
    ...transaction!,
    status: 'SUCCEEDED',
    receiptNumber: 'TESTMPESA01',
    message: 'Payment confirmed',
  };
}

it('sends one STK request, waits for verification, and binds the verified receipt to the sale', async () => {
  const user = await checkout();
  expect(screen.getByRole('button', { name: /Complete Sale/ })).toBeDisabled();
  await user.dblClick(screen.getByRole('button', { name: 'Send STK Push' }));
  await screen.findByText('Enter your M-Pesa PIN on your phone');
  expect(pushes).toHaveLength(1);
  expect(completed).toHaveLength(0);
  expect(screen.getByLabelText('Payment method')).toBeDisabled();
  expect(localStorage.getItem(storageKey)).not.toContain('0712345678');
  succeed();
  await screen.findByText('Receipt: TESTMPESA01', {}, { timeout: 4000 });
  await user.click(screen.getByRole('button', { name: /Complete Sale/ }));
  await screen.findByText('Sale MPESA-001 recorded.');
  expect(completed[0].key).toBe(pushes[0].key);
  expect(completed[0].sale.payments?.[0].paymentReference).toBe('TESTMPESA01');
  expect(localStorage.getItem(storageKey)).toBeNull();
});

it('waits for the automatic receipt after a successful status query without requiring manual entry', async () => {
  const user = await checkout();
  await user.click(screen.getByRole('button', { name: 'Send STK Push' }));
  await screen.findByText('Enter your M-Pesa PIN on your phone');
  transaction = { ...transaction!, status: 'PAID_UNCONFIRMED', message: 'Payment received; awaiting verified receipt' };
  expect(await screen.findByText('Payment received, awaiting receipt', {}, { timeout: 5000 })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Complete Sale/ })).toBeDisabled();
  expect(screen.getByText(/Confirmation delayed\?/)).toBeInTheDocument();
  expect(screen.getByLabelText('Transaction code')).not.toBeVisible();
  succeed();
  await screen.findByText('Receipt: TESTMPESA01', {}, { timeout: 5000 });
  await user.click(screen.getByRole('button', { name: /Complete Sale/ }));
  expect(await screen.findByText('Sale MPESA-001 recorded.')).toBeInTheDocument();
  expect(completed[0].sale.payments?.[0].paymentReference).toBe('TESTMPESA01');
}, 30000);

it('restores an unresolved checkout after remounting without sending another prompt', async () => {
  const user = await checkout();
  await user.click(screen.getByRole('button', { name: 'Send STK Push' }));
  await screen.findByText('Enter your M-Pesa PIN on your phone');
  const key = pushes[0].key;
  cleanup();
  open();
  await screen.findByText('Enter your M-Pesa PIN on your phone');
  expect(pushes).toHaveLength(1);
  expect(screen.getByLabelText('Payment method')).toHaveValue('MPESA');
  succeed();
  await screen.findByText('Receipt: TESTMPESA01', {}, { timeout: 4000 });
  await user.click(screen.getByRole('button', { name: /Complete Sale/ }));
  await waitFor(() => expect(completed[0]?.key).toBe(key));
});

it('uses the complete split tender plan when requesting and confirming M-Pesa', async () => {
  const user = await checkout(true);
  await user.click(screen.getByRole('button', { name: 'Send STK Push' }));
  await screen.findByText('Enter your M-Pesa PIN on your phone');
  expect(pushes[0].sale.payments?.map((p) => [p.method, p.amount])).toEqual([
    ['MPESA', 1248],
    ['CASH', 2000],
  ]);
  succeed();
  await screen.findByText('Receipt: TESTMPESA01', {}, { timeout: 4000 });
  await user.click(screen.getByRole('button', { name: /Complete Sale/ }));
  await waitFor(() => expect(completed).toHaveLength(1));
  expect(completed[0].sale.payments?.[1].amount).toBe(2000);
});

it('blocks completion when M-Pesa availability cannot be checked', async () => {
  configFails = true;
  const user = userEvent.setup();
  open();
  await user.click(await screen.findByRole('button', { name: /Oxford Shirt/i }));
  await user.click(screen.getByRole('button', { name: /Pay KSh 3,248/i }));
  await user.selectOptions(screen.getByLabelText('Payment method'), 'MPESA');
  const dialog = screen.getByRole('dialog', { name: 'Payment' });
  await within(dialog).findByText(/STK push requires internet/);
  expect(within(dialog).getByRole('button', { name: /Complete Sale/ })).toBeDisabled();
  expect(pushes).toHaveLength(0);
  expect(completed).toHaveLength(0);
});


it('matches the customer transaction code instead of selecting an equal amount automatically', async () => {
  tillEnabled = true;
  const user = userEvent.setup();
  open();
  await user.click(await screen.findByRole('button', { name: /Oxford Shirt/i }));
  await user.click(screen.getByRole('button', { name: /Pay KSh 3,248/i }));
  await user.selectOptions(screen.getByLabelText('Payment method'), 'MPESA');
  await user.click(await screen.findByLabelText('Customer paid the printed till number'));
  expect(screen.getByRole('button', { name: /Complete Sale/ })).toBeDisabled();
  await screen.findByRole('button', { name: /CUSTOMER001/ });
  await user.type(screen.getByLabelText('Customer transaction code'), 'MISMATCH03');
  expect(await screen.findByText(/does not match the M-Pesa amount due/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Complete Sale/ })).toBeDisabled();
  await user.clear(screen.getByLabelText('Customer transaction code'));
  await user.type(screen.getByLabelText('Customer transaction code'), 'REVIEW0001');
  expect(await screen.findByText(/conflicting notifications/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Complete Sale/ })).toBeDisabled();
  await user.clear(screen.getByLabelText('Customer transaction code'));
  await user.click(await screen.findByRole('button', { name: /CUSTOMER002/ }));
  await waitFor(() => expect(screen.getByRole('button', { name: /Complete Sale/ })).toBeEnabled());
  await user.click(screen.getByRole('button', { name: /Complete Sale/ }));
  await screen.findByText('Sale MPESA-001 recorded.');
  expect(completed[0].sale.payments?.[0].paymentReference).toBe('CUSTOMER002');
  expect(pushes).toHaveLength(0);
  expect(localStorage.getItem(storageKey)).toBeNull();
}, 30000);

it('retains the same till checkout after the server response is lost', async () => {
  tillEnabled = true;
  tillSaleFailsOnce = true;
  const user = userEvent.setup();
  open();
  await user.click(await screen.findByRole('button', { name: /Oxford Shirt/i }));
  await user.click(screen.getByRole('button', { name: /Pay KSh 3,248/i }));
  await user.selectOptions(screen.getByLabelText('Payment method'), 'MPESA');
  await user.click(await screen.findByLabelText('Customer paid the printed till number'));
  await user.click(await screen.findByRole('button', { name: /CUSTOMER001/ }));
  await user.click(screen.getByRole('button', { name: /Complete Sale/ }));
  await within(screen.getByRole('dialog', { name: 'Payment' })).findByText(/server could not confirm this change/i);
  const saved = JSON.parse(localStorage.getItem(storageKey)!);
  expect(saved.flow).toBe('till');
  expect(saved.sale.payments[0].paymentReference).toBe('CUSTOMER001');
  expect(screen.getByLabelText('Payment method')).toBeDisabled();
  await user.click(screen.getByRole('button', { name: /Complete Sale/ }));
  await screen.findByText('Sale MPESA-001 recorded.');
  expect(completed[0].key).toBe(saved.key);
  expect(localStorage.getItem(storageKey)).toBeNull();
}, 30000);

it('adds exact barcode scans to the cart and reports unknown codes', async () => {
  const user = userEvent.setup();
  open();
  const search = await screen.findByLabelText('Search product by name, SKU, category, size, or color');
  await user.type(search, '1234567890123{Enter}');
  expect(screen.getByRole('button', { name: /Pay KSh 3,248/i })).toBeInTheDocument();
  await user.type(search, '1234567890123{Enter}');
  expect(screen.getByRole('button', { name: /Pay KSh 6,496/i })).toBeInTheDocument();
  await user.type(search, '9999999999999{Enter}');
  expect(screen.getByText(/No product found for barcode/)).toBeInTheDocument();
}, 30000);


it('selects single payment methods with numpad shortcuts without intercepting amounts', async () => {
  const user = userEvent.setup();
  open();
  await user.click(await screen.findByRole('button', { name: /Oxford Shirt/i }));
  await user.click(screen.getByRole('button', { name: /Pay KSh 3,248/i }));
  const dialog = screen.getByRole('dialog', { name: 'Payment' });
  const select = within(dialog).getByLabelText('Payment method') as HTMLSelectElement;
  fireEvent.keyDown(dialog, { key: '3', code: 'Numpad3' });
  expect(select.value).toBe('CARD');
  fireEvent.keyDown(dialog, { key: '1', code: 'Numpad1' });
  expect(select.value).toBe('MPESA');
  fireEvent.keyDown(dialog, { key: '2', code: 'Numpad2' });
  expect(select.value).toBe('CASH');
  fireEvent.keyDown(dialog, { key: '3', code: 'Digit3' });
  expect(select.value).toBe('CARD');
  fireEvent.keyDown(dialog, { key: '1', code: 'Digit1' });
  expect(select.value).toBe('MPESA');
  fireEvent.keyDown(dialog, { key: '2', code: 'Digit2' });
  expect(select.value).toBe('CASH');
  const cash = within(dialog).getByLabelText('Cash received');
  fireEvent.keyDown(cash, { key: '3', code: 'Numpad3' });
  expect(select.value).toBe('CASH');
  await user.type(cash, '3248');
  fireEvent.keyDown(dialog, { key: 'Enter', code: 'NumpadEnter' });
  await waitFor(() => expect(completed).toHaveLength(1));
  expect(completed[0].sale.payments?.[0].method).toBe('CASH');
}, 30000);
