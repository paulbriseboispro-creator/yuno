/**
 * Plan de salle › onglet « 3D » (maquette `p1` à `p4`), pour le club, le manager et l'organisateur (D7).
 *   club / manager : la 3D du plan du club (toutes ses soirées qui suivent ce plan) ;
 *   organisateur   : la 3D du plan de la soirée choisie dans l'en-tête (une coupure vaut pour CETTE soirée), et la
 *                    liste de ses salles en 3D.
 * Toujours gratuit (D8) : aucun prix, aucune mention d'offre. La ligne « Vu par … » de `p3` arrive avec la mesure (lot F).
 */
import { useMemo, useState, type ReactNode } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Switch } from '@/components/ui/switch';
import { Skeleton } from '@/components/ui/skeleton';
import { toPlanV2, tableNumber } from '../../lib/plan';
import { useVipCategories, type VipEventOption } from '../../lib/hooks';
import type { VipScope } from '../../lib/types';
import { VipConfirm } from '../../shared/VipConfirm';
import { VipEmptyState } from '../../shared/VipPageShell';
import { BORDER, INK } from '../../plan/format';
import { Btn } from '../../plan/ui';
import { useSavedPlans, useTargetPlan, type PlanTarget } from '../../plan/usePlanData';
import { cancelVip3dRequest, reactivateVip3d, setVip3dVisible, vip3dErrorCode } from '../api';
import type { Vip3dPackage, Vip3dPlanTable, Vip3dState } from '../types';
import { packageAsEventVip3d, toVip3dUiError, useInvalidateVip3d, useVip3dExample, useVip3dState } from './data';
import { DiffList } from './DiffList';
import { usePlan3dT } from './i18n';
import { canRequestWith, firstName, vip3dErrorKey, vip3dView } from './model';
import { AmberBanner, AmberButton, Card, CardTitle, KeyValues, Pill, Sub, TopPreview } from './ui3d';
import { Vip3dPreviewLauncher } from './Vip3dPreviewLauncher';
import { Vip3dRequestDialog } from './Vip3dRequestDialog';

export interface Vip3dTabProps {
  scope: VipScope;
  events: VipEventOption[];
  /** Organisateur : la soirée de l'en-tête. Club : ignoré. */
  eventId: string | null;
  /** « Revenir à mon plan » : ouvre l'onglet 2D. */
  onGoTo2d: () => void;
  /** Ouvre directement la fenêtre de demande (après un enregistrement qui coupe la 3D, `?ask=update`). */
  askOnOpen?: boolean;
  onAskHandled?: () => void;
}

function errorText(t: (k: string) => string, e: unknown) {
  return t(vip3dErrorKey(vip3dErrorCode(e), e instanceof Error ? e.message : null));
}

