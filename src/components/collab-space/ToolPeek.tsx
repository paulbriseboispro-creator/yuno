import { useEffect, type ReactNode } from 'react';
import {
  Armchair, Check, Clock, ConciergeBell, Eye, LayoutTemplate, Link2, ListChecks, MessageSquare, Percent, ScanLine,
  Ticket, Wine, X, Handshake, BarChart3, Loader2,
} from 'lucide-react';
import { CollabTablesPreview } from '@/components/collab/CollabTablesPreview';
import type { LucideIcon } from 'lucide-react';
import { OrgButton, OrgPill, RED, POS, T1, T2, T3, BORDER, F_BORDER, INNER_BG } from '@/components/org-ui';
import { publicUrl } from '@/lib/native';
import type { NightSpaceModel, ToolKey } from './model';
import type { PeekData, PeekTicket, TicketState } from './peekModel';
import { useCs, type Tr } from './i18n';
import { toolLabel } from './labels';

const AMBER = 'var(--acc-f2b23c)';

const ICON: Partial<Record<ToolKey, LucideIcon>> = {
  ticketing: Ticket, guestlist: ListChecks, tables: Armchair, vipservice: ConciergeBell, door: ScanLine,
  page: LayoutTemplate, links: Link2, partners: Handshake, promocodes: Percent,
};

/**
 * Volet de LECTURE d'un outil que tient l'autre partie (espace v3).
 * Jamais l'éditeur grisé : une vue faite pour répondre à « où ça en est ? »,
 * et une sortie vers les Messages pour demander une modification. À droite sur
 * ordinateur, depuis le bas sur téléphone. Rien n'y écrit.
 */
