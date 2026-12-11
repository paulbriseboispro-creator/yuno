/**
 * Recherche (partout : un nom, un numéro de table, un téléphone) et scan d'un QR.
 * Le scan ne fait RIEN entrer : la porte reste au videur. Il dit qui est la personne, sa table et « 6/8 entrés »,
 * et ouvre la table. QR d'une table (`/q/<jeton>`) → la table ; QR d'un invité ou de la réservation → sa table.
 */
import { useMemo, useState } from 'react';
import { ArrowLeft, Camera, QrCode, Search, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Scanner, type ScannedCode } from '@/lib/qrScanner';
import { classifyCameraError } from '@/lib/cameraPermission';
import { CameraPermissionNotice } from '@/components/pro/CameraPermissionNotice';
import { tableNumber } from '../lib/plan';
import { reservationStage } from '../lib/states';
import type { VipReservation } from '../lib/types';
import { useServer } from './ServerContext';
import { TableChip } from './ui';

function norm(x: string | null | undefined): string {
  return (x ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

export function SearchOverlay() {
  const s = useServer();
  const [q, setQ] = useState('');
  const rs = useMemo(() => s.tonight?.reservations ?? [], [s.tonight]);
  const nq = norm(q);
  const digits = q.replace(/\D/g, '');
  const res = useMemo(() => {
    if (!nq) return [];
    return rs.filter((r) => {
      const st = reservationStage(r);
      if (st === 'done' || st === 'cancelled' || st === 'no_show') return false;
      return norm(r.full_name).includes(nq) || norm(s.tableLabel(r.assigned_table_id)) === nq || (digits.length >= 4 && (r.phone ?? '').replace(/\D/g, '').includes(digits));
    }).slice(0, 20);
  }, [rs, nq, digits, s]);
  const tables = useMemo(() => (nq ? s.plan.tables.filter((tb) => norm(s.tableLabel(tb.id)).startsWith(nq)).slice(0, 8) : []), [nq, s]);

  return (
    <div className="vs-ovl" role="dialog" aria-label={s.t('vip.server.search.title')}>
      <div className="vs-ovl-hd">
        <button type="button" className="vs-x" onClick={() => s.setOverlay(null)} aria-label={s.t('vip.server.close')}><ArrowLeft className="h-[18px] w-[18px]" /></button>
        <div className="vs-searchbox">
          <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--vs-t3)' }} />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={s.t('vip.server.search.ph')} aria-label={s.t('vip.server.search.title')} />
          {q && <button type="button" onClick={() => setQ('')} aria-label={s.t('vip.server.search.clear')}><X className="h-4 w-4" /></button>}
        </div>
      </div>
      <div className="vs-sb">
        {!nq && <p className="pt-6 text-center text-[14px]" style={{ color: 'var(--vs-t2)' }}>{s.t('vip.server.search.hint')}</p>}
        {nq && !res.length && !tables.length && <p className="pt-6 text-center text-[14px]" style={{ color: 'var(--vs-t2)' }}>{s.t('vip.server.search.none')}</p>}
        {res.length > 0 && <div className="vs-fl">{s.t('vip.server.search.clients')}</div>}
        {res.map((r) => <ResultRow key={r.id} r={r} />)}
        {tables.length > 0 && <div className="vs-fl">{s.t('vip.server.search.tables')}</div>}
        {tables.map((tb) => {
          const r = s.reservationAt(tb.id);
          return (
            <button key={tb.id} type="button" className="vs-li w-full text-left" onClick={() => s.openTable({ tableId: tb.id, reservationId: r?.id })}>
              <TableChip label={s.tableLabel(tb.id)} state={s.tableStateOf(tb)} catColor={s.categoryById.get(tb.zoneId ?? '')?.color} />
              <div className="mid"><div className="a">{r ? s.name(r) : s.t(`vip.state.${s.tableStateOf(tb)}`)}</div><div className="b">{s.categoryById.get(tb.zoneId ?? '')?.name ?? ''}</div></div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ResultRow({ r }: { r: VipReservation }) {
  const s = useServer();
  const st = reservationStage(r);
  const state = st === 'seated' ? 'seated' : st === 'arrived' ? 'arrived' : r.assigned_table_id ? 'reserved' : 'none';
  return (
    <button type="button" className="vs-li w-full text-left" onClick={() => s.openTable({ reservationId: r.id, tableId: r.assigned_table_id ?? undefined })}>
      <TableChip label={s.tableLabel(r.assigned_table_id) || '—'} state={state} />
      <div className="mid">
        <div className="a">{r.full_name || s.name(r)}</div>
        <div className="b">{s.t(`vip.stage.${st}`)} · {s.entered(r, true)}</div>
      </div>
    </button>
  );
}

type ScanHit = { kind: 'guest' | 'reservation'; r: VipReservation; guestName: string | null } | { kind: 'table'; tableId: string } | { kind: 'unknown' } | { kind: 'failed' };

export function ScanOverlay() {
  const s = useServer();
  const [hit, setHit] = useState<ScanHit | null>(null);
  const [busy, setBusy] = useState(false);
  const [cam, setCam] = useState<'ok' | 'denied' | 'unavailable' | 'error'>('ok');
  const [key, setKey] = useState(0);

  const resolve = async (raw: string): Promise<ScanHit> => {
    const text = raw.trim();
    const m = text.match(/\/q\/([A-Za-z0-9_-]+)/);
    if (m) {
      const { data, error } = await supabase.rpc('vip_qr_open' as never, { p_token: m[1] } as never);
      // Une panne n'est pas un « QR inconnu » : le serveur doit pouvoir réessayer.
      if (error) return { kind: 'failed' };
      const d = data as { ok?: boolean; event?: { id?: string } | null; table?: { id?: string | null; label?: string; category?: string | null } } | null;
      if (d?.ok && d.event?.id === s.event?.id && d.table) {
        // Par identifiant (rendu par vip_qr_open depuis 20270109100000) ; sinon par numéro + catégorie, seulement si
        // une SEULE table correspond (deux tables « 12 » dans deux catégories sans nom = ambigu, jamais deviné).
        const byId = d.table.id ? s.plan.tables.find((x) => x.id === d.table!.id) : undefined;
        if (byId) return { kind: 'table', tableId: byId.id };
        if (!d.table.id && d.table.label) {
          const cands = s.plan.tables.filter((x) => tableNumber(x) === d.table!.label && (!d.table!.category || s.categoryById.get(x.zoneId ?? '')?.name === d.table!.category));
          if (cands.length === 1) return { kind: 'table', tableId: cands[0].id };
        }
      }
      return { kind: 'unknown' };
    }
    const code = text.replace(/^.*[?&]qr=/, '');
    const g = await supabase.from('table_reservation_guests').select('reservation_id, full_name').eq('qr_code', code).maybeSingle();
    if (g.error) return { kind: 'failed' };
    const gid = (g.data as { reservation_id?: string; full_name?: string | null } | null);
    let resId = gid?.reservation_id;
    if (!resId) {
      const tr = await supabase.from('table_reservations').select('id').eq('qr_code', code).eq('event_id', s.event?.id ?? '').maybeSingle();
      if (tr.error) return { kind: 'failed' };
      resId = (tr.data as { id?: string } | null)?.id;
    }
    const r = resId ? s.resById.get(resId) : undefined;
    if (!r) return { kind: 'unknown' };
    return { kind: gid ? 'guest' : 'reservation', r, guestName: gid?.full_name ?? null };
  };

  const onScan = (codes: ScannedCode[]) => {
    if (busy || hit) return false;
    const raw = codes[0]?.rawValue;
    if (!raw) return false;
    setBusy(true);
    void resolve(raw).then((h) => { setHit(h); s.buzz(h.kind === 'unknown' || h.kind === 'failed' ? 'error' : 'success'); }).finally(() => setBusy(false));
    return true;
  };

  const tableOf = hit && hit.kind !== 'unknown' && hit.kind !== 'failed' ? (hit.kind === 'table' ? hit.tableId : hit.r.assigned_table_id) : null;

  return (
    <div className="vs-ovl vs-scan" role="dialog" aria-label={s.t('vip.server.scan.title')}>
      <div className="vs-ovl-hd">
        <button type="button" className="vs-x" onClick={() => s.setOverlay(null)} aria-label={s.t('vip.server.close')}><X className="h-[18px] w-[18px]" /></button>
        <b className="text-[16px]">{s.t('vip.server.scan.title')}</b>
      </div>
      <div className="vs-scan-cam">
        {cam === 'ok' ? (
          <Scanner key={key} paused={!!hit} sound={s.sound} onScan={onScan} onError={(e) => setCam(classifyCameraError(e))}
            styles={{ container: { width: '100%', height: '100%' }, video: { objectFit: 'cover' } }} />
        ) : (
          <CameraPermissionNotice title={s.t('vip.server.scan.camTitle')} body={s.t(cam === 'denied' ? 'vip.server.scan.camDenied' : 'vip.server.scan.camOff')}
            openSettingsLabel={s.t('vip.server.scan.settings')} retryLabel={s.t('vip.server.scan.retry')} webHint={s.t('vip.server.scan.webHint')}
            denied={cam === 'denied'} onRetry={() => { setCam('ok'); setKey((k) => k + 1); }} />
        )}
        {!hit && cam === 'ok' && <div className="frame" aria-hidden />}
      </div>
      {!hit && <p className="px-6 pt-3 text-center text-[13px]" style={{ color: 'var(--vs-t2)' }}><QrCode className="mr-1 inline h-4 w-4" />{s.t('vip.server.scan.hint')}</p>}
      {hit && (
        <div className="vs-scanok">
          {hit.kind === 'failed' ? (
            <><b className="text-[18px]">{s.t('vip.server.scan.failed')}</b><p className="text-[13px]" style={{ color: 'var(--vs-t2)' }}>{s.t('vip.server.scan.failedSub')}</p></>
          ) : hit.kind === 'unknown' ? (
            <><b className="text-[18px]">{s.t('vip.server.scan.unknown')}</b><p className="text-[13px]" style={{ color: 'var(--vs-t2)' }}>{s.t('vip.server.scan.unknownSub')}</p></>
          ) : hit.kind === 'table' ? (
            <><div className="k">{s.t('vip.server.scan.tableQr')}</div><b className="text-[22px]">{s.tx('vip.server.scan.table', { table: s.tableLabel(hit.tableId) })}</b>
              <p className="text-[13px]" style={{ color: 'var(--vs-t2)' }}>{s.reservationAt(hit.tableId) ? s.name(s.reservationAt(hit.tableId)) : s.t('vip.state.free')}</p></>
          ) : (
            <>
              <div className="k">VIP · {s.tableLabel(hit.r.assigned_table_id) || s.t('vip.server.scan.noTable')}</div>
              <b className="text-[22px]">{hit.guestName || hit.r.full_name || s.name(hit.r)}</b>
              {hit.kind === 'guest' && hit.guestName && hit.guestName !== hit.r.full_name && <p className="text-[13px]" style={{ color: 'var(--vs-t2)' }}>{s.tx('vip.server.scan.guestOf', { name: s.name(hit.r) })}</p>}
              <p className="vs-n text-[14px]">{s.entered(hit.r)}</p>
            </>
          )}
          <div className="vs-duo mt-3">
            {tableOf && <button type="button" className="vs-btn red" onClick={() => s.openTable({ tableId: tableOf, reservationId: hit.kind === 'table' ? s.reservationAt(tableOf)?.id : (hit as { r: VipReservation }).r.id })}>{s.tx('vip.server.scan.open', { table: s.tableLabel(tableOf) })}</button>}
            <button type="button" className="vs-btn gh" onClick={() => setHit(null)}><Camera className="h-4 w-4" />{s.t('vip.server.scan.next')}</button>
          </div>
        </div>
      )}
    </div>
  );
}
