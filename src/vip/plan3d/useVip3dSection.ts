/**
 * Ce que la page Billets passe à la section 3D, et la règle qui décide si elle la montre. La page n'a qu'à appeler ce
 * crochet : sans paquet (ou après un repli), `active` est faux et la section Tables VIP d'aujourd'hui s'affiche telle quelle.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useLanguage } from '@/contexts/LanguageContext';
import { marketProps } from '@/lib/geo';
import type { SoldOutFlags } from '@/lib/soldOut';
import type { TablePack, TableZone } from '@/types/ticketing';
import type { EventVip3d } from './types';
import { resumeKey, unparkRoom } from './park';
import { preloadVip3dPreview, prefersReducedMotion } from './assets';
import type { Vip3dFallbackReason, Vip3dTablesProps } from './Vip3dTables';

/** La section 3D remplace la section 2D seulement avec un paquet et sans repli. Pur, testé. */
export function vip3dSectionActive(vip3d: EventVip3d | null | undefined, failed: Vip3dFallbackReason | null): boolean {
  return !!vip3d && !failed && Object.keys(vip3d.manifest?.tables ?? {}).length > 0 && (vip3d.plan_tables?.length ?? 0) > 0;
}

const LOCALES: Record<string, string> = { fr: 'fr-FR', en: 'en-GB', es: 'es-ES' };

/** « Mer 18 nov » dans la langue de la page, au fuseau de la soirée. */
export function shortEventDate(iso: string | undefined, language: string, timeZone?: string | null): string {
  if (!iso) return '';
  try {
    const s = new Intl.DateTimeFormat(LOCALES[language] ?? 'fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: timeZone || undefined }).format(new Date(iso));
    return s.replace(/\./g, '').replace(/^./, (c) => c.toUpperCase());
  } catch { return ''; }
}

interface Input {
  vip3d: EventVip3d | null;
  eventData: { title: string; startAt: string; city?: string | null; timezone?: string | null; venueId: string | null; organizerUserId?: string | null; waitlistEnabled?: boolean } | null;
  language: string;
  basePath: string;
  eventId: string | null | undefined;
  zones: readonly TableZone[];
  sellablePacks: readonly TablePack[];
  soldOut: SoldOutFlags;
  reservationsByPack: Record<string, number>;
  /** Réservations actives par catégorie : la 3D dit « Complet » comme la 2D et le paiement. */
  reservationsByZone: Record<string, number>;
  unavailableTableIds: ReadonlySet<string>;
  searchParams: URLSearchParams;
}

export function useVip3dSection(i: Input) {
  const [failed, setFailed] = useState<Vip3dFallbackReason | null>(null);
  const active = vip3dSectionActive(i.vip3d, failed) && !!i.eventData && !!i.eventId;
  const page = useMemo(() => ({
    zones: i.zones.map((z) => ({ id: z.id, name: z.name, color: z.color, tablesCount: z.tablesCount })),
    packs: i.sellablePacks.map((p) => ({
      id: p.id, zoneId: p.zoneId, name: p.name, basePrice: p.basePrice, baseCapacity: p.baseCapacity, maxExtraPersons: p.maxExtraPersons,
      deposit: p.deposit, depositType: p.depositType, paymentMode: p.paymentMode, tablesCount: p.tablesCount, limitTables: p.limitTables,
    })),
    soldOut: i.soldOut,
    reservationsByPack: i.reservationsByPack,
    reservationsByZone: i.reservationsByZone,
    waitlist: !!i.eventData?.waitlistEnabled,
  }), [i.zones, i.sellablePacks, i.soldOut, i.reservationsByPack, i.reservationsByZone, i.eventData?.waitlistEnabled]);
  // Retour du paiement : la salle parquée revient tout de suite, pendant que la page se recharge dessous.
  useEffect(() => {
    if (!i.eventId) return;
    const st = (window.history.state ?? {}) as Record<string, unknown>;
    // Retour d'historique, ou flèche du paiement qui pousse `?table=` (roomReturnHref, lot B) : même salle, tout de suite.
    const back = st.vip3d || new URLSearchParams(window.location.search).has('table');
    if (back && sessionStorage.getItem(resumeKey(i.eventId))) unparkRoom(i.eventId, prefersReducedMotion());
  }, [i.eventId]);
  // L'aperçu et le texte de la 3D (section `vip`, ~70 Ko) partent dès que le paquet est lu, sans attendre que la page
  // ait fini ses autres lectures (formules, plan, guest list) et monte la section : mesuré le 18/12, ~8 s de gagnées
  // sur un réseau de salle.
  const { ensureSection } = useLanguage();
  useEffect(() => {
    if (!i.vip3d) return;
    preloadVip3dPreview(i.vip3d);
    void ensureSection('vip').catch(() => undefined);
  }, [i.vip3d, ensureSection]);
  const ed = i.eventData;
  // Le sous-titre du calque nomme le lieu (« Mer 18 nov · Tía Felisa ») : lu seulement quand un paquet 3D existe, la ville en repli.
  const [venueName, setVenueName] = useState<string | null>(null);
  const hasPkg = !!i.vip3d;
  useEffect(() => {
    if (!hasPkg || !ed?.venueId) return;
    let off = false;
    void supabase.from('venues').select('name').eq('id', ed.venueId).maybeSingle()
      .then(({ data }) => { if (!off && data?.name) setVenueName(String(data.name)); });
    return () => { off = true; };
  }, [hasPkg, ed?.venueId]);
  const market = useMemo(() => marketProps({ timezone: ed?.timezone, city: ed?.city, eventId: i.eventId, venueId: ed?.venueId, organizerUserId: ed?.organizerUserId }),
    [ed?.timezone, ed?.city, i.eventId, ed?.venueId, ed?.organizerUserId]);
  const search = i.searchParams.toString();
  const props = useCallback((vip3d: EventVip3d): Omit<Vip3dTablesProps, 'neutral' | 'navigate'> => ({
    vip3d,
    eventId: i.eventId as string,
    basePath: i.basePath,
    page,
    unavailableTableIds: i.unavailableTableIds,
    title: ed?.title ?? '',
    subtitle: [shortEventDate(ed?.startAt, i.language, ed?.timezone), venueName || ed?.city].filter(Boolean).join(' · '),
    market,
    carry: { ref: (i.searchParams.get('ref') || '').trim() || undefined, src: (i.searchParams.get('src') || '').trim() || undefined },
    search: search ? `?${search}` : '',
    onFallback: setFailed,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [i.eventId, i.basePath, page, i.unavailableTableIds, ed?.title, ed?.startAt, ed?.timezone, ed?.city, venueName, i.language, market, search]);
  return { active, failed, props };
}
