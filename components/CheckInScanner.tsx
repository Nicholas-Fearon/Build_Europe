'use client';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import jsQR from 'jsqr';
import { formatDateTime } from '@/lib/format';

type Result = { result: 'ok' | 'already' | 'void' | 'invalid' | 'error'; attendee_name?: string; tier_name?: string; checked_in_at?: string; error?: string };
type Match = { id: string; attendee_name: string; attendee_email: string; tier_name: string; status: string; checked_in_at: string | null };
type Detector = { detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]> };
declare global { interface Window { BarcodeDetector?: new (options: { formats: string[] }) => Detector } }

async function post(body: object) {
  const response = await fetch('/api/admin/check-in', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'Check-in is unavailable.');
  return result;
}

const labels: Record<Result['result'], { title: string; className: string }> = {
  ok: { title: 'Valid — admit', className: 'checkin-ok' },
  already: { title: 'Already checked in', className: 'checkin-warn' },
  void: { title: 'Ticket is void', className: 'checkin-bad' },
  invalid: { title: 'Not a valid ticket', className: 'checkin-bad' },
  error: { title: 'Could not check', className: 'checkin-bad' },
};

export default function CheckInScanner({ email }: { email: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const busy = useRef(false);
  const last = useRef({ value: '', at: 0 });
  const [scanning, setScanning] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [matches, setMatches] = useState<Match[]>([]);

  const check = useCallback(async (body: object) => {
    busy.current = true;
    try { setResult(await post(body)); }
    catch (error) { setResult({ result: 'error', error: error instanceof Error ? error.message : undefined }); }
    finally { busy.current = false; }
  }, []);

  const stop = useCallback(() => { stream.current?.getTracks().forEach(track => track.stop()); stream.current = null; setScanning(false); }, []);
  useEffect(() => stop, [stop]);

  async function start() {
    setCameraError('');
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      if (!video.current) return;
      video.current.srcObject = stream.current;
      await video.current.play();
      setScanning(true);
      const detector = window.BarcodeDetector ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null;
      const loop = async () => {
        if (!stream.current || !video.current || !canvas.current) return;
        if (!busy.current && video.current.readyState >= 2) {
          let value: string | null = null;
          if (detector) value = (await detector.detect(video.current).catch(() => []))[0]?.rawValue || null;
          else {
            const { videoWidth: width, videoHeight: height } = video.current;
            const context = canvas.current.getContext('2d', { willReadFrequently: true });
            canvas.current.width = width; canvas.current.height = height;
            context?.drawImage(video.current, 0, 0, width, height);
            const image = context?.getImageData(0, 0, width, height);
            value = image ? jsQR(image.data, width, height, { inversionAttempts: 'dontInvert' })?.data || null : null;
          }
          // Ignore the same code held in front of the camera for a few seconds.
          if (value && (value !== last.current.value || Date.now() - last.current.at > 4000)) {
            last.current = { value, at: Date.now() };
            await check({ scan: value });
          }
        }
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    } catch { setCameraError('Camera unavailable. Allow camera access for this site, or use the manual search below.'); stop(); }
  }

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = new FormData(event.currentTarget).get('search');
    try { setMatches((await post({ search: query })).records || []); }
    catch (error) { setResult({ result: 'error', error: error instanceof Error ? error.message : undefined }); }
  }

  const label = result ? labels[result.result] : null;
  return <section className="section-pad admin-dashboard checkin">
    <div className="admin-heading"><div><p className="eyebrow">BUILD EUROPE / DOOR CHECK-IN</p><h1 className="page-title">Scan tickets.</h1><p className="admin-account">Signed in as {email}</p></div>
      <div className="admin-actions"><a className="admin-secondary" href="/admin/tickets">Tickets ↗</a></div></div>
    {result && label && <div className={`checkin-result ${label.className}`} role="status" aria-live="assertive">
      <strong>{label.title}</strong>
      {result.attendee_name && <span>{result.attendee_name} · {result.tier_name}</span>}
      {result.result === 'already' && result.checked_in_at && <span>Checked in at {formatDateTime(result.checked_in_at)}</span>}
      {result.error && <span>{result.error}</span>}
    </div>}
    <div className="checkin-camera">
      <video ref={video} playsInline muted hidden={!scanning}/>
      <canvas ref={canvas} hidden/>
      {scanning ? <button className="admin-secondary" onClick={stop}>Stop camera</button> : <button className="button dark" onClick={start}>Start camera scanner ↗</button>}
      {cameraError && <p className="error" role="alert">{cameraError}</p>}
    </div>
    <form className="admin-search-form" onSubmit={search}><div className="admin-toolbar"><label>Manual search<input type="search" name="search" maxLength={150} placeholder="Attendee name, email or ticket reference"/></label><button className="button dark">Search ↗</button></div></form>
    {matches.length > 0 && <div className="admin-table-wrap"><table className="admin-table"><tbody>{matches.map(match => <tr key={match.id}>
      <td><strong>{match.attendee_name}</strong><span>{match.attendee_email}</span></td><td>{match.tier_name}<span>Ref {match.id.slice(0, 8).toUpperCase()}</span></td>
      <td>{match.status === 'void' ? 'Void' : match.checked_in_at ? `In at ${formatDateTime(match.checked_in_at)}` : 'Not checked in'}</td>
      <td>{match.status === 'issued' && !match.checked_in_at && <button className="admin-view" onClick={async () => { await check({ ticket_id: match.id }); setMatches([]); }}>Check in ↗</button>}</td></tr>)}</tbody></table></div>}
  </section>;
}
