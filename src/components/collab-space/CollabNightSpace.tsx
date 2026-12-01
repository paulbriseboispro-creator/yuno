import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, Armchair, Banknote, Check, ChevronDown, Circle, Clock, ConciergeBell, Copy, ExternalLink,
  Eye, FileSignature, Handshake, Link2, Megaphone, Pause, Percent, Settings2, ScanLine, Ticket,
  TriangleAlert, Users, BarChart3, Euro, MousePointerClick, ArrowUpRight, UserPlus, LayoutTemplate, ListChecks,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import {
  OrgButton, OrgCard, OrgPill, RED, POS, T1, T2, T3, BORDER, F_BORDER, INNER_BG,
} from '@/components/org-ui';
import { PartyAvatar } from '@/components/coorg/coorgUi';
import { collabEventHref, collabToolHref, collabToolPaths, type CollabTool } from '@/lib/collabTrail';
import { TICKETS_MARKETING_LIVE } from '@/lib/ticketsMarketing';
import { tixRoutes } from '@/tickets/analytics/routes';
import { publicUrl } from '@/lib/native';
import { toast } from 'sonner';
import { CollabActionControls } from '@/components/collab/CollabActionControls';
import { ToolPeek } from './ToolPeek';
import { useToolPeek } from './useToolPeek';
import { CollabMessageThread } from '@/components/collab/CollabMessageThread';
import { AccountCard, ArrivalsCard, ContributionCard, LiveNowCard, RecapNowCard } from './NightPhaseCards';
import {
  SET_TOOLS, buildTodo, iHandle, myOpenTodo, partnerOpenTodo, phases,
  type NightSpaceModel, type SetKey, type ToolKey, type TodoItem,
} from './model';
import { useCs, type CsWords, type Tr } from './i18n';
import { phaseLabel, setMeta, toolLabel } from './labels';

const TOOL_ICON: Record<ToolKey, LucideIcon> = {
  ticketing: Ticket, guestlist: ListChecks, tables: Armchair, vipservice: ConciergeBell, door: ScanLine,
  page: LayoutTemplate, links: Link2, partners: Handshake, promocodes: Percent, promoters: Megaphone, stripe: Banknote,
};

/**
 * La page d'UNE soirée partagée (espace v3). La MÊME structure pour les deux
 * parties : ce qui reste à faire, où en est la vente, qui s'occupe de quoi, qui
 * reçoit l'argent. `surface = 'guest'` la rend dans l'espace invité (pas de
 * Console : les outils deviennent des aperçus).
 */
export function CollabNightSpace({ m, surface = 'console', onGuestTool }: {
  m: NightSpaceModel; surface?: 'console' | 'guest';
  /** Espace invité : « Voir » ouvre l'onglet qui montre l'outil (l'invité n'a pas de lecture de base). */
  onGuestTool?: (t: ToolKey) => void;
}) {
  const w = useCs();
  const [params] = useSearchParams();
  const [moreOpen, setMoreOpen] = useState(params.get('more') === '1');
  const [peek, setPeek] = useState<ToolKey | null>((params.get('peek') as ToolKey | null) ?? null);
  const meName = surface === 'guest' ? m.me.name : w.t('Toi', 'You', 'Tú');
  const peekQ = useToolPeek(m, peek, m.clubId ?? null, w.lang);

  const live = m.phase === 'live' && !!m.night;
  const after = m.phase === 'after' && !!m.recap;
  const opsMine = m.holders.operations !== 'partner';
  const money = after && !m.hideMoney ? <AccountCard m={m} /> : <MoneyCard m={m} />;
  const left = live ? (
    <>
      <ArrivalsCard m={m} />
      <SetsCard m={m} meName={meName} surface={surface} onPeek={onGuestTool ?? setPeek} />
    </>
  ) : after ? (
    <>
      <ContributionCard m={m} partnersHref={collabEventHref(m.me.side, m.eventId, 'partners')} />
      <SalesCard m={m} surface={surface} />
      <SetsCard m={m} meName={meName} surface={surface} onPeek={onGuestTool ?? setPeek} />
    </>
  ) : (
    <>
      <SetsCard m={m} meName={meName} surface={surface} onPeek={onGuestTool ?? setPeek} />
      <SalesCard m={m} surface={surface} />
    </>
  );
  return (
    <div className="space-y-4">
      {surface === 'console' && <Header m={m} />}
      {surface === 'console' && <CollabActionControls eventId={m.eventId} myRole={m.me.side} isPaused={!!m.paused} requestsOnly />}
      {live ? <LiveNowCard m={m} opsMine={opsMine} onPeekDoor={() => setPeek('door')} doorHref={toolHref(m, 'door')} vipHref={toolHref(m, 'vipservice')} />
        : after ? <RecapNowCard m={m} /> : <NowCard m={m} />}
      <KpiRow m={m} />
      {surface === 'console' && !live && <AnalyticsCard m={m} />}
      <div className="lg:hidden">{money}</div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-4">{left}</div>
        <div className="space-y-4">
          <div className="hidden lg:block">{money}</div>
          {!onGuestTool && <MessagesCard m={m} />}
          {surface === 'console' && <MoreOptions m={m} open={moreOpen} onToggle={() => setMoreOpen((v) => !v)} />}
        </div>
      </div>
      <ToolPeek m={m} tool={peek} holderName={m.partner.name} onClose={() => setPeek(null)} data={peekQ.data} />
    </div>
  );
}

// ─── En-tête ─────────────────────────────────────────────────────────────────

function eventLink(m: NightSpaceModel) {
  return publicUrl(`/event/${m.eventId}`);
}
function copyEventLink(m: NightSpaceModel, t: Tr) {
  void navigator.clipboard.writeText(eventLink(m)).then(() => toast.success(t('Lien copié', 'Link copied', 'Enlace copiado')));
}