export function Vip3dTab(p: Vip3dTabProps) {
  const { t, date, dateLong, time } = usePlan3dT();
  const isOrg = !p.scope.venueId;
  const eventId = isOrg ? p.eventId : null;
  const scope3d = { venueId: p.scope.venueId, organizerUserId: p.scope.organizerUserId };
  const state = useVip3dState(scope3d, eventId, true);
  const invalidate = useInvalidateVip3d();
  const view = vip3dView(state.data);
  const event = isOrg && eventId ? p.events.find((e) => e.id === eventId) ?? null : null;

  // Le plan vivant (pour « Voir comme un client » et les catégories de l'écart).
  const target: PlanTarget | null = p.scope.venueId ? { kind: 'venue', venueId: p.scope.venueId } : eventId ? { kind: 'event', eventId } : null;
  const plan = useTargetPlan(target);
  const categories = useVipCategories(p.scope, isOrg ? eventId : null);
  const saved = useSavedPlans(p.scope);
  const liveTables = useMemo(() => toPlanV2((plan.data?.row ?? plan.data?.inherited)?.layout ?? null).tables, [plan.data]);
  const categoryOf = useMemo(() => {
    const cat = new Map((categories.data ?? []).map((c) => [c.zone_id, c.name]));
    const zone = new Map(liveTables.map((x) => [x.id, x.zoneId]));
    return (id: string) => { const z = zone.get(id); return z ? cat.get(z) ?? null : null; };
  }, [categories.data, liveTables]);
  const planTables: Vip3dPlanTable[] = useMemo(() => liveTables.map((x) => ({
    id: x.id, number: tableNumber(x), ...(x.zoneId ? { zone_id: x.zoneId } : {}), ...(x.packId ? { pack_id: x.packId } : {}),
    ...(x.capacity ? { capacity: x.capacity } : {}), ...(x.maxExtraPersons ? { max_extra: x.maxExtraPersons } : {}),
  })), [liveTables]);

  const [askOpen, setAskOpen] = useState(!!p.askOnOpen);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);

  if (state.isLoading) {
    return (
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-[420px] rounded-[18px]" />
        <Skeleton className="h-[420px] rounded-[18px]" />
      </div>
    );
  }
  if (state.isError || !state.data) {
    return (
      <VipEmptyState title={t('vip.plan3d.err.load')}
        action={<Btn onClick={() => state.refetch()}>{t('vip.empty.retry')}</Btn>} />
    );
  }

  const s: Vip3dState = state.data;
  const pkg = s.package;
  const req = s.request;
  const reload = () => { invalidate(); state.refetch(); };
  const closeAsk = (o: boolean) => { setAskOpen(o); if (!o) p.onAskHandled?.(); };

  const run = async (key: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(key);
    setInlineError(null);
    try {
      await fn();
      if (ok) toast.success(ok);
      reload();
    } catch (e) {
      // Les interrupteurs de la liste des salles n'ont pas de place pour un message : un toast.
      if (key.startsWith('visible:')) toast.error(errorText(t, e)); else setInlineError(errorText(t, e));
    } finally {
      setBusy(null);
    }
  };

  const canAsk = isOrg ? canRequestWith(s.plan) || (saved.data ?? []).some((sp) => toPlanV2(sp.layout).tables.length > 0) : canRequestWith(s.plan);
  const requestDialog = (
    <Vip3dRequestDialog open={askOpen} onOpenChange={closeAsk} scope={p.scope} state={s} update={view === 'cut' || view === 'cut_yuno'}
      event={event ? { id: event.id, title: event.title } : null} onSent={reload} />
  );

  // Date de « Plan du 11/12 » d'un paquet : celle de la demande qui l'a fait, sinon sa date de livraison.
  const planDateOf = (pk: Vip3dPackage) => (req && pk.request_id === req.id ? req.created_at : pk.created_at);

  let body: ReactNode = null;
  if (view === 'none' || view === 'refused') {
    body = <Intro isOrg={isOrg} refused={view === 'refused' ? req?.refused_reason ?? '' : null} canAsk={canAsk} onAsk={() => setAskOpen(true)} noEvent={isOrg && !eventId} />;
  } else if (view === 'requested' || view === 'building') {
    const building = view === 'building';
    const steps = [
      { title: t('vip.plan3d.req.step1'), small: req ? t('vip.plan3d.req.step1Small', { date: date(req.created_at), time: time(req.created_at), name: firstName(req.contact_name) }) : '', done: true },
      { title: t('vip.plan3d.req.step2'), small: t('vip.plan3d.req.step2Small'), done: building, cur: !building },
      { title: t('vip.plan3d.req.step3'), small: t('vip.plan3d.req.step3Small'), cur: building },
      { title: t('vip.plan3d.req.step4'), small: t('vip.plan3d.req.step4Small') },
    ];
    body = (
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>{t('vip.plan3d.req.title')}</CardTitle>
          <Sub className="mt-1">{t(building ? 'vip.plan3d.req.leadBuilding' : 'vip.plan3d.req.lead')}</Sub>
          <Timeline steps={steps} />
          {req && (
            <KeyValues rows={[
              { label: t('vip.plan3d.req.contact'), value: [req.contact_name, req.contact_phone ?? req.contact_email].filter(Boolean).join(' · ') },
              { label: t('vip.plan3d.req.planSent'), value: t('vip.plan3d.req.planLine', { date: date(req.created_at), n: req.plan.tables, c: req.plan.categories }) },
            ]} />
          )}
          <Sub className="mt-4">{t('vip.plan3d.req.remind')}</Sub>
          {req?.status === 'to_contact' || req?.status === 'in_progress' ? (
            <div className="mt-5"><Btn tone="danger" onClick={() => setCancelOpen(true)}>{t('vip.plan3d.req.cancel')}</Btn></div>
          ) : null}
          {inlineError && <p role="alert" className="mt-3 text-[12.5px]" style={{ color: 'var(--acc-ff5c63)' }}>{inlineError}</p>}
        </Card>
        <Card muted>
          <CardTitle>{t('vip.plan3d.req.meanwhile')}</CardTitle>
          <Sub className="mt-1">{t('vip.plan3d.req.meanwhileBody')}</Sub>
        </Card>
      </div>
    );
  } else if (view === 'active' && pkg) {
    const asClient = packageAsEventVip3d(pkg, s.scope, planTables);
    body = (
      <div className="grid gap-4 lg:grid-cols-2">
        <div>{pkg.manifest && <TopPreview prefix={pkg.storage_prefix} manifest={pkg.manifest} tag={t('vip.plan3d.active.previewTag')} />}</div>
        <Card>
          <CardTitle right={<Pill tone="green">{t('vip.plan3d.pill.online')}</Pill>}>{t('vip.plan3d.active.title')}</CardTitle>
          <KeyValues rows={[
            { label: t('vip.plan3d.active.since'), value: dateLong(pkg.activated_at) },
            { label: t('vip.plan3d.active.madeFor'), value: t('vip.plan3d.active.madeForValue', { date: date(planDateOf(pkg)), n: pkg.plan.tables }) },
          ]} />
          <div className="mt-5 flex items-center justify-between gap-4 rounded-[14px] px-4 py-3.5" style={{ background: INK(0.035), border: `1px solid ${BORDER}` }}>
            <div className="min-w-0">
              <div className="text-[14px] font-semibold" style={{ color: INK(0.95) }}>{t('vip.plan3d.active.show')}</div>
              <div className="text-[12.5px]" style={{ color: INK(0.55) }}>{t('vip.plan3d.active.showHint')}</div>
            </div>
            <Switch checked={pkg.owner_visible} disabled={busy === 'visible'} aria-label={t('vip.plan3d.active.show')}
              onCheckedChange={(v) => void run('visible', () => setVip3dVisible(scope3d, v, isOrg ? pkg.id : null), t(v ? 'vip.plan3d.active.shown' : 'vip.plan3d.active.hidden'))} />
          </div>
          {inlineError && <p role="alert" className="mt-2 text-[12.5px]" style={{ color: 'var(--acc-ff5c63)' }}>{inlineError}</p>}
          <Vip3dPreviewLauncher vip3d={asClient}>
            {(open) => <div className="mt-4"><Btn onClick={open}>{t('vip.plan3d.active.asClient')}</Btn></div>}
          </Vip3dPreviewLauncher>
          <Sub className="mt-4">{t('vip.plan3d.active.note')}</Sub>
        </Card>
      </div>
    );
  } else if ((view === 'cut' || view === 'cut_yuno') && pkg) {
    const yuno = view === 'cut_yuno';
    const cutAt = s.event_cut?.cut_at ?? pkg.disabled_at;
    const diff = s.event_cut?.plan_diff ?? pkg.plan_diff;
    const updateOpen = req && (req.status === 'to_contact' || req.status === 'in_progress');
    body = (
      <div className="space-y-4">
        {yuno
          ? <AmberBanner title={t('vip.plan3d.cut.bannerYuno')} body={t('vip.plan3d.cut.bannerYunoBody')} />
          : <AmberBanner title={t(s.event_cut ? 'vip.plan3d.cut.bannerEvent' : 'vip.plan3d.cut.banner', { date: date(cutAt) })} body={t('vip.plan3d.cut.bannerBody')} />}
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            {!yuno && (
              <>
                <CardTitle>{t('vip.plan3d.cut.changedTitle')}</CardTitle>
                {s.can_reactivate
                  ? <p className="mt-4 flex items-center gap-2 text-[13.5px] font-semibold" style={{ color: 'var(--acc-22c55e)' }}><Check className="h-4 w-4" />{t('vip.plan3d.cut.restored')}</p>
                  : <DiffList diff={diff} categoryOf={categoryOf} />}
              </>
            )}
            <div className="mt-5 flex flex-wrap gap-2">
              {s.can_reactivate && !yuno ? (
                <Btn tone="primary" disabled={busy === 'reactivate'}
                  onClick={() => void run('reactivate', () => reactivateVip3d(scope3d, eventId), t('vip.plan3d.cut.reactivated'))}>
                  {busy === 'reactivate' && <Loader2 className="h-4 w-4 animate-spin" />}{t('vip.plan3d.cut.reactivate')}
                </Btn>
              ) : updateOpen ? (
                <span className="inline-flex h-10 items-center text-[13px] font-semibold" style={{ color: INK(0.7) }}>{t('vip.plan3d.req.sentOn', { date: date(req.created_at) })}</span>
              ) : (
                <AmberButton disabled={!canAsk} onClick={() => setAskOpen(true)}>{t('vip.plan3d.cut.askUpdate')}</AmberButton>
              )}
              {updateOpen && <Btn tone="danger" onClick={() => setCancelOpen(true)}>{t('vip.plan3d.req.cancel')}</Btn>}
              {!yuno && !s.can_reactivate && <Btn tone="ghost" onClick={p.onGoTo2d}>{t('vip.plan3d.cut.backToPlan')}</Btn>}
            </div>
            {inlineError && <p role="alert" className="mt-3 text-[12.5px]" style={{ color: 'var(--acc-ff5c63)' }}>{inlineError}</p>}
            {!yuno && !s.can_reactivate && <Sub className="mt-4">{t('vip.plan3d.cut.hint')}</Sub>}
          </Card>
          <div>{pkg.manifest && <TopPreview prefix={pkg.storage_prefix} manifest={pkg.manifest} dim tag={t('vip.plan3d.cut.previewTag', { date: date(planDateOf(pkg)) })} />}</div>
        </div>
      </div>
    );
  } else {
    body = <Intro isOrg={isOrg} refused={null} canAsk={canAsk} onAsk={() => setAskOpen(true)} noEvent={isOrg && !eventId} />;
  }

  return (
    <div className="space-y-4">
      {body}
      {isOrg && s.packages.length > 0 && (
        <OrgRooms packages={s.packages.filter((x) => x.id !== pkg?.id || view === 'none' || view === 'refused')} planDateOf={planDateOf}
          busy={busy} onVisible={(pk, v) => void run(`visible:${pk.id}`, () => setVip3dVisible(scope3d, v, pk.id), t(v ? 'vip.plan3d.active.shown' : 'vip.plan3d.active.hidden'))} />
      )}
      {requestDialog}
      {req && (
        <VipConfirm open={cancelOpen} onOpenChange={setCancelOpen} tone="danger" title={t('vip.plan3d.req.cancelTitle')}
          summary={[
            { label: t('vip.plan3d.req.contact'), value: req.contact_name },
            { label: t('vip.plan3d.req.planSent'), value: t('vip.plan3d.req.planLine', { date: date(req.created_at), n: req.plan.tables, c: req.plan.categories }) },
          ]}
          changes={[t('vip.plan3d.req.cancelChange')]} confirmLabel={t('vip.plan3d.req.cancel')}
          onConfirm={async () => {
            await cancelVip3dRequest(req.id).catch((e) => { throw toVip3dUiError(e); });
            toast.success(t('vip.plan3d.req.cancelled'));
            setCancelOpen(false);
            reload();
          }} />
      )}
    </div>
  );
}

