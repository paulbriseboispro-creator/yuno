import type { ReactNode } from 'react';
import { ArrowRight, Check, Copy, Eye, Radio, ScanLine, ConciergeBell, TrendingUp, Users } from 'lucide-react';
import { toast } from 'sonner';
import { OrgButton, OrgCard, OrgPill, RED, POS, T1, T2, T3, BORDER, F_BORDER, INNER_BG } from '@/components/org-ui';
import type { NightSpaceModel } from './model';
import { useCs } from './i18n';

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);

/**
 * Les deux moments qui changent la page d'une soirée partagée (espace v3) : LE
 * SOIR J (la porte en direct, ce que chacun fait maintenant) et le BILAN (ce
 * qui s'est passé, ce que chacun a apporté, le compte de la soirée). Même
 * structure pour les deux parties ; seule l'action change selon la part.
 */

// ─── Le soir J ──────────────────────────────────────────────────────────────

export function LiveNowCard({ m, onPeekDoor, opsMine, doorHref, vipHref }: {
  m: NightSpaceModel; onPeekDoor: () => void; opsMine: boolean; doorHref?: string; vipHref?: string;
}) {
  const { t, num, hm } = useCs();
  const n = m.night!;
  const entered = n.entered.tickets + n.entered.tables + n.entered.guestlist;
  const expected = n.expected.tickets + n.expected.tables + n.expected.guestlist;
  const P = m.partner.name;
  return (
    <OrgCard className="p-4 sm:p-5" style={{ borderColor: 'rgba(52,211,153,0.28)' }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2" style={{ color: POS, fontSize: 12, fontWeight: 650, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
          <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60" style={{ background: POS }} /><span className="relative inline-flex h-2 w-2 rounded-full" style={{ background: POS }} /></span>
          {t(`En direct · mis à jour à ${n.updatedAt}`, `Live · updated at ${n.updatedAt}`, `En directo · actualizado a las ${n.updatedAt}`)}
        </span>
        <span style={{ color: T3, fontSize: 12 }}>{t(`Début à ${hm(m.startAt)} · fin à ${hm(m.endAt)}`, `Starts ${hm(m.startAt)} · ends ${hm(m.endAt)}`, `Empieza a las ${hm(m.startAt)} · termina a las ${hm(m.endAt)}`)}</span>
      </div>
      <div className="mt-3 flex flex-wrap items-end gap-x-4 gap-y-1">
        <p className="tabular-nums" style={{ color: T1, fontSize: 40, fontWeight: 760, letterSpacing: '-0.03em', lineHeight: 1 }}>{num.format(entered)}</p>
        <p className="pb-1" style={{ color: T2, fontSize: 15 }}>
          {t(`entrés sur ${num.format(expected)} attendus`, `in, out of ${num.format(expected)} expected`, `dentro, de ${num.format(expected)} esperados`)} · <b style={{ color: T1 }}>{pct(entered, expected)} %</b>
        </p>
      </div>
      <Bar a={entered} b={expected} tone={POS} className="mt-3" />
      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        <TypeLine label={t('Billets', 'Tickets', 'Entradas')} a={n.entered.tickets} b={n.expected.tickets} />
        <TypeLine label={t('Convives de table', 'Table guests', 'Invitados de mesa')} a={n.entered.tables} b={n.expected.tables} />
        <TypeLine label="Guest list" a={n.entered.guestlist} b={n.expected.guestlist} />
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl px-3.5 py-3" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
        <p style={{ color: T2, fontSize: 13 }}>
          {opsMine
            ? `${t('Ton équipe tient la porte et le Service VIP.', 'Your team runs the door and VIP service.', 'Tu equipo lleva la puerta y el servicio VIP.')}${n.refused != null ? ` ${t(`${n.refused} refus à la porte ce soir.`, `${n.refused} turned away tonight.`, `${n.refused} rechazos en la puerta esta noche.`)}` : ''}`
            : t(`${P} tient la porte. Tu n’as rien à faire : suis les entrées ici, elles se mettent à jour seules.`, `${P} runs the door. Nothing to do: follow entries here, they update on their own.`, `${P} lleva la puerta. No tienes nada que hacer: sigue las entradas aquí, se actualizan solas.`)}
        </p>
        <div className="flex flex-wrap gap-2">
          {opsMine ? (
            <>
              <OrgButton size="sm" variant="primary" href={doorHref}><ScanLine className="h-3.5 w-3.5" /> {t('Ouvrir la porte', 'Open the door', 'Abrir la puerta')}</OrgButton>
              <OrgButton size="sm" href={vipHref}><ConciergeBell className="h-3.5 w-3.5" /> {t(`Service VIP · ${n.vip.arrived}/${n.vip.total} tables arrivées`, `VIP service · ${n.vip.arrived}/${n.vip.total} tables arrived`, `Servicio VIP · ${n.vip.arrived}/${n.vip.total} mesas llegadas`)}</OrgButton>
            </>
          ) : <OrgButton size="sm" onClick={onPeekDoor}><Eye className="h-3.5 w-3.5" /> {t('Voir la porte', 'View the door', 'Ver la puerta')}</OrgButton>}
        </div>
      </div>
    </OrgCard>
  );
}

export function ArrivalsCard({ m }: { m: NightSpaceModel }) {
  const { t } = useCs();
  const n = m.night!;
  const max = Math.max(...n.byHalfHour.map((x) => x.n), 1);
  const kind = (k: string) => (k === 'tables' ? t('table', 'table', 'mesa') : k === 'guestlist' ? 'guest list' : t('billet', 'ticket', 'entrada'));
  return (
    <OrgCard className="p-4 sm:p-5">
      <Title title={t('Les arrivées', 'Arrivals', 'Llegadas')} sub={t('Entrées scannées par demi-heure, toutes portes confondues.', 'Scanned entries per half hour, all doors combined.', 'Entradas escaneadas por media hora, todas las puertas.')} />
      {n.byHalfHour.length === 0 && <p style={{ color: T2, fontSize: 13 }}>{t('Aucune entrée scannée pour l’instant.', 'No scanned entries yet.', 'Ninguna entrada escaneada por ahora.')}</p>}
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
      {n.lastScans.length > 0 && (
        <div className="mt-4" style={{ borderTop: `1px solid ${F_BORDER}` }}>
          <p className="mb-1.5 mt-3" style={{ color: T3, fontSize: 11, fontWeight: 650, letterSpacing: '0.07em', textTransform: 'uppercase' }}>{t('Dernières entrées', 'Latest entries', 'Últimas entradas')}</p>
          {n.lastScans.map((s, i) => (
            <div key={`${s.name}-${s.at}-${i}`} className="flex items-center gap-3 py-1.5">
              <Check className="h-3.5 w-3.5 flex-none" style={{ color: POS }} />
              <span className="min-w-0 flex-1 truncate" style={{ color: T1, fontSize: 13 }}>{s.name} <span style={{ color: T3 }}>· {kind(s.kind)}</span></span>
              <span className="flex-none tabular-nums" style={{ color: T3, fontSize: 12 }}>{s.by ? `${s.at} · ${s.by}` : s.at}</span>
            </div>
          ))}
        </div>
      )}
    </OrgCard>
  );
}

// ─── Bilan ──────────────────────────────────────────────────────────────────

export function RecapNowCard({ m }: { m: NightSpaceModel }) {
  const { t, num, eur } = useCs();
  const r = m.recap!;
  const money = !m.hideMoney;
  const delta = r.prev && money && r.prev.revenue > 0 ? Math.round(((r.revenue - r.prev.revenue) / r.prev.revenue) * 100) : null;
  const p = pct(r.entered, r.expected);
  return (
    <OrgCard className="p-4 sm:p-5">
      <p style={{ color: T3, fontSize: 12, fontWeight: 650, letterSpacing: '0.06em', textTransform: 'uppercase' }}>{t('Bilan de la soirée', 'Event wrap-up', 'Balance del evento')}</p>
      <h2 className="mt-1.5" style={{ color: T1, fontSize: 'clamp(18px,2vw,22px)', fontWeight: 700, letterSpacing: '-0.015em', lineHeight: 1.3 }}>
        {t(`${num.format(r.entered)} personnes sont venues sur ${num.format(r.expected)} attendues (${p} %)`,
          `${num.format(r.entered)} people came out of ${num.format(r.expected)} expected (${p}%)`,
          `${num.format(r.entered)} personas vinieron de ${num.format(r.expected)} esperadas (${p} %)`)}
        {money ? t(`, pour ${eur.format(r.revenue)} de chiffre d’affaires`, `, for ${eur.format(r.revenue)} in revenue`, `, con ${eur.format(r.revenue)} de facturación`) : ''}
        {delta !== null ? <span style={{ color: delta >= 0 ? POS : RED }}>{t(`, ${delta >= 0 ? '+' : ''}${delta} % par rapport à la soirée précédente`, `, ${delta >= 0 ? '+' : ''}${delta}% vs the previous event`, `, ${delta >= 0 ? '+' : ''}${delta} % respecto al evento anterior`)}</span> : null}.
      </h2>
      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        <Fact Icon={TrendingUp} label={t('Pic d’affluence', 'Peak time', 'Hora punta')} value={r.peak} />
        <Fact Icon={Users} label={t('Nouveaux clients', 'New customers', 'Clientes nuevos')}
          value={t(`${num.format(r.newClients)} · ${num.format(r.returning)} déjà venus chez l’un de vous`, `${num.format(r.newClients)} · ${num.format(r.returning)} had already come to one of you`, `${num.format(r.newClients)} · ${num.format(r.returning)} ya habían ido a uno de vosotros`)} />
        <Fact Icon={Eye} label="Guest list"
          value={r.guestlistNoShow == null
            ? t('Porte non mesurée', 'Door not measured', 'Puerta no medida')
            : t(`${num.format(r.guestlistNoShow)} inscrits ne sont pas venus`, `${num.format(r.guestlistNoShow)} sign-ups did not come`, `${num.format(r.guestlistNoShow)} inscritos no vinieron`)} />
      </div>
    </OrgCard>
  );
}

export function ContributionCard({ m, partnersHref }: { m: NightSpaceModel; partnersHref: string }) {
  const { t, num, eur } = useCs();
  const r = m.recap!;
  const money = !m.hideMoney;
  const total = r.byParty.reduce((a, x) => a + (money ? x.revenue : x.tickets + x.tables + x.guestlist), 0);
  return (
    <OrgCard className="p-4 sm:p-5">
      <Title title={t('Ce que chacun a apporté', 'What each side brought', 'Lo que aportó cada uno')} sub={t('Une vente revient à celui dont le lien, le partenaire ou la liste l’a amenée.', 'A sale goes to whoever’s link, partner or list brought it.', 'Una venta es de quien la trajo con su enlace, su socio o su lista.')} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-left">
          <thead>
            <tr style={{ color: T3, fontSize: 11, fontWeight: 650, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
              <th className="pb-2 font-semibold">{t('Partie', 'Side', 'Parte')}</th>
              <th className="pb-2 text-right font-semibold">{t('Clics', 'Clicks', 'Clics')}</th>
              <th className="pb-2 text-right font-semibold">{t('Billets', 'Tickets', 'Entradas')}</th>
              <th className="pb-2 text-right font-semibold">{t('Tables', 'Tables', 'Mesas')}</th>
              <th className="pb-2 text-right font-semibold">Guest list</th>
              {money && <th className="pb-2 text-right font-semibold">{t('CA', 'Revenue', 'Facturación')}</th>}
            </tr>
          </thead>
          <tbody>
            {r.byParty.map((x) => (
              <tr key={x.name} style={{ borderTop: `1px solid ${F_BORDER}`, color: T1, fontSize: 13 }}>
                <td className="py-2.5">
                  <span className="flex items-center gap-2">
                    {x.unattributed ? t('Sans lien suivi ni partenaire', 'No tracked link or partner', 'Sin enlace de seguimiento ni socio') : x.name}
                    {x.me && <OrgPill tone="default">{t('toi', 'you', 'tú')}</OrgPill>}
                  </span>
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
      <div className="mt-3"><OrgButton size="sm" to={partnersHref}>{t('Le détail : qui fait vendre ?', 'Details: who drives sales?', 'El detalle: ¿quién hace vender?')} <ArrowRight className="h-3.5 w-3.5" /></OrgButton></div>
    </OrgCard>
  );
}

export function AccountCard({ m }: { m: NightSpaceModel }) {
  const { t, eur } = useCs();
  const r = m.recap!;
  const s = m.sales;
  const P = m.partner.name;
  const toMe = m.receiver === 'me';
  const net = r.revenue - r.refunds - r.stripeFees;
  const lines: [string, string][] = [
    [t('Billets', 'Tickets', 'Entradas'), eur.format(s.tickets.revenue)],
    [t('Tables VIP', 'VIP tables', 'Mesas VIP'), eur.format(s.tables.revenue)],
    [t('Remboursements', 'Refunds', 'Reembolsos'), `− ${eur.format(r.refunds)}`],
    [t('Frais bancaires (Stripe, estimés)', 'Bank fees (Stripe, estimated)', 'Comisiones bancarias (Stripe, estimadas)'), `− ${eur.format(r.stripeFees)}`],
  ];
  const paidTo = toMe ? t('Versé sur ton compte', 'Paid to your account', 'Ingresado en tu cuenta') : t(`Versé sur le compte de ${P}`, `Paid to ${P}’s account`, `Ingresado en la cuenta de ${P}`);
  const copy = () => {
    const text = [m.title, ...lines.map(([a, b]) => `${a} : ${b}`), `${paidTo} : ${eur.format(net)}`].join('\n');
    void navigator.clipboard.writeText(text).then(() => toast.success(t('Compte copié', 'Statement copied', 'Cuenta copiada')));
  };
  return (
    <OrgCard className="p-4 sm:p-5">
      <Title title={t('Le compte de la soirée', 'The event statement', 'La cuenta del evento')}
        sub={toMe
          ? t('Tout a été encaissé par toi. Pas de contrat : le reste se règle entre vous.', 'You collected everything. No contract: the rest is settled between you.', 'Lo cobraste todo tú. Sin contrato: el resto se arregla entre vosotros.')
          : t(`Tout a été encaissé par ${P}. Pas de contrat : le reste se règle entre vous.`, `${P} collected everything. No contract: the rest is settled between you.`, `Lo cobró todo ${P}. Sin contrato: el resto se arregla entre vosotros.`)} />
      {lines.map(([label, value]) => <Line key={label} label={label} value={value} />)}
      <div className="mt-1 flex items-center justify-between gap-2 rounded-xl px-3 py-3" style={{ background: toMe ? 'rgba(232,25,44,0.08)' : INNER_BG, border: `1px solid ${toMe ? 'rgba(232,25,44,0.25)' : BORDER}` }}>
        <span style={{ color: T1, fontSize: 13.5, fontWeight: 650 }}>{paidTo}</span>
        <span className="tabular-nums" style={{ color: toMe ? RED : T1, fontSize: 18, fontWeight: 720 }}>{eur.format(net)}</span>
      </div>
      <p className="mt-2" style={{ color: T3, fontSize: 12 }}>
        {t('Frais bancaires estimés (1,5 % + 0,25 € par paiement en ligne) · frais Yuno déjà déduits du chiffre d’affaires.', 'Estimated bank fees (1.5% + €0.25 per online payment) · Yuno fees already deducted from revenue.', 'Comisiones bancarias estimadas (1,5 % + 0,25 € por pago en línea) · comisiones de Yuno ya descontadas de la facturación.')}
      </p>
      <div className="mt-3"><OrgButton size="sm" onClick={copy}><Copy className="h-3.5 w-3.5" /> {t(`Copier le compte pour ${P}`, `Copy the statement for ${P}`, `Copiar la cuenta para ${P}`)}</OrgButton></div>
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
  const { num } = useCs();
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
