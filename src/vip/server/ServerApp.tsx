/**
 * L'app du serveur VIP (Yuno Pro, `/vip-host`) : quatre onglets (Accueil, Salle, Commandes, Tables), le « + » au
 * centre de la barre, les feuilles (fiche d'une table, relecture d'une commande, addition, moment, avatar), les flux
 * pas à pas, la recherche, le scan, et la double validation (VipConfirm) de tout geste important.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Home, LayoutGrid, Loader2, Plus, ReceiptText, Rows3, CalendarOff, Users } from 'lucide-react';
import { useLocaleSection } from '@/contexts/LanguageContext';
import { useStaffNotifications } from '@/hooks/useStaffNotifications';
import { VipConfirm } from '../shared/VipConfirm';
import { reservationStage } from '../lib/states';
import { vipArrivalCopy } from '@/lib/vipArrival';
import { Flows } from './Flows';
import { HomeTab } from './HomeTab';
import { OrdersTab } from './OrdersTab';
import { ScanOverlay, SearchOverlay } from './Overlays';
import { ReviewSheet } from './ReviewSheet';
import { SalleTab } from './SalleTab';
import { ServerProvider, useServer, type Tab } from './ServerContext';
import { AdditionSheet, AvatarSheet, LegendSheet, MomentSheet, PlusSheet } from './Sheets';
import { TableSheet } from './TableSheet';
import { TablesTab } from './TablesTab';
import { openOrders } from './todo';
import { InfoModal, Toast } from './ui';
import './server.css';

export function ServerApp() {
  const ready = useLocaleSection('vip');
  return (
    <div className="vs-app">
      <div className="vs-amb" />
      {ready ? <ServerProvider><Shell /></ServerProvider> : <Center><Loader2 className="h-6 w-6 animate-spin" /></Center>}
    </div>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-8 text-center">{children}</div>;
}

function Shell() {
  const s = useServer();
  const n = s.night;
  useDeepLinks();
  useNotifications();

  if (n.identityLoading || n.eventsLoading) return <Center><Loader2 className="h-6 w-6 animate-spin" style={{ color: 'var(--vs-t3)' }} /></Center>;
  if (n.noScope) return <Center><Users className="h-8 w-8" style={{ color: 'var(--vs-t3)' }} /><b className="text-[18px]">{s.t('vip.server.empty.noScope')}</b><p className="text-[14px]" style={{ color: 'var(--vs-t2)' }}>{s.t('vip.server.empty.noScopeSub')}</p></Center>;
  if (!n.eventId) return (
    <Center>
      <CalendarOff className="h-8 w-8" style={{ color: 'var(--vs-t3)' }} />
      <b className="text-[18px]">{s.t('vip.server.empty.noEvent')}</b>
      <p className="text-[14px]" style={{ color: 'var(--vs-t2)' }}>{s.t('vip.server.empty.noEventSub')}</p>
      <button type="button" className="vs-btn gh mt-2" onClick={() => s.setSheet({ kind: 'avatar' })}>{s.t('vip.server.avatar.open')}</button>
      <AvatarSheet />
    </Center>
  );
  if (!s.tonight) return n.tonightError
    ? <Center><b className="text-[18px]">{s.t('vip.server.empty.error')}</b><button type="button" className="vs-btn gh" onClick={() => void n.refresh()}>{s.t('vip.server.empty.retry')}</button></Center>
    : <Center><Loader2 className="h-6 w-6 animate-spin" style={{ color: 'var(--vs-t3)' }} /></Center>;

  return (
    <>
      {s.tab === 'salle' ? <SalleTab /> : (
        <div className="vs-page" key={s.tab}>
          {s.tab === 'home' && <HomeTab />}
          {s.tab === 'orders' && <OrdersTab />}
          {s.tab === 'tables' && <TablesTab />}
        </div>
      )}
      <Nav />
      <TableSheet />
      <ReviewSheet />
      <AdditionSheet />
      <MomentSheet />
      <PlusSheet />
      <LegendSheet />
      <AvatarSheet />
      <Flows />
      {s.overlay === 'search' && <SearchOverlay />}
      {s.overlay === 'scan' && <ScanOverlay />}
      <Toast toast={s.toast} onClose={() => s.setToast(null)} />
      <InfoModal open={!!s.modal} title={s.modal?.title ?? ''} body={s.modal?.body ?? ''} okLabel={s.t('vip.server.ok')} onClose={() => s.setModal(null)} />
      {s.confirm && (
        <VipConfirm
          {...s.confirm}
          open
          onOpenChange={(o) => { if (!o) s.ask(null); }}
          cancelLabel={s.confirm.cancelLabel ?? s.t('vip.server.cancel')}
        />
      )}
    </>
  );
}

function Nav() {
  const s = useServer();
  const t0 = s.tonight!;
  const badges = useMemo(() => {
    const o = openOrders(t0.orders);
    const calls = t0.requests.filter((r) => r.status === 'open').length;
    const arrived = t0.reservations.filter((r) => reservationStage(r) === 'arrived').length;
    return { home: calls + arrived, orders: o.review.length + o.deliver.length };
  }, [t0]);
  const item = (key: Tab, label: string, Icon: typeof Home, badge?: number) => (
    <button type="button" className={`it ${s.tab === key ? 'on' : ''}`} aria-current={s.tab === key ? 'page' : undefined} onClick={() => { s.setTab(key); s.setSheet(null); }}>
      <Icon className="h-[22px] w-[22px]" strokeWidth={s.tab === key ? 2.2 : 1.8} />
      {label}
      {!!badge && <span className="bd vs-n" aria-label={s.tx('vip.server.nav.badge', { n: badge })}>{badge > 99 ? '99+' : badge}</span>}
    </button>
  );
  const plusOn = s.sheet?.kind === 'plus';
  return (
    <nav className="vs-nav" aria-label={s.t('vip.server.nav.label')}>
      {item('home', s.t('vip.server.tab.home'), Home, badges.home)}
      {item('salle', s.t('vip.server.tab.salle'), LayoutGrid)}
      <div className={`pl ${plusOn ? 'on' : ''}`}>
        <button type="button" className="o" aria-label={s.t('vip.server.plus.open')} aria-expanded={plusOn} onClick={() => s.setSheet(plusOn ? null : { kind: 'plus' })}><Plus className="h-7 w-7" /></button>
      </div>
      {item('orders', s.t('vip.server.tab.orders'), ReceiptText, badges.orders)}
      {item('tables', s.t('vip.server.tab.tables'), Rows3)}
    </nav>
  );
}

/** `?event=…&order=…` (relecture) ou `&reservation=…` (fiche) : ouvert depuis une notification. Lu une fois. */
function useDeepLinks() {
  const s = useServer();
  const [params, setParams] = useSearchParams();
  const done = useRef(false);
  const wantedEvent = params.get('event');
  useEffect(() => {
    if (wantedEvent && s.night.eventId && wantedEvent !== s.night.eventId && s.events.some((e) => e.id === wantedEvent)) s.night.selectEvent(wantedEvent);
  }, [wantedEvent, s.night, s.events]);
  useEffect(() => {
    if (done.current || !s.tonight) return;
    if (wantedEvent && s.night.eventId !== wantedEvent) return;
    const order = params.get('order');
    const res = params.get('reservation');
    if (!order && !res) return;
    done.current = true;
    if (order && s.tonight.orders.some((o) => o.id === order)) { s.setTab('orders'); s.setSheet({ kind: 'review', orderId: order }); }
    else if (res && s.resById.has(res)) s.openTable({ reservationId: res });
    const next = new URLSearchParams(params);
    next.delete('order'); next.delete('reservation'); next.delete('event');
    setParams(next, { replace: true });
  }, [s, params, setParams, wantedEvent]);
}

