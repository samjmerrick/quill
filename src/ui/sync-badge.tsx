// Whether this device's notes are up to date with the others. It stays still while you type: sending each change
// takes well under a second, so it only says "Saving…" when changes have waited longer than SLOW.
import { useEffect, useState } from 'preact/hooks';
import type { Session } from '../lib/session';
import { Cloud, CloudOff } from './icons';

const SLOW = 4000;

export function SyncBadge({ s, text }: { s: Session; text?: boolean }) {
  const st = s.sync.status;
  const since = s.sync.unsentSince;
  const [, tick] = useState(0);
  const late = st === 'synced' && since > 0 && Date.now() - since > SLOW;
  useEffect(() => { // look again once a change could have become late
    if (st !== 'synced' || !since || late) return;
    const t = setTimeout(() => tick((n) => n + 1), SLOW - (Date.now() - since) + 50);
    return () => clearTimeout(t);
  }, [st, since, late]);
  const short = st === 'offline' ? 'Offline' : st === 'connecting' ? 'Connecting…' : late ? 'Saving…' : 'Synced';
  const label = st === 'offline'
    ? (s.sync.unsent ? 'Offline: changes are kept on this device and sync when you’re back online' : 'Offline')
    : short;
  return (
    <span class={`sync ${st}${late ? ' late' : ''}`} title={label} aria-label={label} role="status">
      {st === 'offline' ? <CloudOff /> : <Cloud />}
      {text && <span class="sync-text ell">{st === 'offline' && s.sync.unsent ? 'Offline · saved here' : short}</span>}
    </span>
  );
}
