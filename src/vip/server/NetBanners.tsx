/**
 * Bandeaux du réseau : « Hors réseau. Tout reste possible, tes gestes partent au retour · N en attente », « Réseau
 * revenu. N gestes envoyés, rien n'a été perdu », et un geste refusé au retour (un collègue est passé avant…) : montré
 * puis retiré, jamais renvoyé.
 */
import { CheckCircle2, TriangleAlert, WifiOff, X } from 'lucide-react';
import { useServer } from './ServerContext';

export function NetBanners() {
  const s = useServer();
  const pending = s.queue.pending.length;
  const offline = !s.online;
  return (
    <>
      {(offline || pending > 0) && (
        <div className="vs-net off" role="status">
          <WifiOff className="h-4 w-4 shrink-0" />
          <span>
            <b>{s.t(offline ? 'vip.server.net.offTitle' : 'vip.server.net.slowTitle')}</b>{' '}
            {s.t('vip.server.net.offBody')}
            {pending > 0 && <> · <b>{s.tx('vip.server.net.pending', { n: pending })}</b></>}
          </span>
        </div>
      )}
      {!offline && !pending && !s.night.channelOk && (
        <div className="vs-net off" role="status"><WifiOff className="h-4 w-4 shrink-0" /><span>{s.t('vip.server.net.live')}</span></div>
      )}
      {s.netBack && s.netBack.sent > 0 && (
        <div className="vs-net back" role="status">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span><b>{s.t('vip.server.net.backTitle')}</b> {s.tx(s.netBack.sent > 1 ? 'vip.server.net.backBodyN' : 'vip.server.net.backBody1', { n: s.netBack.sent })}</span>
        </div>
      )}
      {s.queue.rejected.map((r) => (
        <div key={r.requestId} className="vs-net bad" role="alert">
          <TriangleAlert className="h-4 w-4 shrink-0" />
          <span className="flex-1"><b>{s.tx('vip.server.net.rejected', { what: r.label })}</b> {s.t(`vip.err.${r.code}`)}</span>
          <button type="button" className="vs-x" style={{ width: 36, height: 36 }} onClick={() => s.dismissRejected(r.requestId)} aria-label={s.t('vip.server.close')}><X className="h-4 w-4" /></button>
        </div>
      ))}
    </>
  );
}
