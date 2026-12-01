import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, Armchair, Banknote, Check, ChevronDown, Circle, Clock, ConciergeBell, Copy, ExternalLink,
  Eye, FileSignature, Handshake, Link2, Megaphone, MessageSquare, Pause, Percent, Send, Settings2, ScanLine, Ticket,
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
  PHASES, SET_TOOLS, buildTodo, iHandle, myOpenTodo, partnerOpenTodo,
  type NightSpaceModel, type SetKey, type ToolKey, type TodoItem,
} from './model';

const AMBER = 'var(--acc-f2b23c)';
const eur = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const num = new Intl.NumberFormat('fr-FR');

const TOOL_META: Record<ToolKey, { label: string; Icon: LucideIcon }> = {
  ticketing: { label: 'Billetterie', Icon: Ticket },
  guestlist: { label: 'Guest list', Icon: ListChecks },
  tables: { label: 'Tables VIP', Icon: Armchair },
  vipservice: { label: 'Service VIP', Icon: ConciergeBell },
  door: { label: 'Porte', Icon: ScanLine },
  page: { label: 'Page de la soirée', Icon: LayoutTemplate },
  links: { label: 'Liens de partage', Icon: Link2 },
  partners: { label: 'Partenaires', Icon: Handshake },
  promocodes: { label: 'Codes promo', Icon: Percent },
  promoters: { label: 'Promoteurs', Icon: Megaphone },
  stripe: { label: 'Compte bancaire', Icon: Banknote },
};

export const SET_META: Record<SetKey, { name: string; covers: string }> = {
  operations: { name: 'Opérations', covers: 'Billets, guest list, tables VIP, porte' },
  promotion: { name: 'Promotion', covers: 'Page, affiche, line-up, liens, partenaires' },
};

/**
 * La page d'UNE soirée partagée (prototype v3, 30/11). La MÊME structure pour
 * les deux parties : ce qui reste à faire, où en est la vente, qui s'occupe de
 * quoi, qui reçoit l'argent. `surface = 'guest'` la rend dans l'espace invité
 * (pas de Console : les outils deviennent des aperçus).
 */
export function CollabNightSpace({ m, surface = 'console', onGuestTool }: {
  m: NightSpaceModel; surface?: 'console' | 'guest';
  /** Espace invité : « Voir » ouvre l'onglet qui montre l'outil (l'invité n'a pas de lecture de base). */
  onGuestTool?: (t: ToolKey) => void;
}) {
  const [params] = useSearchParams();
  const [moreOpen, setMoreOpen] = useState(params.get('more') === '1');
  const [peek, setPeek] = useState<ToolKey | null>((params.get('peek') as ToolKey | null) ?? null);
  const meName = surface === 'guest' ? m.me.name : 'Toi';
  const peekQ = useToolPeek(m, peek, m.clubId ?? null);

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
      {surface === 'console' && !m.peek && <CollabActionControls eventId={m.eventId} myRole={m.me.side} isPaused={!!m.paused} requestsOnly />}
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
      <ToolPeek m={m} tool={peek} holderName={m.partner.name} onClose={() => setPeek(null)} data={peekQ.data} loading={peekQ.isFetching} />
    </div>
  );
}

// ─── En-tête ─────────────────────────────────────────────────────────────────

function eventLink(m: NightSpaceModel) {
  return publicUrl(`/event/${m.eventId}`);
}
function copyEventLink(m: NightSpaceModel) {
  void navigator.clipboard.writeText(eventLink(m)).then(() => toast.success('Lien copié'));
}

