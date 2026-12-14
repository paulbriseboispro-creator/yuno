/**
 * Pros › Plans 3D (`/admin/pros/plans-3d`), écran a1 de la maquette validée, reproduit tel quel : titre « Plans 3D »
 * (le fil d'Ariane « Pros › » est celui de la barre du haut), filtres « Tout · 4 », « À contacter · 2 »…, tableau
 * Club / Demande / Contact / Plan 2D / État / Attente / 3D en ligne. Ajouts du lot, sous le tableau : les plans 3D livrés
 * sans demande et l'interrupteur général. Les organisateurs (D7) ont leurs lignes, dites « Organisateur ».
 * Une ligne ouvre la demande (`?open=<id>`, lien des alertes) ; `?package=<id>` (alerte de coupure) ouvre la demande du
 * paquet, sinon le paquet seul.
 */
import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Badge, Chips, DataTable, Page, Section, Status, type ColumnDef } from '@/admin/ui';
import { fmtDate } from '@/lib/adminFormat';
import type { AdminVip3dPackageRow, AdminVip3dRequestRow } from '@/vip/plan3d/types';
import { phoneLinks } from '../accounts';
import { usePlanDrift, usePlans3dList } from './data';
import { EnabledSwitch } from './EnabledSwitch';
import { countByFilter, ddmm, filterRows, onlineState, readFilter, REQUEST_FILTERS, REQUEST_TONE, waitingSince, waitShort } from './model';
import { PackageView, RequestView } from './RequestView';
import { useP3dWords } from './words';

export default function Plans3dPage() {
  const [sp] = useSearchParams();
  const open = sp.get('open');
  const pkg = sp.get('package');
  if (open) return <RequestView id={open} />;
  if (pkg) return <PackageView id={pkg} />;
  return <Plans3dList />;
}

