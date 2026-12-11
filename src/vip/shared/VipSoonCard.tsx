/**
 * Encart des coquilles tant que la session de la page ne l'a pas remplie : dit que la page arrive et mène à
 * l'ancienne page qui répond aujourd'hui (aucun cul-de-sac). À RETIRER par chaque session quand sa page est faite.
 */
import { Link } from 'react-router-dom';
import { Construction } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { vipLegacyHref, type VipPage } from '../lib/routes';
import type { VipScope } from '../lib/types';

export function VipSoonCard({ prefix, page }: { prefix: VipScope['prefix']; page: VipPage }) {
  const { t } = useLanguage();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] px-5 py-4"
      style={{ background: 'var(--sf-0a0a0c)', border: '1px dashed rgb(var(--ink)/0.16)' }}>
      <div className="flex items-center gap-3">
        <Construction className="h-5 w-5 shrink-0" style={{ color: 'rgb(var(--ink)/0.5)' }} />
        <p className="text-[13.5px]" style={{ color: 'rgb(var(--ink)/0.7)' }}>{t('vip.page.soon')}</p>
      </div>
      <Link to={vipLegacyHref(prefix, page)} className="text-[13px] font-semibold underline-offset-4 hover:underline" style={{ color: 'rgb(var(--ink)/0.9)' }}>
        {t('vip.page.legacyLink')} →
      </Link>
    </div>
  );
}
