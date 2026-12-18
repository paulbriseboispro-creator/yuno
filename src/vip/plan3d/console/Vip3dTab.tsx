/**
 * Plan de salle › onglet « 3D » : les écrans `p1` à `p4` de la maquette validée, reproduits à l'identique
 * (`maquette/reservation-3d.html`, `renderConsole`), pour le club, le manager et l'organisateur (D7).
 *   club / manager : la 3D du plan du club (toutes ses soirées qui suivent ce plan) ;
 *   organisateur   : la 3D du plan de la soirée choisie dans l'en-tête (une coupure vaut pour CETTE soirée), et la
 *                    liste de ses salles en 3D.
 * Toujours gratuit (D8). La ligne « Vu par … » de `p3` arrive avec la mesure (lot F) : absente d'ici là.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Skeleton } from '@/components/ui/skeleton';
import { toPlanV2, tableNumber } from '../../lib/plan';
import { useVipCategories, type VipEventOption } from '../../lib/hooks';
import type { VipScope } from '../../lib/types';
import { useSavedPlans, useTargetPlan, type PlanTarget } from '../../plan/usePlanData';
import { cancelVip3dRequest, reactivateVip3d, setVip3dVisible, vip3dErrorCode } from '../api';
import type { Vip3dPackage, Vip3dPlanTable } from '../types';
import { packageAsEventVip3d, useEventTableSplit, useInvalidateVip3d, useVip3dExample, useVip3dState, useVip3dStats, type Vip3dConsoleState } from './data';
import { DiffList } from './DiffList';
import { usePlan3dT } from './i18n';
import { canRequestWith, firstName, isRequestOpen, previewEventOf, statsParts, vip3dErrorKey, vip3dView } from './model';
import { AmberBanner, Card, Grid, H3, INK, KeyValues, LINE, Modal, ModalActions, ModalSum, PBtn, Pill, SF, Sub, Sw, Toggle, TopPreview } from './ui3d';
import { consolePageInput, Vip3dLivePreview, Vip3dPhoneWindow, Vip3dPreviewLauncher, type Vip3dPreviewFailure } from './Vip3dPreviewLauncher';

const EMPTY_PAGE = consolePageInput([]);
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

function ErrorLine({ text }: { text: string | null }) {
  return text ? <p role="alert" className="mt-3 text-[12.5px]" style={{ color: 'var(--acc-ff5c63)' }}>{text}</p> : null;
}

export function Vip3dTab(p: Vip3dTabProps) {
  const { t, date, dateLong, time } = usePlan3dT();
  const isOrg = !p.scope.venueId;
  const eventId = isOrg ? p.eventId : null;
  const scope3d = { venueId: p.scope.venueId, organizerUserId: p.scope.organizerUserId };
  const state = useVip3dState(scope3d, eventId, true);
  const stats = useVip3dStats(scope3d, vip3dView(state.data) === 'active');
  const invalidate = useInvalidateVip3d();
  const view = vip3dView(state.data);
  const eventOption = isOrg && eventId ? p.events.find((e) => e.id === eventId) ?? null : null;

  // Le plan vivant (pour l'aperçu en direct et les catégories de l'écart).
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

  const consolePage = useMemo(() => consolePageInput(categories.data ?? []), [categories.data]);
  const [phoneOpen, setPhoneOpen] = useState(false);
  // Un aperçu qui ne peut pas charger le DIT (jamais un cadre noir muet) : calque introuvable après une mise en ligne,
  // ou image de la salle refusée.
  const failedView = (why: Vip3dPreviewFailure) => (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center" style={{ color: 'rgba(255,255,255,.78)' }}>
      <p className="max-w-[340px] text-[14px] leading-[1.45]">{t(why === 'load' ? 'vip.plan3d.live.failedLoad' : 'vip.plan3d.live.failedImage')}</p>
      <button type="button" onClick={() => window.location.reload()} className="rounded-[12px] px-4 py-2 text-[13.5px] font-semibold" style={{ background: '#fff', color: '#0A0A0A' }}>{t('vip.plan3d.live.reload')}</button>
    </div>
  );
  // L'aperçu en direct montre une soirée : celle de l'en-tête (organisateur), sinon la prochaine qui a des tables (club).
  const liveEvent = isOrg ? eventOption : previewEventOf(p.events);
  const tableSplit = useEventTableSplit(view === 'active' ? liveEvent?.id ?? null : null);
  const livePage = useMemo(() => (tableSplit.data ? { ...consolePage, taken: tableSplit.data.taken, blockedTonight: tableSplit.data.blocked, reservationsByZone: tableSplit.data.byZone } : consolePage), [consolePage, tableSplit.data]);

  const [askOpen, setAskOpen] = useState(!!p.askOnOpen);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);

  if (state.isLoading) {
    return (
      <div className="max-w-[1080px]">
        <Grid>
          <Skeleton className="h-[420px] rounded-[18px]" />
          <Skeleton className="h-[420px] rounded-[18px]" />
        </Grid>
      </div>
    );
  }
  if (state.isError || !state.data) {
    return (
      <div className="max-w-[1080px]">
        <Card>
          <H3>{t('vip.plan3d.err.load')}</H3>
          <div className="mt-[18px]"><PBtn onClick={() => state.refetch()}>{t('vip.empty.retry')}</PBtn></div>
        </Card>
      </div>
    );
  }

  const s: Vip3dConsoleState = state.data;
  const foreign = !!s.foreign_event;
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
  // Date de « Plan du 11/12 » d'un paquet : celle de la demande qui l'a fait, sinon sa date de livraison.
  const planDateOf = (pk: Vip3dPackage) => (req && pk.request_id === req.id ? req.created_at : pk.created_at);
  const contactLine = req ? [req.contact_name, req.contact_phone ?? req.contact_email].filter(Boolean).join(' · ') : '';
  const planLine = req ? t('vip.plan3d.req.planLine', { date: date(req.created_at), n: req.plan.tables, c: req.plan.categories }) : '';

  let body: ReactNode = null;
  if (view === 'requested' || view === 'building') {
    // p2
    const building = view === 'building';
    const steps = [
      { title: t('vip.plan3d.req.step1'), small: req ? t('vip.plan3d.req.step1Small', { date: date(req.created_at), time: time(req.created_at), name: firstName(req.contact_name) }) : '', done: true },
      { title: t('vip.plan3d.req.step2'), small: t('vip.plan3d.req.step2Small'), done: building, cur: !building },
      { title: t('vip.plan3d.req.step3'), small: t('vip.plan3d.req.step3Small'), cur: building },
      { title: t('vip.plan3d.req.step4'), small: t('vip.plan3d.req.step4Small') },
    ];
    body = (
      <Grid>
        <Card>
          <H3>{t('vip.plan3d.req.title')}</H3>
          <Sub>{t(building ? 'vip.plan3d.req.leadBuilding' : 'vip.plan3d.req.lead')}</Sub>
          <Timeline steps={steps} />
          {req && <KeyValues rows={[{ label: t('vip.plan3d.req.contact'), value: contactLine }, { label: t('vip.plan3d.req.planSent'), value: planLine }]} />}
          <Sub className="mt-[14px]">{t('vip.plan3d.req.remind')}</Sub>
          {isRequestOpen(req) && <div className="mt-[18px]"><PBtn tone="danger" onClick={() => { setCancelError(null); setCancelOpen(true); }}>{t('vip.plan3d.req.cancel')}</PBtn></div>}
          <ErrorLine text={inlineError} />
        </Card>
        <Card black>
          <H3>{t('vip.plan3d.req.meanwhile')}</H3>
          <Sub>{t('vip.plan3d.req.meanwhileBody')}</Sub>
        </Card>
      </Grid>
    );
  } else if (view === 'active' && pkg) {
    // p3
    const asClient = packageAsEventVip3d(pkg, s.scope, planTables);
    const seenParts = statsParts(stats.data);
    body = (
      <Grid>
        {/* Le plan entier tient dans le cadre, qui suit la fenêtre : rien à faire défiler pour voir la salle. */}
        <div className="relative overflow-hidden rounded-[14px]" data-theme-island="dark" style={{ height: 'max(420px, calc(100dvh - 250px))', background: '#000', border: '1px solid rgba(255,255,255,.08)' }}>
          <Vip3dLivePreview
            vip3d={asClient}
            page={livePage}
            title={liveEvent?.title ?? t('vip.plan3d.preview.title')}
            subtitle={liveEvent ? t('vip.plan3d.live.forNight', { date: dateLong(liveEvent.startAt) }) : t('vip.plan3d.live.noNight')}
            fallback={pkg.manifest ? <TopPreview prefix={pkg.storage_prefix} manifest={pkg.manifest} tag={t('vip.plan3d.active.previewTag')} fill /> : null}
            failed={failedView}
          />
        </div>
        <Card>
          <div className="flex items-center gap-[10px]"><H3>{t('vip.plan3d.active.title')}</H3><Pill tone="g">{t('vip.plan3d.pill.online')}</Pill></div>
          <KeyValues rows={[
            { label: t('vip.plan3d.active.since'), value: dateLong(pkg.activated_at) },
            { label: t('vip.plan3d.active.madeFor'), value: t('vip.plan3d.active.madeForValue', { date: date(planDateOf(pkg)), n: pkg.plan.tables }) },
            ...(seenParts ? [{ label: t('vip.plan3d.stats.label'), value: seenParts.map((x) => t(x.key, { n: x.n })).join(' · ') }] : []),
          ]} />
          <Toggle title={t('vip.plan3d.active.show')} hint={t(pkg.owner_visible ? 'vip.plan3d.active.showHintOn' : 'vip.plan3d.active.showHint')}>
            <Sw checked={pkg.owner_visible} disabled={busy === 'visible'} label={t('vip.plan3d.active.show')}
              onChange={(v) => void run('visible', () => setVip3dVisible(scope3d, v, isOrg ? pkg.id : null), t(v ? 'vip.plan3d.active.shown' : 'vip.plan3d.active.hidden'))} />
          </Toggle>
          <div className="mt-4 flex gap-2"><PBtn onClick={() => setPhoneOpen(true)}>{t('vip.plan3d.sim.open')}</PBtn></div>
          {phoneOpen && (
            <Vip3dPhoneWindow
              vip3d={asClient}
              page={livePage}
              title={liveEvent?.title ?? t('vip.plan3d.preview.title')}
              subtitle={t('vip.plan3d.preview.subtitle')}
              label={t('vip.plan3d.sim.title')}
              closeLabel={t('vip.plan3d.sim.close')}
              choseText={t('vip.plan3d.preview.chose')}
              failed={failedView}
              onClose={() => setPhoneOpen(false)}
            />
          )}
          <ErrorLine text={inlineError} />
          {isRequestOpen(req) && req && (
            // Une demande de mise à jour encore ouverte alors que la 3D est revenue (plan remis à l'identique puis
            // réactivé) : elle reste visible et annulable, jamais oubliée en base.
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="text-[13.5px] font-semibold" style={{ color: INK(0.7) }}>{t('vip.plan3d.req.sentOn', { date: date(req.created_at) })}</span>
              <PBtn tone="danger" onClick={() => { setCancelError(null); setCancelOpen(true); }}>{t('vip.plan3d.req.cancel')}</PBtn>
            </div>
          )}
          <Sub className="mt-4">{t('vip.plan3d.active.note')}</Sub>
        </Card>
      </Grid>
    );
  } else if ((view === 'cut' || view === 'cut_yuno') && pkg) {
    // p4
    const yuno = view === 'cut_yuno';
    const cutAt = s.event_cut?.cut_at ?? pkg.disabled_at;
    const diff = s.event_cut?.plan_diff ?? pkg.plan_diff;
    const updateOpen = isRequestOpen(req);
    body = (
      <>
        {yuno
          ? <AmberBanner title={t('vip.plan3d.cut.bannerYuno')} body={t('vip.plan3d.cut.bannerYunoBody')} />
          : <AmberBanner title={t(s.event_cut ? 'vip.plan3d.cut.bannerEvent' : 'vip.plan3d.cut.banner', { date: date(cutAt) })} body={t('vip.plan3d.cut.bannerBody')} />}
        <Grid>
          <Card>
            {!yuno && <H3>{t('vip.plan3d.cut.changedTitle')}</H3>}
            {!yuno && (s.can_reactivate
              ? <p className="mt-3 flex items-center gap-2 text-[13.5px] font-semibold" style={{ color: 'var(--acc-22c55e)' }}><Check className="h-4 w-4" />{t('vip.plan3d.cut.restored')}</p>
              : <DiffList diff={diff} categoryOf={categoryOf} />)}
            <div className={`${yuno ? '' : 'mt-[18px] '}flex flex-wrap gap-2`}>
              {s.can_reactivate && !yuno ? (
                <PBtn tone="pri" disabled={busy === 'reactivate'} onClick={() => void run('reactivate', () => reactivateVip3d(scope3d, eventId), t('vip.plan3d.cut.reactivated'))}>
                  {busy === 'reactivate' && <Loader2 className="h-4 w-4 animate-spin" />}{t('vip.plan3d.cut.reactivate')}
                </PBtn>
              ) : updateOpen && req ? (
                <span className="inline-flex items-center py-[11px] text-[13.5px] font-semibold" style={{ color: INK(0.7) }}>{t('vip.plan3d.req.sentOn', { date: date(req.created_at) })}</span>
              ) : (
                <PBtn tone="amber" disabled={!canAsk} onClick={() => setAskOpen(true)}>{t('vip.plan3d.cut.askUpdate')}</PBtn>
              )}
              {updateOpen && <PBtn tone="danger" onClick={() => { setCancelError(null); setCancelOpen(true); }}>{t('vip.plan3d.req.cancel')}</PBtn>}
              {!yuno && !s.can_reactivate && <PBtn tone="ghost" onClick={p.onGoTo2d}>{t('vip.plan3d.cut.backToPlan')}</PBtn>}
            </div>
            <ErrorLine text={inlineError} />
            {!yuno && !s.can_reactivate && <Sub className="mt-[14px]">{t('vip.plan3d.cut.hint')}</Sub>}
          </Card>
          <div>{pkg.manifest && <TopPreview prefix={pkg.storage_prefix} manifest={pkg.manifest} dim tag={t('vip.plan3d.cut.previewTag', { date: date(planDateOf(pkg)) })} />}</div>
        </Grid>
      </>
    );
  } else {
    // p1 (et demande refusée, D7)
    body = <Intro isOrg={isOrg} refused={view === 'refused' ? req?.refused_reason ?? '' : null} canAsk={canAsk} onAsk={() => setAskOpen(true)} noEvent={isOrg && !eventId} foreign={foreign} />;
  }

  return (
    <div className="max-w-[1080px] space-y-[18px]">
      <div>{body}</div>
      {isOrg && s.packages.length > 0 && (
        <OrgRooms packages={s.packages.filter((x) => x.id !== pkg?.id || view === 'none' || view === 'refused')} planDateOf={planDateOf}
          busy={busy} onVisible={(pk, v) => void run(`visible:${pk.id}`, () => setVip3dVisible(scope3d, v, pk.id), t(v ? 'vip.plan3d.active.shown' : 'vip.plan3d.active.hidden'))} />
      )}
      <Vip3dRequestDialog open={askOpen} onOpenChange={closeAsk} scope={p.scope} state={s} update={view === 'cut' || view === 'cut_yuno'}
        event={eventOption && !foreign ? { id: eventOption.id, title: eventOption.title } : null} onSent={reload} />
      {req && (
        <Modal open={cancelOpen} onOpenChange={(o) => { if (!cancelBusy) setCancelOpen(o); }} title={t('vip.plan3d.req.cancelTitle')} lead={t('vip.plan3d.req.cancelChange')}>
          <ModalSum rows={[{ label: t('vip.plan3d.req.contact'), value: contactLine }, { label: t('vip.plan3d.req.planSent'), value: planLine }]} />
          <ErrorLine text={cancelError} />
          <ModalActions>
            <PBtn tone="ghost" disabled={cancelBusy} onClick={() => setCancelOpen(false)}>{t('vip.confirm.back')}</PBtn>
            <PBtn tone="pri" disabled={cancelBusy} onClick={async () => {
              setCancelBusy(true);
              setCancelError(null);
              try {
                await cancelVip3dRequest(req.id);
                toast.success(t('vip.plan3d.req.cancelled'));
                setCancelOpen(false);
                reload();
              } catch (e) {
                setCancelError(errorText(t, e));
              } finally {
                setCancelBusy(false);
              }
            }}>{cancelBusy && <Loader2 className="h-4 w-4 animate-spin" />}{t('vip.plan3d.req.cancel')}</PBtn>
          </ModalActions>
        </Modal>
      )}
    </div>
  );
}