function Plans3dList() {
  const { t, lang, state, online } = useP3dWords();
  const [sp, setSp] = useSearchParams();
  const q = usePlans3dList();
  const driftQ = usePlanDrift();
  const drift = useMemo(() => driftQ.data ?? {}, [driftQ.data]);
  const filter = readFilter(sp.get('f'));
  const all = useMemo(() => q.data?.requests ?? [], [q.data]);
  const counts = countByFilter(all);
  const rows = filterRows(all, filter);
  // Pourquoi un paquet est hors ligne : la liste des demandes ne porte que l'état du paquet, la raison est sur le paquet.
  const reasonOf = useMemo(() => {
    const m = new Map<string, AdminVip3dPackageRow>();
    for (const p of q.data?.packages ?? []) if (p.status === 'outdated' || p.status === 'active') m.set(p.account.key, p);
    return m;
  }, [q.data]);
  const loose = (q.data?.packages ?? []).filter((p) => !p.request_id && p.status !== 'checked');

  const setFilter = (v: string) => {
    const next = new URLSearchParams(sp);
    if (v === 'all') next.delete('f'); else next.set('f', v);
    setSp(next);
  };
  const openRow = (id: string) => {
    const next = new URLSearchParams(sp);
    next.set('open', id);
    setSp(next);
  };

  const columns = useMemo<ColumnDef<AdminVip3dRequestRow, unknown>[]>(() => [
    {
      id: 'pro', header: t('adm.p3d.col.club'), accessorFn: (r) => r.account.name ?? '',
      cell: ({ row: { original: r } }) => (
        <div className="min-w-0">
          <div className="a-t1 truncate font-semibold">{r.account.name ?? '—'}</div>
          <div className="a-t3 truncate text-[12px]">
            {[r.account.city, r.account.scope === 'organizer' ? t('adm.p3d.scope.organizer') : null].filter(Boolean).join(' · ') || '—'}
          </div>
        </div>
      ),
    },
    { id: 'kind', header: t('adm.p3d.col.kind'), accessorKey: 'kind', cell: ({ row: { original: r } }) => t(`adm.p3d.kind.${r.kind}`) },
    {
      id: 'contact', header: t('adm.p3d.col.contact'), accessorFn: (r) => `${r.contact_name} ${r.contact_phone ?? ''} ${r.contact_email ?? ''}`,
      cell: ({ row: { original: r } }) => {
        const ph = phoneLinks(r.contact_phone);
        return (
          <div className="min-w-0">
            <div className="truncate">{r.contact_name}</div>
            <div className="a-t3 truncate text-[12px]">
              {r.contact_phone ?? r.contact_email ?? '—'}
              {ph && <> · <a className="hover:underline" href={ph.wa} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>{t('adm.p3d.whatsapp')}</a></>}
            </div>
          </div>
        );
      },
    },
    {
      id: 'plan', header: t('adm.p3d.col.plan'), accessorFn: (r) => r.plan.tables,
      cell: ({ row: { original: r } }) => (
        <div className="min-w-0">
          <div>{t('adm.p3d.plan.line', { n: r.plan.tables, date: ddmm(r.created_at) })}</div>
          {drift[r.id]?.changed && <div className="mt-1"><Badge tone="warning">{t('adm.p3d.plan.changed')}</Badge></div>}
        </div>
      ),
    },
    {
      id: 'state', header: t('adm.p3d.col.state'), accessorKey: 'status',
      cell: ({ row: { original: r } }) => <Status tone={REQUEST_TONE[r.status]} strong>{state(r.status)}</Status>,
    },
    {
      id: 'wait', header: t('adm.p3d.col.wait'), accessorFn: (r) => (waitingSince(r) ? -new Date(r.created_at).getTime() : 0),
      cell: ({ row: { original: r } }) => {
        const since = waitingSince(r);
        return since ? <span title={fmtDate(since, lang, 'datetime')}>{waitShort(since, lang)}</span> : <span>—</span>;
      },
    },
    {
      id: 'online', header: t('adm.p3d.col.online'), accessorFn: (r) => r.package_status ?? '',
      cell: ({ row: { original: r } }) => online(onlineState(r.package_status, reasonOf.get(r.account.key)?.disabled_reason)),
    },
  ], [t, lang, state, online, drift, reasonOf]);

  return (
    <Page title={t('adm.p3d.title')}>
      <Chips<(typeof REQUEST_FILTERS)[number]>
        label={t('adm.p3d.f.label')}
        value={filter}
        onChange={setFilter}
        options={REQUEST_FILTERS
          .filter((f) => f !== 'refused' || counts.refused > 0)
          .map((f) => ({ value: f, label: counts[f] || f === 'all' ? `${t(`adm.p3d.f.${f}`)} · ${counts[f]}` : t(`adm.p3d.f.${f}`) }))}
      />
      <DataTable
        data={rows}
        columns={columns}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => void q.refetch()}
        getRowId={(r) => r.id}
        onRowClick={(r) => openRow(r.id)}
        empty={filter === 'all'
          ? { title: t('adm.p3d.empty.title'), body: t('adm.p3d.empty.body') }
          : { title: t('adm.p3d.empty.filter') }}
      />
      {loose.length > 0 && (
        <Section title={t('adm.p3d.loose.title')} description={t('adm.p3d.loose.hint')}>
          <ul className="flex flex-col border-y">
            {loose.map((p) => (
              <li key={p.id} className="flex items-center gap-3 border-b py-2.5 last:border-b-0 text-[13px]">
                <Link className="a-t1 min-w-0 flex-1 truncate font-medium hover:underline" to={`?package=${encodeURIComponent(p.id)}`}>
                  {p.account.name ?? '—'}<span className="a-t3 font-normal"> · {p.account.city ?? t(`adm.p3d.scope.${p.account.scope}`)}</span>
                </Link>
                <span className="a-t3 text-[12px]">{t('adm.p3d.plan.tables', { n: p.plan.tables })}</span>
                <span>{online(onlineState(p.status, p.disabled_reason))}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title={t('adm.p3d.sw.label')} description={t('adm.p3d.sw.hint')}>
        <EnabledSwitch enabled={q.data?.enabled} loading={q.isLoading} />
      </Section>
    </Page>
  );
}
