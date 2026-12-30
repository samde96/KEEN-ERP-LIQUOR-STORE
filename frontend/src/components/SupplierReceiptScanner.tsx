import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import './supplierReceiptScanner.css';

type QrDetection = { rawValue?: string };
type QrDetector = { detect: (source: CanvasImageSource) => Promise<QrDetection[]> };
type QrDetectorConstructor = new (options: { formats: string[] }) => QrDetector;
function detector() {
  const Constructor = (globalThis as typeof globalThis & { BarcodeDetector?: QrDetectorConstructor }).BarcodeDetector;
  if (!Constructor) throw new Error('QR scanning is unavailable in this browser. Paste itemized receipt data below.');
  return new Constructor({ formats: ['qr_code'] });
}

export default function SupplierReceiptScanner({ disabled, onImport }: { disabled: boolean; onImport: (raw: string) => void }) {
  const [open, setOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [decoding, setDecoding] = useState(false);
  const [raw, setRaw] = useState('');
  const [error, setError] = useState('');
  const [cameraStatus, setCameraStatus] = useState('');
  const [receiptLink, setReceiptLink] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const photoRequest = useRef(0);
  useEffect(() => () => { photoRequest.current += 1; }, []);
  const importRef = useRef(onImport);
  importRef.current = onImport;

  function read(value: string) {
    try {
      let supplierReceipt: URL | undefined;
      try { supplierReceipt = new URL(value.trim()); } catch { /* Itemized data is handled below. */ }
      if (supplierReceipt?.protocol === 'https:' && supplierReceipt.hostname === 'mwalimucosmetics.com' &&
          !supplierReceipt.username && !supplierReceipt.password && !supplierReceipt.port &&
          /^\/r\/[A-Za-z0-9_-]{1,128}$/.test(supplierReceipt.pathname) && !supplierReceipt.search && !supplierReceipt.hash) {
        setReceiptLink(supplierReceipt.href);
        setError('');
        setScanning(false);
        return;
      }
      setReceiptLink('');
      importRef.current(value);
      setRaw(''); setError(''); setScanning(false); setOpen(false);
    } catch (caught) {
      setScanning(false);
      setError(caught instanceof Error ? caught.message : 'Unable to read receipt.');
    }
  }
  const readRef = useRef(read);
  readRef.current = read;

  useEffect(() => {
    if (!scanning) return;
    let stopped = false;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function start() {
      try {
        const reader = detector();
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access is unavailable. Use HTTPS or localhost and allow camera access.');
        setCameraStatus('Starting camera...');
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        if (stopped) { stream.getTracks().forEach((track) => track.stop()); return; }
        const element = video.current;
        if (!element) { stream.getTracks().forEach((track) => track.stop()); return; }
        element.srcObject = stream;
        await element.play();
        if (stopped) return;
        setCameraStatus('Point the camera at the receipt QR code.');
        const scan = async () => {
          if (stopped) return;
          try {
            const matches = await reader.detect(element);
            if (stopped) return;
            const value = matches.find((match) => match.rawValue)?.rawValue;
            if (value) { readRef.current(value); return; }
          } catch { /* Wait for the next complete camera frame. */ }
          if (!stopped) timer = setTimeout(scan, 250);
        };
        void scan();
      } catch (caught) {
        if (!stopped) {
          setScanning(false);
          setError(caught instanceof Error ? caught.message : 'Camera could not be started.');
        }
      }
    }
    void start();
    return () => { stopped = true; if (timer) clearTimeout(timer); stream?.getTracks().forEach((track) => track.stop()); if (video.current) video.current.srcObject = null; };
  }, [scanning]);

  async function scanPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError(''); setDecoding(true); setScanning(false);
    const request = ++photoRequest.current;
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('Choose an image smaller than 10 MB.');
      const reader = detector();
      const image = await createImageBitmap(file);
      try {
        if (request !== photoRequest.current) return;
        const result = await reader.detect(image);
        if (request !== photoRequest.current) return;
        const value = result.find((match) => match.rawValue)?.rawValue;
        if (!value) throw new Error('No QR code was found in the image.');
        read(value);
      } finally { image.close(); }
    } catch (caught) { if (request === photoRequest.current) setError(caught instanceof Error ? caught.message : 'Unable to read the image.'); }
    finally { if (request === photoRequest.current) setDecoding(false); }
  }

  return <section className="supplier-qr-card wide-field" aria-label="Supplier receipt QR">
    <div className="supplier-qr-heading"><span className="supplier-qr-icon"><i className="bi bi-qr-code-scan" aria-hidden="true" /></span><div><strong>Scan supplier receipt QR</strong><small>Review imported products before posting.</small></div><button className="secondary-action compact-action" type="button" disabled={disabled} aria-expanded={open} onClick={() => { if (open) { photoRequest.current += 1; setDecoding(false); } setOpen(!open); setScanning(false); setError(''); setReceiptLink(''); }}><i className="bi bi-camera" aria-hidden="true" />{open ? 'Close scanner' : 'Scan QR'}</button></div>
    {open && <div className="supplier-qr-content">
      <p className="supplier-qr-hint">Itemized QR codes can be imported directly. Supported supplier receipt links can be opened for review.</p>
      {scanning && <div className="supplier-qr-camera"><video ref={video} muted playsInline aria-label="QR camera preview" /><span className="supplier-qr-frame" aria-hidden="true" /><p role="status">{cameraStatus}</p></div>}
      <div className="supplier-qr-actions"><button className="secondary-action compact-action" type="button" disabled={disabled || decoding} onClick={() => { setError(''); setScanning(!scanning); }}>{scanning ? 'Stop camera' : 'Start camera'}</button><label className="secondary-action compact-action product-image-upload-button"><i className="bi bi-image" aria-hidden="true" />{decoding ? 'Reading...' : 'Scan from photo'}<input type="file" accept="image/*" aria-label="Scan QR from photo" disabled={disabled || decoding} onChange={scanPhoto} /></label></div>
      <label className="field-stack"><span>Or paste scanned QR contents</span><textarea value={raw} onChange={(event) => setRaw(event.target.value)} rows={3} placeholder="Paste itemized receipt data" /></label>
      {receiptLink && <div className="supplier-qr-link" role="status"><p>This QR opens a supplier receipt. Its product lines must be retrieved from the receipt before they can be imported.</p><a className="secondary-action compact-action" href={receiptLink} target="_blank" rel="noopener noreferrer">Open supplier receipt <i className="bi bi-box-arrow-up-right" aria-hidden="true" /></a></div>}
      {error && <p className="message-banner error" role="alert">{error}</p>}
      <div><button className="secondary-action compact-action" type="button" disabled={disabled || !raw.trim()} onClick={() => { setError(''); read(raw); }}>Read receipt</button></div>
    </div>}
  </section>;
}
