# Lot Xb — Briefing (consigne du soir) et radio retirés partout (R8a, E7a)

Décisions de Paul du 16/12 : « On retire tout briefing », « tout radio ». Retrait d'interface seulement :
base, RPC et fonctions edge intactes (aucune migration). i18n et mode d'emploi non touchés (listes plus bas).

## 1. Fichiers supprimés

| Fichier | Rôle |
|---|---|
| `src/components/owner/staff/TeamBriefingTab.tsx` | Onglet « Briefing » de Staff (rédaction de la consigne, « vu par », qui est en poste) — RPC `upsert_staff_brief` |
| `src/components/staff/StationCallSheet.tsx` | Feuille « Appeler un poste » des écrans staff — RPC `staff_station_call` |
| `src/hooks/useStaffAlerts.ts` | Réception realtime des `staff_notifications` de type `station_call` et `night_brief` (toasts + vibration). Ne traitait QUE ces deux types : le hook n'a plus de raison d'être |
| `src/components/live/LiveRadioFeed.tsx` | Carte « Radio staff » de la Live Night |
| `src/lib/liveops/narrative.ts` | `buildRadioFeed` + `interpolate` : seul lecteur = LiveRadioFeed (vérifié), supprimé en entier |

## 2. Lecteurs modifiés (avant → après)

