/**
 * Une demande de plan 3D (`?open=<id>`, maquette a2) : à gauche la demande (contact, message, gestes), le plan 2D à
 * reproduire (export .zip, lecture du plan) et l'historique ; à droite la livraison (Delivery). `PackageView`
 * (`?package=<id>`) ouvre la demande d'un paquet, ou le paquet seul quand il a été livré sans demande.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { ArrowLeft } from 'lucide-react';
import { Card, Dialog, Drawer, ErrorState, Page, ReasonDialog, Status, Timeline, type TimelineItem } from '@/admin/ui';
import { fmtDate } from '@/lib/adminFormat';
import { toPlanV2 } from '@/vip/lib/plan';
import { VipFloorPlan } from '@/vip/shared/VipFloorPlan';
import { setAdminVip3dRequest } from '@/vip/plan3d/api';
import type { AdminVip3dRequestDetail } from '@/vip/plan3d/types';
import { accountHref, phoneLinks } from '../accounts';
import { usePlans3dList, usePlans3dRefresh, usePlans3dRequest } from './data';
import { Delivery, PackageActions } from './Delivery';
import { buildPlanZip, isOpenRequest, ONLINE_TONE, onlineState, planZipName, REQUEST_TONE, shortFingerprint } from './model';
import { useP3dWords } from './words';

function BackLink() {
  const { t } = useP3dWords();
  return (
    <Link to="/admin/pros/plans-3d" className="a-t2 inline-flex items-center gap-1 text-[12.5px] hover:underline">
      <ArrowLeft className="h-3.5 w-3.5" />{t('adm.p3d.back')}
    </Link>
  );
}

function Skeleton() {
  return (
    <Page title={<span className="a-skel inline-block h-6 w-56" />}>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2"><div className="a-skel h-72" /><div className="a-skel h-72" /></div>
    </Page>
  );
}

export function RequestView({ id }: { id: string }) {
  const { t, lang, state } = useP3dWords();
  const q = usePlans3dRequest(id);
  if (q.error) {
    const notFound = (q.error as { sqlState?: string }).sqlState === 'P0002';
    return (
      <Page title={t(notFound ? 'adm.p3d.req.notFound' : 'adm.ui.error.title')} subtitle={<BackLink />}>
        {!notFound && <ErrorState onRetry={() => void q.refetch()} />}
      </Page>
    );
  }
  const d = q.data;
  if (!d) return <Skeleton />;
  const r = d.request;
  return (
    <Page
      title={t('adm.p3d.req.title', { name: d.account.name ?? '—', kind: t(`adm.p3d.kind.${r.kind}`).toLowerCase() })}
      subtitle={(
        <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
          <BackLink />
          <span className="a-t3">·</span>
          <Link className="hover:underline" to={accountHref(d.account.key)}>{[t(`adm.p3d.scope.${d.account.scope}`), d.account.city].filter(Boolean).join(' · ')}</Link>
          {d.event && <><span className="a-t3">·</span><span>{t('adm.p3d.req.event', { title: d.event.title })} ({fmtDate(d.event.start_at, lang)})</span></>}
        </span>
      )}
      actions={<Status tone={REQUEST_TONE[r.status]} strong>{state(r.status)}</Status>}
    >
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-4">
          <RequestCard d={d} />
          <PlanCard d={d} />
          <HistoryCard d={d} />
        </div>
        <Delivery d={d} />
      </div>
    </Page>
  );
}

function RequestCard({ d }: { d: AdminVip3dRequestDetail }) {
  const { t, lang, diff, err } = useP3dWords();
  const refresh = usePlans3dRefresh();
  const r = d.request;
  const ph = phoneLinks(r.contact_phone);
  const [dlg, setDlg] = useState<'start' | 'refuse' | 'note' | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(r.admin_note ?? '');
  const open = isOpenRequest(r.status);
  // La 3D coupée de cette portée (mise à jour) : quand et pourquoi.
  const cut = d.packages.find((p) => p.status === 'outdated' && p.disabled_reason === 'plan_changed');
  const changed = d.changed_since_request?.changed ? d.changed_since_request : null;

  const act = async (action: 'start' | 'note', input: { note?: string | null } = {}) => {
    setBusy(true);
    try {
      await setAdminVip3dRequest(r.id, action, input);
      toast.success(t(action === 'start' ? 'adm.p3d.start.done' : 'adm.p3d.note.done'));
      setDlg(null);
      await refresh();
    } catch (e) {
      toast.error(err(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={t('adm.p3d.card.request')}>
      <div className="flex flex-col gap-2 text-[13px] leading-relaxed">
        <p className="a-t1">{[r.contact_name, r.contact_phone, r.contact_email].filter(Boolean).join(' · ')}</p>
        {r.message && <p className="a-t2">« {r.message} »</p>}
        <p className="a-t2">
          {t('adm.p3d.req.sent', { date: fmtDate(r.created_at, lang, 'datetime') })}
          {cut && <> · {t('adm.p3d.req.cut', { date: fmtDate(cut.disabled_at, lang), diff: diff(cut.plan_diff) })}</>}
          {!d.event && r.saved_plan_id && <> · {t('adm.p3d.req.savedPlan')}</>}
        </p>
        {changed && <p style={{ color: 'var(--a-warn)' }}>{t('adm.p3d.req.changedSince', { diff: diff(changed) })}</p>}
        {r.refused_reason && <p className="a-t2"><span className="a-t3">{t('adm.p3d.req.reason')} : </span>{r.refused_reason}</p>}
        {r.admin_note && <p className="a-t2"><span className="a-t3">{t('adm.p3d.req.note')} : </span>{r.admin_note}</p>}
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {ph && <a className="a-btn" href={ph.wa} target="_blank" rel="noreferrer">{t('adm.p3d.act.whatsapp')}</a>}
        {!ph && r.contact_email && <a className="a-btn" href={`mailto:${r.contact_email}`}>{t('adm.p3d.act.email')}</a>}
        {r.status === 'to_contact' && <button type="button" className="a-btn" onClick={() => setDlg('start')}>{t('adm.p3d.act.start')}</button>}
        <button type="button" className="a-btn" onClick={() => { setNote(r.admin_note ?? ''); setDlg('note'); }}>{t('adm.p3d.act.note')}</button>
        {open && <button type="button" className="a-btn a-btn--ghost" onClick={() => setDlg('refuse')}>{t('adm.p3d.act.refuse')}</button>}
      </div>

      <Dialog open={dlg === 'start'} onOpenChange={(v) => setDlg(v ? 'start' : null)} title={t('adm.p3d.start.title')}
        description={t('adm.p3d.start.desc')} confirmLabel={t('adm.p3d.act.start')} busy={busy} onConfirm={() => void act('start')} />
      <Dialog open={dlg === 'note'} onOpenChange={(v) => setDlg(v ? 'note' : null)} title={t('adm.p3d.note.title')}
        description={t('adm.p3d.note.desc')} confirmLabel={t('adm.p3d.note.save')} busy={busy} onConfirm={() => void act('note', { note })}>
        <textarea className="a-input" rows={4} value={note} autoFocus aria-label={t('adm.p3d.note.title')} onChange={(e) => setNote(e.target.value)} />
      </Dialog>
      <ReasonDialog open={dlg === 'refuse'} onOpenChange={(v) => setDlg(v ? 'refuse' : null)} tone="danger"
        title={t('adm.p3d.refuse.title')} description={t('adm.p3d.refuse.desc')} confirmLabel={t('adm.p3d.act.refuse')}
        onConfirm={async (reason) => {
          try { await setAdminVip3dRequest(r.id, 'refuse', { reason }); } catch (e) { throw new Error(err(e)); }
          toast.success(t('adm.p3d.refuse.done'));
          await refresh();
        }} />
    </Card>
  );
}

/** Nombre de catégories d'un plan (zones portées par ses tables). */
function categoriesOf(layout: unknown): number {
  return new Set(toPlanV2(layout).tables.map((x) => x.zoneId).filter(Boolean)).size;
}

