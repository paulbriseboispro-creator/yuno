import { Link } from 'react-router-dom';
import { ArrowRight, ChevronRight, Handshake, Inbox, Mail, MessageSquare } from 'lucide-react';
import { OrgButton, OrgCard, OrgPill, OrgSectionLabel, RED, T1, T2, T3, BORDER, INNER_BG } from '@/components/org-ui';
import { collabEventHref } from '@/lib/collabTrail';
import { myOpenTodo, nightTurn, type NightSpaceModel, type SetKey } from './model';
import { SET_META, phaseLabel } from './CollabNightSpace';

/** Ce qui attend une réponse de la partie qui regarde : UNE seule zone. */
export interface HubInboxItem {
  key: string;
  kind: 'invitation' | 'request';
  title: string;
  detail: string;
  posterUrl?: string | null;
  primary: string;
  secondary?: string;
}

export interface HubNight extends NightSpaceModel {
  /** Invitation envoyée, pas encore acceptée. */
  invitationSent?: boolean;
}

/**
 * Hub Collaborations v3 (prototype, 30/11) : une zone « À traiter », puis une
 * liste de soirées. Chaque soirée dit, en une pastille, à qui c'est le tour.
 */
export function CollabHubSpace({ side, nights, inbox }: { side: 'venue' | 'organizer'; nights: HubNight[]; inbox: HubInboxItem[] }) {
  const todoNights = nights.filter((n) => !n.invitationSent && nightTurn(n) === 'me');
  const count = inbox.length + todoNights.length;
  return (
    <div className="space-y-5">
      {count > 0 && (
        <OrgCard className="p-4 sm:p-5" style={{ borderColor: 'rgba(232,25,44,0.28)' }}>
          <div className="mb-3 flex items-center gap-2">
            <Inbox className="h-4 w-4" style={{ color: RED }} />
            <h2 style={{ color: T1, fontSize: 15.5, fontWeight: 680 }}>À traiter</h2>
            <OrgPill tone="default">{count}</OrgPill>
          </div>
          <div className="space-y-2">
            {inbox.map((i) => (
              <div key={i.key} className="flex flex-wrap items-center gap-3 rounded-xl px-3.5 py-3" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
                {i.kind === 'invitation' ? <Mail className="h-4 w-4 flex-none" style={{ color: RED }} /> : <MessageSquare className="h-4 w-4 flex-none" style={{ color: T2 }} />}
                <div className="min-w-0 flex-1 basis-[70%] sm:basis-auto">
                  <p style={{ color: T1, fontSize: 13.5, fontWeight: 620 }}>{i.title}</p>
                  <p style={{ color: T3, fontSize: 12 }}>{i.detail}</p>
                </div>
                <div className="flex w-full justify-end gap-2 sm:w-auto sm:flex-none">
                  {i.secondary && <OrgButton size="sm" variant="ghost">{i.secondary}</OrgButton>}
                  <OrgButton size="sm" variant="primary">{i.primary}</OrgButton>
                </div>
              </div>
            ))}
            {todoNights.map((n) => {
              const first = myOpenTodo(n)[0];
              return (
                <Link key={n.eventId} to={`${collabEventHref(side, n.eventId)}?v3=${(n as { benchKey?: string }).benchKey ?? ''}`}
                  className="flex flex-wrap items-center gap-3 rounded-xl px-3.5 py-3 transition-colors hover:bg-[rgb(var(--ink)/0.03)]"
                  style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
                  <span className="h-2 w-2 flex-none rounded-full" style={{ background: RED }} />
                  <div className="min-w-0 flex-1 basis-[70%] sm:basis-auto">
                    <p style={{ color: T1, fontSize: 13.5, fontWeight: 620 }}>{n.title} · {first?.label}</p>
                    <p style={{ color: T3, fontSize: 12 }}>{first?.detail}</p>
                  </div>
                  <span className="inline-flex items-center gap-1" style={{ color: T2, fontSize: 12.5, fontWeight: 600 }}>{first?.cta} <ArrowRight className="h-3.5 w-3.5" /></span>
                </Link>
              );
            })}
          </div>
        </OrgCard>
      )}

      <section>
        <div className="mb-2"><OrgSectionLabel>À venir ({nights.length})</OrgSectionLabel></div>
        <div className="grid gap-2.5 xl:grid-cols-2">
          {nights.map((n) => <NightRow key={n.eventId} n={n} side={side} />)}
        </div>
      </section>
    </div>
  );
}

function NightRow({ n, side }: { n: HubNight; side: 'venue' | 'organizer' }) {
  const turn = n.invitationSent ? 'invited' : nightTurn(n);
  const mine = myOpenTodo(n).length;
  const pill = {
    invited: { tone: 'warn' as const, label: `Invitation envoyée à ${n.partner.name}` },
    me: { tone: 'default' as const, label: `À toi · ${mine} chose${mine > 1 ? 's' : ''}` },
    partner: { tone: 'muted' as const, label: `À ${n.partner.name}` },
    ready: { tone: 'success' as const, label: 'En vente' },
    live: { tone: 'success' as const, label: 'En cours' },
    done: { tone: 'muted' as const, label: 'Passée' },
  }[turn];
  const who = (k: SetKey) => (n.holders[k] === 'partner' ? n.partner.name : n.holders[k] === 'both' ? 'vous deux' : 'toi');
  const when = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' }).format(new Date(n.startAt));
  return (
    <OrgCard className="overflow-hidden">
      <Link to={`${collabEventHref(side, n.eventId)}?v3=${(n as { benchKey?: string }).benchKey ?? ''}`}
        className="flex w-full items-center gap-3 p-4 transition-colors hover:bg-[rgb(var(--ink)/0.02)]">
        {n.posterUrl
          ? <img src={n.posterUrl} alt="" className="h-16 w-12 flex-none rounded-lg object-cover" style={{ border: `1px solid ${BORDER}` }} />
          : <div className="flex h-16 w-12 flex-none items-center justify-center rounded-lg" style={{ background: INNER_BG }}><Handshake className="h-5 w-5" style={{ color: T3 }} /></div>}
        <div className="min-w-0 flex-1">
          <p className="truncate" style={{ color: T1, fontSize: 14.5, fontWeight: 650 }}>{n.title}</p>
          <p className="truncate" style={{ color: T3, fontSize: 11.5 }}><span className="capitalize">{when}</span> · {phaseLabel(n)}</p>
          <p className="mt-1 truncate" style={{ color: T2, fontSize: 12 }}>Avec <b style={{ color: T1, fontWeight: 600 }}>{n.partner.name}</b></p>
          <span className="mt-1.5 inline-flex sm:hidden"><OrgPill tone={pill.tone}>{pill.label}</OrgPill></span>
          <p className="truncate" style={{ color: T3, fontSize: 11.5 }}>
            {SET_META.operations.name} : {who('operations')} · {SET_META.promotion.name} : {who('promotion')} · Argent : {n.receiver === 'me' ? 'toi' : n.partner.name}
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