function Header({ m }: { m: NightSpaceModel }) {
  const w = useCs();
  const { t } = w;
  const base = m.me.side === 'venue' ? '/owner/collaborations' : '/organizer-app/collaborations';
  const partnerKind = m.partner.access === 'guest'
    ? t('espace invité', 'guest space', 'espacio de invitado')
    : m.partner.side === 'venue' ? t('club sur Yuno', 'club on Yuno', 'club en Yuno') : t('organisateur sur Yuno', 'organizer on Yuno', 'organizador en Yuno');
  return (
    <div className="space-y-3">
      <Link to={base} className={`${m.me.side === 'venue' ? 'hidden' : 'inline-flex'} items-center gap-1.5`} style={{ color: T3, fontSize: 13 }}>
        <ArrowLeft className="h-3.5 w-3.5" /> {t('Collaborations', 'Collaborations', 'Colaboraciones')}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3.5">
          {m.posterUrl && <img src={m.posterUrl} alt="" className="h-[68px] w-[52px] flex-none rounded-xl object-cover" style={{ border: `1px solid ${BORDER}` }} />}
          <div className="min-w-0">
            <h1 className="truncate" style={{ color: T1, fontSize: 'clamp(22px,2.4vw,28px)', fontWeight: 720, letterSpacing: '-0.02em' }}>{m.title}</h1>
            <p className="truncate" style={{ color: T2, fontSize: 13 }}>{w.day(m.startAt)} · {w.hm(m.startAt)} → {w.hm(m.endAt)}{m.place ? ` · ${m.place}` : ''}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <OrgPill tone={m.phase === 'live' ? 'success' : 'muted'}>{phaseLabel(m, w)}</OrgPill>
              <OrgPill tone="muted">{m.isPublic ? t('Public', 'Public', 'Público') : t('Privé', 'Private', 'Privado')}</OrgPill>
              <span className="ml-1 inline-flex items-center gap-1.5" style={{ color: T2, fontSize: 12.5 }}>
                <Handshake className="h-3.5 w-3.5" style={{ color: T3 }} />
                {t('Avec', 'With', 'Con')} <b style={{ color: T1, fontWeight: 620 }}>{m.partner.name}</b>
                <span style={{ color: T3 }}>· {partnerKind}</span>
              </span>
            </div>
          </div>
        </div>
        <div className="flex flex-none flex-wrap gap-2">
          <OrgButton size="sm" href={analysesHref(m, 'sales')}><BarChart3 className="h-3.5 w-3.5" /> {t('Analyses', 'Analytics', 'Análisis')}</OrgButton>
          <OrgButton size="sm" onClick={() => copyEventLink(m, t)}><Copy className="h-3.5 w-3.5" /> {t('Copier le lien', 'Copy link', 'Copiar enlace')}</OrgButton>
          <OrgButton size="sm" href={eventLink(m)}><ExternalLink className="h-3.5 w-3.5" /> {t('Voir la page', 'View page', 'Ver la página')}</OrgButton>
        </div>
      </div>
    </div>
  );
}

// ─── Maintenant ──────────────────────────────────────────────────────────────

function NowCard({ m }: { m: NightSpaceModel }) {
  const w = useCs();
  const { t, pl } = w;
  const all = buildTodo(m, w);
  const mine = myOpenTodo(m, w);
  const theirs = partnerOpenTodo(m, w);
  const doneMine = all.filter((i) => i.owner === 'me' && i.done);
  const [first, ...rest] = mine;
  const n = mine.length;
  const title = m.phase === 'after'
    ? t('La soirée est passée', 'The event is over', 'El evento ya pasó')
    : n > 0
      ? t(`À toi : ${n} ${pl(n, 'chose', 'choses')} à faire`, `Your turn: ${n} ${pl(n, 'thing', 'things')} to do`, `Te toca: ${n} ${pl(n, 'cosa', 'cosas')} por hacer`)
      : theirs.length > 0
        ? t('Rien à faire de ton côté pour l’instant', 'Nothing to do on your side for now', 'Nada que hacer por tu parte de momento')
        : t('Tout est prêt. Partage la soirée.', 'Everything is ready. Share the event.', 'Todo está listo. Comparte el evento.');
  return (
    <OrgCard className="p-4 sm:p-5" style={n > 0 ? { borderColor: 'rgba(232,25,44,0.28)' } : undefined}>
      <PhaseStrip m={m} />
      <h2 className="mt-4" style={{ color: T1, fontSize: 16, fontWeight: 680, letterSpacing: '-0.01em' }}>{title}</h2>
      <div className="mt-3 space-y-2">
        {first && <TodoRow item={first} primary m={m} />}
        {rest.map((i) => <TodoRow key={i.key} item={i} m={m} />)}
        {theirs.map((i) => <TodoRow key={i.key} item={i} m={m} />)}
        {n === 0 && theirs.length === 0 && m.phase !== 'after' && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl px-3.5 py-3" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
            <p style={{ color: T2, fontSize: 13 }}>{t('Billets en vente, tables prêtes, page complète. Chaque lien de partage compte qui fait vendre.', 'Tickets on sale, tables ready, page complete. Each share link counts who drives sales.', 'Entradas a la venta, mesas listas, página completa. Cada enlace cuenta quién hace vender.')}</p>
            <OrgButton size="sm" variant="primary" onClick={() => copyEventLink(m, t)}><Copy className="h-3.5 w-3.5" /> {t('Copier le lien', 'Copy link', 'Copiar enlace')}</OrgButton>
          </div>
        )}
      </div>
      {doneMine.length > 0 && (
        <p className="mt-3 flex items-center gap-1.5" style={{ color: T3, fontSize: 12 }}>
          <Check className="h-3.5 w-3.5" style={{ color: POS }} />
          {t('Fait de ton côté :', 'Done on your side:', 'Hecho por tu parte:')} {doneMine.map((i) => i.label.charAt(0).toLowerCase() + i.label.slice(1)).join(' · ')}
        </p>
      )}
    </OrgCard>
  );
}

function PhaseStrip({ m }: { m: NightSpaceModel }) {
  const { t } = useCs();
  const list = phases(t);
  const cur = list.findIndex((p) => p.key === m.phase);
  return (
    <ol className="flex items-center gap-1.5 overflow-x-auto">
      {list.map((p, i) => {
        const done = i < cur;
        const now = i === cur;
        return (
          <li key={p.key} className="flex flex-none items-center gap-1.5">
            <span className="flex h-5 w-5 items-center justify-center rounded-full"
              style={{ background: now ? RED : done ? 'rgba(52,211,153,0.14)' : INNER_BG, border: `1px solid ${now ? RED : done ? 'rgba(52,211,153,0.3)' : BORDER}`, color: now ? '#fff' : done ? POS : T3, fontSize: 10.5, fontWeight: 700 }}>
              {done ? <Check className="h-3 w-3" /> : i + 1}
            </span>
            <span style={{ color: now ? T1 : T3, fontSize: 12.5, fontWeight: now ? 640 : 520 }}>{p.label}</span>
            {i < list.length - 1 && <span className="mx-1 h-px w-5 sm:w-8" style={{ background: BORDER }} />}
          </li>
        );
      })}
    </ol>
  );
}

