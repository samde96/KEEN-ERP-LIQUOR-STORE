import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import AuditLogPage from '../components/AuditLogPage';
import { requestJson } from '../services/api';

vi.mock('../platform/PlatformContext', () => ({ usePlatform: () => ({ branches: [{ id: 'b1', name: 'Main Store' }] }) }));
vi.mock('../services/api', () => ({ requestJson: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it('loads audit activity, applies filters and opens recorded details', async () => {
  const api = vi.mocked(requestJson);
  api.mockResolvedValue({ total: 1, stockChanges: 1, sales: 0, failures: 0, page: 0, pageSize: 50, events: [{ id: 'event-1', actorName: 'Alice', action: 'STOCK_RECEIVED', targetType: 'STOCK_INTAKE', branchName: 'Main Store', outcome: 'SUCCESS', createdAt: '2026-12-29T08:00:00Z', metadataJson: '{"product":"Gin","quantity":4}' }] });
  const user = userEvent.setup();
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AuditLogPage /></QueryClientProvider>);
  expect(await screen.findByText('Alice')).toBeInTheDocument();
  expect(screen.getByText('1 matching event · newest first')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Details' }));
  expect(within(screen.getByRole('dialog')).getByText('Gin')).toBeInTheDocument();
  await user.click(screen.getAllByRole('button', { name: 'Close' })[0]);
  await user.type(screen.getByPlaceholderText('Search activity'), 'Gin');
  await user.selectOptions(screen.getByLabelText('Location'), 'b1');
  await user.selectOptions(screen.getByLabelText('Outcome'), 'SUCCESS');
  await user.selectOptions(screen.getByLabelText('Role at time of activity'), 'ADMIN');
  await user.click(screen.getByRole('button', { name: /Apply filters/ }));
  await waitFor(() => expect(api).toHaveBeenCalledWith(expect.stringContaining('query=Gin')));
  expect(api).toHaveBeenLastCalledWith(expect.stringContaining('branchId=b1'));
  expect(api).toHaveBeenLastCalledWith(expect.stringContaining('outcome=SUCCESS'));
  expect(api).toHaveBeenLastCalledWith(expect.stringContaining('role=ADMIN'));
});
