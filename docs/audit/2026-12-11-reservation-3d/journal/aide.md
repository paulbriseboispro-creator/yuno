# Journal du lot G (mode d'emploi et assistants de la réservation de table en 3D)

Branche : `claude/inspiring-brahmagupta-815cca` (partie de `claude/resa-3d-mise-en-place-fc3ff6`). Rien de poussé, rien déployé.

## Fait

| Livrable | Où |
|---|---|
| Article « Plan 3D » ×3 langues (clés `ohelp.v3d.*`, 9 sections) | `src/i18n/locales/help/{fr,en,es}.ts` |
| Structure, club (`vip-3d`) et organisateur (`org-vip-3d`), gatés par `VIP_3D_LIVE` comme `vip-console` | `src/data/ownerHelpContent.ts`, `organizerHelpContent.ts` |
| Assistant Console : article `vip-3d-plan` (miroir `VIP_3D_LIVE = false`) | `supabase/functions/_shared/console-help-articles.ts` |
| Assistant client : paragraphe « VISITE EN 3D » (miroir `VIP_3D_LIVE = false`) | `supabase/functions/yuno-assistant/index.ts` |
| Section proposée pour `CLAUDE.md` | `CLAUDE-SECTION.md` |
| Captures de l'article lu à l'écran (FR, EN, ES) | `captures/lot-g/aide-3d-{fr,en,es}.webp` |

Choix : porte = `VIP_3D_LIVE` (`src/vip/lib/flags.ts` inchangé), donc l'article est caché tant qu'il est à false, même au super admin
et aux comptes démo qui voient pourtant l'onglet. Bouton de l'article : « Ouvrir cette page » vers `/vip/plan?tab=3d`.

## Prouvé
- Article lu à l'écran dans les trois langues sur la démo (`owner@womber.fr`, `/owner/help?article=vip-3d`), flag passé à true
  en local seulement (remis à false avant le commit) : aucune clé brute, sections, étapes, bouton.
- `npx vitest run src/lib src/i18n src/data src/vip` : 144 fichiers, 1 738 tests verts (avec `scripts/ci-web-env.sh`).
  `npm run lint` : 0 erreur.

## Non prouvé
- Les deux assistants ne sont pas déployés ni testés en conversation ; leurs textes sont éteints (constantes à false).
- `deno check` des deux fonctions non rejoué (changement = une constante et du texte).
- Libellés cités lus dans `plan3d.ts` / `res3d.ts` ; non relus sur les écrans p3 à p5 (prouvés par le lot C sur banc seulement).
- La session de capture a changé la langue enregistrée du profil démo `owner@womber.fr` (à remettre en français si besoin).

## Mots évités faute de validation
Marqués « à valider » ou provisoires, donc non cités : refus de demande (clé `refused.TODO`), message « dessinez d'abord votre plan 2D »,
« Plan de la soirée « … » » / « Plan enregistré « … » » (décrits sans guillemets), libellés d'écart « Retirée / Tournée / Redimensionnée »,
coupure par Yuno, « Aperçu, rien n'est réservé », erreurs, badge « Option Yuno Tickets » (D8). « Réduire les animations » (D13) non citée.
Aucun prix, aucune offre. Le délai cité (« sous 48 h ») est celui écrit à l'écran (`req.lead`).
