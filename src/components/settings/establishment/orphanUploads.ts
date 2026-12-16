import { useCallback, useEffect, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';

/**
 * Chemin d'un fichier dans son bucket, lu dans son adresse publique
 * (`…/storage/v1/object/public/<bucket>/<chemin>`). null si l'adresse n'est pas
 * un fichier de CE bucket : on ne supprime jamais ce qu'on ne reconnaît pas.
 */
export function storagePathFromPublicUrl(url: string | null | undefined, bucket: string): string | null {
  if (!url) return null;
  const marker = `/storage/v1/object/public/${bucket}/`;
  const at = url.indexOf(marker);
  if (at < 0) return null;
  const path = url.slice(at + marker.length).split(/[?#]/)[0];
  if (!path) return null;
  try {
    return decodeURIComponent(path);
  } catch (err) {
    if (err instanceof URIError) return null;
    throw err;
  }
}

/** Fichiers envoyés pendant la visite qu'aucun enregistrement n'a retenus. */
export function orphanPaths(pending: readonly string[], keep: readonly (string | null | undefined)[], bucket: string): string[] {
  const kept = new Set(keep.filter((u): u is string => !!u));
  return [...new Set(pending)]
    .filter((u) => !kept.has(u))
    .map((u) => storagePathFromPublicUrl(u, bucket))
    .filter((p): p is string => !!p);
}

/**
 * Logo et bannière partent au stockage dès qu'ils sont choisis (l'aperçu en a
 * besoin) et n'entrent en base qu'à « Enregistrer ». Ce hook retient les
 * fichiers envoyés PENDANT la visite et supprime ceux qui ne sont pas retenus :
 * à chaque enregistrement (les autres essais de la visite) et quand on quitte
 * la page sans enregistrer. Un fichier déjà enregistré avant la visite n'est
 * jamais touché (il peut servir ailleurs : bannière d'accueil de la Console,
 * e-mails déjà envoyés). Au mieux : un refus du stockage (droits) laisse le
 * fichier en place, sans bloquer quoi que ce soit.
 */
export function useOrphanUploads(bucket: string, savedUrls: readonly (string | null | undefined)[]) {
  const pending = useRef<string[]>([]);
  const saved = useRef(savedUrls);
  saved.current = savedUrls;

  const purge = useCallback((keep: readonly (string | null | undefined)[]) => {
    const paths = orphanPaths(pending.current, keep, bucket);
    pending.current = [];
    if (paths.length === 0) return;
    // Au mieux : un refus laisse le fichier, il ne casse rien.
    void supabase.storage.from(bucket).remove(paths).catch(() => {});
  }, [bucket]);

  useEffect(() => () => purge(saved.current), [purge]);

  return {
    /** Un fichier vient d'être envoyé (pas encore enregistré). */
    track: useCallback((url: string) => { pending.current.push(url); }, []),
    /** Après un enregistrement réussi : supprime les essais non retenus. */
    settle: purge,
  };
}
