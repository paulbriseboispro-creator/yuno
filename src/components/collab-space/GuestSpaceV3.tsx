import { useMemo } from 'react';
import { ArrowRight, Info, LayoutGrid, ScanLine, Ticket } from 'lucide-react';
import { OrgPill, RED, T1, T2, T3, BORDER, CARD_BG } from '@/components/org-ui';
import { GuestAvatar } from '@/components/guest-space/GuestPhoto';
import { GuestTopBar } from '@/components/guest-space/TopBar';
import { guestSpaceWords } from '@/lib/guestSpace';
import { CollabNightSpace, phaseLabel } from './CollabNightSpace';
import type { NightSpaceModel } from './model';

const TABS = [
  { k: 'home', label: 'La soirée', Icon: LayoutGrid },
  { k: 'sales', label: 'Ventes', Icon: Ticket },
  { k: 'door', label: 'Porte', Icon: ScanLine },
  { k: 'info', label: 'Infos', Icon: Info },
];

/**
 * L'espace invité v3 (prototype, 30/11) : la coquille de `/invite/<id>`
 * d'aujourd'hui, réduite à quatre onglets, et une vue d'ensemble qui est
 * EXACTEMENT la page de la Console (`CollabNightSpace`, surface « guest ») :
 * même structure pour tout le monde, les outils deviennent des aperçus.
 * Marketing et Argent d'aujourd'hui y sont rangés (liens dans Promotion,
 * argent dans la carte L'argent).
 */
export function GuestSpaceV3({ m }: { m: NightSpaceModel }) {
  const w = useMemo(() => guestSpaceWords('fr'), []);
  const date = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', { ...o, timeZone: 'Europe/Paris' }).format(new Date(iso));
  const kicker = `Soirée de ${m.partner.name} · ${m.place}`;
  return (
    <div style={{ minHeight: '100dvh', background: 'var(--sf-000000, #000)', color: T1 }} lang="fr">
      <div className="mx-auto grid max-w-[1360px] gap-7 px-4 pb-14 pt-4 lg:grid-cols-[240px_minmax(0,1fr)]">
        <aside className="hidden flex-col gap-4 self-start rounded-[18px] p-2.5 pt-3.5 lg:sticky lg:top-4 lg:flex" style={{ background: CARD_BG, border: `1px solid ${BORDER}` }}>
          <div className="flex items-center gap-2.5 px-1.5 pb-3" style={{ borderBottom: `1px solid ${BORDER}` }}>
            <GuestAvatar url={null} name={m.me.name} kind={m.me.side === 'venue' ? 'venue' : 'org'} size={34} radius={9} />
            <div className="min-w-0">
              <div className="truncate" style={{ color: T1, fontSize: 14, fontWeight: 650 }}>{m.me.name}</div>
              <div style={{ color: T3, fontSize: 11 }}>Invité sur une soirée Yuno</div>
            </div>
          </div>
          <div className="px-1.5">
            <div className="truncate" style={{ color: T1, fontSize: 13, fontWeight: 600 }}>{m.title}</div>
            <div className="truncate" style={{ color: T3, fontSize: 11.5 }}>{kicker}</div>
          </div>
          <nav className="flex flex-col gap-0.5">
            {TABS.map(({ k, label, Icon }, i) => (
              <span key={k} className="flex items-center gap-2.5 rounded-xl px-2.5 py-2"
                style={{ background: i === 0 ? 'rgb(var(--ink)/0.07)' : 'transparent', color: i === 0 ? T1 : T2, fontSize: 13.5, fontWeight: i === 0 ? 620 : 540 }}>
                <Icon className="h-4 w-4 flex-none" style={{ color: i === 0 ? RED : T3 }} />
                <span className="flex-1">{label}</span>
              </span>
            ))}
          </nav>
          <div className="px-2 pt-3" style={{ borderTop: `1px solid ${BORDER}` }}>
            <p style={{ color: T3, fontSize: 12, lineHeight: 1.45 }}>Vendre tes propres soirées, préparer tes tables : ouvre ta Console, gratuitement.</p>
            <span className="mt-1 inline-flex items-center gap-1" style={{ color: T1, fontSize: 12.5, fontWeight: 600 }}>Ouvrir le compte de {m.me.name} <ArrowRight className="h-3.5 w-3.5" /></span>
          </div>
        </aside>

        <main className="min-w-0">
          <GuestTopBar w={w} lang="fr" onLang={() => undefined} notifications={[]} onOpenBell={() => undefined} go={() => undefined} date={date} />
          <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3.5">
              {m.posterUrl && <img src={m.posterUrl} alt="" className="h-14 w-14 flex-none rounded-xl object-cover" style={{ border: `1px solid ${BORDER}` }} />}
              <div className="min-w-0">
                <div style={{ color: T3, fontSize: 11, fontWeight: 600, letterSpacing: '0.07em', textTransform: 'uppercase' }}>{kicker}</div>
                <h1 className="truncate" style={{ color: T1, fontSize: 'clamp(22px,2.6vw,30px)', fontWeight: 720, letterSpacing: '-0.02em' }}>{m.title}</h1>
                <div className="truncate" style={{ color: T2, fontSize: 13 }}>
                  {date(m.startAt, { weekday: 'short', day: 'numeric', month: 'short' })} · {date(m.startAt, { hour: '2-digit', minute: '2-digit' })} → {date(m.endAt, { hour: '2-digit', minute: '2-digit' })}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <OrgPill tone="muted">{phaseLabel(m)}</OrgPill>
              <OrgPill tone="muted">L’argent va à {m.receiver === 'me' ? 'toi' : m.partner.name}</OrgPill>
            </div>
          </header>
          <div className="-mx-4 mb-4 flex gap-1.5 overflow-x-auto px-4 pb-1 lg:hidden">
            {TABS.map(({ k, label }, i) => (
              <span key={k} className="flex-none rounded-full px-3.5 py-2"
                style={{ fontSize: 13, fontWeight: 600, color: i === 0 ? T1 : T2, background: i === 0 ? 'rgb(var(--ink)/0.09)' : 'transparent', border: `1px solid ${i === 0 ? 'rgb(var(--ink)/0.16)' : BORDER}` }}>
                {label}
              </span>
            ))}
          </div>
          <CollabNightSpace m={m} surface="guest" />
        </main>
      </div>
    </div>
  );
}
