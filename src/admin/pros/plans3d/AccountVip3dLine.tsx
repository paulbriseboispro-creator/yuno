/**
 * UNE ligne d'état 3D sur la fiche d'un pro (`/admin/pros/<clé>`) : 3D en ligne ou non, demande en cours, et le lien
 * vers Pros › Plans 3D. Rien quand le pro n'a jamais demandé de 3D. Lit la même liste que la page (une RPC, en cache).
 */
import { Link } from 'react-router-dom';
import { Status } from '@/admin/ui';
import { usePlans3dList } from './data';
import { isOpenRequest, ONLINE_TONE, onlineState, REQUEST_TONE } from './model';
import { useP3dWords } from './words';

export function AccountVip3dLine({ accountKey }: { accountKey: string }) {
  const { t, state, online } = useP3dWords();
  const q = usePlans3dList();
  if (!q.data) return null;
  const reqs = q.data.requests.filter((r) => r.account.key === accountKey);
  const pkg = q.data.packages.find((p) => p.account.key === accountKey && (p.status === 'active' || p.status === 'outdated'))
    ?? q.data.packages.find((p) => p.account.key === accountKey);
  if (!reqs.length && !pkg) return null;
  const req = reqs.find((r) => isOpenRequest(r.status)) ?? reqs[0];
  const s = onlineState(pkg?.status, pkg?.disabled_reason);
  const href = req ? `/admin/pros/plans-3d?open=${encodeURIComponent(req.id)}` : `/admin/pros/plans-3d?package=${encodeURIComponent(pkg!.id)}`;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-y py-2.5 text-[13px]" data-testid="account-vip3d">
      <span className="a-t2">{t('adm.p3d.acc.label')}</span>
      {s !== 'none' && <Status tone={ONLINE_TONE[s]} strong>{online(s)}</Status>}
      {req && isOpenRequest(req.status) && (
        <Status tone={REQUEST_TONE[req.status]}>{t('adm.p3d.acc.request', { state: state(req.status).toLowerCase() })}</Status>
      )}
      {s === 'none' && req && !isOpenRequest(req.status) && <Status tone={REQUEST_TONE[req.status]}>{state(req.status)}</Status>}
      <Link to={href} className="a-t2 ml-auto hover:underline">{t('adm.p3d.acc.open')} →</Link>
    </div>
  );
}