function TodoRow({ item, primary = false, m }: { item: TodoItem; primary?: boolean; m: NightSpaceModel }) {
  const { t } = useCs();
  const mine = item.owner === 'me';
  const href = item.tool ? toolHref(m, item.tool) : undefined;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl px-3.5 py-3"
      style={{ background: primary ? 'rgba(232,25,44,0.06)' : INNER_BG, border: `1px solid ${primary ? 'rgba(232,25,44,0.22)' : BORDER}` }}>
      {mine
        ? <Circle className="h-4 w-4 flex-none" style={{ color: primary ? RED : T3 }} />
        : <Clock className="h-4 w-4 flex-none" style={{ color: T3 }} />}
      <div className="min-w-0 flex-1">
        <p style={{ color: mine ? T1 : T2, fontSize: 13.5, fontWeight: mine ? 620 : 540 }}>
          {item.label}
          {!mine && <span className="ml-2"><OrgPill tone="muted">{t('En attente', 'Waiting', 'En espera')}</OrgPill></span>}
        </p>
        {item.detail && <p style={{ color: T3, fontSize: 12, marginTop: 1 }}>{item.detail}</p>}
      </div>
      {mine && item.cta && (
        <div className="flex w-full justify-end pl-7 sm:w-auto sm:pl-0">
          <OrgButton size="sm" variant={primary ? 'primary' : 'secondary'} href={href}>
            {item.cta} <ArrowRight className="h-3.5 w-3.5" />
          </OrgButton>
        </div>
      )}
    </div>
  );
}

// ─── Trois chiffres ──────────────────────────────────────────────────────────

function KpiRow({ m }: { m: NightSpaceModel }) {
  const { t, eur, num } = useCs();
  const s = m.sales;
  const P = m.partner.name;
  const revenue = s.tickets.revenue + s.tables.revenue;
  const today = s.tickets.today + s.tables.today + s.guestlist.today;
  const todayDelta = today > 0 ? t(`▲ ${today} aujourd’hui`, `▲ ${today} today`, `▲ ${today} hoy`) : undefined;
  const receiverName = m.receiver === 'me' ? t('Toi', 'You', 'Tú') : P;
  const moneyGoes = t('L’argent va à', 'Money goes to', 'El dinero va a');
  const expectedHint = t(
    `${num.format(s.tickets.count)} billets · ${num.format(s.tables.count)} tables · ${num.format(s.guestlist.count)} guest list`,
    `${num.format(s.tickets.count)} tickets · ${num.format(s.tables.count)} tables · ${num.format(s.guestlist.count)} guest list`,
    `${num.format(s.tickets.count)} entradas · ${num.format(s.tables.count)} mesas · ${num.format(s.guestlist.count)} guest list`);
  if (m.hideMoney) {
    return (
      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi label={t('Attendus', 'Expected', 'Esperados')} value={num.format(s.expected)} hint={expectedHint} />
        <Kpi label={t('Ventes', 'Sales', 'Ventas')} value={num.format(s.tickets.count + s.tables.count)} hint={t('Billets et tables vendus', 'Tickets and tables sold', 'Entradas y mesas vendidas')} delta={todayDelta} />
        <Kpi label={moneyGoes} value={receiverName} hint={t(`${P} ne partage pas les montants de cette soirée.`, `${P} does not share the amounts for this event.`, `${P} no comparte los importes de este evento.`)} />
      </div>
    );
  }
  if (m.phase === 'live' && m.night) {
    const n = m.night;
    return (
      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi label={t('Ventes ce soir', 'Sales tonight', 'Ventas esta noche')} value={eur.format(n.salesTonight)} hint={t('Billets et tables vendus depuis le début de la soirée', 'Tickets and tables sold since the event started', 'Entradas y mesas vendidas desde el inicio del evento')} />
        <Kpi label={t('CA de la soirée', 'Event revenue', 'Facturación del evento')} value={eur.format(revenue)} hint={t(`Dont ${eur.format(n.salesTonight)} vendus ce soir. Visible des deux côtés.`, `Including ${eur.format(n.salesTonight)} sold tonight. Visible to both sides.`, `De ellos ${eur.format(n.salesTonight)} vendidos esta noche. Visible para ambas partes.`)} />
        <Kpi label={moneyGoes} value={receiverName} accent={m.receiver === 'me'}
          hint={n.refused != null
            ? t(`Refus à la porte : ${n.refused}`, `Turned away at the door: ${n.refused}`, `Rechazos en la puerta: ${n.refused}`)
            : t(`${num.format(n.soldTonight ?? 0)} billets et tables vendus ce soir`, `${num.format(n.soldTonight ?? 0)} tickets and tables sold tonight`, `${num.format(n.soldTonight ?? 0)} entradas y mesas vendidas esta noche`)} />
      </div>
    );
  }
  if (m.phase === 'after' && m.recap) {
    const r = m.recap;
    const net = r.revenue - r.refunds - r.stripeFees;
    const pct = r.expected > 0 ? Math.round((r.entered / r.expected) * 100) : 0;
    return (
      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi label={t('Venus', 'Came', 'Vinieron')} value={num.format(r.entered)} hint={t(`${pct} % des ${num.format(r.expected)} attendus`, `${pct}% of ${num.format(r.expected)} expected`, `${pct} % de los ${num.format(r.expected)} esperados`)} />
        <Kpi label={t('CA de la soirée', 'Event revenue', 'Facturación del evento')} value={eur.format(r.revenue)} hint={r.prev ? `${r.prev.title} : ${eur.format(r.prev.revenue)}` : t('Billets + tables, hors frais Yuno', 'Tickets + tables, excluding Yuno fees', 'Entradas + mesas, sin comisiones de Yuno')} />
        <Kpi label={m.receiver === 'me' ? t('Versé sur ton compte', 'Paid to your account', 'Ingresado en tu cuenta') : t(`Versé à ${P}`, `Paid to ${P}`, `Ingresado a ${P}`)} value={eur.format(net)} accent={m.receiver === 'me'} hint={t('Remboursements et frais bancaires déduits', 'Refunds and bank fees deducted', 'Reembolsos y comisiones bancarias descontados')} />
      </div>
    );
  }
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Kpi label={t('Attendus', 'Expected', 'Esperados')} value={num.format(s.expected)} hint={expectedHint} delta={todayDelta} />
      <Kpi label={t('CA de la soirée', 'Event revenue', 'Facturación del evento')} value={eur.format(revenue)} hint={t('Billets + tables, hors frais Yuno. Visible des deux côtés.', 'Tickets + tables, excluding Yuno fees. Visible to both sides.', 'Entradas + mesas, sin comisiones de Yuno. Visible para ambas partes.')} />
      {(m.tablesReceiver ?? m.receiver) !== m.receiver
        ? <Kpi label={moneyGoes} value={t('Chacun sa part', 'Each their share', 'Cada uno su parte')}
            hint={t(
              `Billets : ${m.receiver === 'me' ? 'toi' : P} (${eur.format(s.tickets.revenue)}) · Tables : ${m.tablesReceiver === 'me' ? 'toi' : P} (${eur.format(s.tables.revenue)})`,
              `Tickets: ${m.receiver === 'me' ? 'you' : P} (${eur.format(s.tickets.revenue)}) · Tables: ${m.tablesReceiver === 'me' ? 'you' : P} (${eur.format(s.tables.revenue)})`,
              `Entradas: ${m.receiver === 'me' ? 'tú' : P} (${eur.format(s.tickets.revenue)}) · Mesas: ${m.tablesReceiver === 'me' ? 'tú' : P} (${eur.format(s.tables.revenue)})`)} />
        : <Kpi label={moneyGoes} value={receiverName} accent={m.receiver === 'me'}
            hint={m.receiver === 'me'
              ? t(`${eur.format(revenue)} sur ton compte bancaire`, `${eur.format(revenue)} to your bank account`, `${eur.format(revenue)} a tu cuenta bancaria`)
              : t(`${eur.format(revenue)} sur le compte de ${P}`, `${eur.format(revenue)} to ${P}’s account`, `${eur.format(revenue)} a la cuenta de ${P}`)} />}
    </div>
  );
}

