/**
 * Réservations : liste classée + plan, placement avec double validation, fiche, ajout à la main, export.
 * Maquette : docs/audit/2026-12-09-tables-vip-refonte/maquette/console-vip-v2.html (page « Réservations »).
 */
import { useState } from 'react';
import { Download } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { RosterExportDialog } from '@/components/roster/RosterExportDialog';
import { buildTableRoster } from '@/lib/rosterBuilders';
import { VipPageShell } from '../shared/VipPageShell';
import { useVipEvents, useVipScope, useVipSelectedEvent } from '../lib/hooks';
import { ReservationsBoard } from './ReservationsBoard';
import { Btn } from './ui';

/** « Exporter la liste » (PDF de porte, détail, Excel) de la soirée choisie — mêmes documents que l'ancien service VIP. */
function ExportButton() {
  const { t, language } = useLanguage();
  const scope = useVipScope();
  const events = useVipEvents(scope);
  const [eventId] = useVipSelectedEvent(events.data);
  const [open, setOpen] = useState(false);
  const ev = events.data?.find((e) => e.id === eventId);
  if (!ev) return null;
  return (
    <>
      <Btn size="sm" onClick={() => setOpen(true)}><Download className="h-3.5 w-3.5" />{t('vip.reservations.export')}</Btn>
      {open && (
        <RosterExportDialog open onClose={() => setOpen(false)} title={t('vip.reservations.exportTitle')}
          build={() => buildTableRoster({ id: ev.id, title: ev.title, start_at: ev.startAt, venueName: null }, language as 'en' | 'fr' | 'es', scope.venueId)} />
      )}
    </>
  );
}

export default function ReservationsPage() {
  return (
    <VipPageShell page="reservations" withEvent actions={<ExportButton />}>
      {({ scope, eventId }) => (eventId ? <ReservationsBoard key={eventId} scope={scope} eventId={eventId} /> : null)}
    </VipPageShell>
  );
}
