import type { ReactNode } from 'react';
import { ArrowRight, Check, Copy, CopyPlus, Eye, Radio, ScanLine, ConciergeBell, TrendingUp, Users } from 'lucide-react';
import { OrgButton, OrgCard, OrgPill, RED, POS, T1, T2, T3, BORDER, F_BORDER, INNER_BG } from '@/components/org-ui';
import type { NightSpaceModel } from './model';

const eur = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const num = new Intl.NumberFormat('fr-FR');
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);
const hhmm = (iso: string) => new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' }).format(new Date(iso));

/**
 * Les deux moments qui changent la page d'une soirée partagée (prototype v3,
 * 30/11) : LE SOIR J (la porte en direct, ce que chacun fait maintenant) et le
 * BILAN (ce qui s'est passé, ce que chacun a apporté, le compte de la soirée).
 * Même structure pour les deux parties ; seule l'action change selon la part.
 */

// ─── Le soir J ──────────────────────────────────────────────────────────────

export function LiveNowCard({ m, onPeekDoor, opsMine, doorHref, vipHref }: {
  m: NightSpaceModel; onPeekDoor: () => void; opsMine: boolean; doorHref?: string; vipHref?: string;
}) {
  const n = m.night!;
  const entered = n.entered.tickets + n.entered.tables + n.entered.guestlist;
  const expected = n.expected.tickets + n.expected.tables + n.expected.guestlist;
  return (
    <OrgCard className="p-4 sm:p-5" style={{ borderColor: 'rgba(52,211,153,0.28)' }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2" style={{ color: POS, fontSize: 12, fontWeight: 650, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
          <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60" style={{ background: POS }} /><span className="relative inline-flex h-2 w-2 rounded-full" style={{ background: POS }} /></span>
          En direct · mis à jour {n.updatedAgo}
        </span>
        <span style={{ color: T3, fontSize: 12 }}>Début à {hhmm(m.startAt)} · fin à {hhmm(m.endAt)}</span>
      </div>
      <div className="mt-3 flex flex-wrap items-end gap-x-4 gap-y-1">
        <p className="tabular-nums" style={{ color: T1, fontSize: 40, fontWeight: 760, letterSpacing: '-0.03em', lineHeight: 1 }}>{num.format(entered)}</p>
        <p className="pb-1" style={{ color: T2, fontSize: 15 }}>entrés sur {num.format(expected)} attendus · <b style={{ color: T1 }}>{pct(entered, expected)} %</b></p>
      </div>
      <Bar a={entered} b={expected} tone={POS} className="mt-3" />
      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        <TypeLine label="Billets" a={n.entered.tickets} b={n.expected.tickets} />
        <TypeLine label="Convives de table" a={n.entered.tables} b={n.expected.tables} />
        <TypeLine label="Guest list" a={n.entered.guestlist} b={n.expected.guestlist} />
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl px-3.5 py-3" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
        <p style={{ color: T2, fontSize: 13 }}>
          {opsMine
            ? `Ton équipe tient la porte et le Service VIP.${n.refused != null ? ` ${n.refused} refus à la porte ce soir.` : ''}`
            : `${m.partner.name} tient la porte. Tu n’as rien à faire : suis les entrées ici, elles se mettent à jour seules.`}
        </p>
        <div className="flex flex-wrap gap-2">
          {opsMine ? (
            <>
              <OrgButton size="sm" variant="primary" href={doorHref}><ScanLine className="h-3.5 w-3.5" /> Ouvrir la porte</OrgButton>
              <OrgButton size="sm" href={vipHref}><ConciergeBell className="h-3.5 w-3.5" /> Service VIP · {n.vip.arrived}/{n.vip.total} tables arrivées</OrgButton>
            </>
          ) : <OrgButton size="sm" onClick={onPeekDoor}><Eye className="h-3.5 w-3.5" /> Voir la porte</OrgButton>}
        </div>
      </div>
    </OrgCard>
  );
}

export function ArrivalsCard({ m }: { m: NightSpaceModel }) {
  const n = m.night!;
  const max = Math.max(...n.byHalfHour.map((x) => x.n), 1);
  return (
    <OrgCard className="p-4 sm:p-5">
      <Title title="Les arrivées" sub="Entrées scannées par demi-heure, toutes portes confondues." />
      {n.byHalfHour.length === 0 && <p style={{ color: T2, fontSize: 13 }}>Aucune entrée scannée pour l’instant.</p>}
      <div className="flex items-end gap-1.5">
        {n.byHalfHour.map((x, i) => (
          <div key={x.label} className="flex min-w-0 flex-1 flex-col items-center gap-1">
            <span className="tabular-nums" style={{ color: T3, fontSize: 10.5 }}>{x.n || ''}</span>
            <div className="flex h-24 w-full items-end">
              <div className="w-full rounded-t-md" style={{ height: `${Math.max(3, (x.n / max) * 100)}%`, background: i === n.byHalfHour.length - 1 ? POS : 'rgba(52,211,153,0.35)' }} />
            </div>
            <span className="truncate" style={{ color: T3, fontSize: 10.5 }}>{x.label}</span>
          </div>
        ))}
      </div>
      <div className="mt-4" style={{ borderTop: `1px solid ${F_BORDER}` }}>
        <p className="mb-1.5 mt-3" style={{ color: T3, fontSize: 11, fontWeight: 650, letterSpacing: '0.07em', textTransform: 'uppercase' }}>Dernières entrées</p>
        {n.lastScans.map((s, i) => (
          <div key={`${s.name}-${s.at}-${i}`} className="flex items-center gap-3 py-1.5">
            <Check className="h-3.5 w-3.5 flex-none" style={{ color: POS }} />
            <span className="min-w-0 flex-1 truncate" style={{ color: T1, fontSize: 13 }}>{s.name} <span style={{ color: T3 }}>· {s.kind}</span></span>
            <span className="flex-none tabular-nums" style={{ color: T3, fontSize: 12 }}>{s.by ? `${s.at} · ${s.by}` : s.at}</span>
          </div>
        ))}
      </div>
    </OrgCard>
  );
}

// ─── Bilan ──────────────────────────────────────────────────────────────────

export function RecapNowCard({ m }: { m: NightSpaceModel }) {
  const r = m.recap!;
  const money = !m.hideMoney;
  const delta = r.prev && money && r.prev.revenue > 0 ? Math.round(((r.revenue - r.prev.revenue) / r.prev.revenue) * 100) : null;
  return (
    <OrgCard className="p-4 sm:p-5">
      <p style={{ color: T3, fontSize: 12, fontWeight: 650, letterSpacing: '0.06em', textTransform: 'uppercase' }}>Bilan de la soirée</p>
      <h2 className="mt-1.5" style={{ color: T1, fontSize: 'clamp(18px,2vw,22px)', fontWeight: 700, letterSpacing: '-0.015em', lineHeight: 1.3 }}>
        {num.format(r.entered)} personnes sont venues sur {num.format(r.expected)} attendues ({pct(r.entered, r.expected)} %){money ? `, pour ${eur.format(r.revenue)} de chiffre d’affaires` : ''}
        {r.prev && delta !== null ? <span style={{ color: delta >= 0 ? POS : RED }}>, {delta >= 0 ? '+' : ''}{delta} % par rapport à la soirée précédente</span> : null}.
      </h2>
      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        <Fact Icon={TrendingUp} label="Pic d’affluence" value={r.peak} />
        <Fact Icon={Users} label="Nouveaux clients" value={`${num.format(r.newClients)} · ${num.format(r.returning)} déjà venus chez l’un de vous`} />
        <Fact Icon={Eye} label="Guest list" value={r.guestlistNoShow == null ? 'Porte non mesurée' : `${num.format(r.guestlistNoShow)} inscrits ne sont pas venus`} />
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl px-3.5 py-3" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
        <p style={{ color: T2, fontSize: 13 }}>Ça s’est bien passé ? Programme la prochaine avec {m.partner.name} : même équipe, mêmes réglages.</p>
        <OrgButton size="sm" variant="primary"><CopyPlus className="h-3.5 w-3.5" /> Refaire cette soirée ensemble</OrgButton>
      </div>
    </OrgCard>
  );
}

export function ContributionCard({ m, partnersHref }: { m: NightSpaceModel; partnersHref: string }) {
  const r = m.recap!;
  const money = !m.hideMoney;
  const total = r.byParty.reduce((a, x) => a + (money ? x.revenue : x.tickets + x.tables + x.guestlist), 0);
  return (
    <OrgCard className="p-4 sm:p-5">
      <Title title="Ce que chacun a apporté" sub="Une vente revient à celui dont le lien, le partenaire ou la liste l’a amenée." />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-left">
          <thead>
            <tr style={{ color: T3, fontSize: 11, fontWeight: 650, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
              <th className="pb-2 font-semibold">Partie</th><th className="pb-2 text-right font-semibold">Clics</th><th className="pb-2 text-right font-semibold">Billets</th>
              <th className="pb-2 text-right font-semibold">Tables</th><th className="pb-2 text-right font-semibold">Guest list</th>{money && <th className="pb-2 text-right font-semibold">CA</th>}
            </tr>
          </thead>
          <tbody>
            {r.byParty.map((x) => (
              <tr key={x.name} style={{ borderTop: `1px solid ${F_BORDER}`, color: T1, fontSize: 13 }}>
                <td className="py-2.5">
                  <span className="flex items-center gap-2">{x.name}{x.me && <OrgPill tone="default">toi</OrgPill>}</span>
                  <Bar a={money ? x.revenue : x.tickets + x.tables + x.guestlist} b={total} tone={x.me ? RED : 'rgb(var(--ink)/0.35)'} className="mt-1.5 max-w-[180px]" />
                </td>
                <td className="py-2.5 text-right tabular-nums" style={{ color: T2 }}>{num.format(x.clicks)}</td>
                <td className="py-2.5 text-right tabular-nums">{num.format(x.tickets)}</td>
                <td className="py-2.5 text-right tabular-nums">{num.format(x.tables)}</td>
                <td className="py-2.5 text-right tabular-nums">{num.format(x.guestlist)}</td>
                {money && <td className="py-2.5 text-right font-semibold tabular-nums">{eur.format(x.revenue)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3"><OrgButton size="sm" to={partnersHref}>Le détail : qui fait vendre ? <ArrowRight className="h-3.5 w-3.5" /></OrgButton></div>
    </OrgCard>
  );
}

export function AccountCard({ m }: { m: NightSpaceModel }) {
  const r = m.recap!;
  const s = m.sales;
  const toMe = m.receiver === 'me';
  const who = toMe ? 'toi' : m.partner.name;
  const net = r.revenue - r.refunds - r.stripeFees;
  return (
    <OrgCard className="p-4 sm:p-5">
      <Title title="Le compte de la soirée" sub={`Tout a été encaissé par ${who}. Pas de contrat : le reste se règle entre vous.`} />
      <Line label="Billets" value={eur.format(s.tickets.revenue)} />
      <Line label="Tables VIP" value={eur.format(s.tables.revenue)} />
      <Line label="Remboursements" value={`− ${eur.format(r.refunds)}`} />
      <Line label="Frais bancaires (Stripe)" value={`− ${eur.format(r.stripeFees)}`} />
      <div className="mt-1 flex items-center justify-between gap-2 rounded-xl px-3 py-3" style={{ background: toMe ? 'rgba(232,25,44,0.08)' : INNER_BG, border: `1px solid ${toMe ? 'rgba(232,25,44,0.25)' : BORDER}` }}>
        <span style={{ color: T1, fontSize: 13.5, fontWeight: 650 }}>{toMe ? 'Versé sur ton compte' : `Versé sur le compte de ${m.partner.name}`}</span>
        <span className="tabular-nums" style={{ color: toMe ? RED : T1, fontSize: 18, fontWeight: 720 }}>{eur.format(net)}</span>
      </div>
      <p className="mt-2" style={{ color: T3, fontSize: 12 }}>{r.payoutDate ? `Arrivé sur le compte bancaire vers le ${r.payoutDate} · ` : ''}Frais bancaires estimés (1,5 % + 0,25 € par paiement en ligne) · frais Yuno déjà déduits du chiffre d’affaires.</p>
      <div className="mt-3"><OrgButton size="sm"><Copy className="h-3.5 w-3.5" /> Copier le compte pour {m.partner.name}</OrgButton></div>
    </OrgCard>
  );
}

// ─── Briques ────────────────────────────────────────────────────────────────

function Title({ title, sub }: { title: string; sub?: string }) {
  return (
    <div className="mb-3.5">
      <h2 style={{ color: T1, fontSize: 15.5, fontWeight: 680, letterSpacing: '-0.01em' }}>{title}</h2>
      {sub && <p style={{ color: T3, fontSize: 12.5, marginTop: 2, lineHeight: 1.45 }}>{sub}</p>}
    </div>
  );
}

function Bar({ a, b, tone, className = '' }: { a: number; b: number; tone: string; className?: string }) {
  return (
    <div className={`h-1.5 overflow-hidden rounded-full ${className}`} style={{ background: 'rgb(var(--ink)/0.07)' }}>
      <div className="h-full rounded-full" style={{ width: `${Math.min(100, pct(a, b))}%`, background: tone }} />
    </div>
  );
}

function TypeLine({ label, a, b }: { label: string; a: number; b: number }) {
  return (
    <div className="rounded-xl px-3 py-2.5" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
      <div className="flex items-baseline justify-between gap-2">
        <span style={{ color: T2, fontSize: 12.5 }}>{label}</span>
        <span className="tabular-nums" style={{ color: T1, fontSize: 13.5, fontWeight: 650 }}>{num.format(a)} <span style={{ color: T3, fontWeight: 500 }}>/ {num.format(b)}</span></span>
      </div>
      <Bar a={a} b={b} tone="rgba(52,211,153,0.7)" className="mt-2" />
    </div>
  );
}

function Fact({ Icon, label, value }: { Icon: typeof Radio; label: string; value: ReactNode }) {
  return (
    <div className="rounded-xl px-3 py-2.5" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
      <p className="flex items-center gap-1.5" style={{ color: T3, fontSize: 11.5 }}><Icon className="h-3.5 w-3.5" /> {label}</p>
      <p className="mt-0.5" style={{ color: T1, fontSize: 13.5, fontWeight: 620 }}>{value}</p>
    </div>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-2 px-1 py-2" style={{ borderBottom: `1px solid ${F_BORDER}` }}>
      <span style={{ color: T2, fontSize: 12.5 }}>{label}</span>
      <span className="tabular-nums" style={{ color: T1, fontSize: 13, fontWeight: 620 }}>{value}</span>
    </div>
  );
}