- `src/pages/OwnerStaff.tsx:116-118` — `useTabParam<'team'|'briefing'|'activity'>` → `<'team'|'activity'>`. Un vieux `?tab=briefing` n'est plus dans la liste autorisée : `pickTab` l'ignore, la page ouvre **Équipe** (règle existante de `useTabParam`, testée). `:472-478` onglets 3 → 2 (`grid-cols-2`), déclencheur et `TabsContent` « briefing » retirés, import `Megaphone` retiré.
- `src/hooks/useTabParam.ts:8` — commentaire d'exemple « Staff → Briefing » → « Staff → Activité ».
- `src/pages/OwnerLiveNight.tsx` — import `LiveRadioFeed` retiré ; `feed`, `isPaused`, `setIsPaused` plus déstructurés (le `isPaused` du hook ne servait qu'au bouton pause de la radio, il reste à `false`) ; `triggerBriefing` (envoi de `liveops.briefing.prompt` à l'assistant) supprimé, prop `onBriefing` retirée ; carte radio retirée de la grille. **Pas de trou** : `:58-62` calcule le nombre de postes avant « Équipe » (porte + VIP + bar si pilier boissons + vestiaire s'il est affiché) ; s'il est impair, `StaffStation` prend `lg:col-span-2` (`:178`). Cas courant (bar en pause, vestiaire caché) : Porte | VIP, puis Équipe pleine largeur. Aucun autre changement de mise en page.
- `src/components/live/LivePulseHero.tsx` — prop `onBriefing` et bouton « Briefing » (✨, `liveops.hero.briefing`) retirés ; la note « soirée comparable » reste, rendue seule (`:202-215`), import `Sparkles` retiré.
- `src/components/owner/assistant/OwnerAssistant.tsx:75` — commentaire « ex. bouton Briefing » retiré. L'écouteur générique `yuno:owner-assistant-prompt` reste (mécanisme neutre, plus d'émetteur aujourd'hui).
- `src/components/staff/StaffNightPanel.tsx` — retirés : `useStaffAlerts(…)`, l'accusé de lecture (`markBriefRead`, ancien `:99-108`), le bouton rouge « Appeler un poste » de l'en-tête (ancien `:188-196`), le bloc « consigne du soir » (ancien `:199-210`), le montage de `StationCallSheet` (ancien `:289`), état `callOpen`, icônes `Megaphone`/`Radio`. En-tête `justify-between` → simple rangée (il n'y a plus de bouton à droite).
- `src/components/staff/NightOpening.tsx:192` — bloc « consigne du patron » retiré (+ `Megaphone`, phrase du commentaire d'en-tête).
- `src/hooks/useStaffNightPulse.ts` — type `brief` / `PulseBriefReader` retirés de `NightPulse`, canal realtime `staff_briefs` supprimé (`useQueryClient`, `uniqueChannel` plus importés), `markBriefRead` supprimé. Le poll de 25 s ne change pas. La RPC rend toujours `brief`, ignoré.
- `src/pages/pro/ProHome.tsx:341` — carte « consigne du patron » de l'accueil Yuno Pro retirée.
- `src/pages/StaffOnboarding.tsx:309-317` — étape « Prêt » : points `staffwelcome.point.brief` (consigne) et `staffwelcome.point.calls` (appeler un poste) retirés ; il reste `staffwelcome.point.night`. Le sous-titre `staffwelcome.readyDesc` disait « Trois choses à savoir » : **masqué** (commentaire en place) plutôt que d'afficher un compte faux ; à réécrire à la passe i18n puis réafficher.
- Console VIP « Ce soir » (même consigne, côté VIP : `vip_set_event_brief` / `vip_tonight.brief`) :
  - `src/vip/tonight/TonightFeed.tsx` — section « Consigne du soir » (lecture + éditeur, ancien `:84-101`), props `brief`/`canEditBrief`/`onSaveBrief`, états d'édition, imports `Pencil`, `toast`, `Card` retirés. Restent : serveurs en service, porte, fil « En direct » filtrable.
  - `src/vip/tonight/TonightBoard.tsx` — `brief`, `canEditBrief`, `saveBrief`, `useQueryClient` retirés (`:94-108`).
  - `src/vip/tonight/hooks.ts` — `NightBrief` et `saveBrief` supprimés.
  - `src/vip/lib/rpc.ts:211` — `vipConsole.setEventBrief` supprimé (le code d'erreur `vip_brief_invalid` reste dans la liste, inoffensif, testé par `socle.test.ts`).
  - `src/vip/lib/types.ts:318` — `VipBrief` gardé (forme de la réponse `vip_tonight`), commentaire « plus lue par aucun écran ».
- Console Organisateur : `OrgAppTeam.tsx` et `src/pages/organizer-app/**` n'ont aucun équivalent briefing ni appel (vérifié par grep).
- Hors périmètre, gardé : `src/pages/affiliate-app/AffiliateEventBrief.tsx` (« brief » = kit promo des promoteurs d'agence, autre fonctionnalité) ; `src/admin/today/brief.ts` (bilan du jour admin).

## 3. Ce que montre chaque écran staff après le lot

`StaffNightPanel` (monté dans `Bouncer.tsx`, `Barman.tsx`, `CloakroomDashboard.tsx`, `src/vip/server/Sheets.tsx`, props inchangées `role`) :
- En-tête « Ce soir · titre de la soirée ».
- Tuiles du poste : porte (entrées / capacité, 10 dernières min, guest list, tables VIP, incidents) ; hôte VIP (tables, entrées, 10 min, incidents) ; vestiaire (dépôts, rendus, entrées, 10 min) ; barman : aucune tuile tant que le pilier boissons est en pause (déjà le cas avant ce lot).
- Qui est en poste (avatars + nombre) et « Terminer mon service » → `NightRecap` (inchangé, ne lisait pas la consigne).
- Rituel d'ouverture `NightOpening` (18 h-6 h) : gardé, il garde sa raison d'être — salutation, soirée, heure/club/poste, tuiles « ce qui t'attend », bouton « Prendre mon poste » (émet `shift_start`). Seul le bloc consigne a disparu ; pas de coquille vide.
- Le panneau reste `null` sans club ou sans pouls, comme avant.
- `CloakroomDashboard` lit seulement `pulse.event.id` : non touché.
- Accueil Yuno Pro (`ProHome`) : carte « ce soir » sans la consigne ; le reste inchangé.

## 4. useStaffAlerts : rien ne reste, et pourquoi c'est sûr

Le hook ne réagissait qu'à `notification_type = 'station_call'` et `'night_brief'` ; tout autre type était ignoré. Il est supprimé. Les vraies alertes ne passaient pas par lui et continuent :
- « Arrivée VIP » (trigger base à la porte), notifications du club / owner, alertes Live : `staff_notifications` lues par la cloche (`src/lib/notifications.ts`, `useStaffNotifications` de l'hôte VIP), `LiveOpsAlerts`, push serveur — non touchés.
- Signalement d'incident (`IncidentQuickReport.tsx`) : fonctionnalité distincte, non touchée (l'incident remonte toujours en tuile « Incidents » et dans `DoorStation`).
- Aucun autre fichier de `src/` ne référence `station_call`, `night_brief`, `staff_briefs`, `staff_station_call`, `upsert_staff_brief`, `vip_set_event_brief` (grep, hors `integrations/supabase/types.ts` généré).

## 5. Vérifications

- `eslint` sur les 15 fichiers modifiés : 0 erreur (1 avertissement `exhaustive-deps` préexistant dans `OwnerStaff.tsx`).
- Tests : `src/hooks/__tests__/useTabParam.test.ts`, `src/vip/lib/__tests__/socle.test.ts`, `src/lib/__tests__/ownerAssistantWriteGuard.test.ts` → 34 passés, 0 échec. Aucun test ne visait la radio, `narrative`, le pouls ou les appels (aucun à retirer). `ownerAssistantWriteGuard` teste l'outil `set_night_brief` de l'edge, laissée en place.
- Pas de build ni de serveur lancés (consigne).

## 6. Mentions restantes (passe aide / assistants / edge) — non modifiées

Fonctions edge :
- `supabase/functions/send-push-notification/index.ts:784` (`case 'station_call'`), `:793` (`case 'night_brief'`).
- `supabase/functions/owner-assistant/index.ts:548` (outil `set_night_brief`), `:1600-1630` (écriture `staff_briefs` + notification `night_brief`) ; `owner-assistant/write-confirmation.ts:10`. **L'IA peut encore écrire une consigne que plus personne ne lit** : à retirer avec la passe assistants (et `src/lib/__tests__/ownerAssistantWriteGuard.test.ts:22`).
- `supabase/functions/_shared/console-help-articles.ts:139-143` (article `staff-briefing` : onglet Briefing, appel de poste, radio staff) ; `:291-293` (Live : radio, briefing IA) ; `:514-516` (VIP « Ce soir » : consigne).

Mode d'emploi (`src/i18n/locales/help/{fr,en,es}.ts`, clés) :
- `ohelp.dashboardOverview.s6b` (Staff « … Briefing … »), `ohelp.pg.live.desc`, `ohelp.pg.live.s4h` / `s4b` (« La radio staff »), `ohelp.pg.live.s6b` (bouton Briefing), `ohelp.pg.staff.s5h` / `s5b` (onglet Briefing), `ohelp.vipc.s2b` (« la consigne du soir »). (fr : lignes 72, 1895, 1902-1903, 1906, 2056-2057, 2494.)
- `src/data/ownerHelpContent.ts:274` (mots-clés `radio`, `briefing` de l'article Live ; capture `/help/owner-live.webp` montre la radio), `:820` (mots-clés `briefing`, `consigne`, `consigna` de l'article Staff).
- `src/data/agencyHelpContent.ts:177` : « brief » des agences, autre sujet, à laisser.

## 7. Clés i18n désormais sans lecteur (non supprimées)

- `ownerteam.brief*` (Clear, Cleared, Hint, Nobody, Placeholder, ReadBy, Save, Saved, Title), `ownerteam.tabBriefing`, et aussi `ownerteam.nooneOnShift`, `ownerteam.onShift` (seul lecteur : TeamBriefingTab).
- `liveops.radio.*` (dont `liveops.radio.station.*`), `liveops.hero.briefing`, `liveops.briefing.*` (`prompt`).
- `staffcalls.*` (title, toRole, kindLabel, kind.*, send, sent, error, throttled, incomingTitle).
- `staffnight.brief`, `staffnight.briefIncoming`, `staffnight.callStation`.
- `staffwelcome.point.brief`, `staffwelcome.point.calls` ; `staffwelcome.readyDesc` masqué, **à réécrire** (« Trois choses » → une).
- `vip.tonight.feed.brief`, `briefEdit`, `briefAdd`, `briefSave`, `briefNone`, `briefOrganizer`.
- À vérifier avant suppression : `liveops.station.*` et `liveops.door.vip` étaient aussi lus par LiveRadioFeed, peut-être encore par les cartes de postes.