function Kpi({ label, value, hint, delta, accent }: { label: string; value: ReactNode; hint?: ReactNode; delta?: string; accent?: boolean }) {
  return (
    <OrgCard className="p-4" style={accent ? { borderColor: 'rgba(232,25,44,0.25)' } : undefined}>
      <p style={{ color: accent ? RED : T3, fontSize: 11, fontWeight: 650, letterSpacing: '0.07em', textTransform: 'uppercase' }}>{label}</p>
      <div className="mt-1.5 flex items-baseline gap-2">
        <p className="truncate tabular-nums" style={{ color: accent ? RED : T1, fontSize: 28, fontWeight: 720, letterSpacing: '-0.02em' }}>{value}</p>
        {delta && <span style={{ color: POS, fontSize: 12, fontWeight: 620 }}>{delta}</span>}
      </div>
      {hint && <p className="mt-0.5" style={{ color: T3, fontSize: 12 }}>{hint}</p>}
    </OrgCard>
  );
}

// ─── Analyses de la soirée (la vraie page, pour les deux) ──────────────────

type AnaTab = 'sales' | 'traffic' | 'guestlist';

function analysesHref(m: NightSpaceModel, tab: AnaTab): string {
  const base = m.me.side === 'venue' ? '/owner' : '/organizer-app';
  return collabToolHref(`${tixRoutes(base)[tab]}?e=${m.eventId}`, { eventId: m.eventId, title: m.title, tool: 'analytics' });
}

function AnalyticsCard({ m }: { m: NightSpaceModel }) {
  const { t, eur, num } = useCs();
  const s = m.sales;
  const P = m.partner.name;
  const tiles: { tab: AnaTab; Icon: LucideIcon; title: string; q: string; value: string; hint: string }[] = [
    { tab: 'sales', Icon: Euro, title: t('Ventes', 'Sales', 'Ventas'), q: t('Combien, à quel rythme ?', 'How much, at what pace?', '¿Cuánto y a qué ritmo?'), value: eur.format(s.tickets.revenue + s.tables.revenue), hint: t('Courbe jour par jour, tarifs, tables', 'Day-by-day curve, prices, tables', 'Curva día a día, tarifas, mesas') },
    { tab: 'traffic', Icon: MousePointerClick, title: t('Trafic', 'Traffic', 'Tráfico'), q: t('D’où viennent les visiteurs ?', 'Where do visitors come from?', '¿De dónde vienen los visitantes?'), value: t('Visites et sources', 'Visits and sources', 'Visitas y fuentes'), hint: t('Page de la soirée, liens, réseaux', 'Event page, links, social networks', 'Página del evento, enlaces, redes') },
    { tab: 'guestlist', Icon: ListChecks, title: t('Gratuits', 'Free entries', 'Gratuitos'), q: t('Guest list et entrées gratuites', 'Guest list and free entries', 'Guest list y entradas gratuitas'), value: t(`${num.format(s.guestlist.count)} inscrits`, `${num.format(s.guestlist.count)} sign-ups`, `${num.format(s.guestlist.count)} inscritos`), hint: '' },
  ];
  return (
    <OrgCard className="p-4 sm:p-5">
      <CardTitle title={t('Analyses de la soirée', 'Event analytics', 'Análisis del evento')}
        sub={t(
          `Toute la soirée, les mêmes chiffres pour toi et ${P}. S’ouvrent dans un nouvel onglet. Ce que chacun apporte : « Qui fait vendre ? », sous la vente.`,
          `The whole event, the same figures for you and ${P}. Opens in a new tab. What each side brings: “Who drives sales?”, under sales.`,
          `Todo el evento, las mismas cifras para ti y ${P}. Se abre en una pestaña nueva. Lo que aporta cada uno: «¿Quién hace vender?», bajo las ventas.`)}
        right={<OrgButton size="sm" href={analysesHref(m, 'sales')}>{t('Tout voir', 'See all', 'Ver todo')} <ExternalLink className="h-3 w-3" style={{ color: T3 }} /></OrgButton>} />
      <div className="grid gap-2.5 sm:grid-cols-3">
        {tiles.map(({ tab, Icon, title, q, value, hint }) => (
          <a key={tab} href={analysesHref(m, tab)} target="_blank" rel="noreferrer"
            className="group flex min-w-0 flex-col rounded-xl px-3.5 py-3 transition-colors hover:bg-[rgb(var(--ink)/0.05)]"
            style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
            <span className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5" style={{ color: T1, fontSize: 13, fontWeight: 640 }}><Icon className="h-3.5 w-3.5" style={{ color: RED }} /> {title}</span>
              <ArrowUpRight className="h-3.5 w-3.5 opacity-50 group-hover:opacity-100" style={{ color: T3 }} />
            </span>
            <span className="mt-0.5 truncate" style={{ color: T3, fontSize: 11.5 }}>{q}</span>
            <span className="mt-2 truncate tabular-nums" style={{ color: T1, fontSize: 17, fontWeight: 700, letterSpacing: '-0.01em' }}>{value}</span>
            {hint && <span className="truncate" style={{ color: T3, fontSize: 11.5 }}>{hint}</span>}
          </a>
        ))}
      </div>
    </OrgCard>
  );
}