/**
 * Notifications du staff (`vip_entry`, `vip_order_request`) : une bulle dans l'app (avec son et vibration selon les
 * réglages de l'avatar), soldées quand la chose est traitée (installé, commande relue).
 */
function useNotifications() {
  const s = useServer();
  const eventIds = useMemo(() => (s.night.eventId ? [s.night.eventId] : []), [s.night.eventId]);
  const { notifications, markAsRead } = useStaffNotifications({ venueId: s.event?.venueId ?? null, targetRole: 'vip_host', autoPlay: s.sound, eventIds });
  const seen = useRef<Set<string> | null>(null);

  useEffect(() => {
    const mine = notifications.filter((n) => (n.notificationType === 'vip_entry' || n.notificationType === 'vip_order_request') && (!n.eventId || n.eventId === s.night.eventId));
    if (seen.current === null) { seen.current = new Set(mine.map((n) => n.id)); return; }
    for (const n of mine) {
      if (seen.current.has(n.id) || n.readAt) continue;
      seen.current.add(n.id);
      s.buzz('light');
      if (n.notificationType === 'vip_order_request') {
        const orderId = (n.metadata?.order_id as string | undefined) ?? (n.referenceType === 'order' ? n.referenceId : undefined);
        s.info(n.title || s.t('vip.server.notif.order'), n.message, orderId ? { label: s.t('vip.server.notif.review'), run: () => { s.setTab('orders'); s.setSheet({ kind: 'review', orderId }); } } : undefined);
      } else {
        const resId = n.referenceId;
        // Une bulle par personne qui passe la porte, dans la langue du serveur (16/12).
        const lang = s.language === 'en' || s.language === 'es' ? s.language : 'fr';
        const perPerson = vipArrivalCopy(n.metadata as Parameters<typeof vipArrivalCopy>[0], lang);
        s.info(perPerson?.title ?? (n.title || s.t('vip.server.notif.entry')), perPerson?.body ?? n.message, resId ? { label: s.t('vip.server.notif.see'), run: () => s.openTable({ reservationId: resId }) } : undefined);
      }
    }
  }, [notifications, s]);

  // Solder : arrivée installée / commande plus en attente de relecture.
  useEffect(() => {
    if (!s.tonight) return;
    for (const n of notifications) {
      if (n.readAt) continue;
      if (n.notificationType === 'vip_entry' && n.referenceId) {
        const r = s.resById.get(n.referenceId);
        if (r && reservationStage(r) !== 'arrived') markAsRead(n.id);
      } else if (n.notificationType === 'vip_order_request') {
        const id = (n.metadata?.order_id as string | undefined) ?? n.referenceId;
        const o = id ? s.tonight.orders.find((x) => x.id === id) : undefined;
        if (o && o.status !== 'pending') markAsRead(n.id);
      }
    }
  }, [notifications, s.tonight, s.resById, markAsRead]);
}

