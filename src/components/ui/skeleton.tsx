import { cn } from "@/lib/utils"

/* Partagé avec les pages publiques (Madrid, agence) et l'app promoteur : la
   pulsation d'origine reste partout. `ui-skel` ne sert que de repère : sous
   `html[data-yuno-console]` (Console Club, Manager, Organisateur, posé par
   ProThemeController), index.css remplace la pulsation par le reflet
   balayant des squelettes de la Console. */
function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("animate-pulse rounded-md bg-muted ui-skel", className)}
      {...props}
    />
  )
}

export { Skeleton }