// ─── Qui s'occupe de quoi ───────────────────────────────────────────────────

function SetsCard({ m, meName, surface, onPeek }: { m: NightSpaceModel; meName: string; surface: 'console' | 'guest'; onPeek: (t: ToolKey) => void }) {
  const { t } = useCs();
  const P = m.partner.name;
  const sub = surface === 'guest'
    ? t(`${P} a créé la soirée. Tu suis tout ici, sans Console.`, `${P} created the event. You follow everything here, without a Console.`, `${P} creó el evento. Lo sigues todo aquí, sin Consola.`)
    : m.creator === 'me'
      ? t('Tu as créé la soirée : tu gardes la main sur tout.', 'You created the event: you keep control of everything.', 'Creaste el evento: mantienes el control de todo.')
      : t(`${P} a créé la soirée et garde la main sur tout.`, `${P} created the event and keeps control of everything.`, `${P} creó el evento y mantiene el control de todo.`);
  return (
    <OrgCard className="p-4 sm:p-5">
      <CardTitle title={t('Qui s’occupe de quoi', 'Who handles what', 'Quién se ocupa de qué')} sub={sub} />
      <div className="grid gap-3 md:grid-cols-2">
        {(['operations', 'promotion'] as SetKey[]).map((k) => <SetColumn key={k} m={m} set={k} meName={meName} surface={surface} onPeek={onPeek} />)}
      </div>
    </OrgCard>
  );
}

function SetColumn({ m, set, meName, surface, onPeek }: { m: NightSpaceModel; set: SetKey; meName: string; surface: 'console' | 'guest'; onPeek: (t: ToolKey) => void }) {
  const w = useCs();
  const { t } = w;
  const P = m.partner.name;
  const h = m.holders[set];
  const mineDaily = h !== 'partner';
  const holderName = h === 'both' ? t(`${meName} et ${P}`, `${meName} and ${P}`, `${meName} y ${P}`) : h === 'me' ? meName : P;
  const canOpen = surface === 'console' && iHandle(m, set);
  // Ce que l'autre tient se regarde dans un volet ; le créateur peut aussi l'ouvrir.
  const peekFirst = h === 'partner' || surface === 'guest';
  const tools = SET_TOOLS[set].filter((x) => x !== 'promoters' || TICKETS_MARKETING_LIVE);
  const meta = setMeta(t, set);
  return (
    <div className="rounded-2xl p-3.5" style={{ background: INNER_BG, border: `1px solid ${mineDaily ? 'rgba(232,25,44,0.22)' : BORDER}` }}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p style={{ color: T1, fontSize: 14.5, fontWeight: 680 }}>{meta.name}</p>
          <p style={{ color: T3, fontSize: 12 }}>{meta.covers}</p>
        </div>
        <span className="inline-flex flex-none items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-2.5"
          style={{ background: mineDaily ? 'rgba(232,25,44,0.1)' : 'rgb(var(--ink)/0.05)', border: `1px solid ${mineDaily ? 'rgba(232,25,44,0.25)' : BORDER}` }}>
          <PartyAvatar name={holderName} url={h === 'partner' ? m.partner.logoUrl : m.me.logoUrl} kind={(h === 'partner' ? m.partner.side : m.me.side) === 'venue' ? 'venue' : 'org'} size={20} />
          <span style={{ color: mineDaily ? RED : T2, fontSize: 12, fontWeight: 640 }}>{holderName}</span>
        </span>
      </div>
      <div className="mt-3 divide-y" style={{ borderColor: F_BORDER }}>
        {tools.map((x) => <ToolRow key={x} m={m} tool={x} canOpen={canOpen} peekFirst={peekFirst} onPeek={() => onPeek(x)} />)}
      </div>
      {canOpen && h === 'partner' && (
        <p className="mt-2.5 flex items-center gap-1.5" style={{ color: T3, fontSize: 11.5 }}>
          <Eye className="h-3.5 w-3.5" /> {t(
            `${P} s’en occupe : « Voir » montre où ça en est. Tu as créé la soirée, tu peux aussi l’ouvrir.`,
            `${P} handles it: “View” shows where it stands. You created the event, so you can also open it.`,
            `${P} se ocupa: «Ver» muestra cómo va. Creaste el evento, también puedes abrirlo.`)}
        </p>
      )}
      {!canOpen && surface === 'console' && (
        <p className="mt-2.5 flex items-center gap-1.5" style={{ color: T3, fontSize: 11.5 }}>
          <Eye className="h-3.5 w-3.5" /> {t(
            `${P} s’en occupe : « Voir » montre où ça en est, en lecture.`,
            `${P} handles it: “View” shows where it stands, read-only.`,
            `${P} se ocupa: «Ver» muestra cómo va, en modo lectura.`)}
        </p>
      )}
    </div>
  );
}

function ToolRow({ m, tool, canOpen, peekFirst, onPeek }: { m: NightSpaceModel; tool: ToolKey; canOpen: boolean; peekFirst: boolean; onPeek: () => void }) {
  const w = useCs();
  const { t } = w;
  const Icon = TOOL_ICON[tool];
  const open = t('Ouvrir', 'Open', 'Abrir');
  return (
    <div className="flex items-center gap-3 py-2.5" style={{ borderColor: F_BORDER }}>
      <Icon className="h-4 w-4 flex-none" style={{ color: T3 }} />
      <div className="min-w-0 flex-1">
        <p style={{ color: T1, fontSize: 13, fontWeight: 580 }}>{toolLabel(t, tool)}</p>
        <p className="truncate" style={{ color: T3, fontSize: 11.5 }}>{toolStatus(m, tool, w)}</p>
      </div>
      {peekFirst ? (
        <div className="flex flex-none items-center gap-1">
          {canOpen && <a href={toolHref(m, tool)} target="_blank" rel="noreferrer" className="px-1.5" style={{ color: T3, fontSize: 11.5, fontWeight: 600 }}>{open}</a>}
          <OrgButton size="sm" onClick={onPeek}><Eye className="h-3.5 w-3.5" /> {t('Voir', 'View', 'Ver')}</OrgButton>
        </div>
      ) : <OrgButton size="sm" href={toolHref(m, tool)}>{open} <ExternalLink className="h-3 w-3" style={{ color: T3 }} /></OrgButton>}
    </div>
  );
}

