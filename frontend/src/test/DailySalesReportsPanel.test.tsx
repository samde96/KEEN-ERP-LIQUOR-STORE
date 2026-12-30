import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import DailySalesReportsPanel from '../components/DailySalesReportsPanel';
import { getCurrentUser } from '../services/api';
import { generateDailyReport, getDailyReports, resendDailyReport } from '../services/posOperations';
import { testBranches, testUser } from './fixtures';

vi.mock('../services/api', () => ({ getCurrentUser: vi.fn() }));
vi.mock('../services/posOperations', () => ({ getDailyReports: vi.fn(), generateDailyReport: vi.fn(), resendDailyReport: vi.fn() }));

afterEach(() => cleanup());

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getCurrentUser).mockResolvedValue(testUser);
  vi.mocked(getDailyReports).mockResolvedValue([]);
  vi.mocked(resendDailyReport).mockResolvedValue(undefined);
});

it('generates and resends a shop summary using the selected date', async () => {
  const user = userEvent.setup();
  const report = {
    id: 'report-1', branchId: testBranches[0].id, branchName: testBranches[0].name,
    businessDate: '2026-12-01', timeZone: 'Africa/Nairobi', fromInclusive: '', toExclusive: '',
    currencyCode: 'KES', transactions: 1, grossSales: 100, discounts: 0, tax: 0,
    refunds: 0, refundTransactions: 0, cancellations: 0, cancelledTransactions: 0,
    netSales: 100, totalRevenue: 100, payments: { CASH: 100 }, itemsSold: 1,
    topVariants: [], parentProducts: [], cashiers: [],
  };
  vi.mocked(generateDailyReport).mockResolvedValue(report);
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <DailySalesReportsPanel branches={testBranches} timeZone="Africa/Nairobi" />
  </QueryClientProvider>);
  await user.click(screen.getByText(/Daily sales summaries/));
  const date = screen.getByLabelText('Summary date');
  await user.clear(date);
  await user.type(date, '2026-12-01');
  await user.click(await screen.findByRole('button', { name: 'Generate selected date' }));
  expect(await screen.findByRole('heading', { name: /2026-12-01/ })).toBeInTheDocument();
  expect(generateDailyReport).toHaveBeenCalledWith(testBranches[0].id, '2026-12-01');
  await user.click(screen.getByRole('button', { name: 'Resend this summary' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Summary queued');
  expect(resendDailyReport).toHaveBeenCalledWith('report-1', expect.any(String));
});

it('does not request summaries for warehouses or inactive shops', async () => {
  const user = userEvent.setup();
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <DailySalesReportsPanel branches={[{ ...testBranches[0], branchType: 'WAREHOUSE' }, { ...testBranches[0], id: 'inactive', status: 'INACTIVE' }]} timeZone="Africa/Nairobi" />
  </QueryClientProvider>);
  await user.click(screen.getByText(/Daily sales summaries/));
  expect(screen.getByText('No active shops available.')).toBeInTheDocument();
  expect(getDailyReports).not.toHaveBeenCalled();
  expect(within(screen.getByLabelText('Summary shop')).getByRole('option')).toHaveTextContent('No active shops available');
});
