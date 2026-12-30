import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import SupplierReceiptScanner from '../components/SupplierReceiptScanner';

const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); if (originalMediaDevices) Object.defineProperty(navigator, 'mediaDevices', originalMediaDevices); else delete (navigator as { mediaDevices?: MediaDevices }).mediaDevices; });

it('reads pasted receipt data without starting the camera', async () => {
  const user = userEvent.setup();
  const onImport = vi.fn();
  render(<SupplierReceiptScanner disabled={false} onImport={onImport} />);
  await user.click(screen.getByRole('button', { name: 'Scan QR' }));
  await user.type(screen.getByLabelText('Or paste scanned QR contents'), 'invoice data');
  await user.click(screen.getByRole('button', { name: 'Read receipt' }));
  expect(onImport).toHaveBeenCalledWith('invoice data');
  expect(screen.queryByRole('button', { name: 'Start camera' })).not.toBeInTheDocument();
});

it('detects a camera QR and releases the camera after reading', async () => {
  const user = userEvent.setup();
  const onImport = vi.fn();
  const stop = vi.fn();
  const getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [{ stop }] });
  vi.stubGlobal('BarcodeDetector', class { async detect() { return [{ rawValue: 'itemized receipt' }]; } });
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  render(<SupplierReceiptScanner disabled={false} onImport={onImport} />);
  await user.click(screen.getByRole('button', { name: 'Scan QR' }));
  await user.click(screen.getByRole('button', { name: 'Start camera' }));
  await waitFor(() => expect(onImport).toHaveBeenCalledWith('itemized receipt'));
  await waitFor(() => expect(stop).toHaveBeenCalled());
  expect(getUserMedia).toHaveBeenCalledOnce();
});

it('recognizes a supplier receipt link without posting or importing', async () => {
  const user = userEvent.setup();
  const onImport = vi.fn();
  render(<SupplierReceiptScanner disabled={false} onImport={onImport} />);
  await user.click(screen.getByRole('button', { name: 'Scan QR' }));
  await user.type(screen.getByLabelText('Or paste scanned QR contents'), 'https://mwalimucosmetics.com/r/example_token');
  await user.click(screen.getByRole('button', { name: 'Read receipt' }));
  expect(screen.getByRole('link', { name: 'Open supplier receipt' })).toHaveAttribute('href', 'https://mwalimucosmetics.com/r/example_token');
  expect(onImport).not.toHaveBeenCalled();
});

it('reads a QR from an image and closes the decoded bitmap', async () => {
  const user = userEvent.setup();
  const onImport = vi.fn();
  const close = vi.fn();
  vi.stubGlobal('BarcodeDetector', class { async detect() { return [{ rawValue: 'photo receipt' }]; } });
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ close }));
  render(<SupplierReceiptScanner disabled={false} onImport={onImport} />);
  await user.click(screen.getByRole('button', { name: 'Scan QR' }));
  await user.upload(screen.getByLabelText('Scan QR from photo'), new File(['image'], 'receipt.png', { type: 'image/png' }));
  await waitFor(() => expect(onImport).toHaveBeenCalledWith('photo receipt'));
  expect(close).toHaveBeenCalled();
});

it('reports unsupported browsers and leaves paste available', async () => {
  const user = userEvent.setup();
  vi.stubGlobal('BarcodeDetector', undefined);
  render(<SupplierReceiptScanner disabled={false} onImport={vi.fn()} />);
  await user.click(screen.getByRole('button', { name: 'Scan QR' }));
  await user.click(screen.getByRole('button', { name: 'Start camera' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('QR scanning is unavailable');
  expect(screen.getByLabelText('Or paste scanned QR contents')).toBeInTheDocument();
});