// ── p1 : jamais demandé (et demande refusée, D7) ─────────────────────────────────────────────────
function Intro({ isOrg, refused, canAsk, onAsk, noEvent }: { isOrg: boolean; refused: string | null; canAsk: boolean; onAsk: () => void; noEvent: boolean }) {
  const { t } = usePlan3dT();
  const example = useVip3dExample(true);
  const ex = example.data ?? null;
  return (
    <div className="space-y-4">
      {refused !== null && (
        // Demande refusée : le mot est à valider par Paul (Q5). Rien d'autre que la clé provisoire et le motif écrit par Yuno.
        <div role="status" className="rounded-[14px] px-4 py-3 text-[13px]" style={{ background: INK(0.04), border: `1px solid ${BORDER}`, color: INK(0.8) }}>
          <b>{t('vip.plan3d.refused.TODO')}</b>{refused ? <span className="ml-2" style={{ color: INK(0.6) }}>{refused}</span> : null}
        </div>
      )}
      <div className={`grid gap-4 ${ex ? 'lg:grid-cols-2' : ''}`}>
        <Card>
          <Pill tone="neutral">{t('vip.plan3d.intro.badge')}</Pill>
          <h3 className="mt-3 text-[22px] font-semibold leading-tight" style={{ color: INK(0.96) }}>{t('vip.plan3d.intro.title')}</h3>
          <p className="mt-2 text-[14px] leading-[1.55]" style={{ color: INK(0.62) }}>{t('vip.plan3d.intro.body')}</p>
          <ol className="mt-5 grid gap-2.5 sm:grid-cols-3">
            {[t('vip.plan3d.intro.step1'), t('vip.plan3d.intro.step2'), t(isOrg ? 'vip.plan3d.intro.step3Org' : 'vip.plan3d.intro.step3')].map((txt, i) => (
              <li key={i} className="rounded-[14px] p-3.5" style={{ background: INK(0.035), border: `1px solid ${BORDER}` }}>
                <b className="grid h-6 w-6 place-items-center rounded-[7px] text-[12px]" style={{ background: INK(0.09), color: INK(0.9) }}>{i + 1}</b>
                <p className="mt-2.5 text-[12.5px] leading-[1.45]" style={{ color: INK(0.7) }}>{txt}</p>
              </li>
            ))}
          </ol>
          <Sub className="mt-4">{t('vip.plan3d.intro.note')}</Sub>
          {!canAsk && <p className="mt-3 text-[12.5px]" style={{ color: 'var(--acc-fbbf24)' }}>{t('vip.plan3d.intro.noPlan')}</p>}
          {noEvent && <Sub className="mt-3">{t('vip.plan3d.org.pickEvent')}</Sub>}
          <div className="mt-5 flex flex-wrap gap-2">
            <Btn tone="primary" disabled={!canAsk} onClick={onAsk}>{t('vip.plan3d.intro.ask')}</Btn>
            <Vip3dPreviewLauncher vip3d={ex}>
              {(open) => <Btn tone="ghost" onClick={open}>{t('vip.plan3d.intro.example')}</Btn>}
            </Vip3dPreviewLauncher>
          </div>
        </Card>
        {ex && <TopPreview prefix={ex.storage_prefix} manifest={ex.manifest} tag={t('vip.plan3d.intro.exampleTag')} />}
      </div>
    </div>
  );
}

