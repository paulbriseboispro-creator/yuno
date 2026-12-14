/**
 * Livraison d'un plan 3D (carte de droite de la maquette a2).
 *   1. Paul glisse le dossier exporté par Blender (images, vidéos, manifest.json).
 *   2. Pré-contrôle À L'ÉCRAN (`preCheck` : readManifest, numéros → ids par manifestToTableIds, checkManifest, fichiers
 *      présents, poids) : « Envoyer et contrôler » reste grisé tant qu'une ligne est rouge.
 *   3. Téléversement dans le seau `vip-3d` sous un dossier de paquet NEUF (`packageStoragePrefix`, id tiré ici),
 *      cache d'un an, jamais réécrit ; puis `registerAdminVip3dPackage` : la base contrôle et fait foi.
 *   4. Rapport ligne par ligne, « Aperçu client », « Activer » (motif) ; un paquet en ligne : « Désactiver » (motif).
 */
import { lazy, Suspense, useMemo, useRef, useState, type ComponentType, type DragEvent } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Card, ReasonDialog, Status } from '@/admin/ui';
import { CardTitle } from './CardTitle';
import { tableNumber, toPlanV2 } from '@/vip/lib/plan';
import { activateAdminVip3dPackage, disableAdminVip3dPackage, registerAdminVip3dPackage } from '@/vip/plan3d/api';
import { checksPass } from '@/vip/plan3d/manifest';
import { packageStoragePrefix, VIP_3D_BUCKET } from '@/vip/plan3d/urls';
import type { AdminVip3dRegisterResult, AdminVip3dRequestDetail, EventVip3d, Manifest3d, Vip3dCheck, Vip3dPackage } from '@/vip/plan3d/types';
import { usePlans3dRefresh } from './data';
import { canUpload, ddmm, mimeOf, PACKAGE_CACHE_SECONDS, preCheck, scopeOfKey, type LocalCheck } from './model';
import { CheckReport } from './CheckReport';
import { useP3dWords } from './words';

// ── Aperçu client : le calque du lot A, s'il est là ───────────────────────────────────────────────────────────────────
/**
 * Point d'entrée UNIQUE du calque client (lot A) pour l'admin : `src/vip/plan3d/preview/AdminPreview.tsx`, export par
 * défaut `({ vip3d, onClose })`, rien de réservable. Absent de cette branche : le glob est vide, le bouton ne s'affiche pas.
 */
const PREVIEW_ENTRY = import.meta.glob<{ default: ComponentType<{ vip3d: EventVip3d; onClose: () => void }> }>('/src/vip/plan3d/preview/AdminPreview.tsx');
const loadPreview = Object.values(PREVIEW_ENTRY)[0];
const ClientPreview = loadPreview ? lazy(loadPreview) : null;
export const HAS_CLIENT_PREVIEW = !!ClientPreview;

/** Ce que la page Billets recevrait pour ce paquet (`get_event_vip_3d`), reconstruit pour l'aperçu. */
function previewPayload(pkg: Pick<Vip3dPackage, 'id' | 'storage_prefix' | 'plan_fingerprint'> & { manifest?: Manifest3d }, layout: unknown, scope: 'venue' | 'organizer'): EventVip3d | null {
  if (!pkg.manifest) return null;
  return {
    package_id: pkg.id, scope, bucket: VIP_3D_BUCKET, storage_prefix: pkg.storage_prefix, plan_fingerprint: pkg.plan_fingerprint,
    client_picks: true, manifest: pkg.manifest,
    plan_tables: toPlanV2(layout).tables.map((x) => ({
      id: x.id, number: tableNumber(x), zone_id: x.zoneId, pack_id: x.packId ?? undefined, capacity: x.capacity, max_extra: x.maxExtraPersons,
    })),
  };
}

// ── Lecture d'un dossier déposé ───────────────────────────────────────────────────────────────────────────────────────
interface FsEntry { isFile: boolean; isDirectory: boolean; name: string; file?: (cb: (f: File) => void, err: (e: unknown) => void) => void; createReader?: () => { readEntries: (cb: (e: FsEntry[]) => void, err: (e: unknown) => void) => void } }

async function readEntry(entry: FsEntry, out: File[]): Promise<void> {
  if (entry.isFile && entry.file) {
    out.push(await new Promise<File>((res, rej) => entry.file!(res, rej)));
  } else if (entry.isDirectory && entry.createReader) {
    const reader = entry.createReader();
    // readEntries rend les fichiers par paquets : on relit jusqu'à une réponse vide.
    for (;;) {
      const batch = await new Promise<FsEntry[]>((res, rej) => reader.readEntries(res, rej));
      if (!batch.length) break;
      for (const e of batch) await readEntry(e, out);
    }
  }
}