function PlanCard({ d }: { d: AdminVip3dRequestDetail }) {
  const { t, lang } = useP3dWords();
  const [view, setView] = useState(false);
  const [busy, setBusy] = useState(false);
  // Le plan à reproduire est le plan VIVANT : c'est contre lui que la livraison est contrôlée. Sans lui, la photo.
  const layout = d.live_plan?.layout ?? d.plan_snapshot;
  const fp = d.live_plan?.fingerprint ?? d.request.plan_fingerprint;
  const date = d.live_plan?.updated_at ?? d.request.created_at;
  const bg = d.live_plan?.background_image_url ?? d.plan_background_url;
  const plan = useMemo(() => toPlanV2(layout), [layout]);
  const categories = useMemo(() => {
    const m = new Map<string, string>();
    for (const x of plan.tables) if (x.zoneId && x.zoneColor && !m.has(x.zoneId)) m.set(x.zoneId, x.zoneColor);
    return [...m].map(([zone_id, color]) => ({ zone_id, color }));
  }, [plan]);

  const download = async () => {
    setBusy(true);
    try {
      let background: { name: string; bytes: Uint8Array } | null = null;
      if (bg) {
        try {
          const res = await fetch(bg);
          if (res.ok) {
            const ext = (bg.split('?')[0].match(/\.([a-z0-9]{2,5})$/i)?.[1] ?? 'jpg').toLowerCase();
            background = { name: `background.${ext}`, bytes: new Uint8Array(await res.arrayBuffer()) };
          }
        } catch { /* la photo de fond est un bonus : le plan part sans elle */ }
      }
      const zip = buildPlanZip({
        layout, fingerprint: fp, account: { key: d.account.key, name: d.account.name }, requestId: d.request.id,
        planUpdatedAt: d.live_plan?.updated_at ?? null, background,
      });
      const url = URL.createObjectURL(new Blob([new Uint8Array(zip)], { type: 'application/zip' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = planZipName(d.account.name);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      toast.error(t('adm.p3d.plan.exportFail'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={t('adm.p3d.card.plan')}>
      {layout ? (
        <>
          <p className="a-t2 text-[13px]">
            {t('adm.p3d.plan.summary', {
              date: fmtDate(date, lang),
              tables: t('adm.p3d.plan.tables', { n: plan.tables.length }),
              cats: t('adm.p3d.plan.cats', { n: categoriesOf(layout) }),
              fp: shortFingerprint(fp),
            })}
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            <button type="button" className="a-btn" onClick={() => void download()} disabled={busy}>{t('adm.p3d.act.download')}</button>
            <button type="button" className="a-btn" onClick={() => setView(true)}>{t('adm.p3d.act.view')}</button>
          </div>
          <p className="a-t3 mt-2 text-[12px] leading-snug">{t('adm.p3d.plan.exportHint')}</p>
          <Drawer open={view} onOpenChange={setView} title={t('adm.p3d.plan.viewTitle', { name: d.account.name ?? '—' })}
            description={`${t('adm.p3d.plan.tables', { n: plan.tables.length })} · ${shortFingerprint(fp)}`}>
            <div data-theme-island="dark" className="overflow-hidden rounded-lg" style={{ height: 460 }}>
              <VipFloorPlan layout={layout} categories={categories} backgroundUrl={bg} showBackground={!!bg} height={460} />
            </div>
          </Drawer>
        </>
      ) : <p className="a-t2 text-[13px]">{t('adm.p3d.plan.none')}</p>}
    </Card>
  );
}

function HistoryCard({ d }: { d: AdminVip3dRequestDetail }) {
  const { t, bytes } = useP3dWords();
  const items = useMemo<TimelineItem[]>(() => {
    const out: TimelineItem[] = [];
    for (const r of [d.request, ...d.history]) {
      const kind = t(`adm.p3d.kind.${r.kind}`).toLowerCase();
      out.push({ id: `${r.id}:c`, at: r.created_at, title: t('adm.p3d.hist.created', { kind }), body: r.message ?? undefined, tone: 'accent' });
      if (r.started_at) out.push({ id: `${r.id}:s`, at: r.started_at, title: t('adm.p3d.hist.started'), tone: 'warning' });
      if (r.delivered_at) out.push({ id: `${r.id}:d`, at: r.delivered_at, title: t('adm.p3d.hist.delivered'), tone: 'positive' });
      if (r.refused_at) out.push({ id: `${r.id}:r`, at: r.refused_at, title: t('adm.p3d.st.refused.TODO'), body: r.refused_reason ?? undefined });
      if (r.cancelled_at) out.push({ id: `${r.id}:x`, at: r.cancelled_at, title: t('adm.p3d.hist.cancelled') });
    }
    for (const p of d.packages) {
      out.push({ id: `${p.id}:p`, at: p.created_at, title: t('adm.p3d.hist.package', { size: bytes(p.bytes_total) }) });
      if (p.activated_at) out.push({ id: `${p.id}:a`, at: p.activated_at, title: t('adm.p3d.hist.activated'), tone: 'positive' });
      if (p.disabled_at) out.push({ id: `${p.id}:o`, at: p.disabled_at, title: t('adm.p3d.hist.disabled'), tone: 'warning' });
    }
    return out.sort((a, b) => b.at.localeCompare(a.at));
  }, [d, t, bytes]);
  return (
    <Card title={t('adm.p3d.card.history')}>
      <Timeline items={items} empty={t('adm.p3d.hist.empty')} />
    </Card>
  );
}

/** `?package=<id>` : la demande du paquet, sinon le paquet seul (livré sans demande). */
export function PackageView({ id }: { id: string }) {
  const { t, lang, online } = useP3dWords();
  const q = usePlans3dList();
  if (q.error) return <Page title={t('adm.ui.error.title')} subtitle={<BackLink />}><ErrorState onRetry={() => void q.refetch()} /></Page>;
  if (!q.data) return <Skeleton />;
  const p = q.data.packages.find((x) => x.id === id);
  if (p?.request_id) return <RequestView id={p.request_id} />;
  if (!p) return <Page title={t('adm.p3d.req.notFound')} subtitle={<BackLink />} />;
  const s = onlineState(p.status, p.disabled_reason);
  return (
    <Page
      title={p.account.name ?? '—'}
      subtitle={<span className="inline-flex flex-wrap items-center gap-2"><BackLink /><span className="a-t3">·</span><Link className="hover:underline" to={accountHref(p.account.key)}>{t(`adm.p3d.scope.${p.account.scope}`)}</Link></span>}
      actions={s !== 'none' ? <Status tone={ONLINE_TONE[s]} strong>{online(s)}</Status> : undefined}
      width="narrow"
    >
      <Card title={t('adm.p3d.card.delivery')}>
        <p className="a-t2 text-[13px]">{t('adm.p3d.plan.summary', {
          date: fmtDate(p.created_at, lang), tables: t('adm.p3d.plan.tables', { n: p.plan.tables }),
          cats: t('adm.p3d.plan.cats', { n: p.plan.categories }), fp: shortFingerprint(p.plan_fingerprint),
        })}</p>
        <PackageActions pkg={p} eventCuts={p.event_cuts} />
      </Card>
    </Page>
  );
}