function toolStatus(m: NightSpaceModel, tool: ToolKey, w: CsWords): string {
  const { t, num, pl } = w;
  const r = m.readiness;
  const s = m.sales;
  switch (tool) {
    case 'ticketing': {
      const n = r.ticketsOnSale;
      return n > 0
        ? t(`${n} ${pl(n, 'billet', 'billets')} en vente sur ${r.ticketsTotal} · ${num.format(s.tickets.count)} vendus`,
          `${n} of ${r.ticketsTotal} ${pl(r.ticketsTotal, 'ticket', 'tickets')} on sale · ${num.format(s.tickets.count)} sold`,
          `${n} ${pl(n, 'entrada', 'entradas')} a la venta de ${r.ticketsTotal} · ${num.format(s.tickets.count)} vendidas`)
        : t('Aucun billet en vente', 'No tickets on sale', 'Ninguna entrada a la venta');
    }
    case 'guestlist': return t(`${num.format(s.guestlist.count)} inscrits`, `${num.format(s.guestlist.count)} sign-ups`, `${num.format(s.guestlist.count)} inscritos`);
    case 'tables': {
      const n = r.tablePacks;
      if (n === 0) return t('Zones, formules et plan à préparer', 'Zones, packages and floor plan to set up', 'Zonas, fórmulas y plano por preparar');
      return t(`${n} ${pl(n, 'formule', 'formules')} · ${num.format(s.tables.count)} réservées${r.tableZonesOnPlan ? '' : ' · plan à poser'}`,
        `${n} ${pl(n, 'package', 'packages')} · ${num.format(s.tables.count)} booked${r.tableZonesOnPlan ? '' : ' · floor plan to set'}`,
        `${n} ${pl(n, 'fórmula', 'fórmulas')} · ${num.format(s.tables.count)} reservadas${r.tableZonesOnPlan ? '' : ' · plano por colocar'}`);
    }
    case 'vipservice': return t('Placement et arrivées, le soir J', 'Seating and arrivals, on the night', 'Ubicación y llegadas, la noche del evento');
    case 'door': {
      if (r.doorStaff === null) return t('Équipe, scan des billets, tables, guest list', 'Team, scanning tickets, tables, guest list', 'Equipo, escaneo de entradas, mesas, guest list');
      const n = r.doorStaff;
      return n > 0
        ? t(`${n} ${pl(n, 'personne invitée', 'personnes invitées')} · scan des billets, tables, guest list`, `${n} ${pl(n, 'person', 'people')} invited · scanning tickets, tables, guest list`, `${n} ${pl(n, 'persona invitada', 'personas invitadas')} · escaneo de entradas, mesas, guest list`)
        : t('Personne à la porte pour l’instant', 'No one at the door yet', 'Nadie en la puerta por ahora');
    }
    case 'page': return r.pageComplete
      ? (r.lineupCount ? t(`Affiche, description, line-up (${r.lineupCount})`, `Poster, description, line-up (${r.lineupCount})`, `Cartel, descripción, line-up (${r.lineupCount})`) : t('Affiche, description, line-up', 'Poster, description, line-up', 'Cartel, descripción, line-up'))
      : t('Affiche, description ou line-up à compléter', 'Poster, description or line-up to complete', 'Cartel, descripción o line-up por completar');
    case 'links': {
      if (r.links === null) return t('Liens suivis de chaque partie', 'Tracked links of each side', 'Enlaces de seguimiento de cada parte');
      const n = r.links;
      return n > 0
        ? t(`${n} ${pl(n, 'lien suivi', 'liens suivis')}`, `${n} tracked ${pl(n, 'link', 'links')}`, `${n} ${pl(n, 'enlace de seguimiento', 'enlaces de seguimiento')}`)
        : t('Aucun lien de partage', 'No share links', 'Ningún enlace');
    }
    case 'partners': {
      const n = m.partnersCount ?? 0;
      return n > 0
        ? t(`${n} ${pl(n, 'partenaire', 'partenaires')}`, `${n} ${pl(n, 'partner', 'partners')}`, `${n} ${pl(n, 'socio', 'socios')}`)
        : t('Promoteurs, DJ, amis : un lien et une page de stats chacun', 'Promoters, DJs, friends: a link and a stats page each', 'Promotores, DJ, amigos: un enlace y una página de estadísticas cada uno');
    }
    case 'promocodes': {
      if (m.me.access === 'guest') return t('Codes de la soirée', 'Event codes', 'Códigos del evento');
      const n = r.promoCodes;
      return n > 0
        ? t(`${n} ${pl(n, 'code actif', 'codes actifs')}`, `${n} active ${pl(n, 'code', 'codes')}`, `${n} ${pl(n, 'código activo', 'códigos activos')}`)
        : t('Aucun code', 'No codes', 'Ningún código');
    }
    case 'promoters': return t('Équipe de promoteurs', 'Promoter team', 'Equipo de promotores');
    case 'stripe': return r.receiverStripeReady ? t('Relié', 'Connected', 'Conectada') : t('À relier', 'To connect', 'Por conectar');
  }
}

const TRAIL_TOOL: Record<ToolKey, CollabTool> = {
  ticketing: 'ticketing', guestlist: 'guestlist', tables: 'tables', vipservice: 'vipservice', door: 'checkin',
  page: 'design', links: 'design', partners: 'design', promocodes: 'promocodes', promoters: 'promoters', stripe: 'stripe',
};

