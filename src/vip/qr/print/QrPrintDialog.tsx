/**
 * « Imprimer les QR des tables » — bouton + fenêtre de la page Plan de salle (maquette : action d'en-tête du Plan).
 * Crée (une fois, jamais changés : un QR imprimé reste bon) un QR par table du plan de la portée, puis livre : feuille A4
 * prête à découper, une page par table, ou un dossier zippé de PNG. Livraison par `deliverDocument`.
 * Club : QR permanents. Organisateur sans club : ses tables changent d'identifiant d'une soirée à l'autre, les QR valent
 * pour CETTE soirée (dit à l'écran).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FileArchive, FileText, Layers, Loader2, QrCode } from 'lucide-react';
import { toast } from 'sonner';
import { useLanguage, useLocaleSection } from '@/contexts/LanguageContext';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { deliverDocument } from '@/lib/generateDocuments';
import { vipRpc, VipRpcError } from '../../lib/rpc';
import { useVipZones } from '../../lib/hooks';
import type { VipScope } from '../../lib/types';
import { makeQrT } from '../qrText';
import { cardPng, pagesPdf, parseQrCards, qrAddress, qrDataUrl, sheetPdf, zipOfPngs, type QrCard } from './cards';

interface Props {
  scope: VipScope;
  /** Soirée choisie (Console Organisateur : le plan vit sur la soirée). Absente au club : plan permanent du club. */
  eventId: string | null;
  className?: string;
}

type Kind = 'sheet' | 'pages' | 'zip';

export function VipQrPrintButton({ scope, eventId, className }: Props) {
  const ready = useLocaleSection('vip');
  const { t: rawT } = useLanguage();
  const t = useMemo(() => makeQrT(rawT), [rawT]);
  const [open, setOpen] = useState(false);
  if (!ready) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={className ?? 'inline-flex h-9 items-center gap-2 rounded-[10px] px-3.5 text-[13px] font-semibold'}
        style={className ? undefined : { background: 'rgb(var(--ink)/0.06)', color: 'rgb(var(--ink)/0.9)', border: '1px solid rgb(var(--ink)/0.1)' }}
      >
        <QrCode className="h-4 w-4" aria-hidden />{t('print.button')}
      </button>
      {open && <QrPrintDialog scope={scope} eventId={eventId} onClose={() => setOpen(false)} />}
    </>
  );
}

