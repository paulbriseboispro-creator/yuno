import { useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { useLanguage } from '@/contexts/LanguageContext';
import { T1, T2 } from '@/components/org-ui';
import { INNER } from './ui';

/** Le lien de la page publique (bio Instagram / TikTok) : affichage, copie, ouverture. Non suivi. */
export function PageLinkRow({ url }: { url: string }) {
  const { t } = useLanguage();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast.success(t('tlink.copied'));
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error(t('tlink.copyError'));
    }
  };
  return (
    <div className="flex items-center gap-2 px-3.5 py-2.5" style={INNER}>
      <span className="min-w-0 flex-1 truncate text-[13px]" style={{ color: T1 }}>{url.replace(/^https?:\/\//, '')}</span>
      <button type="button" onClick={copy} className="inline-flex items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-[12.5px] font-semibold"
        style={{ border: '1px solid rgb(var(--ink)/0.12)', background: 'rgb(var(--ink)/0.04)', color: T1 }}>
        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{t('tlink.copy')}
      </button>
      <a href={url} target="_blank" rel="noreferrer" title={t('tlink.open')} className="rounded-md p-1.5" style={{ color: T2 }}>
        <ExternalLink className="h-4 w-4" />
      </a>
    </div>
  );
}
