import { X, Hourglass } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { useLanguage } from '@/contexts/LanguageContext';
import { makeDjT } from '@/i18n/djTranslate';
import type { LineupEntry } from '@/lib/djLineup';
import { GuestArtistsEditor } from '@/components/dj/GuestArtistsEditor';
import type { GuestArtist } from '@/lib/guestArtists';

interface DJLineupSelectorProps {
  eventId?: string;
  /** DJ Yuno déjà au line-up (event_djs) ou en attente, chargés à l'ouverture. */
  entries: LineupEntry[];
  onChange: (entries: LineupEntry[]) => void;
  /** Line-up : artistes saisis par le pro (nom, photo, Instagram). */
  guestArtists?: GuestArtist[];
  onGuestArtistsChange?: (artists: GuestArtist[]) => void;
}

/**
 * Line-up du formulaire de soirée (club et organisateur).
 *
 * Depuis la V1 de la Console (point E5, décision de Paul du 11/12), on ne
 * cherche plus de DJ à compte Yuno ici et on n'envoie plus de demande de
 * booking : le line-up se compose avec l'éditeur d'artistes (nom, photo,
 * Instagram). Les DJ Yuno déjà à l'affiche d'une soirée existante restent
 * listés en lecture seule, avec un « × » pour les retirer : jamais d'ajout.
 * L'enregistrement passe par `saveLineupRemovals` (lineupRemovals.ts), qui ne
 * supprime que la ligne retirée.
 */
export function DJLineupSelector({ entries, onChange, guestArtists, onGuestArtistsChange }: DJLineupSelectorProps) {
  const { language } = useLanguage();
  const tt = makeDjT(language);

  const removeEntry = (entry: LineupEntry) => {
    onChange(entries.filter((e) => e !== entry));
  };

  // Seules les entrées venues de la base sont montrées : le formulaire ne sait
  // plus en créer.
  const existing = entries.filter((e) => e.status === 'confirmed' || e.status === 'pending');

  const existingList = existing.length > 0 ? (
    <div className="space-y-1.5">
      <p className="text-[11px] text-muted-foreground">
        {tt('Déjà au line-up', 'Already on the line-up', 'Ya en el cartel')}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {existing.map((e, i) => (
          <Badge
            key={e.requestId || `${e.djId}-${i}`}
            variant={e.status === 'pending' ? 'outline' : 'secondary'}
            className={`flex items-center gap-1 pr-1 ${e.status === 'pending' ? 'border-amber-500/60 text-amber-600 dark:text-amber-400' : ''}`}
          >
            {e.imageUrl && (
              <img src={e.imageUrl} alt="" className="h-4 w-4 rounded-full object-cover" />
            )}
            <span className="text-xs">{e.name}</span>
            {e.status === 'pending' && (
              <span className="flex items-center gap-0.5 text-[10px] uppercase tracking-wide">
                <Hourglass className="h-2.5 w-2.5" />
                {tt('En attente', 'Awaiting reply', 'En espera')}
              </span>
            )}
            <button
              type="button"
              onClick={() => removeEntry(e)}
              className="ml-0.5 p-0.5 rounded-full hover:bg-destructive/20"
              aria-label={tt('Retirer', 'Remove', 'Quitar')}
              title={tt('Retirer', 'Remove', 'Quitar')}
            >
              <X className="h-3 w-3" />
            </button>
          </Badge>
        ))}
      </div>
    </div>
  ) : null;

  if (!guestArtists || !onGuestArtistsChange) return existingList;

  return (
    <GuestArtistsEditor artists={guestArtists} onChange={onGuestArtistsChange} before={existingList} />
  );
}
