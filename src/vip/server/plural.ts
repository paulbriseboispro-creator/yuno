/**
 * Verbe accordé au nombre de convives : « L'installer à la 5 » pour une personne seule, « Les installer à la 5 » sinon
 * (écart relevé à l'intégration, 10/12). Une clé `<clé>One` existe pour chaque geste concerné, dans les 3 langues.
 */
export function guestKey(key: string, guests: number | null | undefined): string {
  return (guests ?? 1) === 1 ? `${key}One` : key;
}
