/**
 * Coquille des six pages VIP de la Console, la même au club, au manager et chez l'organisateur :
 * en-tête (OwnerHeader au club / manager, en-tête de page dans la Console Organisateur dont le layout porte déjà la
 * barre), sélecteur de soirée partagé (`?event=`) là où la maquette en a un, onglets des pages VIP pour le manager (il
 * n'a pas de barre latérale), états de chargement / vide. Chaque session remplit SA page dans son dossier.
 */
import { type ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { CalendarX2 } from 'lucide-react';
import { OwnerHeader } from '@/components/OwnerHeader';
import { OrgPage, OrgPageHeader } from '@/components/org-ui';
import { useLanguage, useLocaleSection } from '@/contexts/LanguageContext';
import { Skeleton } from '@/components/ui/skeleton';
import { useVipEvents, useVipPagesAllowed, useVipScope, useVipSelectedEvent, type VipEventOption } from '../lib/hooks';
import { VIP_PAGES, vipHref, type VipPage } from '../lib/routes';
import type { VipScope } from '../lib/types';
import { VipEventPicker } from './VipEventPicker';
import { HAS_QR_PRINT, VipQrPrintSlot } from './VipQrPrintSlot';

export interface VipPageContext {
  scope: VipScope;
  events: VipEventOption[];
  eventId: string | null;
  setEventId: (id: string) => void;
}

export interface VipPageShellProps {
  page: VipPage;
  /**
   * La page travaille sur UNE soirée (sélecteur dans l'en-tête, `?event=`). `'organizer'` = seulement dans la Console
   * Organisateur (plan et carte d'un organisateur sans club vivent sur la soirée ; ceux d'un club, au club).
   */
  withEvent?: boolean | 'organizer';
  /** Boutons de droite de l'en-tête (« Exporter la liste », « Inviter un serveur »…). */
  actions?: ReactNode;
  /** Pastille à côté du sélecteur (« En direct »). */
  badge?: ReactNode;
  children: (ctx: VipPageContext) => ReactNode;
}

export function VipPageShell({ page, withEvent: withEventProp = false, actions: pageActions, badge, children }: VipPageShellProps) {
  const ready = useLocaleSection('vip');
  const { t } = useLanguage();
  const scope = useVipScope();
  const allowed = useVipPagesAllowed();
  const withEvent = withEventProp === 'organizer' ? scope.mode === 'organizer' : withEventProp;
  const eventsQuery = useVipEvents(scope);
  const events = eventsQuery.data ?? [];
  const [eventId, setEventId] = useVipSelectedEvent(eventsQuery.data);
  const title = ready ? t(VIP_PAGES.find((p) => p.page === page)!.titleKey) : '';
  // Plan de salle : « Imprimer les QR des tables » (maquette) s'ajoute aux actions de la page, quelle qu'elle soit.
  const actions = page === 'plan' && HAS_QR_PRINT && !scope.loading
    ? <>{pageActions}<VipQrPrintSlot scope={scope} eventId={eventId} /></>
    : pageActions;

  const picker = withEvent && events.length > 0
    ? <div className="flex items-center gap-2"><VipEventPicker events={events} value={eventId} onChange={setEventId} />{badge}</div>
    : null;

  // Page fermée à ce compte (manager « Service VIP » seul sur Plan / Tables et tarifs) : retour à la Vue d'ensemble.
  if (!scope.loading && !allowed.has(page)) return <Navigate to={vipHref(scope.prefix, 'home')} replace />;

  let body: ReactNode;
  if (!ready || scope.loading || (withEvent && eventsQuery.isLoading)) {
    body = <VipShellSkeleton />;
  } else if (withEvent && eventsQuery.isError) {
    body = <VipLoadError onRetry={() => eventsQuery.refetch()} />;
  } else if (withEvent && events.length === 0) {
    body = <VipEmptyNoEvents prefix={scope.prefix} />;
  } else {
    body = children({ scope, events, eventId, setEventId });
  }

  if (scope.mode === 'organizer') {
    return (
      <OrgPage>
        <OrgPageHeader title={title} actions={<>{picker}{actions}</>} />
        <div className="space-y-4">{body}</div>
      </OrgPage>
    );
  }
  return (
    <div className="min-h-screen">
      <OwnerHeader title={title} rightContent={<div className="hidden items-center gap-2 md:flex">{actions}</div>} />
      <div className="mx-auto w-full max-w-[1400px] space-y-4 px-3 pb-24 pt-4 sm:px-4">
        {scope.mode === 'manager' && ready && <VipSubNav prefix={scope.prefix} current={page} />}
        {(picker || actions) && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            {picker ?? <span />}
            {actions && <div className="flex flex-wrap items-center gap-2 md:hidden">{actions}</div>}
          </div>
        )}
        {body}
      </div>
    </div>
  );
}

