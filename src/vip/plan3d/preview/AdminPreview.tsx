/**
 * Aperçu client d'un paquet 3D pour l'admin (`src/admin/pros/plans3d/Delivery.tsx`, contrat du lot D : export par
 * défaut `({ vip3d, onClose })`, chargé à la demande). Il réutilise le lanceur de la Console (lot C,
 * `console/Vip3dPreviewLauncher.tsx`) : même calque, rien de réservable, choisir une table referme l'aperçu.
 *
 * Catégories et formules : celles des zones citées par les tables du plan (`plan_tables[].zone_id`), lues comme la page
 * Billets (`table_zones`, `table_packs` actives). Aucune table n'est prise : c'est un aperçu.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useLanguage, useLocaleSection } from '@/contexts/LanguageContext';
import { Vip3dPreviewLauncher } from '../console/Vip3dPreviewLauncher';
import type { PageTablesInput } from '../model';
import { adminPageInput, type PackRow, type ZoneRow } from './pageInput';
import type { EventVip3d } from '../types';

export default function AdminPreview({ vip3d, onClose }: { vip3d: EventVip3d; onClose: () => void }) {
  const ready = useLocaleSection('vip');
  const { t } = useLanguage();
  const zoneIds = useMemo(() => [...new Set(vip3d.plan_tables.map((x) => x.zone_id).filter((x): x is string => !!x))], [vip3d]);
  const [page, setPage] = useState<PageTablesInput | null>(null);
  // L'écran appelant passe une fonction neuve à chaque rendu : on garde la dernière, sans relancer la lecture.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    let off = false;
    if (!zoneIds.length) { closeRef.current(); return; }
    void Promise.all([
      supabase.from('table_zones').select('id, name, color, position').in('id', zoneIds),
      supabase.from('table_packs').select('id, zone_id, name, base_price, base_capacity, max_extra_persons, deposit, deposit_type, payment_mode, tables_count, limit_tables')
        .in('zone_id', zoneIds).eq('is_active', true),
    ]).then(([z, p]) => {
      if (off) return;
      if (z.error || p.error) { closeRef.current(); return; }
      setPage(adminPageInput((z.data ?? []) as ZoneRow[], (p.data ?? []) as PackRow[]));
    });
    return () => { off = true; };
  }, [zoneIds]);
  if (!ready || !page) return null;
  return (
    <Vip3dPreviewLauncher
      vip3d={vip3d}
      page={page}
      title={t('vip.res3d.preview.title')}
      subtitle={t('vip.plan3d.preview.subtitle')}
      choseText={t('vip.res3d.preview.chose')}
      autoOpen
      onClosed={() => closeRef.current()}
      source="admin"
    />
  );
}
