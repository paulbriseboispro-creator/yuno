import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useLanguage } from '@/contexts/LanguageContext';
import { translate } from '@/i18n/orgTranslate';
import { supabase } from '@/integrations/supabase/client';
import { OrgButton, T1, T2, T3, BORDER, INNER_BG } from '@/components/org-ui';

/**
 * IBAN pour les règlements collab HORS Stripe : quand un contrat de
 * collaboration partage les tables sur le TOTAL dépensé de la soirée, le club
 * règle le complément de fin de soirée par virement SEPA direct. Cet IBAN vit
 * dans organizer_payout_details (table dédiée, jamais lisible publiquement —
 * le club ne le voit qu'au moment de régler, via le lot de règlement).
 * Changer d'IBAN gèle les règlements 24 h (anti-fraude, comme les promoteurs).
 * Une session d'accès assisté est refusée côté base : l'enregistrement échoue.
 *
 * Déplacé tel quel depuis OrgAppPayments ; il vit désormais dans un dépliant
 * de la page Paiements, dont le titre tient lieu d'en-tête.
 */
export function CollabIbanCard({ userId }: { userId?: string }) {
  const { language } = useLanguage();
  const t = (fr: string, en: string, es?: string) => translate(language, fr, en, es);
  const [iban, setIban] = useState('');
  const [bic, setBic] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    (async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data } = await (supabase as any)
        .from('organizer_payout_details')
        .select('iban, bic')
        .eq('user_id', userId)
        .maybeSingle();
      if (!active) return;
      setIban((data?.iban as string | null) ?? '');
      setBic((data?.bic as string | null) ?? '');
      setLoaded(true);
    })();
    return () => { active = false; };
  }, [userId]);

  const save = async () => {
    if (!userId || saving) return;
    const cleaned = iban.replace(/\s+/g, '').toUpperCase();
    if (cleaned && cleaned.length < 8) {
      toast.error(t('IBAN trop court', 'IBAN too short', 'IBAN demasiado corto'));
      return;
    }
    setSaving(true);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any)
        .from('organizer_payout_details')
        .upsert({ user_id: userId, iban: cleaned || null, bic: bic.trim().toUpperCase() || null }, { onConflict: 'user_id' });
      if (error) throw error;
      toast.success(t('Coordonnées enregistrées', 'Bank details saved', 'Datos bancarios guardados'));
    } catch {
      toast.error(t('Erreur d\'enregistrement', 'Save failed', 'Error al guardar'));
    } finally {
      setSaving(false);
    }
  };

  const inputStyle = { padding: '10px 12px', borderRadius: 12, fontSize: 13, background: INNER_BG, border: `1px solid ${BORDER}`, color: T1, outline: 'none' };

  return (
    <div>
      <p className="mb-3" style={{ color: T2, fontSize: 12, lineHeight: 1.5 }}>
        {t(
          "Utilisé quand un contrat de collaboration vous doit un virement de fin de soirée : barème sur le CA de la soirée (la part qui dépasse les ventes Yuno retenues) ou tables partagées sur le total dépensé. Le club ne voit cet IBAN qu'au moment de régler.",
          'Used when a collaboration contract owes you an end-of-night bank transfer: tiers on the night\'s revenue (the share beyond the held Yuno sales) or tables split on total spend. The club only sees this IBAN when settling.',
          'Se usa cuando un contrato de colaboración le debe una transferencia de fin de noche: escala sobre la facturación de la noche (la parte que supera las ventas Yuno retenidas) o mesas repartidas sobre el gasto total. El club solo ve este IBAN al liquidar.',
        )}
      </p>
      <div className="space-y-2">
        <input
          value={iban}
          onChange={(e) => setIban(e.target.value)}
          placeholder="FR76 3000 4000 0312 3456 7890 143"
          autoComplete="off"
          aria-label="IBAN"
          className="w-full font-mono"
          style={inputStyle}
        />
        <input
          value={bic}
          onChange={(e) => setBic(e.target.value)}
          placeholder={t('BIC (facultatif)', 'BIC (optional)', 'BIC (opcional)')}
          autoComplete="off"
          aria-label="BIC"
          className="w-full font-mono"
          style={inputStyle}
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p style={{ color: T3, fontSize: 10.5 }}>
            {t('Tout changement d\'IBAN gèle les règlements 24 h (anti-fraude).', 'Any IBAN change freezes settlements for 24h (anti-fraud).', 'Cualquier cambio de IBAN congela las liquidaciones 24 h (antifraude).')}
          </p>
          <OrgButton variant="primary" size="sm" onClick={save} disabled={!loaded || saving}>
            {saving ? t('Enregistrement…', 'Saving…', 'Guardando…') : t('Enregistrer', 'Save', 'Guardar')}
          </OrgButton>
        </div>
      </div>
    </div>
  );
}