/** Onglets des six pages VIP — pour la Console Manager, qui n'a pas de barre latérale. */
export function VipSubNav({ prefix, current }: { prefix: VipScope['prefix']; current: VipPage }) {
  const { t } = useLanguage();
  const allowed = useVipPagesAllowed();
  const location = useLocation();
  const event = new URLSearchParams(location.search).get('event');
  return (
    <nav aria-label={t('vip.subnav.label')} className="-mx-1 overflow-x-auto">
      <div className="flex min-w-max gap-1 px-1">
        {VIP_PAGES.filter((p) => allowed.has(p.page)).map((p) => {
          const active = p.page === current;
          return (
            <Link key={p.page} to={vipHref(prefix, p.page, event)} aria-current={active ? 'page' : undefined}
              className="whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors"
              style={active
                ? { background: 'rgb(var(--ink)/0.95)', color: 'var(--sf-0a0a0c)' }
                : { background: 'rgb(var(--ink)/0.05)', color: 'rgb(var(--ink)/0.7)', border: '1px solid rgb(var(--ink)/0.08)' }}>
              {t(p.navKey)}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

export function VipShellSkeleton() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-20 w-full rounded-[18px]" />
      <div className="grid gap-3 lg:grid-cols-[320px_1fr]">
        <Skeleton className="h-[420px] rounded-[18px]" />
        <Skeleton className="h-[420px] rounded-[18px]" />
      </div>
    </div>
  );
}

export function VipEmptyNoEvents({ prefix }: { prefix: VipScope['prefix'] }) {
  const { t } = useLanguage();
  return (
    <VipEmptyState
      icon={<CalendarX2 className="h-6 w-6" />}
      title={t('vip.empty.noEvents.title')}
      body={t('vip.empty.noEvents.body')}
      action={<Link to={vipHref(prefix, 'rates')} className="inline-flex h-10 items-center rounded-[12px] px-4 text-[14px] font-semibold"
        style={{ background: 'rgb(var(--ink)/0.95)', color: 'var(--sf-0a0a0c)' }}>{t('vip.empty.noEvents.cta')}</Link>}
    />
  );
}

export function VipEmptyState({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[18px] px-6 py-14 text-center"
      style={{ background: 'var(--sf-0a0a0c)', border: '1px solid rgb(var(--ink)/0.085)' }}>
      {icon && <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full" style={{ background: 'rgb(var(--ink)/0.06)', color: 'rgb(var(--ink)/0.6)' }}>{icon}</div>}
      <h2 className="text-[16px] font-semibold" style={{ color: 'rgb(var(--ink)/0.95)' }}>{title}</h2>
      {body && <p className="mt-1.5 max-w-md text-[13px]" style={{ color: 'rgb(var(--ink)/0.55)' }}>{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function VipLoadError({ onRetry }: { onRetry: () => void }) {
  const { t } = useLanguage();
  return (
    <VipEmptyState title={t('vip.empty.loadError')}
      action={<button type="button" onClick={onRetry} className="h-10 rounded-[12px] px-4 text-[14px] font-semibold"
        style={{ background: 'rgb(var(--ink)/0.06)', color: 'rgb(var(--ink)/0.9)', border: '1px solid rgb(var(--ink)/0.1)' }}>{t('vip.empty.retry')}</button>} />
  );
}
