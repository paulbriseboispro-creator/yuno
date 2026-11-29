/**
 * Rotation d'une table du plan (degrés, 0 par défaut, pas de 45°).
 * Gardée dans `layout.tables[].rotation` ; un ancien plan sans le champ reste à 0.
 */
export const ROTATION_STEP = 45;

/** Ramène toute valeur lisible à un multiple de 45 dans [0, 360[ ; le reste vaut 0. */
export function normalizeRotation(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return 0;
  const snapped = Math.round(n / ROTATION_STEP) * ROTATION_STEP;
  return ((snapped % 360) + 360) % 360;
}

/** Tourne de `steps` pas de 45° (négatif = sens inverse). */
export function rotateBy(value: unknown, steps = 1): number {
  return normalizeRotation(normalizeRotation(value) + steps * ROTATION_STEP);
}

/** Attribut SVG `transform` d'une table tournée autour de son centre, ou undefined à 0°. */
export function rotationTransform(
  rotation: unknown,
  x: number,
  y: number,
  width: number,
  height: number,
): string | undefined {
  const r = normalizeRotation(rotation);
  if (r === 0) return undefined;
  return `rotate(${r} ${x + width / 2} ${y + height / 2})`;
}
