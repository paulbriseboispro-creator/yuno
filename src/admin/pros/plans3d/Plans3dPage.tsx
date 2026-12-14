/**
 * « Quels plans 3D sont demandés, et lesquels sont en ligne ? » (`/admin/pros/plans-3d`, maquette a1).
 * Une liste des demandes (clubs ET organisateurs), filtrée par état (`?f=`). Une ligne ouvre la demande (`?open=<id>`,
 * lien des alertes). `?package=<id>` (alerte de coupure sans demande) ouvre la demande du paquet, sinon le paquet seul.
 * Données : src/vip/plan3d/api.ts (`admin_vip_3d_requests`) + `admin_vip_3d_plan_drift` (plan changé depuis la demande).
 */
import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Badge, Chips, DataTable, Page, Section, Status, type ColumnDef } from '@/admin/ui';
import { fmtDate, fmtRelative } from '@/lib/adminFormat';
import type { AdminVip3dPackageRow, AdminVip3dRequestRow } from '@/vip/plan3d/types';
import { phoneLinks } from '../accounts';
import { usePlanDrift, usePlans3dList } from './data';
import { EnabledSwitch } from './EnabledSwitch';
import { countByFilter, filterRows, ONLINE_TONE, onlineState, readFilter, REQUEST_FILTERS, REQUEST_TONE, waitingSince } from './model';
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
  const drift = usePlanDrift().data ?? {};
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

  const go = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch)) { if (v == null) next.delete(k); else next.set(k, v); }
    setSp(next, { replace: false });
  };

  const columns = useMemo<ColumnDef<AdminVip3dRequestRow, unknown>[]>(() => [
    {
      id: 'pro', header: t('adm.p3d.col.pro'), accessorFn: (r) => r.account.name ?? '',
      cell: ({ row: { original: r } }) => (
        <div className="min-w-0">
          <div className="a-t1 truncate font-semibold">{r.account.name ?? '—'}</div>
          <div className="a-t3 mt-0.5 truncate text-[12px]">{[r.account.city, t(`adm.p3d.scope.${r.account.scope}`)].filter(Boolean).join(' · ')}</div>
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
            <div className="a-t1 truncate">{r.contact_name}</div>
            <div className="a-t3 mt-0.5 truncate text-[12px]">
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
          <div>{t('adm.p3d.plan.line', { n: r.plan.tables, date: fmtDate(r.created_at, lang) })}</div>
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
        return since ? <span title={fmtDate(since, lang, 'datetime')}>{fmtRelative(since, lang)}</span> : <span className="a-t3">—</span>;
      },
    },
    {
      id: 'online', header: t('adm.p3d.col.online'), accessorFn: (r) => r.package_status ?? '',
      cell: ({ row: { original: r } }) => {
        const s = onlineState(r.package_status, reasonOf.get(r.account.key)?.disabled_reason);
        return s === 'none' ? <span className="a-t3">—</span> : <Status tone={ONLINE_TONE[s]}>{online(s)}</Status>;
      },
    },
  ], [t, lang, state, online, drift, reasonOf]);

  return (
    <Page title={t('adm.p3d.title')} subtitle={t('adm.p3d.subtitle')} actions={<EnabledSwitch enabled={q.data?.enabled} loading={q.isLoading} />}>
      <Chips<(typeof REQUEST_FILTERS)[number]>
        label={t('adm.p3d.f.label')}
        value={filter}
        onChange={(v) => go({ f: v === 'all' ? null : v })}
        options={REQUEST_FILTERS
          .filter((f) => f !== 'refused' || counts.refused > 0)
          .map((f) => ({ value: f, label: t(`adm.p3d.f.${f}`), count: counts[f] || (f === 'all' ? 0 : null) }))}
      />
      <DataTable
        data={rows}
        columns={columns}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => void q.refetch()}
        getRowId={(r) => r.id}
        onRowClick={(r) => go({ open: r.id })}
        empty={filter === 'all'
          ? { title: t('adm.p3d.empty.title'), body: t('adm.p3d.empty.body') }
          : { title: t('adm.p3d.empty.filter') }}
      />
      {loose.length > 0 && (
        <Section title={t('adm.p3d.loose.title')} description={t('adm.p3d.loose.hint')}>
          <ul className="flex flex-col border-y">
            {loose.map((p) => {
              const s = onlineState(p.status, p.disabled_reason);
              return (
                <li key={p.id} className="flex items-center gap-3 border-b py-2.5 last:border-b-0">
                  <Link className="a-t1 min-w-0 flex-1 truncate font-medium hover:underline" to={`?package=${encodeURIComponent(p.id)}`}>
                    {p.account.name ?? '—'}<span className="a-t3 font-normal"> · {p.account.city ?? t(`adm.p3d.scope.${p.account.scope}`)}</span>
                  </Link>
                  <span className="a-t3 text-[12px]">{t('adm.p3d.plan.tables', { n: p.plan.tables })}</span>
                  {s !== 'none' && <Status tone={ONLINE_TONE[s]}>{online(s)}</Status>}
                </li>
              );
            })}
          </ul>
        </Section>
      )}
    </Page>
  );
}
