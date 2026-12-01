import { useEffect, type ReactNode } from 'react';
import {
  Armchair, Check, Clock, ConciergeBell, Eye, LayoutTemplate, Link2, ListChecks, MessageSquare, Percent, ScanLine,
  Ticket, Wine, X, Handshake, BarChart3, Loader2,
} from 'lucide-react';
import { CollabTablesPreview } from '@/components/collab/CollabTablesPreview';
import type { LucideIcon } from 'lucide-react';
import { OrgButton, OrgPill, RED, POS, T1, T2, T3, BORDER, F_BORDER, INNER_BG } from '@/components/org-ui';
import type { NightSpaceModel, ToolKey } from './model';
import type { PeekData, PeekTicket, TicketState } from './peekModel';

const eur = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const num = new Intl.NumberFormat('fr-FR');
const AMBER = 'var(--acc-f2b23c)';

const META: Partial<Record<ToolKey, { title: string; Icon: LucideIcon; ask: string }>> = {
  ticketing: { title: 'Billetterie', Icon: Ticket, ask: 'Billetterie : ' },
  guestlist: { title: 'Guest list', Icon: ListChecks, ask: 'Guest list : ' },
  tables: { title: 'Tables VIP', Icon: Armchair, ask: 'Tables VIP : ' },
  vipservice: { title: 'Service VIP', Icon: ConciergeBell, ask: 'Service VIP : ' },
  door: { title: 'Porte', Icon: ScanLine, ask: 'Porte : ' },
  page: { title: 'Page de la soirée', Icon: LayoutTemplate, ask: 'Page de la soirée : ' },
  links: { title: 'Liens de partage', Icon: Link2, ask: 'Liens : ' },
  partners: { title: 'Partenaires', Icon: Handshake, ask: 'Partenaires : ' },
  promocodes: { title: 'Codes promo', Icon: Percent, ask: 'Codes promo : ' },
};

/**
 * Volet de LECTURE d'un outil que tient l'autre partie (prototype v3, 30/11).
 * Jamais l'éditeur grisé : une vue faite pour répondre à « où ça en est ? »,
 * et une sortie vers les Messages pour demander une modification. À droite sur
 * ordinateur, depuis le bas sur téléphone. Rien n'y écrit.
 */
