/**
 * La file hors réseau dans React : une seule file par personne (localStorage `yuno:vip-outbox:<id>`), vidée au retour
 * du réseau, au retour dans l'app, et toutes les 20 s tant qu'elle n'est pas vide.
 */
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { vipRpc } from '../lib/rpc';
import { EMPTY_QUEUE, GestureOutbox, type FlushReport, type QueueState } from './queue';

const boxes = new Map<string, GestureOutbox>();

function boxFor(userId: string): GestureOutbox {
  let box = boxes.get(userId);
  if (!box) {
    box = new GestureOutbox({
      storage: typeof localStorage !== 'undefined' ? localStorage : { getItem: () => null, setItem: () => undefined },
      key: `yuno:vip-outbox:${userId}`,
      send: (fn, args) => vipRpc(fn, args),
      isOnline: () => (typeof navigator === 'undefined' ? true : navigator.onLine),
    });
    boxes.set(userId, box);
  }
  return box;
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

/**
 * `onFlushed` est appelé quand des gestes gardés sont partis (pour relire la soirée et le dire à l'écran).
 */
export function useOutbox(userId: string | null, onFlushed?: (r: FlushReport) => void) {
  const box = useMemo(() => (userId ? boxFor(userId) : null), [userId]);
  const subscribe = useCallback((cb: () => void) => (box ? box.subscribe(cb) : () => undefined), [box]);
  const getSnapshot = useCallback((): QueueState => box?.snapshot ?? EMPTY_QUEUE, [box]);
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const online = useOnline();

  // Tout vidage (y compris celui lancé par un geste mis derrière la file) relit la soirée.
  useEffect(() => (box && onFlushed ? box.onFlush(onFlushed) : undefined), [box, onFlushed]);

  const flush = useCallback(async () => {
    if (!box || box.snapshot.pending.length === 0) return;
    await box.flush();
  }, [box]);

  useEffect(() => { if (online) void flush(); }, [online, flush]);
  useEffect(() => {
    if (!box) return;
    const onVisible = () => { if (document.visibilityState === 'visible') void flush(); };
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(() => { if (box.snapshot.pending.length) void flush(); }, 20_000);
    return () => { document.removeEventListener('visibilitychange', onVisible); clearInterval(timer); };
  }, [box, flush]);

  return { box, state, online, flush };
}
