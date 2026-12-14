/**
 * L'interrupteur général de la 3D côté clients (`app_settings.vip_3d_enabled`, RPC `admin_vip_3d_set_enabled`,
 * motif au journal). Éteint, seul le périmètre démo voit la 3D. Le front a un second verrou (`VIP_3D_LIVE`) : la
 * fenêtre le rappelle, les deux s'allument ensemble.
 */
import { useState } from 'react';
import { toast } from 'sonner';
import { ReasonDialog, Status } from '@/admin/ui';
import { VIP_3D_LIVE } from '@/vip/lib/flags';
import { setVip3dEnabled, usePlans3dRefresh } from './data';
import { useP3dWords } from './words';

export function EnabledSwitch({ enabled, loading }: { enabled: boolean | undefined; loading?: boolean }) {
  const { t, err } = useP3dWords();
  const refresh = usePlans3dRefresh();
  const [open, setOpen] = useState(false);
  if (loading || enabled === undefined) return <span className="a-skel inline-block h-8 w-56" />;
  const next = !enabled;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="a-t2 text-[12.5px]">{t('adm.p3d.sw.label')}</span>
      <Status tone={enabled ? 'positive' : 'neutral'} strong>{t(enabled ? 'adm.p3d.sw.on' : 'adm.p3d.sw.off')}</Status>
      <button type="button" className="a-btn" onClick={() => setOpen(true)}>{t(enabled ? 'adm.p3d.sw.turnOff' : 'adm.p3d.sw.turnOn')}</button>
      <ReasonDialog
        open={open}
        onOpenChange={setOpen}
        tone={next ? 'primary' : 'danger'}
        title={t(next ? 'adm.p3d.sw.dlgOn' : 'adm.p3d.sw.dlgOff')}
        description={t(next ? 'adm.p3d.sw.descOn' : 'adm.p3d.sw.descOff')}
        confirmLabel={t(next ? 'adm.p3d.sw.turnOn' : 'adm.p3d.sw.turnOff')}
        onConfirm={async (reason) => {
          try {
            await setVip3dEnabled(next, reason);
          } catch (e) {
            throw new Error(err(e));
          }
          toast.success(t(next ? 'adm.p3d.sw.done.on' : 'adm.p3d.sw.done.off'));
          await refresh();
        }}
      >
        <p className="a-t2 rounded-md border px-3 py-2 text-[12.5px] leading-relaxed" style={{ background: 'var(--a-subtle)' }}>
          {t('adm.p3d.sw.front', { state: t(VIP_3D_LIVE ? 'adm.p3d.sw.frontOn' : 'adm.p3d.sw.frontOff') })}
        </p>
      </ReasonDialog>
    </div>
  );
}
