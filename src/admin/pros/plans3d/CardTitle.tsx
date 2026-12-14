import type { ReactNode } from 'react';

/** Titre d'une carte de Plans 3D, comme la maquette (`.acard h4`) : dans la carte, sans filet. */
export function CardTitle({ children }: { children: ReactNode }) {
  return <h3 className="a-t1 mb-2 text-[13px] font-semibold">{children}</h3>;
}