export function ToolPeek({ m, tool, holderName, onClose, data, loading }: {
  m: NightSpaceModel; tool: ToolKey | null; holderName: string; onClose: () => void;
  /** Données lues dans la base (lot 2) ; le banc passe `m.peek`. */
  data?: Partial<PeekData>; loading?: boolean;
}) {
  useEffect(() => {
    if (!tool) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [tool, onClose]);
  if (!tool || !META[tool]) return null;
  const { title, Icon } = META[tool]!;
  const real = !m.peek;
  const p = (m.peek ?? data ?? {}) as PeekData;
  const field: Partial<Record<ToolKey, keyof PeekData>> = {
    ticketing: 'ticketing', guestlist: 'guestlist' as keyof PeekData, tables: 'tables', vipservice: 'vip', door: 'door', page: 'page', links: 'links', partners: 'partners', promocodes: 'promos',
  };
  const key = tool === 'guestlist' ? 'guestlists' : field[tool];
  const ready = !!key && p[key as keyof PeekData] !== undefined;
  return (
    <div className="fixed inset-0 z-[80]" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="Fermer" onClick={onClose} className="absolute inset-0 cursor-default" style={{ background: 'rgb(0 0 0/0.55)' }} />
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
              <span className="inline-flex items-center gap-1"><Eye className="h-3.5 w-3.5" /> {holderName} s’en occupe · lecture</span>
              {p.updatedAt && <span>· Mis à jour à {p.updatedAt}</span>}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fermer" className="flex h-8 w-8 items-center justify-center rounded-lg" style={{ background: INNER_BG, border: `1px solid ${BORDER}`, color: T2 }}>
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {!ready && (loading || real) && <div className="flex justify-center py-16"><Loader2 className="h-5 w-5 animate-spin" style={{ color: T3 }} /></div>}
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
          <p style={{ color: T3, fontSize: 12 }}>Une chose à changer ?</p>
          <OrgButton size="sm" variant="secondary" onClick={() => {
            onClose();
            // Le fil de la soirée : on y emmène, champ de saisie prêt.
            window.setTimeout(() => {
              const box = document.getElementById('collab-night-messages');
              box?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              box?.querySelector<HTMLTextAreaElement | HTMLInputElement>('textarea, input')?.focus();
            }, 50);
          }}><MessageSquare className="h-3.5 w-3.5" /> Demander à {holderName}</OrgButton>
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

const STATE: Record<TicketState, { label: string; tone: 'success' | 'muted' | 'warn' | 'danger' }> = {
  on_sale: { label: 'En vente', tone: 'success' },
  soon: { label: 'Bientôt', tone: 'warn' },
  sold_out: { label: 'Épuisé', tone: 'danger' },
  hidden: { label: 'Caché', tone: 'muted' },
  closed: { label: 'Fermé', tone: 'muted' },
};

// ─── Billetterie ────────────────────────────────────────────────────────────

function TicketingPeek({ p }: { p: PeekData }) {
  const t = p.ticketing.tickets;
  const sold = t.reduce((a, x) => a + x.sold, 0);
  const revenue = t.reduce((a, x) => a + x.sold * x.price, 0);
  const today = t.reduce((a, x) => a + x.today, 0);
  const packs = Array.from(new Set(t.map((x) => x.pack ?? '')));
  return (
    <>
      <Sum items={[{ label: 'Vendus', value: num.format(sold) }, { label: 'Aujourd’hui', value: today ? `+${today}` : '0', tone: today ? 'pos' : undefined }, { label: 'CA billets', value: eur.format(revenue) }]} />
      <p className="mb-4" style={{ color: T3, fontSize: 12 }}>{p.ticketing.mode}{p.ticketing.maxPerPerson ? ` · ${p.ticketing.maxPerPerson} billets max par personne` : ''} · Prix affichés hors frais Yuno.</p>
      {t.length === 0 && <p style={{ color: T2, fontSize: 13 }}>Aucun billet créé pour l’instant.</p>}
      {packs.map((pk) => (
        <Group key={pk || 'none'} title={pk || 'Billets'}>
          {t.filter((x) => (x.pack ?? '') === pk).map((x) => <TicketRow key={x.name} t={x} />)}
        </Group>
      ))}
    </>
  );
}

function TicketRow({ t }: { t: PeekTicket }) {
  const st = STATE[t.state];
  const dim = t.state === 'closed' || t.state === 'hidden';
  return (
    <div className="rounded-xl px-3.5 py-3" style={{ background: INNER_BG, border: `1px solid ${t.state === 'on_sale' ? 'rgba(52,211,153,0.22)' : BORDER}`, opacity: dim ? 0.7 : 1 }}>
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 truncate" style={{ color: T1, fontSize: 13.5, fontWeight: 620 }}>{t.name}</p>
        <OrgPill tone={st.tone}>{st.label}</OrgPill>
        <p className="w-14 flex-none text-right tabular-nums" style={{ color: T1, fontSize: 13.5, fontWeight: 650 }}>{eur.format(t.price)}</p>
      </div>
      <div className="mt-1 flex items-center justify-between gap-2" style={{ color: T3, fontSize: 12 }}>
        <span className="tabular-nums">{num.format(t.sold)}{t.stock ? ` / ${num.format(t.stock)}` : ''} vendus{t.today > 0 ? <span style={{ color: POS }}> · +{t.today} aujourd’hui</span> : null}</span>
        {t.when && <span className="truncate text-right">{t.when}</span>}
      </div>
      <Fill sold={t.sold} stock={t.stock} tone={t.state === 'sold_out' ? 'muted' : t.state === 'on_sale' ? 'green' : 'muted'} />
      {(t.drink || t.entryBefore) && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {t.drink && <Tag Icon={Wine}>{t.drink}</Tag>}
          {t.entryBefore && <Tag Icon={Clock}>Entrée avant {t.entryBefore}</Tag>}
        </div>
      )}
    </div>
  );
}

// ─── Guest list ─────────────────────────────────────────────────────────────

function GuestListPeek({ p }: { p: PeekData }) {
  const g = p.guestlists;
  const signed = g.reduce((a, x) => a + x.signed, 0);
  const quota = g.reduce((a, x) => a + (x.quota ?? 0), 0);
  return (
    <>
      <Sum items={[{ label: 'Inscrits', value: num.format(signed) }, { label: 'Places', value: num.format(quota) }, { label: 'Entrés', value: g.some((x) => x.entered > 0) ? num.format(g.reduce((a, x) => a + x.entered, 0)) : 'Le soir J' }]} />
      <p className="mb-4" style={{ color: T3, fontSize: 12 }}>Les entrées se comptent le soir J, au scan de la porte.</p>
      {g.length === 0 && <p style={{ color: T2, fontSize: 13 }}>Aucune guest list pour cette soirée.</p>}
      <Group title="Listes">
        {g.map((x) => (
          <div key={x.name} className="rounded-xl px-3.5 py-3" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 truncate" style={{ color: T1, fontSize: 13.5, fontWeight: 620 }}>{x.name}</p>
              {x.closed ? <OrgPill tone="danger">Complète</OrgPill> : <OrgPill tone="success">Ouverte</OrgPill>}
            </div>
            <p className="mt-0.5" style={{ color: T3, fontSize: 12 }}>Tenue par {x.holder}{x.until ? ` · gratuit avant ${x.until}` : ''}</p>
            <p className="mt-1 tabular-nums" style={{ color: T2, fontSize: 12.5 }}>{num.format(x.signed)}{x.quota ? ` / ${x.quota}` : ''} inscrits</p>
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
  const f = p.tables.formulas;
  const reserved = f.reduce((a, x) => a + x.reserved, 0);
  const stock = f.reduce((a, x) => a + x.stock, 0);
  const revenue = f.reduce((a, x) => a + x.reserved * x.price, 0);
  if (!f.length) return <p style={{ color: T2, fontSize: 13 }}>Aucune formule de table pour l’instant.</p>;
  return (
    <>
      <Sum items={[{ label: 'Réservées', value: `${reserved} / ${stock}` }, { label: 'Engagé', value: eur.format(revenue) }, { label: 'Encore en vente', value: String(Math.max(0, stock - reserved)), tone: 'pos' }]} />
      <Group title="Plan de la salle" right={p.tables.mode ? <span style={{ color: T3, fontSize: 11.5 }}>{p.tables.mode}</span> : undefined}>
        {p.tables.plan.length ? <FloorPlan p={p} /> : <CollabTablesPreview eventId={eventId} showChrome={false} showReservations={false} />}
      </Group>
      <Group title="Formules">
        {f.map((x) => (
          <div key={x.name} className="rounded-xl px-3.5 py-3" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 truncate" style={{ color: T1, fontSize: 13.5, fontWeight: 620 }}>{x.name}</p>
              <p className="tabular-nums" style={{ color: T1, fontSize: 13.5, fontWeight: 650 }}>{eur.format(x.price)}</p>
            </div>
            <p className="mt-0.5" style={{ color: T3, fontSize: 12 }}>
              {x.zone} · jusqu’à {x.guests} personnes · {x.payment === 'on_site' ? 'réglée sur place' : x.payment === 'deposit' ? `acompte en ligne ${eur.format(x.deposit ?? 0)}` : 'payée en ligne'}
            </p>
            <p className="mt-1 tabular-nums" style={{ color: T2, fontSize: 12.5 }}>{x.reserved} / {x.stock} réservées</p>
            <Fill sold={x.reserved} stock={x.stock} tone={x.reserved >= x.stock ? 'muted' : 'green'} />
          </div>
        ))}
      </Group>
    </>
  );
}

function FloorPlan({ p }: { p: PeekData }) {
  const color = { free: 'rgba(52,211,153,0.16)', reserved: 'rgba(232,25,44,0.22)', held: 'rgba(242,178,60,0.2)' } as const;
  const edge = { free: 'rgba(52,211,153,0.45)', reserved: 'rgba(232,25,44,0.55)', held: 'rgba(242,178,60,0.5)' } as const;
  return (
    <div className="rounded-xl p-3" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
      <div className="relative w-full" style={{ aspectRatio: '16 / 10' }}>
        <div className="absolute left-[38%] top-[4%] flex h-[14%] w-[24%] items-center justify-center rounded-md" style={{ background: 'rgb(var(--ink)/0.06)', color: T3, fontSize: 10.5, fontWeight: 600 }}>DJ</div>
        <div className="absolute bottom-[3%] left-[30%] flex h-[16%] w-[40%] items-center justify-center rounded-md" style={{ border: `1px dashed ${BORDER}`, color: T3, fontSize: 10.5 }}>Piste</div>
        {p.tables.plan.map((t) => (
          <div key={t.label} className="absolute flex items-center justify-center rounded-lg"
            style={{ left: `${t.x}%`, top: `${t.y}%`, width: '11%', height: '15%', background: color[t.status], border: `1px solid ${edge[t.status]}`, color: T1, fontSize: 11, fontWeight: 650 }}>
            {t.label}
          </div>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-3" style={{ color: T3, fontSize: 11 }}>
        <Legend c={edge.reserved} label="Réservée" /><Legend c={edge.held} label="Promise" /><Legend c={edge.free} label="Libre" />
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
  const placed = b.filter((x) => x.table).length;
  const label = { paid: 'À placer', placed: 'Placée', arrived: 'Arrivée', on_site: 'À régler sur place' } as const;
  const tone = { paid: 'warn', placed: 'muted', arrived: 'success', on_site: 'muted' } as const;
  return (
    <>
      {b.length === 0 && <p className="mb-3" style={{ color: T2, fontSize: 13 }}>Aucune réservation pour l’instant. Les tables réservées apparaîtront ici, avec leur placement puis leur arrivée le soir J.</p>}
      {b.length > 0 && <><Sum items={[{ label: 'Réservations', value: b.length }, { label: 'Convives', value: guests }, { label: 'Placées', value: `${placed} / ${b.length}` }]} />
      <p className="mb-4" style={{ color: T3, fontSize: 12 }}>
        {m.phase === 'live' ? 'Arrivées en direct.' : 'Placement préparé avant la soirée ; les arrivées s’afficheront le soir J.'}
      </p>
      <Group title="Réservations">
        {b.map((x) => (
          <div key={x.name} className="flex items-center gap-3 rounded-xl px-3.5 py-2.5" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
            <div className="flex h-9 w-12 flex-none items-center justify-center rounded-lg" style={{ background: x.table ? 'rgba(232,25,44,0.12)' : 'rgb(var(--ink)/0.05)', color: x.table ? T1 : T3, fontSize: 12, fontWeight: 650 }}>
              {x.table ?? '—'}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate" style={{ color: T1, fontSize: 13.5, fontWeight: 600 }}>{x.name}</p>
              <p className="truncate" style={{ color: T3, fontSize: 12 }}>{x.formula} · {x.guests} pers.{x.note ? ` · ${x.note}` : ''}</p>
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
  const s = m.sales;
  return (
    <>
      <Sum items={[{ label: 'Attendus', value: num.format(s.expected) }, { label: 'Entrés', value: m.night ? num.format(m.night.entered.tickets + m.night.entered.tables + m.night.entered.guestlist) : 'Le soir J' }, { label: 'Équipe', value: p.door.team.length || '—' }]} />
      <p className="mb-4" style={{ color: T3, fontSize: 12 }}>Le soir J : entrées en direct, par billet, table et guest list, et refus à la porte.</p>
      <Group title="Qui attend à la porte">
        <Mini label="Billets" value={num.format(s.tickets.count)} />
        <Mini label="Convives de table" value={num.format(s.expected - s.tickets.count - s.guestlist.count)} />
        <Mini label="Guest list" value={num.format(s.guestlist.count)} />
      </Group>
      <Group title="Équipe de la porte">
        {p.door.team.length === 0 && <p style={{ color: T2, fontSize: 13 }}>Personne n’est encore invité à la porte. Le soir J, ce volet montre les entrées en direct.</p>}
        {p.door.team.map((x, i) => (
          <div key={`${x.name}-${i}`} className="flex items-center gap-3 rounded-xl px-3.5 py-2.5" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
            <div className="min-w-0 flex-1">
              <p className="truncate" style={{ color: T1, fontSize: 13.5, fontWeight: 600 }}>{x.name}</p>
              <p className="truncate" style={{ color: T3, fontSize: 12 }}>{x.role} · {x.from}</p>
            </div>
            {x.status === 'accepted' ? <OrgPill tone="success"><Check className="h-3 w-3" /> Prêt</OrgPill> : <OrgPill tone="warn">Invité</OrgPill>}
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
  const pg = p.page;
  return (
    <>
      <div className="overflow-hidden rounded-2xl" style={{ border: `1px solid ${BORDER}`, background: '#0A0A0A' }} data-theme-island="dark">
        {m.posterUrl && <img src={m.posterUrl} alt="" className="h-[200px] w-full object-cover" />}
        <div className="p-4">
          <p style={{ color: 'rgba(255,255,255,0.5)', fontSize: 11, fontFamily: "'JetBrains Mono', ui-monospace, monospace", letterSpacing: '0.08em', textTransform: 'uppercase' }}>
            {new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/Paris' }).format(new Date(m.startAt))}{m.place ? ` · ${m.place}` : ''}
          </p>
          <p className="mt-1" style={{ color: '#fff', fontFamily: "'Space Grotesk', system-ui", fontSize: 28, fontWeight: 700, letterSpacing: '-0.03em', lineHeight: 1 }}>{m.title}</p>
          <div className="mt-2 h-0.5 w-10" style={{ background: RED }} />
        </div>
      </div>
      <p className="mb-4 mt-2" style={{ color: T3, fontSize: 12 }}>Ce que voit le public. <span style={{ color: T2 }}>Voir la page publique ↗</span></p>
      <Group title="Description"><p style={{ color: T2, fontSize: 13, lineHeight: 1.55 }}>{pg.description}</p></Group>
      <Group title="Line-up">
        {pg.lineup.length === 0 && <p style={{ color: T2, fontSize: 13 }}>Pas encore de line-up.</p>}
        <div className="flex flex-wrap gap-1.5">{pg.lineup.map((a) => <span key={a} className="rounded-full px-2.5 py-1" style={{ background: INNER_BG, border: `1px solid ${BORDER}`, color: T1, fontSize: 12.5 }}>{a}</span>)}</div>
      </Group>
      <Group title="Infos">
        <Mini label="Genres" value={pg.genres.join(', ') || '—'} />
        <Mini label="Visibilité" value={pg.visibility} />
        {pg.ageMin > 0 && <Mini label="Âge minimum" value={`${pg.ageMin} ans`} />}
        {pg.dress && <Mini label="Tenue" value={pg.dress} />}
      </Group>
    </>
  );
}

// ─── Liens de partage ───────────────────────────────────────────────────────

function LinksPeek({ p }: { p: PeekData }) {
  const l = p.links;
  const clicks = l.reduce((a, x) => a + x.clicks, 0);
  const sales = l.reduce((a, x) => a + x.sales, 0);
  const byParty = l.every((x) => x.label === `Liens de ${x.owner}`);
  if (byParty) {
    return (
      <>
        <Sum items={[{ label: 'Clics', value: num.format(clicks) }, { label: 'Ventes', value: num.format(sales) }]} />
        <p className="mb-4" style={{ color: T3, fontSize: 12 }}>Chaque partie a ses propres liens suivis ; une vente revient à celui dont le lien l’a faite. Le détail lien par lien est dans « Qui fait vendre ? ».</p>
        <Group title="Par partie">
          {l.map((x) => (
            <div key={x.owner} className="flex items-center gap-3 rounded-xl px-3.5 py-2.5" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
              <div className="min-w-0 flex-1">
                <p className="truncate" style={{ color: T1, fontSize: 13.5, fontWeight: 600 }}>{x.owner}</p>
                <p className="truncate" style={{ color: T3, fontSize: 12 }}>{num.format(x.clicks)} clics sur ses liens</p>
              </div>
              <div className="text-right">
                <p className="tabular-nums" style={{ color: T1, fontSize: 13.5, fontWeight: 650 }}>{x.sales} ventes</p>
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
      <Sum items={[{ label: 'Liens', value: l.length }, { label: 'Clics', value: num.format(clicks) }, { label: 'Ventes', value: num.format(sales) }]} />
      <p className="mb-4" style={{ color: T3, fontSize: 12 }}>Chaque partie a ses propres liens suivis ; les ventes reviennent à celui dont le lien les a faites. Le détail est dans « Qui fait vendre ? ».</p>
      {Array.from(new Set(l.map((x) => x.owner))).map((owner) => {
        const rows = l.filter((x) => x.owner === owner);
        if (!rows.length) return null;
        return (
          <Group key={owner} title={`Liens de ${owner}`}>
            {rows.map((x, i) => (
              <div key={`${x.label}-${i}`} className="flex items-center gap-3 rounded-xl px-3.5 py-2.5" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
                <div className="min-w-0 flex-1">
                  <p className="truncate" style={{ color: T1, fontSize: 13.5, fontWeight: 600 }}>{x.label}</p>
                  <p className="truncate" style={{ color: T3, fontSize: 12 }}>{x.network && x.network !== x.label ? `${x.network} · ` : ''}{num.format(x.clicks)} clics</p>
                </div>
                <div className="text-right">
                  <p className="tabular-nums" style={{ color: T1, fontSize: 13.5, fontWeight: 650 }}>{x.sales} ventes</p>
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
  const l = [...p.partners].sort((a, b) => b.sales - a.sales);
  const clicks = l.reduce((a, x) => a + x.clicks, 0);
  const sales = l.reduce((a, x) => a + x.sales, 0);
  return (
    <>
      {l.length === 0 && <p className="mb-3" style={{ color: T2, fontSize: 13, lineHeight: 1.5 }}>Aucun partenaire ajouté de ton côté sur cette soirée. Ceux de l’autre partie comptent dans « Qui fait vendre ? », avec ses ventes.</p>}
      {l.length > 0 && <><Sum items={[{ label: 'Partenaires', value: l.length }, { label: 'Clics', value: clicks ? num.format(clicks) : '—' }, { label: 'Ventes', value: num.format(sales) }]} />
      <p className="mb-4" style={{ color: T3, fontSize: 12 }}>Promoteurs, DJ, amis ajoutés à la main : chacun a son lien et sa page de stats, sans compte Yuno. Ils comptent, ils ne touchent pas de commission.</p>
      <Group title="Classés par ventes">
        {l.map((x, i) => (
          <div key={x.name} className="rounded-xl px-3.5 py-3" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
            <div className="flex items-center gap-3">
              <span className="w-5 flex-none text-center tabular-nums" style={{ color: i < 3 ? RED : T3, fontSize: 12.5, fontWeight: 700 }}>{i + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate" style={{ color: T1, fontSize: 13.5, fontWeight: 620 }}>{x.name}</p>
                <p className="truncate" style={{ color: T3, fontSize: 12 }}>{x.role}{x.owner ? ` · ajouté par ${x.owner}` : ''}</p>
              </div>
              <div className="text-right">
                <p className="tabular-nums" style={{ color: T1, fontSize: 13.5, fontWeight: 650 }}>{x.sales} ventes</p>
                <p className="tabular-nums" style={{ color: T3, fontSize: 11.5 }}>{[x.clicks ? `${num.format(x.clicks)} clics` : '', x.revenue != null ? eur.format(x.revenue) : ''].filter(Boolean).join(' · ')}</p>
              </div>
            </div>
            {x.statsOpened !== undefined && (
              <p className="mt-2 flex items-center gap-1.5 pl-8" style={{ color: x.statsOpened ? T3 : AMBER, fontSize: 11.5 }}>
                <BarChart3 className="h-3.5 w-3.5" /> {x.statsOpened ? `Page de stats ouverte ${x.statsOpened}` : 'Page de stats jamais ouverte'}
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
  return (
    <>
      <p className="mb-4 rounded-xl px-3 py-2.5" style={{ background: 'rgba(242,178,60,0.08)', border: '1px solid rgba(242,178,60,0.22)', color: AMBER, fontSize: 12.5, lineHeight: 1.45 }}>
        Un code réduit le prix de toutes les ventes de la soirée, y compris celles qui vont à l’autre partie.
      </p>
      {p.promos.length === 0 && <p className="mb-3" style={{ color: T2, fontSize: 13 }}>Aucun code promo sur cette soirée.</p>}
      {p.promos.length > 0 && <Group title="Codes de la soirée">
        {p.promos.map((x) => (
          <div key={x.code} className="rounded-xl px-3.5 py-3" style={{ background: INNER_BG, border: `1px solid ${BORDER}`, opacity: x.active ? 1 : 0.6 }}>
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 truncate" style={{ color: T1, fontSize: 13.5, fontWeight: 650, fontFamily: "'JetBrains Mono', ui-monospace, monospace" }}>{x.code}</p>
              <OrgPill tone={x.active ? 'success' : 'muted'}>{x.active ? 'Actif' : 'Arrêté'}</OrgPill>
            </div>
            <p className="mt-0.5" style={{ color: T3, fontSize: 12 }}>{x.discount} · {x.applies}{x.owner ? ` · créé par ${x.owner}` : ''}</p>
            <p className="mt-1 tabular-nums" style={{ color: T2, fontSize: 12.5 }}>{x.used}{x.limit ? ` / ${x.limit}` : ''} utilisations</p>
            <Fill sold={x.used} stock={x.limit} tone="green" />
          </div>
        ))}
      </Group>}
    </>
  );
}
