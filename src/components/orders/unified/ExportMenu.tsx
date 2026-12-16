/**
 * « Imprimer / Exporter » : ouvre les TROIS exports d'avant, inchangés
 * (liste de porte, détail, tableur) : billets, tables VIP, guest list.
 */
import { useState } from 'react';
import { format } from 'date-fns';
import { fr, es, enUS } from 'date-fns/locale';
import { Printer } from 'lucide-react';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { RosterExportDialog } from '@/components/roster/RosterExportDialog';
import { buildGuestListRoster, buildTableRoster, buildTicketRoster } from '@/lib/rosterBuilders';
import { useLanguage } from '@/contexts/LanguageContext';
import type { GuestSource, TableSource, TicketSource } from '@/lib/unifiedOrders';
import { Btn } from './ui';

type Kind = 'tickets' | 'tables' | 'guestlist';

interface EventLike { eventId: string; eventTitle: string; eventStartAt: string; eventTimezone: string | null; venueName: string | null }

export function ExportMenu({ tickets, tables, guests, venueId, preferredEventId }: {
  tickets: TicketSource[];
  tables: TableSource[];
  guests: GuestSource[];
  venueId: string | null;
  /** La soirée choisie dans les filtres passe en tête du sélecteur. */
  preferredEventId: string | null;
}) {
  const { t, language } = useLanguage();
  const [open, setOpen] = useState<Kind | null>(null);
  const dateLocale = language === 'fr' ? fr : language === 'es' ? es : enUS;

  const choicesOf = (rows: EventLike[]) => {
    const list = Array.from(new Map(rows.map((r) => [r.eventId, r])).values())
      .sort((a, b) => new Date(b.eventStartAt).getTime() - new Date(a.eventStartAt).getTime())
      .map((r) => ({ id: r.eventId, label: `${r.eventTitle} · ${format(new Date(r.eventStartAt), 'dd/MM/yyyy', { locale: dateLocale })}` }));
    const i = preferredEventId ? list.findIndex((c) => c.id === preferredEventId) : -1;
    return i > 0 ? [list[i], ...list.slice(0, i), ...list.slice(i + 1)] : list;
  };
  const ticketChoices = choicesOf(tickets);
  const tableChoices = choicesOf(tables);
  const guestChoices = choicesOf(guests);
  const eventOf = (r: EventLike) => ({ id: r.eventId, title: r.eventTitle, start_at: r.eventStartAt, timezone: r.eventTimezone, venueName: r.venueName });

  const empty = ticketChoices.length + tableChoices.length + guestChoices.length === 0;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Btn disabled={empty}><Printer className="h-4 w-4" />{t('ord.export')}</Btn>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem disabled={ticketChoices.length === 0} onSelect={() => setOpen('tickets')}>{t('roster.ticketsTitle')}</DropdownMenuItem>
          <DropdownMenuItem disabled={tableChoices.length === 0} onSelect={() => setOpen('tables')}>{t('roster.tablesTitle')}</DropdownMenuItem>
          <DropdownMenuItem disabled={guestChoices.length === 0} onSelect={() => setOpen('guestlist')}>{t('roster.guestListTitle')}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {open === 'tickets' && (
        <RosterExportDialog
          open
          onClose={() => setOpen(null)}
          title={t('roster.ticketsTitle')}
          eventChoices={ticketChoices}
          build={(fmt, pickedId) => {
            const target = tickets.find((tk) => tk.eventId === (pickedId ?? ticketChoices[0]?.id));
            if (!target) throw new Error('event_no_longer_loaded');
            // Porte : une ligne par personne. Tableur : une ligne par achat.
            return buildTicketRoster(eventOf(target), language, fmt === 'csv' || fmt === 'xlsx' ? 'buyers' : 'attendees');
          }}
        />
      )}
      {open === 'tables' && (
        <RosterExportDialog
          open
          onClose={() => setOpen(null)}
          title={t('roster.tablesTitle')}
          eventChoices={tableChoices}
          build={(_fmt, pickedId) => {
            const target = tables.find((r) => r.eventId === (pickedId ?? tableChoices[0]?.id));
            if (!target) throw new Error('event_no_longer_loaded');
            return buildTableRoster(eventOf(target), language, venueId ?? null);
          }}
        />
      )}
      {open === 'guestlist' && (
        <RosterExportDialog
          open
          onClose={() => setOpen(null)}
          title={t('roster.guestListTitle')}
          eventChoices={guestChoices}
          build={(_fmt, pickedId) => {
            const target = guests.find((e) => e.eventId === (pickedId ?? guestChoices[0]?.id));
            if (!target) throw new Error('event_no_longer_loaded');
            return buildGuestListRoster(eventOf(target), language);
          }}
        />
      )}
    </>
  );
}
