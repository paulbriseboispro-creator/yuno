/**
 * Sélecteur de soirée des pages VIP (maquette : pastille « House Of Love  sam. 13 déc. · 23:30 ▾ »). La liste : à venir
 * et en cours d'abord (la plus proche en haut), puis les passées derrière « Voir les soirées passées ».
 */
import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { eventEnd, type VipEventOption } from '../lib/hooks';

function useEventDate() {
  const { language } = useLanguage();
  const locale = language === 'fr' ? 'fr-FR' : language === 'es' ? 'es-ES' : 'en-GB';
  return (iso: string) => {
    const d = new Date(iso);
    const day = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short' }).format(d);
    const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(d);
    return `${day} · ${time}`;
  };
}

export function VipEventPicker({ events, value, onChange }: { events: VipEventOption[]; value: string | null; onChange: (id: string) => void }) {
  const { t } = useLanguage();
  const fmt = useEventDate();
  const [open, setOpen] = useState(false);
  const [showPast, setShowPast] = useState(false);
  const now = Date.now();
  const { upcoming, past } = useMemo(() => {
    const up = events.filter((e) => eventEnd(e) >= now).sort((a, b) => a.startAt.localeCompare(b.startAt));
    const pa = events.filter((e) => eventEnd(e) < now).sort((a, b) => b.startAt.localeCompare(a.startAt));
    return { upcoming: up, past: pa };
  }, [events, now]);
  const current = events.find((e) => e.id === value);
  const pastVisible = showPast || past.some((e) => e.id === value);

  const row = (e: VipEventOption) => {
    const live = new Date(e.startAt).getTime() - 6 * 3600_000 <= now && eventEnd(e) >= now;
    const active = e.id === value;
    return (
      <button key={e.id} type="button" onClick={() => { onChange(e.id); setOpen(false); }}
        className="flex w-full items-center justify-between gap-3 rounded-[10px] px-3 py-2 text-left transition-colors"
        style={{ background: active ? 'rgb(var(--ink)/0.08)' : 'transparent' }}>
        <span className="min-w-0">
          <span className="block truncate text-[13.5px] font-semibold" style={{ color: 'rgb(var(--ink)/0.95)' }}>{e.title}</span>
          <span className="block text-[12px]" style={{ color: 'rgb(var(--ink)/0.5)' }}>{fmt(e.startAt)}</span>
        </span>
        {live && <span className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: 'rgba(34,197,94,0.14)', color: 'var(--acc-34d399)' }}>{t('vip.picker.live')}</span>}
      </button>
    );
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={t('vip.picker.label')}
          className="inline-flex h-9 max-w-[320px] items-center gap-2 rounded-full px-3.5 text-[13.5px]"
          style={{ background: 'rgb(var(--ink)/0.05)', border: '1px solid rgb(var(--ink)/0.1)', color: 'rgb(var(--ink)/0.95)' }}>
          <span className="truncate font-semibold">{current?.title ?? t('vip.picker.label')}</span>
          {current && <span className="hidden shrink-0 sm:inline" style={{ color: 'rgb(var(--ink)/0.55)' }}>{fmt(current.startAt)}</span>}
          <ChevronDown className="h-4 w-4 shrink-0" style={{ color: 'rgb(var(--ink)/0.5)' }} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[320px] p-1.5">
        <div className="max-h-[360px] overflow-y-auto">
          {upcoming.length > 0 && <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.07em]" style={{ color: 'rgb(var(--ink)/0.4)' }}>{t('vip.picker.upcoming')}</p>}
          {upcoming.map(row)}
          {past.length > 0 && (pastVisible ? (
            <>
              <p className="px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-[0.07em]" style={{ color: 'rgb(var(--ink)/0.4)' }}>{t('vip.picker.past')}</p>
              {past.map(row)}
            </>
          ) : (
            <button type="button" onClick={() => setShowPast(true)} className="mt-1 w-full rounded-[10px] px-3 py-2 text-left text-[12.5px] font-medium" style={{ color: 'rgb(var(--ink)/0.6)' }}>
              {t('vip.picker.showPast')} ({past.length})
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
