import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, expect, it } from 'vitest';
import StockReceiptProducts, { type StockReceiptProduct } from '../components/StockReceiptProducts';
import { testProducts } from './fixtures';

afterEach(() => cleanup());

it('opens product search, selects a product, and returns focus when closed', async () => {
  const user = userEvent.setup();
  function Example() {
    const [lines, setLines] = useState<StockReceiptProduct[]>([]);
    return <StockReceiptProducts products={testProducts} value={lines} currencyCode="KES" disabled={false} onChange={setLines} />;
  }
  render(<Example />);
  const trigger = screen.getByRole('button', { name: /Search products by name/ });
  await user.click(trigger);
  const dialog = screen.getByRole('dialog', { name: 'Search products' });
  expect(within(dialog).getByRole('searchbox', { name: 'Search products' })).toHaveFocus();
  await user.click(within(dialog).getByRole('checkbox', { name: /Select Oxford Shirt/ }));
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog', { name: 'Search products' })).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
  expect(screen.getByRole('table', { name: 'Selected stock products' })).toBeInTheDocument();
  expect(screen.getByLabelText('Quantity')).toBeInTheDocument();
  expect(screen.getByLabelText('Unit Cost')).toHaveValue(1200);
});