// ── p2 : frise des quatre étapes ─────────────────────────────────────────────────────────────────
function Timeline({ steps }: { steps: { title: string; small: string; done?: boolean; cur?: boolean }[] }) {
  return (
    <ol className="mt-5 space-y-0">
      {steps.map((s, i) => (
        <li key={i} className="relative flex gap-3 pb-4 last:pb-0">
          {i < steps.length - 1 && <span aria-hidden className="absolute left-[11px] top-6 h-[calc(100%-18px)] w-px" style={{ background: INK(0.12) }} />}
          <span className="relative z-[1] grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full text-[11px] font-bold"
            style={s.done ? { background: '#22C55E', color: '#fff' } : s.cur ? { background: '#3B82F6', color: '#fff' } : { background: INK(0.08), color: INK(0.55) }}>
            {s.done ? <Check className="h-3 w-3" strokeWidth={3} /> : i + 1}
          </span>
          <div className="min-w-0">
            <div className="text-[14px]" style={{ color: s.done || s.cur ? INK(0.95) : INK(0.7) }}>{s.title}</div>
            {s.small && <div className="text-[12px]" style={{ color: INK(0.5) }}>{s.small}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

// ── Organisateur : ses salles en 3D (D7) ─────────────────────────────────────────────────────────
function OrgRooms({ packages, planDateOf, busy, onVisible }: {
  packages: Vip3dPackage[]; planDateOf: (p: Vip3dPackage) => string; busy: string | null; onVisible: (p: Vip3dPackage, v: boolean) => void;
}) {
  const { t, date } = usePlan3dT();
  if (!packages.length) return null;
  return (
    <Card>
      <CardTitle>{t('vip.plan3d.org.rooms')}</CardTitle>
      <Sub className="mt-1">{t('vip.plan3d.org.roomsLead')}</Sub>
      <ul className="mt-4 overflow-hidden rounded-[14px]" style={{ border: `1px solid ${BORDER}` }}>
        {packages.map((pk, i) => (
          <li key={pk.id} className="flex flex-wrap items-center gap-3 px-4 py-3" style={{ borderTop: i ? `1px solid ${BORDER}` : undefined }}>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-[14px] font-semibold" style={{ color: INK(0.95) }}>
                {t('vip.plan3d.active.title')}
                {pk.status === 'active' ? <Pill tone="green">{t('vip.plan3d.pill.online')}</Pill> : <Pill tone="amber">{t('vip.plan3d.pill.outdated')}</Pill>}
              </div>
              <div className="text-[12.5px]" style={{ color: INK(0.55) }}>{t('vip.plan3d.org.roomLine', { date: date(planDateOf(pk)), n: pk.plan.tables })}</div>
            </div>
            {pk.status === 'active' && (
              <label className="flex items-center gap-2 text-[12.5px]" style={{ color: INK(0.7) }}>
                {t('vip.plan3d.active.show')}
                <Switch checked={pk.owner_visible} disabled={busy === `visible:${pk.id}`} onCheckedChange={(v) => onVisible(pk, v)} />
              </label>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