export function ToolPeek({ m, tool, holderName, onClose, data }: {
  m: NightSpaceModel; tool: ToolKey | null; holderName: string; onClose: () => void;
  /** Données lues dans la base. */
  data?: Partial<PeekData>;
}) {
  const { t } = useCs();
  useEffect(() => {
    if (!tool) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [tool, onClose]);
  if (!tool || !ICON[tool]) return null;
  const Icon = ICON[tool]!;
  const title = toolLabel(t, tool);
  const p = (data ?? {}) as PeekData;
  const field: Partial<Record<ToolKey, keyof PeekData>> = {
    ticketing: 'ticketing', guestlist: 'guestlist' as keyof PeekData, tables: 'tables', vipservice: 'vip', door: 'door', page: 'page', links: 'links', partners: 'partners', promocodes: 'promos',
  };
  const key = tool === 'guestlist' ? 'guestlists' : field[tool];
  const ready = !!key && p[key as keyof PeekData] !== undefined;
  return (
    <div className="fixed inset-0 z-[80]" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label={t('Fermer', 'Close', 'Cerrar')} onClick={onClose} className="absolute inset-0 cursor-default" style={{ background: 'rgb(0 0 0/0.55)' }} />
      <div className="absolute inset-x-0 bottom-0 flex max-h-[90dvh] flex-col rounded-t-[22px] sm:inset-y-0 sm:left-auto sm:right-0 sm:max-h-none sm:w-[520px] sm:rounded-none sm:rounded-l-[22px]"
        style={{ background: 'var(--sf-0a0a0c)', borderLeft: `1px solid ${BORDER}`, borderTop: `1px solid ${BORDER}`, boxShadow: '0 30px 80px -20px rgb(0 0 0/0.8)' }}>
        <div className="mx-auto mt-2 h-1 w-10 rounded-full sm:hidden" style={{ background: 'rgb(var(--ink)/0.18)' }} />
        <header className="flex items-start gap-3 px-5 pb-4 pt-4 sm:pt-6" style={{ borderBottom: `1px solid ${F_BORDER}` }}>
          <div className="flex h-9 w-9 flex-none items-center justify-center rounded-xl" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
            <Icon className="h-4 w-4" style={{ color: T2 }} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 style={{ color: T1, fontSize: 17, fontWeight: 700, letterSpacing: '-0.01em' }}>{title}</h2>
            <p className="flex flex-wrap items-center gap-x-2" style={{ color: T3, fontSize: 12 }}>
              <span className="inline-flex items-center gap-1"><Eye className="h-3.5 w-3.5" /> {t(`${holderName} s’en occupe · lecture`, `${holderName} handles it · read-only`, `${holderName} se ocupa · solo lectura`)}</span>
              {p.updatedAt && <span>· {t(`Mis à jour à ${p.updatedAt}`, `Updated at ${p.updatedAt}`, `Actualizado a las ${p.updatedAt}`)}</span>}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label={t('Fermer', 'Close', 'Cerrar')} className="flex h-8 w-8 items-center justify-center rounded-lg" style={{ background: INNER_BG, border: `1px solid ${BORDER}`, color: T2 }}>
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {!ready && <div className="flex justify-center py-16"><Loader2 className="h-5 w-5 animate-spin" style={{ color: T3 }} /></div>}
          {ready && <>
          {tool === 'ticketing' && <TicketingPeek p={p} />}
          {tool === 'guestlist' && <GuestListPeek p={p} />}
          {tool === 'tables' && <TablesPeek p={p} eventId={m.eventId} />}
          {tool === 'vipservice' && <VipPeek p={p} m={m} />}
          {tool === 'door' && <DoorPeek p={p} m={m} />}
          {tool === 'page' && <PagePeek p={p} m={m} />}
          {tool === 'links' && <LinksPeek p={p} />}
          {tool === 'partners' && <PartnersPeek p={p} />}
          {tool === 'promocodes' && <PromoPeek p={p} />}
          </>}
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5" style={{ borderTop: `1px solid ${F_BORDER}`, paddingBottom: 'max(14px, env(safe-area-inset-bottom))' }}>
          <p style={{ color: T3, fontSize: 12 }}>{t('Une chose à changer ?', 'Something to change?', '¿Algo que cambiar?')}</p>
          <OrgButton size="sm" variant="secondary" onClick={() => {
            onClose();
            // Le fil de la soirée : on y emmène, champ de saisie prêt.
            window.setTimeout(() => {
              const box = document.getElementById('collab-night-messages');
              box?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              box?.querySelector<HTMLTextAreaElement | HTMLInputElement>('textarea, input')?.focus();
            }, 50);
          }}><MessageSquare className="h-3.5 w-3.5" /> {t(`Demander à ${holderName}`, `Ask ${holderName}`, `Pedírselo a ${holderName}`)}</OrgButton>
        </footer>
      </div>
    </div>
  );
}

// ─── Briques ────────────────────────────────────────────────────────────────

function Sum({ items }: { items: { label: string; value: ReactNode; tone?: 'pos' }[] }) {
  return (
    <div className="mb-4 grid gap-2" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0,1fr))` }}>
      {items.map((i) => (
        <div key={i.label} className="rounded-xl px-3 py-2.5" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
          <p style={{ color: T3, fontSize: 10.5, fontWeight: 650, letterSpacing: '0.06em', textTransform: 'uppercase' }}>{i.label}</p>
          <p className="mt-0.5 tabular-nums" style={{ color: i.tone === 'pos' ? POS : T1, fontSize: 18, fontWeight: 700 }}>{i.value}</p>
        </div>
      ))}
    </div>
  );
}

function Group({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="mb-5">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 style={{ color: T3, fontSize: 11, fontWeight: 650, letterSpacing: '0.07em', textTransform: 'uppercase' }}>{title}</h3>
        {right}
      </div>
      <div className="space-y-2">{children}</div>
    </section>
  );
}

function Fill({ sold, stock, tone = 'red' }: { sold: number; stock: number | null; tone?: 'red' | 'green' | 'muted' }) {
  if (!stock) return null;
  const pct = Math.min(100, Math.round((sold / stock) * 100));
  const c = tone === 'green' ? POS : tone === 'muted' ? 'rgb(var(--ink)/0.3)' : RED;
  return (
    <div className="mt-2 h-1.5 overflow-hidden rounded-full" style={{ background: 'rgb(var(--ink)/0.07)' }}>
      <div className="h-full rounded-full" style={{ width: `${pct}%`, background: c }} />
    </div>
  );
}

function Tag({ Icon, children }: { Icon: LucideIcon; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5" style={{ background: 'rgb(var(--ink)/0.05)', color: T2, fontSize: 11 }}>
      <Icon className="h-3 w-3" style={{ color: T3 }} /> {children}
    </span>
  );
}

function ticketState(t: Tr, s: TicketState): { label: string; tone: 'success' | 'muted' | 'warn' | 'danger' } {
  switch (s) {
    case 'on_sale': return { label: t('En vente', 'On sale', 'A la venta'), tone: 'success' };
    case 'soon': return { label: t('Bientôt', 'Soon', 'Pronto'), tone: 'warn' };
    case 'sold_out': return { label: t('Épuisé', 'Sold out', 'Agotado'), tone: 'danger' };
    case 'hidden': return { label: t('Caché', 'Hidden', 'Oculto'), tone: 'muted' };
    case 'closed': return { label: t('Fermé', 'Closed', 'Cerrado'), tone: 'muted' };
  }
}

// ─── Billetterie ────────────────────────────────────────────────────────────

function TicketingPeek({ p }: { p: PeekData }) {
  const { t, eur, num } = useCs();
  const list = p.ticketing.tickets;
  const sold = list.reduce((a, x) => a + x.sold, 0);
  const revenue = list.reduce((a, x) => a + x.sold * x.price, 0);
  const today = list.reduce((a, x) => a + x.today, 0);
  const packs = Array.from(new Set(list.map((x) => x.pack ?? '')));
  const max = p.ticketing.maxPerPerson;
  return (
    <>
      <Sum items={[{ label: t('Vendus', 'Sold', 'Vendidas'), value: num.format(sold) }, { label: t('Aujourd’hui', 'Today', 'Hoy'), value: today ? `+${today}` : '0', tone: today ? 'pos' : undefined }, { label: t('CA billets', 'Ticket revenue', 'Facturación entradas'), value: eur.format(revenue) }]} />
      <p className="mb-4" style={{ color: T3, fontSize: 12 }}>
        {p.ticketing.mode}{max ? ` · ${t(`${max} billets max par personne`, `${max} tickets max per person`, `${max} entradas máx. por persona`)}` : ''} · {t('Prix affichés hors frais Yuno.', 'Prices shown excluding Yuno fees.', 'Precios sin comisiones de Yuno.')}
      </p>
      {list.length === 0 && <p style={{ color: T2, fontSize: 13 }}>{t('Aucun billet créé pour l’instant.', 'No tickets created yet.', 'Ninguna entrada creada por ahora.')}</p>}
      {packs.map((pk) => (
        <Group key={pk || 'none'} title={pk || t('Billets', 'Tickets', 'Entradas')}>
          {list.filter((x) => (x.pack ?? '') === pk).map((x) => <TicketRow key={x.name} tk={x} />)}
        </Group>
      ))}
    </>
  );
}

function TicketRow({ tk: tk0 }: { tk: PeekTicket }) {
  const { t: tr, eur, num } = useCs();
  const t = tk0;
  const st = ticketState(tr, t.state);
  const dim = t.state === 'closed' || t.state === 'hidden';
  return (
    <div className="rounded-xl px-3.5 py-3" style={{ background: INNER_BG, border: `1px solid ${t.state === 'on_sale' ? 'rgba(52,211,153,0.22)' : BORDER}`, opacity: dim ? 0.7 : 1 }}>
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 truncate" style={{ color: T1, fontSize: 13.5, fontWeight: 620 }}>{t.name}</p>
        <OrgPill tone={st.tone}>{st.label}</OrgPill>
        <p className="w-14 flex-none text-right tabular-nums" style={{ color: T1, fontSize: 13.5, fontWeight: 650 }}>{eur.format(t.price)}</p>
      </div>
      <div className="mt-1 flex items-center justify-between gap-2" style={{ color: T3, fontSize: 12 }}>
        <span className="tabular-nums">{num.format(t.sold)}{t.stock ? ` / ${num.format(t.stock)}` : ''} {tr('vendus', 'sold', 'vendidas')}{t.today > 0 ? <span style={{ color: POS }}> · {tr(`+${t.today} aujourd’hui`, `+${t.today} today`, `+${t.today} hoy`)}</span> : null}</span>
        {t.when && <span className="truncate text-right">{t.when}</span>}
      </div>
      <Fill sold={t.sold} stock={t.stock} tone={t.state === 'sold_out' ? 'muted' : t.state === 'on_sale' ? 'green' : 'muted'} />
      {(t.drink || t.entryBefore) && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {t.drink && <Tag Icon={Wine}>{t.drink}</Tag>}
          {t.entryBefore && <Tag Icon={Clock}>{tr(`Entrée avant ${t.entryBefore}`, `Entry before ${t.entryBefore}`, `Entrada antes de las ${t.entryBefore}`)}</Tag>}
        </div>
      )}
    </div>
  );
}

// ─── Guest list ─────────────────────────────────────────────────────────────

function GuestListPeek({ p }: { p: PeekData }) {
  const { t, num } = useCs();
  const g = p.guestlists;
  const signed = g.reduce((a, x) => a + x.signed, 0);
  const quota = g.reduce((a, x) => a + (x.quota ?? 0), 0);
  return (
    <>
      <Sum items={[{ label: t('Inscrits', 'Sign-ups', 'Inscritos'), value: num.format(signed) }, { label: t('Places', 'Spots', 'Plazas'), value: num.format(quota) }, { label: t('Entrés', 'In', 'Dentro'), value: g.some((x) => x.entered > 0) ? num.format(g.reduce((a, x) => a + x.entered, 0)) : t('Le soir J', 'On the night', 'La noche') }]} />
      <p className="mb-4" style={{ color: T3, fontSize: 12 }}>{t('Les entrées se comptent le soir J, au scan de la porte.', 'Entries are counted on the night, when scanned at the door.', 'Las entradas se cuentan la noche del evento, al escanear en la puerta.')}</p>
      {g.length === 0 && <p style={{ color: T2, fontSize: 13 }}>{t('Aucune guest list pour cette soirée.', 'No guest list for this event.', 'Ninguna guest list para este evento.')}</p>}
      <Group title={t('Listes', 'Lists', 'Listas')}>
        {g.map((x) => (
          <div key={x.name} className="rounded-xl px-3.5 py-3" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 truncate" style={{ color: T1, fontSize: 13.5, fontWeight: 620 }}>{x.name}</p>
              {x.closed ? <OrgPill tone="danger">{t('Complète', 'Full', 'Completa')}</OrgPill> : <OrgPill tone="success">{t('Ouverte', 'Open', 'Abierta')}</OrgPill>}
            </div>
            <p className="mt-0.5" style={{ color: T3, fontSize: 12 }}>{t(`Tenue par ${x.holder}`, `Run by ${x.holder}`, `Gestionada por ${x.holder}`)}{x.until ? ` · ${t(`gratuit avant ${x.until}`, `free before ${x.until}`, `gratis antes de las ${x.until}`)}` : ''}</p>
            <p className="mt-1 tabular-nums" style={{ color: T2, fontSize: 12.5 }}>{num.format(x.signed)}{x.quota ? ` / ${x.quota}` : ''} {t('inscrits', 'sign-ups', 'inscritos')}</p>
            <Fill sold={x.signed} stock={x.quota} tone={x.closed ? 'muted' : 'green'} />
            {x.drink && <div className="mt-2"><Tag Icon={Wine}>{x.drink}</Tag></div>}
          </div>
        ))}
      </Group>
    </>
  );
}

// ─── Tables VIP ─────────────────────────────────────────────────────────────

function TablesPeek({ p, eventId }: { p: PeekData; eventId: string }) {
  const { t, eur } = useCs();
  const f = p.tables.formulas;
  const reserved = f.reduce((a, x) => a + x.reserved, 0);
  const stock = f.reduce((a, x) => a + x.stock, 0);
  const revenue = f.reduce((a, x) => a + x.reserved * x.price, 0);
  if (!f.length) return <p style={{ color: T2, fontSize: 13 }}>{t('Aucune formule de table pour l’instant.', 'No table packages yet.', 'Ninguna fórmula de mesa por ahora.')}</p>;
  return (
    <>
      <Sum items={[{ label: t('Réservées', 'Booked', 'Reservadas'), value: `${reserved} / ${stock}` }, { label: t('Engagé', 'Committed', 'Comprometido'), value: eur.format(revenue) }, { label: t('Encore en vente', 'Still on sale', 'Aún a la venta'), value: String(Math.max(0, stock - reserved)), tone: 'pos' }]} />
      <Group title={t('Plan de la salle', 'Floor plan', 'Plano de la sala')} right={p.tables.mode ? <span style={{ color: T3, fontSize: 11.5 }}>{p.tables.mode}</span> : undefined}>
        {p.tables.plan.length ? <FloorPlan p={p} /> : <CollabTablesPreview eventId={eventId} showChrome={false} showReservations={false} />}
      </Group>
      <Group title={t('Formules', 'Packages', 'Fórmulas')}>
        {f.map((x) => (
          <div key={x.name} className="rounded-xl px-3.5 py-3" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 truncate" style={{ color: T1, fontSize: 13.5, fontWeight: 620 }}>{x.name}</p>
              <p className="tabular-nums" style={{ color: T1, fontSize: 13.5, fontWeight: 650 }}>{eur.format(x.price)}</p>
            </div>
            <p className="mt-0.5" style={{ color: T3, fontSize: 12 }}>
              {x.zone} · {t(`jusqu’à ${x.guests} personnes`, `up to ${x.guests} people`, `hasta ${x.guests} personas`)} · {x.payment === 'on_site'
                ? t('réglée sur place', 'paid at the venue', 'pago en el local')
                : x.payment === 'deposit'
                  ? t(`acompte en ligne ${eur.format(x.deposit ?? 0)}`, `online deposit ${eur.format(x.deposit ?? 0)}`, `depósito en línea ${eur.format(x.deposit ?? 0)}`)
                  : t('payée en ligne', 'paid online', 'pagada en línea')}
            </p>
            <p className="mt-1 tabular-nums" style={{ color: T2, fontSize: 12.5 }}>{x.reserved} / {x.stock} {t('réservées', 'booked', 'reservadas')}</p>
            <Fill sold={x.reserved} stock={x.stock} tone={x.reserved >= x.stock ? 'muted' : 'green'} />
          </div>
        ))}
      </Group>
    </>
  );
}

function FloorPlan({ p }: { p: PeekData }) {
  const { t } = useCs();
  const color = { free: 'rgba(52,211,153,0.16)', reserved: 'rgba(232,25,44,0.22)', held: 'rgba(242,178,60,0.2)' } as const;
  const edge = { free: 'rgba(52,211,153,0.45)', reserved: 'rgba(232,25,44,0.55)', held: 'rgba(242,178,60,0.5)' } as const;
  return (
    <div className="rounded-xl p-3" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
      <div className="relative w-full" style={{ aspectRatio: '16 / 10' }}>
        <div className="absolute left-[38%] top-[4%] flex h-[14%] w-[24%] items-center justify-center rounded-md" style={{ background: 'rgb(var(--ink)/0.06)', color: T3, fontSize: 10.5, fontWeight: 600 }}>DJ</div>
        <div className="absolute bottom-[3%] left-[30%] flex h-[16%] w-[40%] items-center justify-center rounded-md" style={{ border: `1px dashed ${BORDER}`, color: T3, fontSize: 10.5 }}>{t('Piste', 'Dance floor', 'Pista')}</div>
        {p.tables.plan.map((t) => (
          <div key={t.label} className="absolute flex items-center justify-center rounded-lg"
            style={{ left: `${t.x}%`, top: `${t.y}%`, width: '11%', height: '15%', background: color[t.status], border: `1px solid ${edge[t.status]}`, color: T1, fontSize: 11, fontWeight: 650 }}>
            {t.label}
          </div>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-3" style={{ color: T3, fontSize: 11 }}>
        <Legend c={edge.reserved} label={t('Réservée', 'Booked', 'Reservada')} /><Legend c={edge.held} label={t('Promise', 'Held', 'Prometida')} /><Legend c={edge.free} label={t('Libre', 'Free', 'Libre')} />
      </div>
    </div>
  );
}

function Legend({ c, label }: { c: string; label: string }) {
  return <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: c }} />{label}</span>;
}

// ─── Service VIP ────────────────────────────────────────────────────────────

function VipPeek({ p, m }: { p: PeekData; m: NightSpaceModel }) {
  const b = p.vip.bookings;
  const guests = b.reduce((a, x) => a + x.guests, 0);
  const { t } = useCs();
  const placed = b.filter((x) => x.table).length;
  const label = { paid: t('À placer', 'To seat', 'Por ubicar'), placed: t('Placée', 'Seated', 'Ubicada'), arrived: t('Arrivée', 'Arrived', 'Llegada'), on_site: t('À régler sur place', 'Pay at the venue', 'Pago en el local') };
  const tone = { paid: 'warn', placed: 'muted', arrived: 'success', on_site: 'muted' } as const;
  return (
    <>
      {b.length === 0 && <p className="mb-3" style={{ color: T2, fontSize: 13 }}>{t('Aucune réservation pour l’instant. Les tables réservées apparaîtront ici, avec leur placement puis leur arrivée le soir J.', 'No bookings yet. Booked tables will show here, with their seating and then their arrival on the night.', 'Ninguna reserva por ahora. Las mesas reservadas aparecerán aquí, con su ubicación y luego su llegada la noche del evento.')}</p>}
      {b.length > 0 && <><Sum items={[{ label: t('Réservations', 'Bookings', 'Reservas'), value: b.length }, { label: t('Convives', 'Guests', 'Invitados'), value: guests }, { label: t('Placées', 'Seated', 'Ubicadas'), value: `${placed} / ${b.length}` }]} />
      <p className="mb-4" style={{ color: T3, fontSize: 12 }}>
        {m.phase === 'live' ? t('Arrivées en direct.', 'Live arrivals.', 'Llegadas en directo.') : t('Placement préparé avant la soirée ; les arrivées s’afficheront le soir J.', 'Seating prepared before the event; arrivals will show on the night.', 'Ubicación preparada antes del evento; las llegadas se verán la noche del evento.')}
      </p>
      <Group title={t('Réservations', 'Bookings', 'Reservas')}>
        {b.map((x) => (
          <div key={x.name} className="flex items-center gap-3 rounded-xl px-3.5 py-2.5" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
            <div className="flex h-9 w-12 flex-none items-center justify-center rounded-lg" style={{ background: x.table ? 'rgba(232,25,44,0.12)' : 'rgb(var(--ink)/0.05)', color: x.table ? T1 : T3, fontSize: 12, fontWeight: 650 }}>
              {x.table ?? '—'}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate" style={{ color: T1, fontSize: 13.5, fontWeight: 600 }}>{x.name}</p>
              <p className="truncate" style={{ color: T3, fontSize: 12 }}>{x.formula} · {x.guests} {t('pers.', 'ppl', 'pers.')}{x.note ? ` · ${x.note}` : ''}</p>
            </div>
            <OrgPill tone={tone[x.status]}>{label[x.status]}</OrgPill>
          </div>
        ))}
      </Group></>}
    </>
  );
}

// ─── Porte ──────────────────────────────────────────────────────────────────

function DoorPeek({ p, m }: { p: PeekData; m: NightSpaceModel }) {
  const { t, num } = useCs();
  const s = m.sales;
  return (
    <>
      <Sum items={[{ label: t('Attendus', 'Expected', 'Esperados'), value: num.format(s.expected) }, { label: t('Entrés', 'In', 'Dentro'), value: m.night ? num.format(m.night.entered.tickets + m.night.entered.tables + m.night.entered.guestlist) : t('Le soir J', 'On the night', 'La noche') }, { label: t('Équipe', 'Team', 'Equipo'), value: p.door.team.length || '—' }]} />
      <p className="mb-4" style={{ color: T3, fontSize: 12 }}>{t('Le soir J : entrées en direct, par billet, table et guest list.', 'On the night: live entries, by ticket, table and guest list.', 'La noche del evento: entradas en directo, por entrada, mesa y guest list.')}</p>
      <Group title={t('Qui attend à la porte', 'Who is expected at the door', 'Quién se espera en la puerta')}>
        <Mini label={t('Billets', 'Tickets', 'Entradas')} value={num.format(s.tickets.count)} />
        <Mini label={t('Convives de table', 'Table guests', 'Invitados de mesa')} value={num.format(s.expected - s.tickets.count - s.guestlist.count)} />
        <Mini label="Guest list" value={num.format(s.guestlist.count)} />
      </Group>
      <Group title={t('Équipe de la porte', 'Door team', 'Equipo de la puerta')}>
        {p.door.team.length === 0 && <p style={{ color: T2, fontSize: 13 }}>{t('Personne n’est encore invité à la porte. Le soir J, ce volet montre les entrées en direct.', 'No one is invited to the door yet. On the night, this panel shows live entries.', 'Nadie está invitado a la puerta todavía. La noche del evento, este panel muestra las entradas en directo.')}</p>}
        {p.door.team.map((x, i) => (
          <div key={`${x.name}-${i}`} className="flex items-center gap-3 rounded-xl px-3.5 py-2.5" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
            <div className="min-w-0 flex-1">
              <p className="truncate" style={{ color: T1, fontSize: 13.5, fontWeight: 600 }}>{x.name}</p>
              <p className="truncate" style={{ color: T3, fontSize: 12 }}>{x.role} · {x.from}</p>
            </div>
            {x.status === 'accepted' ? <OrgPill tone="success"><Check className="h-3 w-3" /> {t('Prêt', 'Ready', 'Listo')}</OrgPill> : <OrgPill tone="warn">{t('Invité', 'Invited', 'Invitado')}</OrgPill>}
          </div>
        ))}
      </Group>
    </>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between rounded-xl px-3.5 py-2.5" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
      <span style={{ color: T2, fontSize: 13 }}>{label}</span>
      <span className="tabular-nums" style={{ color: T1, fontSize: 13.5, fontWeight: 650 }}>{value}</span>
    </div>
  );
}

// ─── Page de la soirée ──────────────────────────────────────────────────────

function PagePeek({ p, m }: { p: PeekData; m: NightSpaceModel }) {
  const { t, day } = useCs();
  const pg = p.page;
  return (
    <>
      <div className="overflow-hidden rounded-2xl" style={{ border: `1px solid ${BORDER}`, background: '#0A0A0A' }} data-theme-island="dark">
        {m.posterUrl && <img src={m.posterUrl} alt="" className="h-[200px] w-full object-cover" />}
        <div className="p-4">
          <p style={{ color: 'rgba(255,255,255,0.5)', fontSize: 11, fontFamily: "'JetBrains Mono', ui-monospace, monospace", letterSpacing: '0.08em', textTransform: 'uppercase' }}>
            {day(m.startAt)}{m.place ? ` · ${m.place}` : ''}
          </p>
          <p className="mt-1" style={{ color: '#fff', fontFamily: "'Space Grotesk', system-ui", fontSize: 28, fontWeight: 700, letterSpacing: '-0.03em', lineHeight: 1 }}>{m.title}</p>
          <div className="mt-2 h-0.5 w-10" style={{ background: RED }} />
        </div>
      </div>
      <p className="mb-4 mt-2" style={{ color: T3, fontSize: 12 }}>{t('Ce que voit le public.', 'What the public sees.', 'Lo que ve el público.')} <a href={publicUrl(`/event/${m.eventId}`)} target="_blank" rel="noreferrer" style={{ color: T2 }}>{t('Voir la page publique ↗', 'View the public page ↗', 'Ver la página pública ↗')}</a></p>
      <Group title={t('Description', 'Description', 'Descripción')}><p style={{ color: T2, fontSize: 13, lineHeight: 1.55 }}>{pg.description || '—'}</p></Group>
      <Group title="Line-up">
        {pg.lineup.length === 0 && <p style={{ color: T2, fontSize: 13 }}>{t('Pas encore de line-up.', 'No line-up yet.', 'Todavía no hay line-up.')}</p>}
        <div className="flex flex-wrap gap-1.5">{pg.lineup.map((a) => <span key={a} className="rounded-full px-2.5 py-1" style={{ background: INNER_BG, border: `1px solid ${BORDER}`, color: T1, fontSize: 12.5 }}>{a}</span>)}</div>
      </Group>
      <Group title={t('Infos', 'Details', 'Información')}>
        <Mini label={t('Genres', 'Genres', 'Géneros')} value={pg.genres.join(', ') || '—'} />
        <Mini label={t('Visibilité', 'Visibility', 'Visibilidad')} value={pg.visibility === 'public' ? t('Publique', 'Public', 'Pública') : pg.visibility === 'private' ? t('Privée', 'Private', 'Privada') : pg.visibility} />
        {pg.ageMin > 0 && <Mini label={t('Âge minimum', 'Minimum age', 'Edad mínima')} value={t(`${pg.ageMin} ans`, `${pg.ageMin}`, `${pg.ageMin} años`)} />}
        {pg.dress && <Mini label={t('Tenue', 'Dress code', 'Vestimenta')} value={pg.dress} />}
      </Group>
    </>
  );
}

// ─── Liens de partage ───────────────────────────────────────────────────────

function LinksPeek({ p }: { p: PeekData }) {
  const { t, eur, num } = useCs();
  const l = p.links;
  const clicks = l.reduce((a, x) => a + x.clicks, 0);
  const sales = l.reduce((a, x) => a + x.sales, 0);
  const byParty = l.length > 0 && l.every((x) => x.byParty);
  const salesW = (n: number) => t(`${n} ventes`, `${n} sales`, `${n} ventas`);
  const explain = t('Chaque partie a ses propres liens suivis ; une vente revient à celui dont le lien l’a faite. Le détail est dans « Qui fait vendre ? ».', 'Each side has its own tracked links; a sale goes to whoever’s link made it. Details are in “Who drives sales?”.', 'Cada parte tiene sus propios enlaces de seguimiento; una venta es de quien la hizo con su enlace. El detalle está en «¿Quién hace vender?».');
  if (l.length === 0) return <p style={{ color: T2, fontSize: 13 }}>{t('Aucun lien de partage sur cette soirée.', 'No share links for this event.', 'Ningún enlace para este evento.')}</p>;
  if (byParty) {
    return (
      <>
        <Sum items={[{ label: t('Clics', 'Clicks', 'Clics'), value: num.format(clicks) }, { label: t('Ventes', 'Sales', 'Ventas'), value: num.format(sales) }]} />
        <p className="mb-4" style={{ color: T3, fontSize: 12 }}>{explain}</p>
        <Group title={t('Par partie', 'By side', 'Por parte')}>
          {l.map((x) => (
            <div key={x.owner} className="flex items-center gap-3 rounded-xl px-3.5 py-2.5" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
              <div className="min-w-0 flex-1">
                <p className="truncate" style={{ color: T1, fontSize: 13.5, fontWeight: 600 }}>{x.owner}</p>
                <p className="truncate" style={{ color: T3, fontSize: 12 }}>{t(`${num.format(x.clicks)} clics sur ses liens`, `${num.format(x.clicks)} clicks on their links`, `${num.format(x.clicks)} clics en sus enlaces`)}</p>
              </div>
              <div className="text-right">
                <p className="tabular-nums" style={{ color: T1, fontSize: 13.5, fontWeight: 650 }}>{salesW(x.sales)}</p>
                {x.revenue != null && <p className="tabular-nums" style={{ color: T3, fontSize: 11.5 }}>{eur.format(x.revenue)}</p>}
              </div>
            </div>
          ))}
        </Group>
      </>
    );
  }
  return (
    <>
      <Sum items={[{ label: t('Liens', 'Links', 'Enlaces'), value: l.length }, { label: t('Clics', 'Clicks', 'Clics'), value: num.format(clicks) }, { label: t('Ventes', 'Sales', 'Ventas'), value: num.format(sales) }]} />
      <p className="mb-4" style={{ color: T3, fontSize: 12 }}>{explain}</p>
      {Array.from(new Set(l.map((x) => x.owner))).map((owner) => {
        const rows = l.filter((x) => x.owner === owner);
        if (!rows.length) return null;
        return (
          <Group key={owner} title={t(`Liens de ${owner}`, `${owner}’s links`, `Enlaces de ${owner}`)}>
            {rows.map((x, i) => (
              <div key={`${x.label}-${i}`} className="flex items-center gap-3 rounded-xl px-3.5 py-2.5" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
                <div className="min-w-0 flex-1">
                  <p className="truncate" style={{ color: T1, fontSize: 13.5, fontWeight: 600 }}>{x.label}</p>
                  <p className="truncate" style={{ color: T3, fontSize: 12 }}>{x.network && x.network !== x.label ? `${x.network} · ` : ''}{t(`${num.format(x.clicks)} clics`, `${num.format(x.clicks)} clicks`, `${num.format(x.clicks)} clics`)}</p>
                </div>
                <div className="text-right">
                  <p className="tabular-nums" style={{ color: T1, fontSize: 13.5, fontWeight: 650 }}>{salesW(x.sales)}</p>
                  {x.revenue != null && <p className="tabular-nums" style={{ color: T3, fontSize: 11.5 }}>{eur.format(x.revenue)}</p>}
                </div>
              </div>
            ))}
          </Group>
        );
      })}
    </>
  );
}

// ─── Partenaires (liens faits à la main) ───────────────────────────────────

function PartnersPeek({ p }: { p: PeekData }) {
  const { t, eur, num } = useCs();
  const l = [...p.partners].sort((a, b) => b.sales - a.sales);
  const clicks = l.reduce((a, x) => a + x.clicks, 0);
  const sales = l.reduce((a, x) => a + x.sales, 0);
  return (
    <>
      {l.length === 0 && <p className="mb-3" style={{ color: T2, fontSize: 13, lineHeight: 1.5 }}>{t('Aucun partenaire ajouté sur cette soirée.', 'No partners added for this event.', 'Ningún socio añadido para este evento.')}</p>}
      {l.length > 0 && <><Sum items={[{ label: t('Partenaires', 'Partners', 'Socios'), value: l.length }, { label: t('Clics', 'Clicks', 'Clics'), value: clicks ? num.format(clicks) : '—' }, { label: t('Ventes', 'Sales', 'Ventas'), value: num.format(sales) }]} />
      <p className="mb-4" style={{ color: T3, fontSize: 12 }}>{t('Promoteurs, DJ, amis ajoutés à la main : chacun a son lien et sa page de stats, sans compte Yuno. Ils comptent, ils ne touchent pas de commission.', 'Promoters, DJs, friends added by hand: each has a link and a stats page, without a Yuno account. They are counted, they earn no commission.', 'Promotores, DJ, amigos añadidos a mano: cada uno tiene su enlace y su página de estadísticas, sin cuenta Yuno. Se cuentan, no cobran comisión.')}</p>
      <Group title={t('Classés par ventes', 'Ranked by sales', 'Ordenados por ventas')}>
        {l.map((x, i) => (
          <div key={x.name} className="rounded-xl px-3.5 py-3" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
            <div className="flex items-center gap-3">
              <span className="w-5 flex-none text-center tabular-nums" style={{ color: i < 3 ? RED : T3, fontSize: 12.5, fontWeight: 700 }}>{i + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate" style={{ color: T1, fontSize: 13.5, fontWeight: 620 }}>{x.name}</p>
                <p className="truncate" style={{ color: T3, fontSize: 12 }}>{x.role}{x.owner ? ` · ${t(`ajouté par ${x.owner}`, `added by ${x.owner}`, `añadido por ${x.owner}`)}` : ''}</p>
              </div>
              <div className="text-right">
                <p className="tabular-nums" style={{ color: T1, fontSize: 13.5, fontWeight: 650 }}>{t(`${x.sales} ventes`, `${x.sales} sales`, `${x.sales} ventas`)}</p>
                <p className="tabular-nums" style={{ color: T3, fontSize: 11.5 }}>{[x.clicks ? t(`${num.format(x.clicks)} clics`, `${num.format(x.clicks)} clicks`, `${num.format(x.clicks)} clics`) : '', x.revenue != null ? eur.format(x.revenue) : ''].filter(Boolean).join(' · ')}</p>
              </div>
            </div>
            {x.statsOpened !== undefined && (
              <p className="mt-2 flex items-center gap-1.5 pl-8" style={{ color: x.statsOpened ? T3 : AMBER, fontSize: 11.5 }}>
                <BarChart3 className="h-3.5 w-3.5" /> {x.statsOpened ? t(`Page de stats ouverte ${x.statsOpened}`, `Stats page opened ${x.statsOpened}`, `Página de estadísticas abierta ${x.statsOpened}`) : t('Page de stats jamais ouverte', 'Stats page never opened', 'Página de estadísticas nunca abierta')}
              </p>
            )}
          </div>
        ))}
      </Group></>}
    </>
  );
}

// ─── Codes promo ────────────────────────────────────────────────────────────

function PromoPeek({ p }: { p: PeekData }) {
  const { t } = useCs();
  return (
    <>
      <p className="mb-4 rounded-xl px-3 py-2.5" style={{ background: 'rgba(242,178,60,0.08)', border: '1px solid rgba(242,178,60,0.22)', color: AMBER, fontSize: 12.5, lineHeight: 1.45 }}>
        {t('Un code réduit le prix de toutes les ventes de la soirée, y compris celles qui vont à l’autre partie.', 'A code lowers the price of every sale for the event, including those that go to the other side.', 'Un código rebaja el precio de todas las ventas del evento, incluidas las que van a la otra parte.')}
      </p>
      {p.promos.length === 0 && <p className="mb-3" style={{ color: T2, fontSize: 13 }}>{t('Aucun code promo sur cette soirée.', 'No promo codes for this event.', 'Ningún código promocional para este evento.')}</p>}
      {p.promos.length > 0 && <Group title={t('Codes de la soirée', 'Event codes', 'Códigos del evento')}>
        {p.promos.map((x) => (
          <div key={x.code} className="rounded-xl px-3.5 py-3" style={{ background: INNER_BG, border: `1px solid ${BORDER}`, opacity: x.active ? 1 : 0.6 }}>
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 truncate" style={{ color: T1, fontSize: 13.5, fontWeight: 650, fontFamily: "'JetBrains Mono', ui-monospace, monospace" }}>{x.code}</p>
              <OrgPill tone={x.active ? 'success' : 'muted'}>{x.active ? t('Actif', 'Active', 'Activo') : t('Arrêté', 'Stopped', 'Detenido')}</OrgPill>
            </div>
            <p className="mt-0.5" style={{ color: T3, fontSize: 12 }}>{x.discount} · {x.applies}{x.owner ? ` · ${t(`créé par ${x.owner}`, `created by ${x.owner}`, `creado por ${x.owner}`)}` : ''}</p>
            <p className="mt-1 tabular-nums" style={{ color: T2, fontSize: 12.5 }}>{x.used}{x.limit ? ` / ${x.limit}` : ''} {t('utilisations', 'uses', 'usos')}</p>
            <Fill sold={x.used} stock={x.limit} tone="green" />
          </div>
        ))}
      </Group>}
    </>
  );
}