function Header({ m }: { m: NightSpaceModel }) {
  const when = fmtWhen(m.startAt, m.endAt);
  const base = m.me.side === 'venue' ? '/owner/collaborations' : '/organizer-app/collaborations';
  return (
    <div className="space-y-3">
      <Link to={base} className={`${m.me.side === 'venue' ? 'hidden' : 'inline-flex'} items-center gap-1.5`} style={{ color: T3, fontSize: 13 }}>
        <ArrowLeft className="h-3.5 w-3.5" /> Collaborations
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3.5">
          {m.posterUrl && <img src={m.posterUrl} alt="" className="h-[68px] w-[52px] flex-none rounded-xl object-cover" style={{ border: `1px solid ${BORDER}` }} />}
          <div className="min-w-0">
            <h1 className="truncate" style={{ color: T1, fontSize: 'clamp(22px,2.4vw,28px)', fontWeight: 720, letterSpacing: '-0.02em' }}>{m.title}</h1>
            <p className="truncate" style={{ color: T2, fontSize: 13 }}>{when}{m.place ? ` · ${m.place}` : ''}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <OrgPill tone={m.phase === 'live' ? 'success' : 'muted'}>{phaseLabel(m)}</OrgPill>
              <OrgPill tone="muted">{m.isPublic ? 'Public' : 'Privé'}</OrgPill>
              <span className="ml-1 inline-flex items-center gap-1.5" style={{ color: T2, fontSize: 12.5 }}>
                <Handshake className="h-3.5 w-3.5" style={{ color: T3 }} />
                Avec <b style={{ color: T1, fontWeight: 620 }}>{m.partner.name}</b>
                <span style={{ color: T3 }}>· {m.partner.access === 'guest' ? 'espace invité' : m.partner.side === 'venue' ? 'club sur Yuno' : 'organisateur sur Yuno'}</span>
              </span>
            </div>
          </div>
        </div>
        <div className="flex flex-none flex-wrap gap-2">
          <OrgButton size="sm" href={analysesHref(m, 'sales')}><BarChart3 className="h-3.5 w-3.5" /> Analyses</OrgButton>
          <OrgButton size="sm" onClick={() => copyEventLink(m)}><Copy className="h-3.5 w-3.5" /> Copier le lien</OrgButton>
          <OrgButton size="sm" href={eventLink(m)}><ExternalLink className="h-3.5 w-3.5" /> Voir la page</OrgButton>
        </div>
      </div>
    </div>
  );
}

// ─── Maintenant ──────────────────────────────────────────────────────────────

function NowCard({ m }: { m: NightSpaceModel }) {
  const all = buildTodo(m);
  const mine = myOpenTodo(m);
  const theirs = partnerOpenTodo(m);
  const doneMine = all.filter((i) => i.owner === 'me' && i.done);
  const [first, ...rest] = mine;
  const title = m.phase === 'after'
    ? 'La soirée est passée'
    : mine.length > 0
      ? `À toi : ${mine.length} chose${mine.length > 1 ? 's' : ''} à faire`
      : theirs.length > 0 ? 'Rien à faire de ton côté pour l’instant' : 'Tout est prêt. Partage la soirée.';
  return (
    <OrgCard className="p-4 sm:p-5" style={mine.length > 0 ? { borderColor: 'rgba(232,25,44,0.28)' } : undefined}>
      <PhaseStrip m={m} />
      <h2 className="mt-4" style={{ color: T1, fontSize: 16, fontWeight: 680, letterSpacing: '-0.01em' }}>{title}</h2>
      <div className="mt-3 space-y-2">
        {first && <TodoRow item={first} primary m={m} />}
        {rest.map((i) => <TodoRow key={i.key} item={i} m={m} />)}
        {theirs.map((i) => <TodoRow key={i.key} item={i} m={m} />)}
        {mine.length === 0 && theirs.length === 0 && m.phase !== 'after' && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl px-3.5 py-3" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
            <p style={{ color: T2, fontSize: 13 }}>Billets en vente, tables prêtes, page complète. Chaque lien de partage compte qui fait vendre.</p>
            <OrgButton size="sm" variant="primary" onClick={() => copyEventLink(m)}><Copy className="h-3.5 w-3.5" /> Copier le lien</OrgButton>
          </div>
        )}
      </div>
      {doneMine.length > 0 && (
        <p className="mt-3 flex items-center gap-1.5" style={{ color: T3, fontSize: 12 }}>
          <Check className="h-3.5 w-3.5" style={{ color: POS }} />
          Fait de ton côté : {doneMine.map((i) => i.label.charAt(0).toLowerCase() + i.label.slice(1)).join(' · ')}
        </p>
      )}
    </OrgCard>
  );
}

