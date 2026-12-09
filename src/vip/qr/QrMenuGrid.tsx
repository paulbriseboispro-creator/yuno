/**
 * La carte du QR : le vrai design de la carte de Yuno (`VipMenuPreview` : recherche, filtres par famille, grille de deux
 * colonnes, photos 3/4). Consultation seule tant que le client n'a pas son code ; avec le code, un « + » par bouteille.
 * Aucun total n'est calculé ni montré ici : seulement le prix de chaque bouteille quand le club les montre.
 */
import { useMemo, useState } from 'react';
import { Minus, Plus, Search, Wine } from 'lucide-react';
import { bumpBottleQty } from '@/lib/tableBottles';
import { filterMenu, formatEuro, menuCategories, type Cart, type QrMenuItem } from './rules';
import type { QrT } from './qrText';

interface Props {
  t: QrT;
  language: string;
  items: QrMenuItem[];
  cart: Cart;
  /** Le client peut ajouter à son panier (code saisi, commande ouverte). */
  canOrder: boolean;
  locked?: boolean;
  onCart: (next: Cart) => void;
}

export function QrMenuGrid({ t, language, items, cart, canOrder, locked, onCart }: Props) {
  const [search, setSearch] = useState('');
  const [cat, setCat] = useState('all');
  const cats = useMemo(() => menuCategories(items), [items]);
  const groups = useMemo(() => filterMenu(items, cat, search), [items, cat, search]);
  const bump = (id: string, d: number) => onCart(bumpBottleQty(cart, id, d));

  if (items.length === 0) {
    return <p className="py-10 text-center text-[13px]" style={{ color: 'var(--tx-6a6a6e)' }}>{t('menu.empty')}</p>;
  }

  return (
    <section aria-label={t('menu.title')}>
      <div className="flex items-baseline justify-between">
        <h2 className="flex items-center gap-2 font-display text-[13px] font-bold uppercase tracking-[0.01em] text-white">
          <Wine className="h-4 w-4 text-primary" aria-hidden />{t('menu.title')}
        </h2>
        <span className="font-mono text-[10px] tracking-[0.08em]" style={{ color: 'var(--tx-7a7a7e)' }}>{t('menu.refs', { n: items.length })}</span>
      </div>

      <div className="relative mt-3">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: 'var(--tx-7a7a7e)' }} aria-hidden />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('menu.search')}
          aria-label={t('menu.search')}
          className="h-10 w-full rounded-lg border border-white/[0.08] bg-[var(--sf-1f1f22)] pl-9 pr-3 text-[14px] text-white placeholder:text-[var(--tx-5a5a5e)] focus:border-primary/50 focus:outline-none"
        />
      </div>
      <div className="mt-2.5 flex gap-1.5 overflow-x-auto pb-1" style={{ scrollbarWidth: 'none' }} role="tablist">
        {['all', ...cats].map((c) => (
          <button
            key={c}
            type="button"
            role="tab"
            aria-selected={cat === c}
            onClick={() => setCat(c)}
            className="h-8 flex-none whitespace-nowrap rounded-full px-3 text-[12px] font-medium transition-colors"
            style={cat === c ? { background: 'hsl(var(--primary))', color: 'white' } : { background: 'rgb(var(--ink)/0.06)', color: 'rgb(var(--ink)/var(--ink-a70,0.7))' }}
          >
            {t(`cat.${c}`)}
          </button>
        ))}
      </div>

      <div className="mt-4 space-y-5">
        {groups.map((g) => (
          <div key={g.category}>
            <div className="mb-2.5 font-mono text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--tx-7a7a7e)' }}>{t(`cat.${g.category}`)}</div>
            <div className="grid grid-cols-2 gap-2.5">
              {g.items.map((it) => {
                const n = cart[it.id] ?? 0;
                return (
                  <div key={it.id} className={`overflow-hidden rounded-xl border bg-white/[0.02] ${n > 0 ? 'border-primary/50' : 'border-white/[0.08]'}`}>
                    <div className="flex aspect-[3/4] items-center justify-center bg-black/40">
                      {it.image_url
                        ? <img src={it.image_url} alt="" className="h-full w-full object-contain" loading="lazy" decoding="async" />
                        : <Wine className="h-8 w-8" style={{ color: 'rgb(var(--ink)/0.18)' }} aria-hidden />}
                    </div>
                    <div className="p-2.5">
                      <div className="truncate text-[13px] font-medium text-white/90">{it.name}</div>
                      {(it.brand || it.volume_cl) && (
                        <div className="truncate text-[11px] text-white/40">{[it.brand, it.volume_cl ? `${it.volume_cl} cl` : null].filter(Boolean).join(' · ')}</div>
                      )}
                      <div className="mt-2 flex min-h-[28px] items-center justify-between gap-2">
                        <span className="text-[13px] tabular-nums text-white/80">{it.price === null ? '' : it.price === 0 ? t('price.included') : formatEuro(it.price, language)}</span>
                        {canOrder && (
                          n > 0 ? (
                            <span className="flex items-center gap-1.5">
                              <button type="button" disabled={locked} onClick={() => bump(it.id, -1)} aria-label={t('menu.minus', { name: it.name })} className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.08] active:bg-white/[0.16] disabled:opacity-40">
                                <Minus className="h-3.5 w-3.5 text-white" />
                              </button>
                              <span className="w-4 text-center text-[13px] font-bold tabular-nums text-white" aria-live="polite">{n}</span>
                              <button type="button" disabled={locked} onClick={() => bump(it.id, 1)} aria-label={t('menu.add', { name: it.name })} className="flex h-7 w-7 items-center justify-center rounded-full bg-primary active:brightness-110 disabled:opacity-40">
                                <Plus className="h-3.5 w-3.5 text-snow" />
                              </button>
                            </span>
                          ) : (
                            <button type="button" disabled={locked} onClick={() => bump(it.id, 1)} aria-label={t('menu.add', { name: it.name })} className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.08] active:bg-white/[0.16] disabled:opacity-40">
                              <Plus className="h-3.5 w-3.5 text-white" />
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
        {groups.length === 0 && <p className="py-8 text-center text-[13px]" style={{ color: 'var(--tx-6a6a6e)' }}>{t('menu.none')}</p>}
      </div>
    </section>
  );
}
