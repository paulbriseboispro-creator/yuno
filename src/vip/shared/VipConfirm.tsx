/**
 * DOUBLE VALIDATION avec résumé (règle de Paul du 09/12) — la seule façon de confirmer un geste important dans la
 * refonte VIP : placer, installer, ouvrir une table sans réservation, déplacer, accepter / refuser une commande, livrer
 * (entre au compte), clore une table, encaisser, marquer absent, annuler. Feuille du bas sur téléphone, fenêtre sur
 * ordinateur. Jamais `window.confirm`.
 *
 *   <VipConfirm open={open} onOpenChange={setOpen}
 *     title="Installer Thomas S. à la U1"
 *     summary={[{ label: 'Client', value: 'Thomas S. · 8 pers.' }, { label: 'Table', value: 'U1 · Ultra VIP' }]}
 *     changes={['Le code de table est créé', 'La précommande passe « à livrer »']}
 *     confirmLabel="Installer" onConfirm={() => vipGestures.install(id, table)} />
 *
 * `onConfirm` peut lever : l'erreur s'affiche dans la feuille (message traduit si c'est une VipRpcError), la feuille
 * reste ouverte. Elle se ferme d'elle-même quand la promesse aboutit.
 */
import { useState, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { useIsMobile } from '@/hooks/use-mobile';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from '@/components/ui/drawer';
import { VipRpcError } from '../lib/rpc';

export interface VipConfirmRow {
  label: string;
  value: ReactNode;
  /** `strong` = montant ou valeur à lire d'abord. */
  tone?: 'default' | 'strong' | 'warn';
}

export interface VipConfirmProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Une phrase sous le titre (facultative). */
  description?: string;
  /** Qui, quelle table, quoi, quel montant. */
  summary: VipConfirmRow[];
  /** Ce que ça change, une ligne chacun. */
  changes?: string[];
  confirmLabel: string;
  cancelLabel?: string;
  /** `danger` = annuler, absent, refuser (bouton rouge plein) ; `default` = geste courant. */
  tone?: 'default' | 'danger';
  /** Contenu libre entre le résumé et les boutons (choix « surclassement offert / différence », motif…). */
  children?: ReactNode;
  /** Désactive le bouton tant qu'un choix manque. */
  confirmDisabled?: boolean;
  onConfirm: () => Promise<unknown> | unknown;
}

export function VipConfirm(props: VipConfirmProps) {
  const isMobile = useIsMobile();
  const { open, onOpenChange, title, description } = props;
  if (isMobile) {
    return (
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerContent className="max-h-[92vh]">
          <div className="mx-auto w-full max-w-md overflow-y-auto px-4 pb-6 pt-2">
            <DrawerTitle className="text-[18px] font-semibold leading-tight">{title}</DrawerTitle>
            {description ? <DrawerDescription className="mt-1 text-[13px]">{description}</DrawerDescription> : <DrawerDescription className="sr-only">{title}</DrawerDescription>}
            <ConfirmBody {...props} />
          </div>
        </DrawerContent>
      </Drawer>
    );
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogTitle className="text-[18px] font-semibold leading-tight">{title}</DialogTitle>
        {description ? <DialogDescription className="text-[13px]">{description}</DialogDescription> : <DialogDescription className="sr-only">{title}</DialogDescription>}
        <ConfirmBody {...props} />
      </DialogContent>
    </Dialog>
  );
}

function ConfirmBody({ summary, changes, confirmLabel, cancelLabel, tone = 'default', children, confirmDisabled, onConfirm, onOpenChange }: VipConfirmProps) {
  const { t } = useLanguage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof VipRpcError ? t(e.i18nKey) : t('vip.err.generic'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-4 space-y-4">
      <dl className="overflow-hidden rounded-[14px]" style={{ background: 'rgb(var(--ink)/0.035)', border: '1px solid rgb(var(--ink)/0.08)' }}>
        {summary.map((row, i) => (
          <div key={i} className="flex items-baseline justify-between gap-4 px-3.5 py-2.5"
            style={{ borderTop: i ? '1px solid rgb(var(--ink)/0.06)' : undefined }}>
            <dt className="shrink-0 text-[12.5px]" style={{ color: 'rgb(var(--ink)/0.5)' }}>{row.label}</dt>
            <dd className="min-w-0 text-right"
              style={{
                color: row.tone === 'warn' ? 'var(--acc-fbbf24)' : 'rgb(var(--ink)/0.95)',
                fontSize: row.tone === 'strong' ? 17 : 14, fontWeight: row.tone === 'strong' ? 700 : 600,
              }}>{row.value}</dd>
          </div>
        ))}
      </dl>

      {changes && changes.length > 0 && (
        <div>
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.07em]" style={{ color: 'rgb(var(--ink)/0.4)' }}>{t('vip.confirm.changes')}</p>
          <ul className="space-y-1">
            {changes.map((c, i) => (
              <li key={i} className="flex gap-2 text-[13px]" style={{ color: 'rgb(var(--ink)/0.75)' }}>
                <span aria-hidden className="mt-[7px] h-1 w-1 shrink-0 rounded-full" style={{ background: 'rgb(var(--ink)/0.5)' }} />{c}
              </li>
            ))}
          </ul>
        </div>
      )}

      {children}

      {error && (
        <div role="alert" className="rounded-[12px] px-3 py-2 text-[13px]" style={{ background: 'rgba(232,25,44,0.1)', color: 'var(--acc-ff5c63)', border: '1px solid rgba(232,25,44,0.25)' }}>
          <strong className="font-semibold">{t('vip.confirm.failed')}</strong> · {error}
        </div>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={() => onOpenChange(false)} disabled={busy}
          className="h-11 rounded-[12px] px-4 text-[14px] font-semibold sm:h-10"
          style={{ background: 'rgb(var(--ink)/0.06)', color: 'rgb(var(--ink)/0.9)', border: '1px solid rgb(var(--ink)/0.1)' }}>
          {cancelLabel ?? t('vip.confirm.back')}
        </button>
        <button type="button" onClick={run} disabled={busy || confirmDisabled}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-[12px] px-5 text-[14px] font-semibold disabled:opacity-50 sm:h-10"
          style={tone === 'danger'
            ? { background: '#E8192C', color: '#FFFFFF' }
            : { background: 'rgb(var(--ink)/0.95)', color: 'var(--sf-0a0a0c)' }}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {busy ? t('vip.confirm.working') : confirmLabel}
        </button>
      </div>
    </div>
  );
}