function PhaseStrip({ m }: { m: NightSpaceModel }) {
  const cur = PHASES.findIndex((p) => p.key === m.phase);
  return (
    <ol className="flex items-center gap-1.5 overflow-x-auto">
      {PHASES.map((p, i) => {
        const done = i < cur;
        const now = i === cur;
        return (
          <li key={p.key} className="flex flex-none items-center gap-1.5">
            <span className="flex h-5 w-5 items-center justify-center rounded-full"
              style={{ background: now ? RED : done ? 'rgba(52,211,153,0.14)' : INNER_BG, border: `1px solid ${now ? RED : done ? 'rgba(52,211,153,0.3)' : BORDER}`, color: now ? '#fff' : done ? POS : T3, fontSize: 10.5, fontWeight: 700 }}>
              {done ? <Check className="h-3 w-3" /> : i + 1}
            </span>
            <span style={{ color: now ? T1 : T3, fontSize: 12.5, fontWeight: now ? 640 : 520 }}>{p.label}</span>
            {i < PHASES.length - 1 && <span className="mx-1 h-px w-5 sm:w-8" style={{ background: BORDER }} />}
          </li>
        );
      })}
    </ol>
  );
}

function TodoRow({ item, primary = false, m }: { item: TodoItem; primary?: boolean; m: NightSpaceModel }) {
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
          {!mine && <span className="ml-2"><OrgPill tone="muted">En attente</OrgPill></span>}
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
  const s = m.sales;
  const revenue = s.tickets.revenue + s.tables.revenue;
  const today = s.tickets.today + s.tables.today + s.guestlist.today;
  const receiverName = m.receiver === 'me' ? 'Toi' : m.partner.name;
  if (m.hideMoney) {
    return (
      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi label="Attendus" value={num.format(s.expected)} hint={`${num.format(s.tickets.count)} billets · ${num.format(s.tables.count)} tables · ${num.format(s.guestlist.count)} guest list`} />
        <Kpi label="Ventes" value={num.format(s.tickets.count + s.tables.count)} hint="Billets et tables vendus" delta={today > 0 ? `▲ ${today} aujourd’hui` : undefined} />
        <Kpi label="L’argent va à" value={receiverName} hint={`${m.partner.name} ne partage pas les montants de cette soirée.`} />
      </div>
    );
  }
  if (m.phase === 'live' && m.night) {
    const n = m.night;
    return (
      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi label="Ventes ce soir" value={eur.format(n.salesTonight)} hint="Billets et tables vendus depuis l’ouverture des portes" />
        <Kpi label="CA de la soirée" value={eur.format(revenue)} hint={`Dont ${eur.format(n.salesTonight)} vendus ce soir. Visible des deux côtés.`} />
        <Kpi label="L’argent va à" value={receiverName} accent={m.receiver === 'me'}
          hint={n.refused != null ? `Refus à la porte : ${n.refused}` : `${num.format(n.soldTonight ?? 0)} billets et tables vendus ce soir`} />
      </div>
    );
  }
  if (m.phase === 'after' && m.recap) {
    const r = m.recap;
    const net = r.revenue - r.refunds - r.stripeFees;
    return (
      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi label="Venus" value={num.format(r.entered)} hint={`${Math.round((r.entered / r.expected) * 100)} % des ${num.format(r.expected)} attendus`} />
        <Kpi label="CA de la soirée" value={eur.format(r.revenue)} hint={r.prev ? `${r.prev.title} : ${eur.format(r.prev.revenue)}` : 'Billets + tables, hors frais Yuno'} />
        <Kpi label={m.receiver === 'me' ? 'Versé sur ton compte' : `Versé à ${m.partner.name}`} value={eur.format(net)} accent={m.receiver === 'me'} hint="Remboursements et frais bancaires déduits" />
      </div>
    );
  }
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Kpi label="Attendus" value={num.format(s.expected)}
        hint={`${num.format(s.tickets.count)} billets · ${num.format(s.tables.count)} tables · ${num.format(s.guestlist.count)} guest list`}
        delta={today > 0 ? `▲ ${today} aujourd’hui` : undefined} />
      <Kpi label="CA de la soirée" value={eur.format(revenue)} hint="Billets + tables, hors frais Yuno. Visible des deux côtés." />
      {(m.tablesReceiver ?? m.receiver) !== m.receiver
        ? <Kpi label="L’argent va à" value="Chacun sa part"
            hint={`Billets : ${m.receiver === 'me' ? 'toi' : m.partner.name} (${eur.format(s.tickets.revenue)}) · Tables : ${m.tablesReceiver === 'me' ? 'toi' : m.partner.name} (${eur.format(s.tables.revenue)})`} />
        : <Kpi label="L’argent va à" value={receiverName} accent={m.receiver === 'me'}
            hint={m.receiver === 'me' ? `${eur.format(revenue)} sur ton compte bancaire` : `${eur.format(revenue)} sur le compte de ${m.partner.name}`} />}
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
  const s = m.sales;
  const i = m.insight;
  const tiles: { tab: AnaTab; Icon: LucideIcon; title: string; q: string; value: string; hint: string }[] = [
    { tab: 'sales', Icon: Euro, title: 'Ventes', q: 'Combien, à quel rythme ?', value: eur.format(s.tickets.revenue + s.tables.revenue), hint: 'Courbe jour par jour, tarifs, tables' },
    { tab: 'traffic', Icon: MousePointerClick, title: 'Trafic', q: 'D’où viennent les visiteurs ?', value: i ? `${num.format(i.visits)} visites` : 'Visites et sources', hint: i ? `${i.conversion.toLocaleString('fr-FR')} % achètent · 1re source : ${i.topSource}` : 'Page de la soirée, liens, réseaux' },
    { tab: 'guestlist', Icon: ListChecks, title: 'Gratuits', q: 'Guest list et entrées gratuites', value: `${num.format(s.guestlist.count)} inscrits`, hint: i?.freeCame ?? '' },
  ];
  return (
    <OrgCard className="p-4 sm:p-5">
      <CardTitle title="Analyses de la soirée" sub={`Toute la soirée, les mêmes chiffres pour toi et ${m.partner.name}. S’ouvrent dans un nouvel onglet. Ce que chacun apporte : « Qui fait vendre ? », sous la vente.`}
        right={<OrgButton size="sm" href={analysesHref(m, 'sales')}>Tout voir <ExternalLink className="h-3 w-3" style={{ color: T3 }} /></OrgButton>} />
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
  const creatorName = m.creator === 'me' ? 'Tu as créé la soirée : tu gardes la main sur tout.' : `${m.partner.name} a créé la soirée et garde la main sur tout.`;
  return (
    <OrgCard className="p-4 sm:p-5">
      <CardTitle title="Qui s’occupe de quoi" sub={surface === 'guest' ? `${m.partner.name} a créé la soirée. Tu suis tout ici, sans Console.` : creatorName} />
      <div className="grid gap-3 md:grid-cols-2">
        {(['operations', 'promotion'] as SetKey[]).map((k) => <SetColumn key={k} m={m} set={k} meName={meName} surface={surface} onPeek={onPeek} />)}
      </div>
    </OrgCard>
  );
}

function SetColumn({ m, set, meName, surface, onPeek }: { m: NightSpaceModel; set: SetKey; meName: string; surface: 'console' | 'guest'; onPeek: (t: ToolKey) => void }) {
  const h = m.holders[set];
  const mineDaily = h !== 'partner';
  const holderName = h === 'both' ? `${meName} et ${m.partner.name}` : h === 'me' ? meName : m.partner.name;
  const canOpen = surface === 'console' && iHandle(m, set);
  // Ce que l'autre tient se regarde dans un volet ; le créateur peut aussi l'ouvrir.
  const peekFirst = h === 'partner' || surface === 'guest';
  const tools = SET_TOOLS[set].filter((t) => t !== 'promoters' || TICKETS_MARKETING_LIVE);
  return (
    <div className="rounded-2xl p-3.5" style={{ background: INNER_BG, border: `1px solid ${mineDaily ? 'rgba(232,25,44,0.22)' : BORDER}` }}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p style={{ color: T1, fontSize: 14.5, fontWeight: 680 }}>{SET_META[set].name}</p>
          <p style={{ color: T3, fontSize: 12 }}>{SET_META[set].covers}</p>
        </div>
        <span className="inline-flex flex-none items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-2.5"
          style={{ background: mineDaily ? 'rgba(232,25,44,0.1)' : 'rgb(var(--ink)/0.05)', border: `1px solid ${mineDaily ? 'rgba(232,25,44,0.25)' : BORDER}` }}>
          <PartyAvatar name={holderName} url={h === 'partner' ? m.partner.logoUrl : m.me.logoUrl} kind={(h === 'partner' ? m.partner.side : m.me.side) === 'venue' ? 'venue' : 'org'} size={20} />
          <span style={{ color: mineDaily ? RED : T2, fontSize: 12, fontWeight: 640 }}>{holderName}</span>
        </span>
      </div>
      <div className="mt-3 divide-y" style={{ borderColor: F_BORDER }}>
        {tools.map((t) => <ToolRow key={t} m={m} tool={t} canOpen={canOpen} peekFirst={peekFirst} onPeek={() => onPeek(t)} />)}
      </div>
      {canOpen && h === 'partner' && (
        <p className="mt-2.5 flex items-center gap-1.5" style={{ color: T3, fontSize: 11.5 }}>
          <Eye className="h-3.5 w-3.5" /> {m.partner.name} s’en occupe : « Voir » montre où ça en est. Tu as créé la soirée, tu peux aussi l’ouvrir.
        </p>
      )}
      {!canOpen && surface === 'console' && (
        <p className="mt-2.5 flex items-center gap-1.5" style={{ color: T3, fontSize: 11.5 }}>
          <Eye className="h-3.5 w-3.5" /> {m.partner.name} s’en occupe : « Voir » montre où ça en est, en lecture.
        </p>
      )}
    </div>
  );
}

function ToolRow({ m, tool, canOpen, peekFirst, onPeek }: { m: NightSpaceModel; tool: ToolKey; canOpen: boolean; peekFirst: boolean; onPeek: () => void }) {
  const { label, Icon } = TOOL_META[tool];
  return (
    <div className="flex items-center gap-3 py-2.5" style={{ borderColor: F_BORDER }}>
      <Icon className="h-4 w-4 flex-none" style={{ color: T3 }} />
      <div className="min-w-0 flex-1">
        <p style={{ color: T1, fontSize: 13, fontWeight: 580 }}>{label}</p>
        <p className="truncate" style={{ color: T3, fontSize: 11.5 }}>{toolStatus(m, tool)}</p>
      </div>
      {peekFirst ? (
        <div className="flex flex-none items-center gap-1">
          {canOpen && <a href={toolHref(m, tool)} target="_blank" rel="noreferrer" className="px-1.5" style={{ color: T3, fontSize: 11.5, fontWeight: 600 }}>Ouvrir</a>}
          <OrgButton size="sm" onClick={onPeek}><Eye className="h-3.5 w-3.5" /> Voir</OrgButton>
        </div>
      ) : <OrgButton size="sm" href={toolHref(m, tool)}>Ouvrir <ExternalLink className="h-3 w-3" style={{ color: T3 }} /></OrgButton>}
    </div>
  );
}

function toolStatus(m: NightSpaceModel, tool: ToolKey): string {
  const r = m.readiness;
  const s = m.sales;
  switch (tool) {
    case 'ticketing': return r.ticketsOnSale > 0 ? `${r.ticketsOnSale} billet${r.ticketsOnSale > 1 ? 's' : ''} en vente sur ${r.ticketsTotal} · ${num.format(s.tickets.count)} vendus` : 'Aucun billet en vente';
    case 'guestlist': return `${num.format(s.guestlist.count)} inscrits`;
    case 'tables': return r.tablePacks > 0 ? `${r.tablePacks} formules · ${num.format(s.tables.count)} réservées${r.tableZonesOnPlan ? '' : ' · plan à poser'}` : 'Zones, formules et plan à préparer';
    case 'vipservice': return 'Placement et arrivées, le soir J';
    case 'door': return r.doorStaff === null ? 'Équipe, scan des billets, tables, guest list' : r.doorStaff > 0 ? `${r.doorStaff} personnes invitées · scan des billets, tables, guest list` : 'Personne à la porte pour l’instant';
    case 'page': return r.pageComplete ? (r.lineupCount ? `Affiche, description, line-up (${r.lineupCount})` : 'Affiche, description, line-up') : 'Affiche, description ou line-up à compléter';
    case 'links': return r.links === null ? 'Liens suivis de chaque partie' : r.links > 0 ? `${r.links} lien${r.links > 1 ? 's' : ''} suivi${r.links > 1 ? 's' : ''}` : 'Aucun lien de partage';
    case 'partners': return m.peek ? `${m.peek.partners.length} partenaires · ${m.peek.partners.reduce((a, x) => a + x.sales, 0)} ventes` : m.partnersCount ? `${m.partnersCount} partenaire${m.partnersCount > 1 ? 's' : ''}` : 'Promoteurs, DJ, amis : un lien et une page de stats chacun';
    case 'promocodes': return m.me.access === 'guest' ? 'Codes de la soirée' : r.promoCodes > 0 ? `${r.promoCodes} code${r.promoCodes > 1 ? 's' : ''} actif${r.promoCodes > 1 ? 's' : ''}` : 'Aucun code';
    case 'promoters': return 'Équipe de promoteurs';
    case 'stripe': return r.receiverStripeReady ? 'Relié' : 'À relier';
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
  const s = m.sales;
  const side = m.me.side;
  return (
    <OrgCard className="p-4 sm:p-5">
      <CardTitle title="Où en est la vente" sub="Toutes les ventes de la soirée, quel que soit le lien qui les a faites. Les deux parties voient les mêmes chiffres." />
      <div className="space-y-2">
        <SalesRow after={m.phase === 'after'} Icon={Ticket} label="Billets" count={`${num.format(s.tickets.count)} vendus`} today={s.tickets.today} amount={m.hideMoney ? '—' : eur.format(s.tickets.revenue)} />
        <SalesRow after={m.phase === 'after'} Icon={Armchair} label="Tables VIP" count={`${num.format(s.tables.count)} réservées`} today={s.tables.today} amount={m.hideMoney ? '—' : eur.format(s.tables.revenue)} />
        <SalesRow after={m.phase === 'after'} Icon={ListChecks} label="Guest list" count={`${num.format(s.guestlist.count)} inscrits`} today={s.guestlist.today} amount="Gratuit" />
      </div>
      {surface === 'console' && (
        <div className="mt-3 flex flex-wrap gap-2">
          <OrgButton size="sm" to={collabEventHref(side, m.eventId, 'sales')}>Toutes les ventes <ArrowRight className="h-3.5 w-3.5" /></OrgButton>
          <OrgButton size="sm" to={collabEventHref(side, m.eventId, 'partners')}><Users className="h-3.5 w-3.5" /> Qui fait vendre ?</OrgButton>
        </div>
      )}
    </OrgCard>
  );
}

function SalesRow({ Icon, label, count, today, amount, after = false }: { Icon: LucideIcon; label: string; count: string; today: number; amount: string; after?: boolean }) {
  return (
    <div className="flex items-center gap-3 rounded-xl px-3.5 py-2.5" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
      <Icon className="h-4 w-4 flex-none" style={{ color: T3 }} />
      <p className="w-24 flex-none sm:w-28" style={{ color: T1, fontSize: 13.5, fontWeight: 600 }}>{label}</p>
      <p className="min-w-0 flex-1 truncate tabular-nums" style={{ color: T2, fontSize: 13 }}>
        {count}
        {!after && <span className="ml-2 hidden sm:inline" style={{ color: today > 0 ? POS : T3, fontSize: 11.5 }}>{today > 0 ? `▲ ${today} aujourd’hui` : 'rien aujourd’hui'}</span>}
      </p>
      <p className="flex-none tabular-nums" style={{ color: T1, fontSize: 13.5, fontWeight: 650 }}>{amount}</p>
    </div>
  );
}

// ─── L'argent ───────────────────────────────────────────────────────────────

function MoneyCard({ m }: { m: NightSpaceModel }) {
  const toMe = m.receiver === 'me';
  const name = toMe ? 'Toi' : m.partner.name;
  const r = m.readiness;
  return (
    <OrgCard className="p-4 sm:p-5">
      <CardTitle title="L’argent" sub={m.advanced.yunoContract && m.me.access === 'guest'
        ? 'Un contrat de soirée fixe la part de chacun : voir l’onglet Argent.'
        : 'Pas de pourcentage ni de contrat : le reste se règle entre vous.'} />
      <div className="space-y-1.5">
        <MoneyLine label="Billets" to={name} me={toMe} />
        <MoneyLine label="Tables VIP" to={(m.tablesReceiver ?? m.receiver) === 'me' ? 'Toi' : m.partner.name} me={(m.tablesReceiver ?? m.receiver) === 'me'} />
        <MoneyLine label="Remboursements" to={name} me={toMe} sub="Seul celui qui reçoit rembourse" />
        {m.me.access !== 'guest' && <div className="flex items-center justify-between gap-2 px-1 py-1.5">
          <span style={{ color: T2, fontSize: 12.5 }}>Compte bancaire</span>
          {r.receiverStripeReady
            ? <OrgPill tone="success"><Check className="h-3 w-3" /> Relié</OrgPill>
            : <OrgPill tone="warn"><TriangleAlert className="h-3 w-3" /> {toMe ? 'À relier' : `${m.partner.name} doit le relier`}</OrgPill>}
        </div>}
      </div>
      <p className="mt-3 flex items-start gap-1.5 rounded-xl px-3 py-2.5" style={{ background: 'rgba(52,211,153,0.07)', border: '1px solid rgba(52,211,153,0.2)', color: POS, fontSize: 12.5, lineHeight: 1.45 }}>
        <Eye className="mt-0.5 h-3.5 w-3.5 flex-none" />
        {toMe
          ? `${m.partner.name} voit toutes les ventes et les revenus de la soirée.`
          : m.hideMoney ? `Tu vois toutes les ventes. Un client à rembourser : c’est ${m.partner.name} qui le fait.`
            : `Tu vois toutes les ventes et les revenus. Un client à rembourser : c’est ${m.partner.name} qui le fait.`}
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
  const opsMine = m.holders.operations !== 'partner';
  if (!m.peek) {
    const venueName = m.me.side === 'venue' ? m.me.name : m.partner.name;
    const orgName = m.me.side === 'organizer' ? m.me.name : m.partner.name;
    // Le vrai fil (il a son propre cadre et son titre).
    return <div id="collab-night-messages"><CollabMessageThread eventId={m.eventId} authorRole={m.me.side} venueLabel={venueName} organizerLabel={orgName} compact /></div>;
  }
  return (
    <OrgCard className="p-4 sm:p-5">
      <CardTitle title="Messages" sub={`Entre toi et ${m.partner.name}, sur cette soirée.`} right={m.unread > 0 ? <OrgPill tone="default">{m.unread} nouveau</OrgPill> : undefined} />
      <div className="space-y-2">
        {(m.phase === 'live'
          ? [['ops', 'File de 40 personnes, on ouvre la 2e porte.', '01:12'], ['promo', 'Top, je relance une story pour les retardataires.', '01:15']]
          : m.phase === 'after'
            ? [['promo', 'Merci pour hier, super soirée. On en refait une en janvier ?', 'hier, 14:20'], ['ops', 'Carrément. Je te propose le 17, même formule.', 'hier, 15:02']]
            : [['ops', 'Formules prêtes, il me reste le plan. Les billets restent à ce prix jusqu’à vendredi ?', 'hier, 18:42'], ['promo', 'Oui. Je poste les stories demain avec les liens de partage.', 'hier, 19:05']]
        ).map(([who, text, when]) => {
          const mine = who === 'ops' ? opsMine : !opsMine;
          return <Bubble key={text} who={mine ? 'Toi' : m.partner.name} mine={mine} text={text} when={when} />;
        })}
      </div>
      <div className="mt-3 flex items-center gap-2">
        <div className="flex-1 rounded-xl px-3 py-2" style={{ background: INNER_BG, border: `1px solid ${BORDER}`, color: T3, fontSize: 13 }}>Écrire un message…</div>
        <OrgButton size="sm" variant="secondary"><Send className="h-3.5 w-3.5" /></OrgButton>
      </div>
    </OrgCard>
  );
}

function Bubble({ who, text, when, mine = false }: { who: string; text: string; when: string; mine?: boolean }) {
  return (
    <div className={`flex ${mine ? 'justify-end' : ''}`}>
      <div className="max-w-[85%] rounded-xl px-3 py-2" style={{ background: mine ? 'rgba(232,25,44,0.1)' : INNER_BG, border: `1px solid ${mine ? 'rgba(232,25,44,0.22)' : BORDER}` }}>
        <p style={{ color: T3, fontSize: 10.5, fontWeight: 600 }}>{who} · {when}</p>
        <p style={{ color: T1, fontSize: 12.5, lineHeight: 1.45 }}>{text}</p>
      </div>
    </div>
  );
}

// ─── Plus d'options (ce qui sort du cas courant, replié) ───────────────────

function MoreOptions({ m, open, onToggle }: { m: NightSpaceModel; open: boolean; onToggle: () => void }) {
  const base = m.me.side === 'venue' ? '/owner' : '/organizer-app';
  const bench = !!m.peek;
  // Changer qui s'occupe de quoi / qui reçoit l'argent : écriture serveur du lot 5. D'ici là, seulement sur le banc.
  const rows: { Icon: LucideIcon; title: string; sub: string; href?: string; hidden?: boolean }[] = [
    { Icon: Settings2, title: 'Changer qui s’occupe de quoi', sub: m.creator === 'me' ? 'Opérations et Promotion' : `Réservé à ${m.partner.name}`, hidden: !bench },
    { Icon: Banknote, title: 'Changer qui reçoit l’argent', sub: m.creator === 'me' ? 'Possible tant que rien n’est vendu' : `Réservé à ${m.partner.name}`, hidden: !bench },
    { Icon: UserPlus, title: 'Ajouter une autre organisation', sub: 'Co-organisation à trois ou plus, avec un accord de partage et des virements', href: `${base}/coorg/${m.eventId}` },
    { Icon: FileSignature, title: 'Passer par un contrat Yuno', sub: 'Pourcentages signés, barème sur le CA, décompte de fin de soirée, virements suivis', href: `?classic=1` },
  ];
  return (
    <OrgCard className="overflow-hidden">
      <button type="button" onClick={onToggle} className="flex w-full cursor-pointer items-center justify-between px-4 py-3.5 text-left sm:px-5">
        <span className="flex items-center gap-2" style={{ color: T2, fontSize: 13.5, fontWeight: 600 }}>
          <Settings2 className="h-4 w-4" style={{ color: T3 }} /> Plus d’options
        </span>
        <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} style={{ color: T3 }} />
      </button>
      {open && (
        <div className="px-2 pb-3">
          {rows.filter((r) => !r.hidden).map(({ Icon, title, sub, href }) => (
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
          {!bench && (
            <div className="mt-1 px-3 pt-2" style={{ borderTop: `1px solid ${F_BORDER}` }}>
              <p className="mb-2 flex items-center gap-2" style={{ color: T3, fontSize: 11.5 }}><Pause className="h-3.5 w-3.5" /> Mettre en pause ou arrêter la collaboration (demande envoyée à {m.partner.name})</p>
              <CollabActionControls eventId={m.eventId} myRole={m.me.side} isPaused={!!m.paused} buttonsOnly />
            </div>
          )}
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

function fmtWhen(startAt: string, endAt: string): string {
  const d = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/Paris' }).format(new Date(startAt));
  const h = (iso: string) => new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' }).format(new Date(iso));
  return `${d} · ${h(startAt)} → ${h(endAt)}`;
}

export function phaseLabel(m: Pick<NightSpaceModel, 'phase' | 'daysToNight'>): string {
  if (m.phase === 'live') return 'En cours';
  if (m.phase === 'after') return 'Passée';
  return m.daysToNight > 0 ? `Dans ${m.daysToNight} jours` : 'Ce soir';
}