// ── p1 : jamais demandé (et demande refusée, D7) ─────────────────────────────────────────────────
function Intro({ isOrg, refused, canAsk, onAsk, noEvent, foreign = false }: { isOrg: boolean; refused: string | null; canAsk: boolean; onAsk: () => void; noEvent: boolean; foreign?: boolean }) {
  const { t } = usePlan3dT();
  const example = useVip3dExample(true);
  const ex = example.data?.vip3d ?? null;
  return (
    <>
      {refused !== null && (
        // Demande refusée : le mot est à valider par Paul (Q5). Rien d'autre que la clé provisoire et le motif écrit par Yuno.
        <div role="status" className="mb-[18px] rounded-[14px] px-4 py-[14px] text-[13px]" style={{ background: SF.card, border: `1px solid ${LINE}`, color: INK(0.8) }}>
          <b>{t('vip.plan3d.refused.TODO')}</b>{refused ? <span className="ml-2" style={{ color: INK(0.6) }}>{refused}</span> : null}
        </div>
      )}
      <Grid>
        <Card>
          <Pill tone="n">{t('vip.plan3d.intro.badge')}</Pill>
          <H3 className="mt-3" style={{ fontSize: 22 }}>{t('vip.plan3d.intro.title')}</H3>
          <Sub style={{ fontSize: 14 }}>{t('vip.plan3d.intro.body')}</Sub>
          <ol className="mt-[18px] grid grid-cols-3 gap-[10px]">
            {[t('vip.plan3d.intro.step1'), t('vip.plan3d.intro.step2'), t(isOrg ? 'vip.plan3d.intro.step3Org' : 'vip.plan3d.intro.step3')].map((txt, i) => (
              <li key={i} className="rounded-[14px] p-3" style={{ background: SF.black, border: `1px solid ${LINE}` }}>
                <b className="mb-2 inline-grid h-[22px] w-[22px] place-items-center rounded-[7px] text-[12px]" style={{ background: SF.chip, color: INK(1) }}>{i + 1}</b>
                <p className="text-[12.5px] leading-[1.45]" style={{ color: INK(0.62) }}>{txt}</p>
              </li>
            ))}
          </ol>
          <Sub className="mt-4">{t('vip.plan3d.intro.note')}</Sub>
          {!canAsk && <p className="mt-3 text-[12.5px]" style={{ color: 'var(--acc-fbbf24)' }}>{t('vip.plan3d.intro.noPlan')}</p>}
          {noEvent && <Sub className="mt-3">{t('vip.plan3d.org.pickEvent')}</Sub>}
          {foreign && <Sub className="mt-3">{t('vip.plan3d.org.foreignEvent')}</Sub>}
          <div className="mt-5 flex flex-wrap gap-2">
            <PBtn tone="pri" disabled={!canAsk} onClick={onAsk}>{t('vip.plan3d.intro.ask')}</PBtn>
            <Vip3dPreviewLauncher vip3d={ex} page={example.data?.page ?? EMPTY_PAGE} title={t('vip.plan3d.preview.exampleTitle')} subtitle={t('vip.plan3d.preview.subtitle')} choseText={t('vip.plan3d.preview.chose')}>
              {(open) => <PBtn tone="ghost" onClick={open}>{t('vip.plan3d.intro.example')}</PBtn>}
            </Vip3dPreviewLauncher>
          </div>
        </Card>
        {ex ? <div><TopPreview prefix={ex.storage_prefix} manifest={ex.manifest} tag={t('vip.plan3d.intro.exampleTag')} /></div> : <div className="hidden lg:block" />}
      </Grid>
    </>
  );
}

