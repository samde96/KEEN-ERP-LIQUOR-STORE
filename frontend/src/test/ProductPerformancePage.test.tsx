import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ProductPerformancePage from '../components/ProductPerformancePage';
import { getInventory, getProducts, getSales } from '../services/api';
import { getSaleReversals } from '../services/posOperations';
import { usePlatform } from '../platform/PlatformContext';
import { canAccessPath } from '../platform/appRegistry';
import type { Sale } from '../data/types';
import { testBranches, testOrganization, testProducts, testUser } from './fixtures';

vi.mock('../services/api', () => ({ getProducts: vi.fn(), getInventory: vi.fn(), getSales: vi.fn() }));
vi.mock('../services/posOperations', () => ({ getSaleReversals: vi.fn() }));
vi.mock('../platform/PlatformContext', () => ({ usePlatform: vi.fn() }));
vi.mock('../hooks/useOffline', () => ({ default: () => ({ connected: true }) }));

afterEach(() => cleanup());
beforeEach(() => { vi.clearAllMocks(); });

it('ranks active products by units or sales and excludes reversals and other locations', async () => {
  const user = userEvent.setup();
  const a = { ...testProducts[0], id: 'a', name: 'Gin', sku: 'GIN' };
  const b = { ...testProducts[0], id: 'b', name: 'Whisky', sku: 'WHISKY' };
  const c = { ...testProducts[0], id: 'c', name: 'Vodka', sku: 'VODKA' };
  const sale = (id: string, branchId: string, productId: string, quantity: number, lineTotal: number): Sale => ({
    id, saleNumber: id, branchId, branchName: 'Shop', status: 'COMPLETED', soldAt: '2026-12-10T12:00:00Z',
    subtotalAmount: lineTotal, discountAmount: 0, taxAmount: 0, totalAmount: lineTotal, payments: [],
    lines: [{ productId, productName: productId, sku: productId, categoryName: 'Spirits', quantity, unitPrice: lineTotal / quantity, lineTotal }],
  });
  vi.mocked(usePlatform).mockReturnValue({ branchId: testBranches[0].id, selectedBranch: testBranches[0] } as ReturnType<typeof usePlatform>);
  vi.mocked(getProducts).mockResolvedValue([a, b, c]);
  vi.mocked(getInventory).mockResolvedValue([]);
  vi.mocked(getSales).mockResolvedValue([
    sale('one', testBranches[0].id, 'a', 2, 200), sale('two', testBranches[0].id, 'b', 1, 300),
    sale('reversed', testBranches[0].id, 'c', 20, 2000), sale('other', 'other-branch', 'c', 30, 3000),
  ]);
  vi.mocked(getSaleReversals).mockResolvedValue([{ id: 'rev', sale_id: 'reversed', kind: 'REFUND', amount: 2000, reason: '', created_at: '' }]);
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ProductPerformancePage organization={testOrganization} /></QueryClientProvider>);
  fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-01' } });
  fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-31' } });
  const table = await screen.findByRole('table', { name: 'Product performance' });
  const names = () => within(table).getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell')[0].textContent);
  expect(names()).toEqual(['Gin', 'Whisky', 'Vodka']);
  expect(within(table).getAllByText('Not stocked', { selector: 'td' })).toHaveLength(3);
  await user.selectOptions(screen.getByLabelText('Ranking'), 'least');
  expect(names()).toEqual(['Vodka', 'Whisky', 'Gin']);
  await user.selectOptions(screen.getByLabelText('Ranking'), 'best');
  await user.selectOptions(screen.getByLabelText('Rank by'), 'sales');
  expect(names()).toEqual(['Whisky', 'Gin', 'Vodka']);
  expect(canAccessPath({ ...testUser, roleKeys: ['STAFF'], permissionCodes: ['inventory:adjust'] }, '/product-performance')).toBe(false);
});