async function filesFromDrop(e: DragEvent): Promise<{ files: File[]; folder: string }> {
  const out: File[] = [];
  let folder = '';
  const items = [...(e.dataTransfer.items ?? [])];
  const entries = items.map((it) => (it as DataTransferItem & { webkitGetAsEntry?: () => FsEntry | null }).webkitGetAsEntry?.() ?? null);
  if (entries.some(Boolean)) {
    for (const en of entries) if (en) { if (en.isDirectory && !folder) folder = en.name; await readEntry(en, out); }
  } else {
    out.push(...e.dataTransfer.files);
  }
  return { files: out, folder };
}

/** Un nom par fichier (le dernier gagne) : le paquet est plat, sans sous-dossier. Les fichiers cachés sont ignorés. */
function byBaseName(files: File[]): Map<string, File> {
  const m = new Map<string, File>();
  for (const f of files) if (!f.name.startsWith('.')) m.set(f.name, f);
  return m;
}

type Phase = { kind: 'idle' } | { kind: 'checked'; local: LocalCheck; files: Map<string, File>; folder: string }
  | { kind: 'uploading'; done: number; total: number } | { kind: 'registering' } | { kind: 'result'; res: AdminVip3dRegisterResult };

export function Delivery({ d }: { d: AdminVip3dRequestDetail }) {
  const { t, err, bytes } = useP3dWords();
  const refresh = usePlans3dRefresh();
  const input = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [over, setOver] = useState(false);
  const layout = d.live_plan?.layout ?? null;
  const fp = d.live_plan?.fingerprint;
  const planTables = useMemo(() => (layout ? toPlanV2(layout).tables.length : 0), [layout]);
  const canDeliver = d.request.status !== 'refused' && d.request.status !== 'cancelled';
  // Le paquet « courant » : le plus récent qui n'est pas retiré.
  // Un paquet coupé parce que le plan a changé est déjà dit dans la carte « Demande » (maquette a2) : rien ici.
  const current = [...d.packages].filter((p) => p.status !== 'retired').sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null;
  const shown = current && !(current.status === 'outdated' && current.disabled_reason === 'plan_changed') ? current : null;

  const take = (files: File[], folder: string) => {
    if (!layout) return;
    const map = byBaseName(files);
    const mf = map.get('manifest.json');
    const go = (text: string | null) => setPhase({
      kind: 'checked', files: map, folder: folder || files[0]?.webkitRelativePath?.split('/')[0] || '',
      local: preCheck(text, [...map.values()].map((f) => ({ name: f.name, size: f.size })), layout, fp),
    });
    if (mf) void mf.text().then(go, () => go(null)); else go(null);
  };

  const onDrop = async (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const { files, folder } = await filesFromDrop(e);
    take(files, folder);
  };

  const send = async (local: LocalCheck, files: Map<string, File>) => {
    if (!local.manifest) return;
    const packageId = crypto.randomUUID();
    const prefix = packageStoragePrefix(scopeOfKey(d.account.key), packageId);
    const list = local.upload;
    let done = 0;
    setPhase({ kind: 'uploading', done, total: list.length });
    const bucket = supabase.storage.from(VIP_3D_BUCKET);
    const queue = [...list];
    let failed: string | null = null;
    const worker = async () => {
      for (let f = queue.shift(); f && !failed; f = queue.shift()) {
        const file = files.get(f.name);
        if (!file) { failed = f.name; return; }
        const { error } = await bucket.upload(`${prefix}${f.name}`, file, {
          cacheControl: PACKAGE_CACHE_SECONDS, contentType: mimeOf(f.name, file.type), upsert: false,
        });
        if (error) { failed = f.name; return; }
        done += 1;
        setPhase({ kind: 'uploading', done, total: list.length });
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    if (failed) {
      toast.error(t('adm.p3d.up.fail', { file: failed }));
      setPhase({ kind: 'checked', local, files, folder: '' });
      return;
    }
    setPhase({ kind: 'registering' });
    try {
      const res = await registerAdminVip3dPackage({ packageId, manifest: local.manifest, requestId: d.request.id });
      if (res.ok) {
        // Le paquet enregistré devient le paquet courant : son rapport et « Activer » s'affichent en tête de la carte.
        toast.success(t('adm.p3d.up.ok'));
        await refresh();
        setPhase({ kind: 'idle' });
      } else {
        setPhase({ kind: 'result', res });
        toast.error(t('adm.p3d.up.refused'));
      }
    } catch (e) {
      toast.error(err(e));
      setPhase({ kind: 'checked', local, files, folder: '' });
    }
  };

  const report = phase.kind === 'checked' || phase.kind === 'uploading' || phase.kind === 'registering' || phase.kind === 'result';
  return (
    <Card>
      <CardTitle>{t('adm.p3d.card.delivery')}</CardTitle>
      {canDeliver && layout && (phase.kind === 'idle' || phase.kind === 'checked') && (
        <div
          role="button"
          tabIndex={0}
          onClick={() => input.current?.click()}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.current?.click(); } }}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => void onDrop(e)}
          aria-label={`${t('adm.p3d.drop.title')} (${t('adm.p3d.drop.hint')})`}
          className="a-focus a-t2 flex cursor-pointer flex-col items-center rounded-[10px] border border-dashed p-4 text-center text-[12.5px]"
          style={{ borderColor: over ? 'var(--a-accent)' : 'var(--a-border-strong)', background: over ? 'var(--a-accent-soft)' : 'var(--a-bg)' }}
        >
          <span>{t('adm.p3d.drop.title')}</span>
          <small className="a-t3 text-[11.5px]">{t('adm.p3d.drop.hint')}</small>
          <input
            ref={input} type="file" multiple hidden
            {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
            onChange={(e) => { const fs = [...(e.target.files ?? [])]; e.target.value = ''; take(fs, ''); }}
          />
        </div>
      )}
      {!canDeliver && !shown && <p className="a-t3 text-[12.5px]">{t('adm.p3d.drop.closed')}</p>}
      {canDeliver && !layout && <p className="a-t3 text-[12.5px]">{t('adm.p3d.drop.noPlan')}</p>}

      {phase.kind === 'checked' && (
        <div className="mt-3">
          <p className="a-t1 text-[12.5px] font-semibold">
            {t(phase.folder && phase.folder !== '—' ? 'adm.p3d.check.local' : 'adm.p3d.check.localFiles', { folder: phase.folder, n: phase.local.upload.length, size: bytes(phase.local.bytesTotal) })}
          </p>
          <CheckReport checks={phase.local.checks} problems={phase.local.problems} planTables={planTables}
            planDate={d.live_plan?.updated_at ?? null} weights={{ top: phase.local.topBytes, seatMax: phase.local.seatMax }} />
          <div className="mt-3 flex flex-wrap gap-1.5">
            <button type="button" className="a-btn a-btn--primary" disabled={!canUpload(phase.local)} onClick={() => void send(phase.local, phase.files)}>{t('adm.p3d.up.send')}</button>
            <button type="button" className="a-btn" onClick={() => setPhase({ kind: 'idle' })}>{t('adm.ui.cancel')}</button>
          </div>
          <p className="a-t3 mt-2 text-[12px] leading-normal">{t('adm.p3d.up.hint')}</p>
        </div>
      )}
      {phase.kind === 'uploading' && <p className="a-t2 mt-3 text-[12.5px]" role="status">{t('adm.p3d.up.sending', { done: phase.done, total: phase.total })}</p>}
      {phase.kind === 'registering' && <p className="a-t2 mt-3 text-[12.5px]" role="status">{t('adm.p3d.up.checking')}</p>}
      {phase.kind === 'result' && (
        <div className="mt-3">
          <p className="a-t1 text-[12.5px] font-semibold">{t('adm.p3d.check.server', { date: ddmm(new Date().toISOString(), true), size: bytes(phase.res.bytes_total ?? 0) })}</p>
          <CheckReport checks={phase.res.checks} planTables={planTables} planDate={d.live_plan?.updated_at ?? null} />
          <p className="mt-2 text-[12.5px]" style={{ color: 'var(--a-neg)' }}>{t('adm.p3d.up.refused')}</p>
          <div className="mt-3"><button type="button" className="a-btn" onClick={() => setPhase({ kind: 'idle' })}>{t('adm.p3d.up.reset')}</button></div>
        </div>
      )}
      {shown && !report && (
        <div className={canDeliver && layout ? 'mt-3' : ''}>
          <PackageActions pkg={shown} layout={layout} scope={d.account.scope} fingerprintDate={d.live_plan?.updated_at ?? null} planTables={planTables} showReport />
        </div>
      )}
    </Card>
  );
}