function QrPrintDialog({ scope, eventId, onClose }: Props & { onClose: () => void }) {
  const { t: rawT } = useLanguage();
  const t = useMemo(() => makeQrT(rawT), [rawT]);
  const eventScoped = scope.mode === 'organizer' || !scope.venueId;
  const eventForQr = eventScoped ? eventId : null;
  const zones = useVipZones(scope, eventForQr);
  const [cards, setCards] = useState<QrCard[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Kind | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});

  const names = useMemo(() => Object.fromEntries((zones.data ?? []).map((z) => [z.zone_id, z.name])), [zones.data]);

  const ensure = useCallback(async () => {
    setError(null);
    setCards(null);
    if (eventScoped && !eventId) { setError(t('print.needEvent')); return; }
    try {
      const raw = await vipRpc<unknown>('vip_table_qr_ensure', { p_venue_id: eventScoped ? null : scope.venueId, p_event_id: eventScoped ? eventId : null });
      setCards(parseQrCards(raw));
    } catch (e) {
      setError(e instanceof VipRpcError && e.code === 'not_allowed' ? t('print.denied') : t('print.error'));
    }
  }, [eventScoped, eventId, scope.venueId, t]);

  useEffect(() => { void ensure(); }, [ensure]);

  const named = useMemo(() => (cards ?? []).map((c) => ({ ...c, category: c.zoneId ? names[c.zoneId] ?? null : null })), [cards, names]);

  // Petites vignettes de contrôle (les vrais fichiers sont refaits en haute définition à la livraison).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const next: Record<string, string> = {};
      for (const c of named.slice(0, 60)) { next[c.token] = await qrDataUrl(c.token, 160); if (cancelled) return; }
      setThumbs(next);
    })().catch(() => undefined);
    return () => { cancelled = true; };
  }, [named]);

  const deliver = async (kind: Kind) => {
    if (busy || named.length === 0) return;
    setBusy(kind);
    try {
      const day = new Date().toISOString().slice(0, 10);
      const blob = kind === 'sheet' ? await sheetPdf(named, null) : kind === 'pages' ? await pagesPdf(named, null) : await zipOfPngs(named, null);
      const file = kind === 'zip' ? `qr-tables-${day}.zip` : kind === 'sheet' ? `qr-tables-feuille-${day}.pdf` : `qr-tables-pages-${day}.pdf`;
      const out = await deliverDocument(blob, file, t('print.title'));
      if (out === 'failed') toast.error(t('print.fail')); else if (out !== 'dismissed') toast.success(t('print.done'));
    } catch {
      toast.error(t('print.fail'));
    } finally {
      setBusy(null);
    }
  };

  const one = async (c: QrCard) => {
    try {
      await deliverDocument(await cardPng(c, null), `table-${c.label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`, t('print.table', { n: c.label }));
    } catch {
      toast.error(t('print.fail'));
    }
  };

  const copy = async (c: QrCard) => {
    try { await navigator.clipboard.writeText(qrAddress(c.token)); toast.success(t('print.copied')); } catch { toast.error(t('print.fail')); }
  };

  const Option = ({ kind, icon, title, hint }: { kind: Kind; icon: React.ReactNode; title: string; hint: string }) => (
    <button
      type="button"
      onClick={() => void deliver(kind)}
      disabled={!!busy || named.length === 0}
      className="flex w-full items-center gap-3 rounded-[14px] px-3.5 py-3 text-left disabled:opacity-50"
      style={{ background: 'rgb(var(--ink)/0.035)', border: '1px solid rgb(var(--ink)/0.08)' }}
    >
      <span className="flex h-9 w-9 flex-none items-center justify-center rounded-[10px]" style={{ background: 'rgb(var(--ink)/0.06)' }}>
        {busy === kind ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
      </span>
      <span className="min-w-0">
        <span className="block text-[14px] font-semibold">{busy === kind ? t('print.working') : title}</span>
        <span className="block text-[12px]" style={{ color: 'rgb(var(--ink)/0.5)' }}>{hint}</span>
      </span>
    </button>
  );

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogTitle className="text-[18px] font-semibold">{t('print.title')}</DialogTitle>
        <DialogDescription className="text-[13px] leading-relaxed">{eventScoped ? t('print.lead.event') : t('print.lead.club')}</DialogDescription>
        <p className="text-[12.5px] leading-relaxed" style={{ color: 'rgb(var(--ink)/0.55)' }}>{t('print.how')}</p>

        {error && <div role="alert" className="rounded-[12px] px-3 py-2 text-[13px]" style={{ background: 'rgba(232,25,44,0.1)', color: 'var(--acc-ff5c63)', border: '1px solid rgba(232,25,44,0.25)' }}>{error}</div>}
        {!error && cards === null && <div className="flex items-center gap-2 py-6 text-[13px]" style={{ color: 'rgb(var(--ink)/0.55)' }}><Loader2 className="h-4 w-4 animate-spin" />{t('print.loading')}</div>}
        {cards && cards.length === 0 && <p className="py-4 text-[13px]" style={{ color: 'rgb(var(--ink)/0.6)' }}>{t('print.empty')}</p>}

        {named.length > 0 && (
          <>
            <div className="space-y-2">
              <Option kind="sheet" icon={<FileText className="h-4 w-4" />} title={t('print.sheet')} hint={t('print.sheet.hint')} />
              <Option kind="pages" icon={<Layers className="h-4 w-4" />} title={t('print.pages')} hint={t('print.pages.hint')} />
              <Option kind="zip" icon={<FileArchive className="h-4 w-4" />} title={t('print.zip')} hint={t('print.zip.hint')} />
            </div>
            <div>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.07em]" style={{ color: 'rgb(var(--ink)/0.4)' }}>{named.length === 1 ? t('print.count.one') : t('print.count', { n: named.length })}</p>
              <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {named.map((c) => (
                  <li key={c.token} className="flex items-center gap-2.5 rounded-[12px] px-2.5 py-2" style={{ background: 'rgb(var(--ink)/0.035)', border: '1px solid rgb(var(--ink)/0.08)' }}>
                    <span className="flex h-12 w-12 flex-none items-center justify-center overflow-hidden rounded-md bg-white">
                      {thumbs[c.token] ? <img src={thumbs[c.token]} alt="" className="h-full w-full" /> : <Loader2 className="h-3.5 w-3.5 animate-spin text-black/30" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-bold">{t('print.table', { n: c.label })}</span>
                      {c.category && <span className="block truncate text-[11px]" style={{ color: 'rgb(var(--ink)/0.5)' }}>{c.category}</span>}
                    </span>
                    <button type="button" onClick={() => void one(c)} className="h-7 rounded-md px-2 text-[11px] font-semibold" style={{ background: 'rgb(var(--ink)/0.06)' }}>{t('print.png')}</button>
                    <button type="button" onClick={() => void copy(c)} className="h-7 rounded-md px-2 text-[11px] font-semibold" style={{ background: 'rgb(var(--ink)/0.06)' }}>{t('print.link')}</button>
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