// ── p2 : frise des quatre étapes (`.timeline`) ───────────────────────────────────────────────────
function Timeline({ steps }: { steps: { title: string; small: string; done?: boolean; cur?: boolean }[] }) {
  return (
    <ol className="mt-[18px]">
      {steps.map((s, i) => (
        <li key={i} className="relative flex gap-3 pb-4 last:pb-0">
          {i < steps.length - 1 && <span aria-hidden className="absolute bottom-[2px] left-[10px] top-6 w-[2px]" style={{ background: LINE }} />}
          <b className="relative z-[1] grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full text-[11px]"
            style={s.done ? { background: '#22C55E', color: '#04130a' } : s.cur ? { background: '#3B82F6', color: '#fff' } : { background: SF.chip, color: INK(0.5) }}>
            {s.done ? '✓' : i + 1}
          </b>
          <div className="text-[13.5px]" style={{ color: INK(1) }}>
            {s.title}
            {s.small && <small className="block text-[12px]" style={{ color: INK(0.45) }}>{s.small}</small>}
          </div>
        </li>
      ))}
    </ol>
  );
}

// ── Organisateur : ses salles en 3D (D7, hors maquette) ──────────────────────────────────────────
function OrgRooms({ packages, planDateOf, busy, onVisible }: {
  packages: Vip3dPackage[]; planDateOf: (p: Vip3dPackage) => string; busy: string | null; onVisible: (p: Vip3dPackage, v: boolean) => void;
}) {
  const { t, date } = usePlan3dT();
  if (!packages.length) return null;
  return (
    <Card>
      <H3>{t('vip.plan3d.org.rooms')}</H3>
      <Sub>{t('vip.plan3d.org.roomsLead')}</Sub>
      <div className="mt-3 overflow-hidden rounded-[14px]" style={{ border: `1px solid ${LINE}` }}>
        {packages.map((pk, i) => (
          <div key={pk.id} className="flex flex-wrap items-center gap-3 px-[14px] py-[11px]" style={{ borderTop: i ? `1px solid ${INK(0.06)}` : undefined }}>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-[10px] text-[13.5px] font-semibold" style={{ color: INK(1) }}>
                {t('vip.plan3d.active.title')}
                {pk.status === 'active' ? <Pill tone="g">{t('vip.plan3d.pill.online')}</Pill> : <Pill tone="a">{t('vip.plan3d.pill.outdated')}</Pill>}
              </div>
              <div className="text-[12px]" style={{ color: INK(0.5) }}>{t('vip.plan3d.org.roomLine', { date: date(planDateOf(pk)), n: pk.plan.tables })}</div>
            </div>
            {pk.status === 'active' && <Sw checked={pk.owner_visible} disabled={busy === `visible:${pk.id}`} label={t('vip.plan3d.active.show')} onChange={(v) => onVisible(pk, v)} />}
          </div>
        ))}
      </div>
    </Card>
  );
}