/** L'outil réel, sur cette soirée, avec le fil « Retour à la collaboration » (nouvel onglet). */
function toolHref(m: NightSpaceModel, tool: ToolKey): string | undefined {
  const p = collabToolPaths(m.me.side, m.eventId);
  const base = m.me.side === 'venue' ? '/owner' : '/organizer-app';
  const path: Record<ToolKey, string | null> = {
    ticketing: p.ticketing, guestlist: p.guestlist, tables: p.tables, vipservice: p.vipservice,
    door: m.me.side === 'venue' ? `/owner/live?event=${m.eventId}` : `/organizer-app/checkin?event=${m.eventId}`,
    page: `${base}/events?edit=${m.eventId}`, links: `${base}/events?links=${m.eventId}`,
    partners: `${base}/events?links=${m.eventId}&linkstab=partners`,
    promocodes: `${p.promocodes}?event=${m.eventId}`, promoters: p.promoters, stripe: p.stripe,
  };
  const target = path[tool];
  return target ? collabToolHref(target, { eventId: m.eventId, title: m.title, tool: TRAIL_TOOL[tool] }) : undefined;
}

// ─── Où en est la vente ─────────────────────────────────────────────────────

function SalesCard({ m, surface }: { m: NightSpaceModel; surface: 'console' | 'guest' }) {
  const { t, eur, num } = useCs();
  const s = m.sales;
  const side = m.me.side;
  return (
    <OrgCard className="p-4 sm:p-5">
      <CardTitle title={t('Où en est la vente', 'Where sales stand', 'Cómo van las ventas')}
        sub={t('Toutes les ventes de la soirée, quel que soit le lien qui les a faites. Les deux parties voient les mêmes chiffres.', 'All sales for the event, whatever link brought them. Both sides see the same figures.', 'Todas las ventas del evento, sea cual sea el enlace que las trajo. Ambas partes ven las mismas cifras.')} />
      <div className="space-y-2">
        <SalesRow after={m.phase === 'after'} Icon={Ticket} label={t('Billets', 'Tickets', 'Entradas')} count={t(`${num.format(s.tickets.count)} vendus`, `${num.format(s.tickets.count)} sold`, `${num.format(s.tickets.count)} vendidas`)} today={s.tickets.today} amount={m.hideMoney ? '—' : eur.format(s.tickets.revenue)} />
        <SalesRow after={m.phase === 'after'} Icon={Armchair} label={t('Tables VIP', 'VIP tables', 'Mesas VIP')} count={t(`${num.format(s.tables.count)} réservées`, `${num.format(s.tables.count)} booked`, `${num.format(s.tables.count)} reservadas`)} today={s.tables.today} amount={m.hideMoney ? '—' : eur.format(s.tables.revenue)} />
        <SalesRow after={m.phase === 'after'} Icon={ListChecks} label={t('Guest list', 'Guest list', 'Guest list')} count={t(`${num.format(s.guestlist.count)} inscrits`, `${num.format(s.guestlist.count)} sign-ups`, `${num.format(s.guestlist.count)} inscritos`)} today={s.guestlist.today} amount={t('Gratuit', 'Free', 'Gratis')} />
      </div>
      {surface === 'console' && (
        <div className="mt-3 flex flex-wrap gap-2">
          <OrgButton size="sm" to={collabEventHref(side, m.eventId, 'sales')}>{t('Toutes les ventes', 'All sales', 'Todas las ventas')} <ArrowRight className="h-3.5 w-3.5" /></OrgButton>
          <OrgButton size="sm" to={collabEventHref(side, m.eventId, 'partners')}><Users className="h-3.5 w-3.5" /> {t('Qui fait vendre ?', 'Who drives sales?', '¿Quién hace vender?')}</OrgButton>
        </div>
      )}
    </OrgCard>
  );
}

function SalesRow({ Icon, label, count, today, amount, after = false }: { Icon: LucideIcon; label: string; count: string; today: number; amount: string; after?: boolean }) {
  const { t } = useCs();
  return (
    <div className="flex items-center gap-3 rounded-xl px-3.5 py-2.5" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
      <Icon className="h-4 w-4 flex-none" style={{ color: T3 }} />
      <p className="w-24 flex-none sm:w-28" style={{ color: T1, fontSize: 13.5, fontWeight: 600 }}>{label}</p>
      <p className="min-w-0 flex-1 truncate tabular-nums" style={{ color: T2, fontSize: 13 }}>
        {count}
        {!after && <span className="ml-2 hidden sm:inline" style={{ color: today > 0 ? POS : T3, fontSize: 11.5 }}>
          {today > 0 ? t(`▲ ${today} aujourd’hui`, `▲ ${today} today`, `▲ ${today} hoy`) : t('rien aujourd’hui', 'nothing today', 'nada hoy')}
        </span>}
      </p>
      <p className="flex-none tabular-nums" style={{ color: T1, fontSize: 13.5, fontWeight: 650 }}>{amount}</p>
    </div>
  );
}

// ─── L'argent ───────────────────────────────────────────────────────────────

function MoneyCard({ m }: { m: NightSpaceModel }) {
  const { t } = useCs();
  const P = m.partner.name;
  const toMe = m.receiver === 'me';
  const you = t('Toi', 'You', 'Tú');
  const name = toMe ? you : P;
  const tablesToMe = (m.tablesReceiver ?? m.receiver) === 'me';
  const r = m.readiness;
  return (
    <OrgCard className="p-4 sm:p-5">
      <CardTitle title={t('L’argent', 'Money', 'El dinero')} sub={m.advanced.yunoContract && m.me.access === 'guest'
        ? t('Un contrat de soirée fixe la part de chacun : voir l’onglet Argent.', 'An event contract sets each side’s share: see the Money tab.', 'Un contrato del evento fija la parte de cada uno: ver la pestaña Dinero.')
        : t('Pas de pourcentage ni de contrat : le reste se règle entre vous.', 'No percentage and no contract: the rest is settled between you.', 'Sin porcentaje ni contrato: el resto se arregla entre vosotros.')} />
      <div className="space-y-1.5">
        <MoneyLine label={t('Billets', 'Tickets', 'Entradas')} to={name} me={toMe} />
        <MoneyLine label={t('Tables VIP', 'VIP tables', 'Mesas VIP')} to={tablesToMe ? you : P} me={tablesToMe} />
        <MoneyLine label={t('Remboursements', 'Refunds', 'Reembolsos')} to={name} me={toMe} sub={t('Seul celui qui reçoit rembourse', 'Only whoever receives the money refunds', 'Solo quien cobra reembolsa')} />
        {m.me.access !== 'guest' && <div className="flex items-center justify-between gap-2 px-1 py-1.5">
          <span style={{ color: T2, fontSize: 12.5 }}>{t('Compte bancaire', 'Bank account', 'Cuenta bancaria')}</span>
          {r.receiverStripeReady
            ? <OrgPill tone="success"><Check className="h-3 w-3" /> {t('Relié', 'Connected', 'Conectada')}</OrgPill>
            : <OrgPill tone="warn"><TriangleAlert className="h-3 w-3" /> {toMe ? t('À relier', 'To connect', 'Por conectar') : t(`${P} doit le relier`, `${P} must connect it`, `${P} debe conectarla`)}</OrgPill>}
        </div>}
      </div>
      <p className="mt-3 flex items-start gap-1.5 rounded-xl px-3 py-2.5" style={{ background: 'rgba(52,211,153,0.07)', border: '1px solid rgba(52,211,153,0.2)', color: POS, fontSize: 12.5, lineHeight: 1.45 }}>
        <Eye className="mt-0.5 h-3.5 w-3.5 flex-none" />
        {toMe
          ? t(`${P} voit toutes les ventes et les revenus de la soirée.`, `${P} sees all sales and revenue for the event.`, `${P} ve todas las ventas y los ingresos del evento.`)
          : m.hideMoney
            ? t(`Tu vois toutes les ventes. Un client à rembourser : c’est ${P} qui le fait.`, `You see all sales. A customer to refund: ${P} does it.`, `Ves todas las ventas. Si hay que reembolsar a un cliente, lo hace ${P}.`)
            : t(`Tu vois toutes les ventes et les revenus. Un client à rembourser : c’est ${P} qui le fait.`, `You see all sales and revenue. A customer to refund: ${P} does it.`, `Ves todas las ventas y los ingresos. Si hay que reembolsar a un cliente, lo hace ${P}.`)}
      </p>
    </OrgCard>
  );
}

