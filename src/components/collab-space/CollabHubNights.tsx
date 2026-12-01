import { useCallback, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import { ArrowRight, ChevronDown, ChevronRight, Clock, Handshake, Inbox } from 'lucide-react';
import { OrgCard, OrgPill, OrgSectionLabel, RED, T1, T2, T3, BORDER, INNER_BG } from '@/components/org-ui';
import { collabEventHref } from '@/lib/collabTrail';
import type { CollabNight } from '@/lib/collabHubNav';
import { CollabNightCard } from '@/components/collab-hub/CollabNightCard';
import { myOpenTodo, nightTurn, type NightSpaceModel, type SetKey, type Side } from './model';
import { loadNightSpace } from './useCollabNightSpace';
import { setMeta } from './labels';
import { useCs } from './i18n';

/** Au-delà, la liste garde l'ancienne pastille (une lecture serveur, `get_collab_night_space`, par soirée à venir). */
const LIVE_READS = 20;

/**
 * Onglet « Soirées » du hub Collaborations (espace v3, lot 3) : UNE zone « À
 * traiter » (ce que chaque soirée attend de toi + invitations, propositions,
 * avenants), puis la liste des soirées avec une pastille qui dit à qui c'est le
 * tour. Une soirée à contrat Yuno garde la pastille d'étape de son contrat.
 */
export function CollabHubNights({ side, nights, loading, inboxes, emptyState, onChanged }: {
  side: Side;
  nights: CollabNight[];
  loading: boolean;
  /** Les boîtes existantes (invitations reçues, propositions, avenants) : elles reçoivent `onCount`. */
  inboxes: (onCount: (key: string) => (n: number) => void) => ReactNode;
  emptyState: ReactNode;
  onChanged: () => void;
}) {
  const w = useCs();
  const { t } = w;
  const [counts, setCounts] = useState<Record<string, number>>({});
  const onCount = useCallback((key: string) => (n: number) => setCounts((c) => (c[key] === n ? c : { ...c, [key]: n })), []);
  const [showPast, setShowPast] = useState(false);

  const now = Date.now();
  const upcoming = nights.filter((n) => new Date(n.endAt).getTime() >= now);
  const past = nights.filter((n) => new Date(n.endAt).getTime() < now);
  // Une soirée où l'on n'est que co-hôte (co-organisation à plusieurs) garde sa page Co-organisation.
  const principal = (n: CollabNight) => !(n.coorg && !n.collab);
  const live = upcoming.filter(principal).slice(0, LIVE_READS);
  // Développement : `?force=1` lit aussi les soirées à contrat (toutes les soirées démo en ont un).
  const force = import.meta.env.DEV && new URLSearchParams(window.location.search).get('force') === '1';
  const reads = useQueries({
    queries: live.map((n) => ({
      queryKey: ['collab-night-space', n.eventId, side, force, w.lang],
      queryFn: () => loadNightSpace(n.eventId, side, force, w.lang),
      staleTime: 30_000,
    })),
  });
  const models = new Map<string, NightSpaceModel>();
  live.forEach((n, i) => { const m = reads[i]?.data?.model; if (m) models.set(n.eventId, m); });

  const mine = live.flatMap((n) => {
    const m = models.get(n.eventId);
    const first = m ? myOpenTodo(m, w)[0] : undefined;
    return m && first && nightTurn(m) === 'me' ? [{ n, m, first }] : [];
  });
  const total = mine.length + Object.values(counts).reduce((a, x) => a + x, 0);

  return (
    <div className="space-y-5">
      <section className={total > 0 ? 'space-y-3' : 'hidden'}>
        <div className="flex items-center gap-2">
          <Inbox className="h-4 w-4" style={{ color: RED }} />
          <h2 style={{ color: T1, fontSize: 15.5, fontWeight: 680 }}>{t('À traiter', 'To do', 'Pendiente')}</h2>
          <OrgPill tone="default">{total}</OrgPill>
        </div>
        {mine.length > 0 && (
          <OrgCard className="space-y-2 p-3 sm:p-4" style={{ borderColor: 'rgba(232,25,44,0.28)' }}>
            {mine.map(({ n, m, first }) => (
              <Link key={n.eventId} to={collabEventHref(side, n.eventId) + (force ? '?force=1' : '')}
                className="flex flex-wrap items-center gap-3 rounded-xl px-3.5 py-3 transition-colors hover:bg-[rgb(var(--ink)/0.03)]"
                style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
                <span className="h-2 w-2 flex-none rounded-full" style={{ background: RED }} />
                <div className="min-w-0 flex-1 basis-[70%] sm:basis-auto">
                  <p style={{ color: T1, fontSize: 13.5, fontWeight: 620 }}>{m.title} · {first.label}</p>
                  {first.detail && <p style={{ color: T3, fontSize: 12 }}>{first.detail}</p>}
                </div>
                <span className="inline-flex items-center gap-1" style={{ color: T2, fontSize: 12.5, fontWeight: 600 }}>{t('Ouvrir la soirée', 'Open the event', 'Abrir el evento')} <ArrowRight className="h-3.5 w-3.5" /></span>
              </Link>
            ))}
          </OrgCard>
        )}
      </section>
      {/* Toujours montées : elles se taisent vides et nous disent combien elles ont. */}
      {inboxes(onCount)}

      {loading ? null : nights.length === 0 ? emptyState : (
        <>
          <section>
            <div className="mb-2"><OrgSectionLabel>{t(`À venir (${upcoming.length})`, `Upcoming (${upcoming.length})`, `Próximos (${upcoming.length})`)}</OrgSectionLabel></div>
            {upcoming.length === 0
              ? <p style={{ color: T3, fontSize: 12.5 }}>{t('Aucune soirée à venir.', 'No upcoming events.', 'Ningún evento próximo.')}</p>
              : (
                <div className="grid gap-2.5 xl:grid-cols-2">
                  {upcoming.map((n) => (models.has(n.eventId)
                    ? <NightRow key={n.eventId} n={n} m={models.get(n.eventId)!} side={side} />
                    : <LegacyRow key={n.eventId} n={n} side={side} onChanged={onChanged} />))}
                </div>
              )}
          </section>
          {past.length > 0 && (
            <section>
              <button type="button" onClick={() => setShowPast((v) => !v)}
                className="flex w-full cursor-pointer items-center justify-between"
                style={{ padding: '10px 16px', borderRadius: 12, background: INNER_BG, border: `1px solid ${BORDER}`, color: T2, fontSize: 13 }}>
                <span className="flex items-center gap-2"><Clock className="h-4 w-4" style={{ color: T3 }} /> {t('Soirées passées', 'Past events', 'Eventos pasados')} <span style={{ color: T3, fontSize: 11.5 }}>{past.length}</span></span>
                <ChevronDown className={`h-4 w-4 transition-transform ${showPast ? 'rotate-180' : ''}`} style={{ color: T3 }} />
              </button>
              {showPast && (
                <div className="mt-2.5 grid gap-2.5 xl:grid-cols-2">
                  {past.map((n) => <LegacyRow key={n.eventId} n={n} side={side} onChanged={onChanged} />)}
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}

/** Une soirée lue par l'espace v3 : la pastille dit à qui c'est le tour. */
function NightRow({ n, m, side }: { n: CollabNight; m: NightSpaceModel; side: Side }) {
  const w = useCs();
  const { t, pl } = w;
  const P = m.partner.name;
  const turn = nightTurn(m);
  const open = myOpenTodo(m, w).length;
  const pill = {
    me: { tone: 'default' as const, label: t(`À toi · ${open} ${pl(open, 'chose', 'choses')}`, `Your turn · ${open} ${pl(open, 'thing', 'things')}`, `Te toca · ${open} ${pl(open, 'cosa', 'cosas')}`) },
    partner: { tone: 'muted' as const, label: t(`À ${P}`, `${P}’s turn`, `Le toca a ${P}`) },
    ready: { tone: 'success' as const, label: t('En vente', 'On sale', 'A la venta') },
    live: { tone: 'success' as const, label: t('En cours', 'Live', 'En curso') },
    done: { tone: 'muted' as const, label: t('Passée', 'Past', 'Pasado') },
  }[turn];
  const you = t('toi', 'you', 'tú');
  const who = (k: SetKey) => (m.holders[k] === 'partner' ? P : m.holders[k] === 'both' ? t('vous deux', 'both of you', 'los dos') : you);
  const when = `${w.day(n.startAt)} · ${w.hm(n.startAt)}`;
  const money = (m.tablesReceiver ?? m.receiver) !== m.receiver ? t('chacun sa part', 'each their share', 'cada uno su parte') : m.receiver === 'me' ? you : P;
  return (
    <OrgCard className="overflow-hidden">
      <Link to={collabEventHref(side, n.eventId)} className="flex w-full items-center gap-3 p-4 transition-colors hover:bg-[rgb(var(--ink)/0.02)]">
        <Poster url={n.posterUrl} />
        <div className="min-w-0 flex-1">
          <p className="truncate" style={{ color: T1, fontSize: 14.5, fontWeight: 650 }}>{n.title}</p>
          <p className="truncate" style={{ color: T3, fontSize: 11.5 }}><span className="capitalize">{when}</span></p>
          <p className="mt-1 truncate" style={{ color: T2, fontSize: 12 }}>{t('Avec', 'With', 'Con')} <b style={{ color: T1, fontWeight: 600 }}>{m.partner.name}</b></p>
          <span className="mt-1.5 inline-flex sm:hidden"><OrgPill tone={pill.tone}>{pill.label}</OrgPill></span>
          <p className="truncate" style={{ color: T3, fontSize: 11.5 }}>
            {setMeta(t, 'operations').name} : {who('operations')} · {setMeta(t, 'promotion').name} : {who('promotion')} · {t('Argent', 'Money', 'Dinero')} : {money}
          </p>
        </div>
        <div className="flex flex-none items-center gap-2">
          <span className="hidden sm:inline-flex"><OrgPill tone={pill.tone}>{pill.label}</OrgPill></span>
          <ChevronRight className="h-4 w-4" style={{ color: T3 }} />
        </div>
      </Link>
    </OrgCard>
  );
}

/** Soirée passée, à contrat Yuno ou de co-organisation : la carte d'aujourd'hui (pastille de l'étape du contrat). */
function LegacyRow({ n, side, onChanged }: { n: CollabNight; side: Side; onChanged: () => void }) {
  return <CollabNightCard night={n} side={side} onChanged={onChanged} />;
}

function Poster({ url }: { url: string | null }) {
  return url
    ? <img src={url} alt="" className="h-16 w-12 flex-none rounded-lg object-cover" style={{ border: `1px solid ${BORDER}` }} />
    : <div className="flex h-16 w-12 flex-none items-center justify-center rounded-lg" style={{ background: INNER_BG }}><Handshake className="h-5 w-5" style={{ color: T3 }} /></div>;
}
