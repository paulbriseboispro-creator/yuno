/** Colonne « En direct » : serveurs en service, fil d'activité filtrable par serveur et par table. */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLanguage } from '@/contexts/LanguageContext';
import { useNumberFormat } from '@/components/analytics/kitFormat';
import type { VipActivity, VipTonight } from '../lib/types';
import { fill, fmtClock, orderSummary } from './format';
import { feedActors, feedTables, filterFeed, sortFeed, type FeedFilter, type HostRow } from './rules';
import { INK } from './tokens';
import { Chip, Dot, SectionTitle } from './ui';
import { VIP_STATE_COLORS } from '../lib/states';

/** Ce que dit une ligne du fil : le geste, la commande quand il y en a une, le montant seulement pour qui voit l'argent. */
function lineOf(a: VipActivity, data: VipTonight, t: (k: string) => string, eur: (n: number) => string): string {
  const key = `vip.tonight.fk.${a.kind}`;
  const verb = t(key) !== key ? t(key) : a.kind;
  const order = a.order_id ? data.orders.find((o) => o.id === a.order_id) : undefined;
  const bits = [verb];
  if (order) bits[0] = `${verb} : ${orderSummary(order)}`;
  const total = (a.detail as { total?: number }).total;
  if (data.money_visible && typeof total === 'number' && (a.kind === 'order_delivered' || a.kind === 'order_accepted')) bits.push(eur(total));
  const preorders = (a.detail as { preorders?: number }).preorders;
  if (a.kind === 'installed' && preorders) bits.push(fill(t(preorders === 1 ? 'vip.tonight.fk.preordersOne' : 'vip.tonight.fk.preorders'), { n: preorders }));
  return bits.join(' · ');
}

export function TonightFeed({ data, hosts, hostsLoading, staffHref, onOpenTable, categoryNames, now }: {
  data: VipTonight;
  hosts: HostRow[];
  hostsLoading: boolean;
  staffHref: string;
  onOpenTable: (tableId: string) => void;
  categoryNames: Map<string, string>;
  now: number;
}) {
  const { t, language } = useLanguage();
  const { eur } = useNumberFormat();
  const [filter, setFilter] = useState<FeedFilter>({ actor: null, table: null });
  const tz = data.event.timezone;
  const k = (s: string) => t(`vip.tonight.feed.${s}`);

  const all = useMemo(() => sortFeed(data.activity), [data.activity]);
  const actors = useMemo(() => feedActors(all), [all]);
  const tables = useMemo(() => feedTables(all), [all]);
  const rows = useMemo(() => filterFeed(all, filter), [all, filter]);
  const activeCount = hosts.filter((h) => h.active).length;
  const door = all.find((a) => a.actor_role === 'door');

  return (
    <div className="space-y-4">
      <div>
        <SectionTitle right={<span style={{ color: activeCount ? VIP_STATE_COLORS.seated : INK(0.45) }}>● {activeCount ? fill(k(activeCount === 1 ? 'hostsOne' : 'hostsMany'), { n: activeCount }) : k('hostsNone')}</span>}>{k('title')}</SectionTitle>
        <div className="flex flex-wrap gap-1.5">
          {hosts.map((h) => (
            <Chip key={h.userId} title={h.zoneIds.length ? h.zoneIds.map((z) => categoryNames.get(z) ?? '').filter(Boolean).join(', ') : undefined}>
              <Dot color={h.active ? VIP_STATE_COLORS.seated : INK(0.3)} />
              <span className="ml-1.5">{h.name ?? k('host')}{h.zoneIds.length ? ` · ${h.zoneIds.map((z) => categoryNames.get(z) ?? '').filter(Boolean).join(', ')}` : ''}</span>
            </Chip>
          ))}
          {door && <Chip><Dot color={INK(0.3)} /><span className="ml-1.5">{fill(k('door'), { time: fmtClock(door.created_at, language, tz) })}</span></Chip>}
          {!hostsLoading && hosts.length === 0 && <span className="text-[12.5px]" style={{ color: INK(0.5) }}>{k('noHosts')}</span>}
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[12px]" style={{ color: INK(0.5) }}>
          <span>{k('activeHint')}</span>
          <Link to={staffHref} className="font-semibold underline-offset-4 hover:underline" style={{ color: INK(0.85) }}>{k('invite')} →</Link>
        </div>
      </div>

      <div>
        <SectionTitle>{k('live')}</SectionTitle>
        {(actors.length > 1 || tables.length > 1) && (
          <div className="mb-3 space-y-1.5">
            <div className="flex flex-wrap gap-1.5">
              <Chip active={!filter.actor} onClick={() => setFilter((f) => ({ ...f, actor: null }))}>{k('everyone')}</Chip>
              {actors.map((a) => (
                <Chip key={a.key} active={filter.actor === a.key} onClick={() => setFilter((f) => ({ ...f, actor: f.actor === a.key ? null : a.key }))}>
                  {a.name ?? t(`vip.tonight.role.${a.role}`)}
                </Chip>
              ))}
            </div>
            {tables.length > 1 && (
              <select aria-label={k('byTable')} value={filter.table ?? ''} onChange={(e) => setFilter((f) => ({ ...f, table: e.target.value || null }))}
                className="h-9 rounded-[10px] px-2.5 text-[13px]" style={{ background: INK(0.05), border: `1px solid ${INK(0.1)}`, color: INK(0.9) }}>
                <option value="">{k('allTables')}</option>
                {tables.map((x) => <option key={x.id} value={x.id}>{fill(k('tableN'), { n: x.label })}</option>)}
              </select>
            )}
          </div>
        )}
        {rows.length === 0 ? (
          <p className="text-[13px]" style={{ color: INK(0.5) }}>{all.length === 0 ? k('empty') : k('emptyFiltered')}</p>
        ) : (
          <div>
            {rows.map((a) => (
              <button key={a.id} type="button" disabled={!a.table_id} onClick={() => a.table_id && onOpenTable(a.table_id)}
                className="block w-full py-2.5 text-left" style={{ borderTop: `1px solid ${INK(0.07)}` }}>
                <div className="text-[12px]" style={{ color: INK(0.5) }}>
                  {fmtClock(a.created_at, language, tz)} · {a.actor_name && a.actor_role !== 'client' ? a.actor_name : t(`vip.tonight.role.${a.actor_role}`)}
                  {a.table_label ? ` · ${fill(k('tableN'), { n: a.table_label })}` : ''}
                  <span className="sr-only"> {Math.max(0, Math.floor((now - new Date(a.created_at).getTime()) / 60000))} min</span>
                </div>
                <div className="mt-0.5 text-[13.5px]" style={{ color: INK(0.9) }}>
                  {a.guest_name && <b className="font-semibold">{a.guest_name} · </b>}{lineOf(a, data, t, eur)}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