/** État d'un paquet et ses gestes : aperçu, activer / rallumer (motif), désactiver (motif). */
export function PackageActions({
  pkg, layout = null, scope = 'venue', fingerprintDate = null, planTables = 0, showReport = false, eventCuts = 0,
}: {
  pkg: Vip3dPackage & { checks?: Vip3dCheck[] };
  layout?: unknown;
  scope?: 'venue' | 'organizer';
  fingerprintDate?: string | null;
  planTables?: number;
  showReport?: boolean;
  eventCuts?: number;
}) {
  const { t, err, bytes } = useP3dWords();
  const refresh = usePlans3dRefresh();
  const [dlg, setDlg] = useState<'activate' | 'disable' | null>(null);
  const [preview, setPreview] = useState(false);
  const checks = pkg.checks ?? [];
  const blocked = !checksPass(checks);
  const canActivate = pkg.status === 'checked' || (pkg.status === 'outdated' && pkg.disabled_reason === 'yuno');
  const canDisable = pkg.status === 'active';
  const payload = layout && HAS_CLIENT_PREVIEW ? previewPayload(pkg, layout, scope) : null;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        {pkg.status === 'active' && <Status tone="positive" strong>{t('adm.p3d.pkg.live', { date: ddmm(pkg.activated_at) })}</Status>}
        {pkg.status === 'outdated' && pkg.disabled_reason === 'yuno' && <Status tone="neutral" strong>{t('adm.p3d.pkg.yuno', { date: ddmm(pkg.disabled_at) })}</Status>}
        {pkg.status === 'outdated' && pkg.disabled_reason === 'plan_changed' && <Status tone="warning" strong>{t('adm.p3d.pkg.planChanged', { date: ddmm(pkg.disabled_at) })}</Status>}
        {!pkg.owner_visible && pkg.status === 'active' && <span className="a-t3 text-[12px]">· {t('adm.p3d.pkg.hidden')}</span>}
        {eventCuts > 0 && <span className="a-t3 text-[12px]">· {t('adm.p3d.pkg.cuts', { n: eventCuts })}</span>}
      </div>
      {showReport && pkg.status === 'checked' && checks.length > 0 && (
        <>
          <p className="a-t1 text-[12.5px] font-semibold">{t('adm.p3d.check.server', { date: ddmm(pkg.created_at, true), size: bytes(pkg.bytes_total) })}</p>
          <CheckReport checks={checks} planTables={planTables} planDate={fingerprintDate} />
        </>
      )}
      <div className="mt-1 flex flex-wrap gap-1.5">
        {payload && <button type="button" className="a-btn" onClick={() => setPreview(true)}>{t('adm.p3d.act.preview')}</button>}
        {canActivate && (
          <button type="button" className="a-btn a-btn--primary" disabled={blocked} onClick={() => setDlg('activate')}>
            {t(pkg.status === 'outdated' ? 'adm.p3d.act.reactivate' : 'adm.p3d.act.activate')}
          </button>
        )}
        {canDisable && <button type="button" className="a-btn" onClick={() => setDlg('disable')}>{t('adm.p3d.act.disable')}</button>}
      </div>
      {pkg.status === 'checked' && <p className="a-t3 text-[12px] leading-normal">{t('adm.p3d.activate.hint')}</p>}

      <ReasonDialog open={dlg === 'activate'} onOpenChange={(v) => setDlg(v ? 'activate' : null)}
        title={t('adm.p3d.activate.title')} description={t('adm.p3d.activate.desc')} confirmLabel={t(pkg.status === 'outdated' ? 'adm.p3d.act.reactivate' : 'adm.p3d.act.activate')}
        onConfirm={async (reason) => {
          try { await activateAdminVip3dPackage(pkg.id, reason); } catch (e) { throw new Error(err(e)); }
          toast.success(t('adm.p3d.activate.done'));
          await refresh();
        }} />
      <ReasonDialog open={dlg === 'disable'} onOpenChange={(v) => setDlg(v ? 'disable' : null)} tone="danger"
        title={t('adm.p3d.disable.title')} description={t('adm.p3d.disable.desc')} confirmLabel={t('adm.p3d.act.disable')}
        onConfirm={async (reason) => {
          try { await disableAdminVip3dPackage(pkg.id, reason); } catch (e) { throw new Error(err(e)); }
          toast.success(t('adm.p3d.disable.done'));
          await refresh();
        }} />
      {preview && payload && ClientPreview && (
        <Suspense fallback={null}>
          <ClientPreview vip3d={payload} onClose={() => setPreview(false)} />
        </Suspense>
      )}
    </div>
  );
}