function MoneyLine({ label, to, me, sub }: { label: string; to: string; me: boolean; sub?: string }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg px-1 py-1.5" style={{ borderBottom: `1px solid ${F_BORDER}` }}>
      <span className="min-w-0">
        <span style={{ color: T2, fontSize: 12.5 }}>{label}</span>
        {sub && <span className="block" style={{ color: T3, fontSize: 11 }}>{sub}</span>}
      </span>
      <span className="flex-none" style={{ color: me ? RED : T1, fontSize: 13, fontWeight: 650 }}>→ {to}</span>
    </div>
  );
}

// ─── Messages ───────────────────────────────────────────────────────────────

function MessagesCard({ m }: { m: NightSpaceModel }) {
  const venueName = m.me.side === 'venue' ? m.me.name : m.partner.name;
  const orgName = m.me.side === 'organizer' ? m.me.name : m.partner.name;
  // Le vrai fil (il a son propre cadre et son titre).
  return <div id="collab-night-messages"><CollabMessageThread eventId={m.eventId} authorRole={m.me.side} venueLabel={venueName} organizerLabel={orgName} compact /></div>;
}

// ─── Plus d'options (ce qui sort du cas courant, replié) ───────────────────

function MoreOptions({ m, open, onToggle }: { m: NightSpaceModel; open: boolean; onToggle: () => void }) {
  const { t } = useCs();
  const base = m.me.side === 'venue' ? '/owner' : '/organizer-app';
  const rows: { Icon: LucideIcon; title: string; sub: string; href?: string }[] = [
    { Icon: UserPlus, title: t('Ajouter une autre organisation', 'Add another organization', 'Añadir otra organización'), sub: t('Co-organisation à trois ou plus, avec un accord de partage et des virements', 'Co-organizing with three or more, with a sharing agreement and transfers', 'Coorganización entre tres o más, con un acuerdo de reparto y transferencias'), href: `${base}/coorg/${m.eventId}` },
    { Icon: FileSignature, title: t('Passer par un contrat Yuno', 'Use a Yuno contract', 'Usar un contrato Yuno'), sub: t('Pourcentages signés, barème sur le CA, décompte de fin de soirée, virements suivis', 'Signed percentages, revenue tiers, end-of-night statement, tracked transfers', 'Porcentajes firmados, escala sobre la facturación, liquidación al final de la noche, transferencias seguidas'), href: `?classic=1` },
  ];
  return (
    <OrgCard className="overflow-hidden">
      <button type="button" onClick={onToggle} className="flex w-full cursor-pointer items-center justify-between px-4 py-3.5 text-left sm:px-5">
        <span className="flex items-center gap-2" style={{ color: T2, fontSize: 13.5, fontWeight: 600 }}>
          <Settings2 className="h-4 w-4" style={{ color: T3 }} /> {t('Plus d’options', 'More options', 'Más opciones')}
        </span>
        <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} style={{ color: T3 }} />
      </button>
      {open && (
        <div className="px-2 pb-3">
          {rows.map(({ Icon, title, sub, href }) => (
            <Link key={title} to={href ?? '#'}
              className="flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-[rgb(var(--ink)/0.03)]">
              <Icon className="mt-0.5 h-4 w-4 flex-none" style={{ color: T3 }} />
              <span className="min-w-0 flex-1">
                <span className="block" style={{ color: T1, fontSize: 13, fontWeight: 580 }}>{title}</span>
                <span className="block" style={{ color: T3, fontSize: 11.5 }}>{sub}</span>
              </span>
              <ArrowRight className="mt-0.5 h-3.5 w-3.5 flex-none" style={{ color: T3 }} />
            </Link>
          ))}
          <div className="mt-1 px-3 pt-2" style={{ borderTop: `1px solid ${F_BORDER}` }}>
            <p className="mb-2 flex items-center gap-2" style={{ color: T3, fontSize: 11.5 }}><Pause className="h-3.5 w-3.5" /> {t(
              `Mettre en pause ou arrêter la collaboration (demande envoyée à ${m.partner.name})`,
              `Pause or end the collaboration (request sent to ${m.partner.name})`,
              `Pausar o terminar la colaboración (solicitud enviada a ${m.partner.name})`)}</p>
            <CollabActionControls eventId={m.eventId} myRole={m.me.side} isPaused={!!m.paused} buttonsOnly />
          </div>
        </div>
      )}
    </OrgCard>
  );
}

// ─── Petits utilitaires ─────────────────────────────────────────────────────

export function CardTitle({ title, sub, right }: { title: string; sub?: string; right?: ReactNode }) {
  return (
    <div className="mb-3.5 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 style={{ color: T1, fontSize: 15.5, fontWeight: 680, letterSpacing: '-0.01em' }}>{title}</h2>
        {sub && <p style={{ color: T3, fontSize: 12.5, marginTop: 2, lineHeight: 1.45 }}>{sub}</p>}
      </div>
      {right}
    </div>
  );
}
