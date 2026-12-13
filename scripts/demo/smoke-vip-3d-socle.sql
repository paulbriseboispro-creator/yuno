-- Smoke du socle de la réservation de table en 3D (migration 20270110100000_vip_3d_socle.sql).
-- ANNULÉ : tout finit par RAISE EXCEPTION 'SMOKE_OK …' (rien n'est écrit). Répétition, migration PUIS smoke dans UNE
-- transaction :
--   node scripts/crm-bench/rehearse.mjs scripts/demo/smoke-vip-3d-socle.sql 20270110100000_vip_3d_socle.sql
-- Une fois la migration appliquée, le smoke se rejoue seul (sans le second argument).
-- Périmètre DÉMO seulement : club womber, organisateur organizer@womber.fr et sa soirée « Rooftop Session ».
-- Rôles joués (set_config des claims) : propriétaire du club, organisateur, super admin, visiteur anonyme, compte sans
-- droit (videur démo).
DO $smoke$
DECLARE
  c_venue    constant text := 'womber';
  c_rooftop  constant uuid := 'c0ffee00-25a9-4d3e-9c1a-0000000000a1';
  c_owner    constant uuid := 'a810aed8-1b10-4e41-b325-4bf07f657d72'; -- propriétaire de womber
  c_org      constant uuid := 'ef75f0ee-5c1a-4c6b-9659-81aa63d9fce9'; -- organizer@womber.fr
  c_admin    constant uuid := 'fceae0a5-d888-48f2-8c99-7c32c9559476'; -- super admin
  c_nobody   constant uuid := 'c240b1d1-9cba-4cb5-ae2e-321f60d506e5'; -- alex.door@womber.fr (videur)
  -- Cas partagés avec src/vip/plan3d/fingerprint.ts (recopie de src/vip/plan3d/__tests__/fixtures/plan-fingerprints.json,
  -- tenue à l'identique par scripts/vip-3d/sync-fingerprint-fixtures.mjs et vérifiée par le test).
  c_fx constant jsonb :=
-- FIXTURES:BEGIN
$fx${"$comment":"Cas partagés de l'empreinte de géométrie d'un plan : src/vip/plan3d/fingerprint.ts (vitest) ET vip_plan_geometry_fingerprint (scripts/demo/smoke-vip-3d-socle.sql, bloc recopié à l'identique, vérifié par le test). Régénérer : voir docs/audit/2026-12-11-reservation-3d/journal/socle.md.","cases":[{"name":"base","note":"Plan v2 : 3 tables, 1 mur, 2 éléments, étiquette, zone dessinée, photo de fond.","layout":{"version":2,"canvas":{"width":600,"height":400},"walls":[{"id":"wall-1","points":[[15.3,52.5],[348.6,52.5],[348.6,8.3],[584.2,8.3]],"thickness":5}],"elements":[{"id":"el-1","kind":"dj","label":"DJ","x":161.2,"y":129.4,"width":65,"height":19,"rotation":0},{"id":"el-2","kind":"bar","label":"Bar","x":300,"y":300,"width":120,"height":24,"rotation":90}],"labels":[{"id":"l1","text":"Piste","x":200,"y":200}],"zoneAreas":[{"id":"za1","zoneId":"bbbbbbbb-0000-4000-8000-000000000001","x":90,"y":50,"width":60,"height":120}],"tables":[{"id":"aaaaaaaa-0000-4000-8000-000000000001","name":"Table 1","number":"1","x":105.3,"y":60.7,"width":22,"height":22,"shape":"round","rotation":0,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C"},{"id":"aaaaaaaa-0000-4000-8000-000000000002","name":"Table 2","number":"2","x":105.3,"y":96.4,"width":30,"height":20,"shape":"rectangle","rotation":0,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C"},{"id":"aaaaaaaa-0000-4000-8000-000000000003","name":"Table 3","number":"3","x":105.3,"y":132.1,"width":22,"height":22,"shape":"round","rotation":0,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C"}],"background":{"opacity":0.4,"visible":true},"showTableLabels":true},"canonical":"vip-geo-1\nE|bar|300|300|120|24|90\nE|dj|161|129|65|19|0\nT|aaaaaaaa-0000-4000-8000-000000000001|105|61|22|22|round|0\nT|aaaaaaaa-0000-4000-8000-000000000002|105|96|30|20|rect|0\nT|aaaaaaaa-0000-4000-8000-000000000003|105|132|22|22|round|0\nW|5|15,53;349,53;349,8;584,8","fingerprint":"sha256:793fd4efbe2bc58b3384c17366cd0cdbd9143f87abcd0139f929652c38ccd474"},{"name":"cosmetic","note":"Même salle : prix, catégorie, formule, capacité, couleur, numéro, nom, blocage, étiquettes, zones, fond, ordre des tableaux, casse des ids, demi-pixel, formes équivalentes, nombres en texte, rotation 360.","layout":{"version":2,"canvas":{"width":900,"height":700},"walls":[{"points":[[15.3,52.5],[348.6,52.5],[348.6,8.3],[584.2,8.3]],"thickness":5.2}],"elements":[{"id":"x","kind":"bar","label":"Le bar","x":300,"y":300,"width":120,"height":24,"rotation":450},{"id":"el-1","kind":"dj","label":"Cabine","x":161.2,"y":129.4,"width":65,"height":19,"rotation":0}],"labels":[],"zoneAreas":[],"tables":[{"id":"AAAAAAAA-0000-4000-8000-000000000003","name":"Carré Or","number":"U3","x":"105","y":132.4,"width":22.4,"height":"22","shape":"circle","rotation":360,"capacity":12,"zoneId":"bbbbbbbb-0000-4000-8000-000000000002","zoneName":"Palco","zoneColor":"#3B82F6","packId":"cccccccc-0000-4000-8000-000000000001","color":"#fff","blocked":true,"blockedReason":"travaux","maxExtraPersons":2,"extraPersonPrice":50},{"id":"aaaaaaaa-0000-4000-8000-000000000002","name":"B","number":"22","x":105.49,"y":96.4,"width":30,"height":20,"shape":"square","rotation":0,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C","borderRadius":6,"fillOpacity":0.5},{"id":"aaaaaaaa-0000-4000-8000-000000000001","name":"A","number":"1","x":105.3,"y":60.7,"width":22,"height":22,"shape":"round","rotation":-360,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C"}],"background":{"visible":false},"showTableLabels":false,"bgScale":2},"canonical":"vip-geo-1\nE|bar|300|300|120|24|90\nE|dj|161|129|65|19|0\nT|aaaaaaaa-0000-4000-8000-000000000001|105|61|22|22|round|0\nT|aaaaaaaa-0000-4000-8000-000000000002|105|96|30|20|rect|0\nT|aaaaaaaa-0000-4000-8000-000000000003|105|132|22|22|round|0\nW|5|15,53;349,53;349,8;584,8","fingerprint":"sha256:793fd4efbe2bc58b3384c17366cd0cdbd9143f87abcd0139f929652c38ccd474"},{"name":"table_moved","note":"La table 1 glisse de 5 unités.","layout":{"version":2,"canvas":{"width":600,"height":400},"walls":[{"id":"wall-1","points":[[15.3,52.5],[348.6,52.5],[348.6,8.3],[584.2,8.3]],"thickness":5}],"elements":[{"id":"el-1","kind":"dj","label":"DJ","x":161.2,"y":129.4,"width":65,"height":19,"rotation":0},{"id":"el-2","kind":"bar","label":"Bar","x":300,"y":300,"width":120,"height":24,"rotation":90}],"labels":[{"id":"l1","text":"Piste","x":200,"y":200}],"zoneAreas":[{"id":"za1","zoneId":"bbbbbbbb-0000-4000-8000-000000000001","x":90,"y":50,"width":60,"height":120}],"tables":[{"id":"aaaaaaaa-0000-4000-8000-000000000001","name":"Table 1","number":"1","x":110.3,"y":60.7,"width":22,"height":22,"shape":"round","rotation":0,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C"},{"id":"aaaaaaaa-0000-4000-8000-000000000002","name":"Table 2","number":"2","x":105.3,"y":96.4,"width":30,"height":20,"shape":"rectangle","rotation":0,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C"},{"id":"aaaaaaaa-0000-4000-8000-000000000003","name":"Table 3","number":"3","x":105.3,"y":132.1,"width":22,"height":22,"shape":"round","rotation":0,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C"}],"background":{"opacity":0.4,"visible":true},"showTableLabels":true},"canonical":"vip-geo-1\nE|bar|300|300|120|24|90\nE|dj|161|129|65|19|0\nT|aaaaaaaa-0000-4000-8000-000000000001|110|61|22|22|round|0\nT|aaaaaaaa-0000-4000-8000-000000000002|105|96|30|20|rect|0\nT|aaaaaaaa-0000-4000-8000-000000000003|105|132|22|22|round|0\nW|5|15,53;349,53;349,8;584,8","fingerprint":"sha256:33b6723b51ef50db84fcce4d42b4e3ceb496f9c890a77ff0d1e0059eacff1006"},{"name":"table_rotated","note":"La table 2 tourne de 45°.","layout":{"version":2,"canvas":{"width":600,"height":400},"walls":[{"id":"wall-1","points":[[15.3,52.5],[348.6,52.5],[348.6,8.3],[584.2,8.3]],"thickness":5}],"elements":[{"id":"el-1","kind":"dj","label":"DJ","x":161.2,"y":129.4,"width":65,"height":19,"rotation":0},{"id":"el-2","kind":"bar","label":"Bar","x":300,"y":300,"width":120,"height":24,"rotation":90}],"labels":[{"id":"l1","text":"Piste","x":200,"y":200}],"zoneAreas":[{"id":"za1","zoneId":"bbbbbbbb-0000-4000-8000-000000000001","x":90,"y":50,"width":60,"height":120}],"tables":[{"id":"aaaaaaaa-0000-4000-8000-000000000001","name":"Table 1","number":"1","x":105.3,"y":60.7,"width":22,"height":22,"shape":"round","rotation":0,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C"},{"id":"aaaaaaaa-0000-4000-8000-000000000002","name":"Table 2","number":"2","x":105.3,"y":96.4,"width":30,"height":20,"shape":"rectangle","rotation":45,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C"},{"id":"aaaaaaaa-0000-4000-8000-000000000003","name":"Table 3","number":"3","x":105.3,"y":132.1,"width":22,"height":22,"shape":"round","rotation":0,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C"}],"background":{"opacity":0.4,"visible":true},"showTableLabels":true},"canonical":"vip-geo-1\nE|bar|300|300|120|24|90\nE|dj|161|129|65|19|0\nT|aaaaaaaa-0000-4000-8000-000000000001|105|61|22|22|round|0\nT|aaaaaaaa-0000-4000-8000-000000000002|105|96|30|20|rect|45\nT|aaaaaaaa-0000-4000-8000-000000000003|105|132|22|22|round|0\nW|5|15,53;349,53;349,8;584,8","fingerprint":"sha256:f94aedb65a38c33b02fae5a8e4f69d9450aa2719a75fdf204cc6f5037b16b9a5"},{"name":"table_resized","note":"La table 3 grandit et devient une étoile.","layout":{"version":2,"canvas":{"width":600,"height":400},"walls":[{"id":"wall-1","points":[[15.3,52.5],[348.6,52.5],[348.6,8.3],[584.2,8.3]],"thickness":5}],"elements":[{"id":"el-1","kind":"dj","label":"DJ","x":161.2,"y":129.4,"width":65,"height":19,"rotation":0},{"id":"el-2","kind":"bar","label":"Bar","x":300,"y":300,"width":120,"height":24,"rotation":90}],"labels":[{"id":"l1","text":"Piste","x":200,"y":200}],"zoneAreas":[{"id":"za1","zoneId":"bbbbbbbb-0000-4000-8000-000000000001","x":90,"y":50,"width":60,"height":120}],"tables":[{"id":"aaaaaaaa-0000-4000-8000-000000000001","name":"Table 1","number":"1","x":105.3,"y":60.7,"width":22,"height":22,"shape":"round","rotation":0,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C"},{"id":"aaaaaaaa-0000-4000-8000-000000000002","name":"Table 2","number":"2","x":105.3,"y":96.4,"width":30,"height":20,"shape":"rectangle","rotation":0,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C"},{"id":"aaaaaaaa-0000-4000-8000-000000000003","name":"Table 3","number":"3","x":105.3,"y":132.1,"width":40,"height":22,"shape":"star","rotation":0,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C"}],"background":{"opacity":0.4,"visible":true},"showTableLabels":true},"canonical":"vip-geo-1\nE|bar|300|300|120|24|90\nE|dj|161|129|65|19|0\nT|aaaaaaaa-0000-4000-8000-000000000001|105|61|22|22|round|0\nT|aaaaaaaa-0000-4000-8000-000000000002|105|96|30|20|rect|0\nT|aaaaaaaa-0000-4000-8000-000000000003|105|132|40|22|star|0\nW|5|15,53;349,53;349,8;584,8","fingerprint":"sha256:32342e225db10a57fadefb679393cf8d56c1643cd556c45e7b26f55d382fafa8"},{"name":"table_added","note":"Une table 4 est posée.","layout":{"version":2,"canvas":{"width":600,"height":400},"walls":[{"id":"wall-1","points":[[15.3,52.5],[348.6,52.5],[348.6,8.3],[584.2,8.3]],"thickness":5}],"elements":[{"id":"el-1","kind":"dj","label":"DJ","x":161.2,"y":129.4,"width":65,"height":19,"rotation":0},{"id":"el-2","kind":"bar","label":"Bar","x":300,"y":300,"width":120,"height":24,"rotation":90}],"labels":[{"id":"l1","text":"Piste","x":200,"y":200}],"zoneAreas":[{"id":"za1","zoneId":"bbbbbbbb-0000-4000-8000-000000000001","x":90,"y":50,"width":60,"height":120}],"tables":[{"id":"aaaaaaaa-0000-4000-8000-000000000001","name":"Table 1","number":"1","x":105.3,"y":60.7,"width":22,"height":22,"shape":"round","rotation":0,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C"},{"id":"aaaaaaaa-0000-4000-8000-000000000002","name":"Table 2","number":"2","x":105.3,"y":96.4,"width":30,"height":20,"shape":"rectangle","rotation":0,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C"},{"id":"aaaaaaaa-0000-4000-8000-000000000003","name":"Table 3","number":"3","x":105.3,"y":132.1,"width":22,"height":22,"shape":"round","rotation":0,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C"},{"id":"aaaaaaaa-0000-4000-8000-000000000004","name":"Table 4","number":"4","x":200,"y":200,"width":22,"height":22,"shape":"round","rotation":0,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C"}],"background":{"opacity":0.4,"visible":true},"showTableLabels":true},"canonical":"vip-geo-1\nE|bar|300|300|120|24|90\nE|dj|161|129|65|19|0\nT|aaaaaaaa-0000-4000-8000-000000000001|105|61|22|22|round|0\nT|aaaaaaaa-0000-4000-8000-000000000002|105|96|30|20|rect|0\nT|aaaaaaaa-0000-4000-8000-000000000003|105|132|22|22|round|0\nT|aaaaaaaa-0000-4000-8000-000000000004|200|200|22|22|round|0\nW|5|15,53;349,53;349,8;584,8","fingerprint":"sha256:c1512831ffb4b8ec6ef550a9710c0002ed9bf63ff350efd8c79aa4e97292ae4a"},{"name":"table_removed","note":"La table 3 est retirée.","layout":{"version":2,"canvas":{"width":600,"height":400},"walls":[{"id":"wall-1","points":[[15.3,52.5],[348.6,52.5],[348.6,8.3],[584.2,8.3]],"thickness":5}],"elements":[{"id":"el-1","kind":"dj","label":"DJ","x":161.2,"y":129.4,"width":65,"height":19,"rotation":0},{"id":"el-2","kind":"bar","label":"Bar","x":300,"y":300,"width":120,"height":24,"rotation":90}],"labels":[{"id":"l1","text":"Piste","x":200,"y":200}],"zoneAreas":[{"id":"za1","zoneId":"bbbbbbbb-0000-4000-8000-000000000001","x":90,"y":50,"width":60,"height":120}],"tables":[{"id":"aaaaaaaa-0000-4000-8000-000000000001","name":"Table 1","number":"1","x":105.3,"y":60.7,"width":22,"height":22,"shape":"round","rotation":0,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C"},{"id":"aaaaaaaa-0000-4000-8000-000000000002","name":"Table 2","number":"2","x":105.3,"y":96.4,"width":30,"height":20,"shape":"rectangle","rotation":0,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C"}],"background":{"opacity":0.4,"visible":true},"showTableLabels":true},"canonical":"vip-geo-1\nE|bar|300|300|120|24|90\nE|dj|161|129|65|19|0\nT|aaaaaaaa-0000-4000-8000-000000000001|105|61|22|22|round|0\nT|aaaaaaaa-0000-4000-8000-000000000002|105|96|30|20|rect|0\nW|5|15,53;349,53;349,8;584,8","fingerprint":"sha256:c4f06794bb8db87b16e46a0228c0277b14d9657340cfdd3515af3280c84689ac"},{"name":"wall_changed","note":"Un point du mur bouge.","layout":{"version":2,"canvas":{"width":600,"height":400},"walls":[{"id":"wall-1","points":[[15.3,52.5],[360,52.5],[348.6,8.3],[584.2,8.3]],"thickness":5}],"elements":[{"id":"el-1","kind":"dj","label":"DJ","x":161.2,"y":129.4,"width":65,"height":19,"rotation":0},{"id":"el-2","kind":"bar","label":"Bar","x":300,"y":300,"width":120,"height":24,"rotation":90}],"labels":[{"id":"l1","text":"Piste","x":200,"y":200}],"zoneAreas":[{"id":"za1","zoneId":"bbbbbbbb-0000-4000-8000-000000000001","x":90,"y":50,"width":60,"height":120}],"tables":[{"id":"aaaaaaaa-0000-4000-8000-000000000001","name":"Table 1","number":"1","x":105.3,"y":60.7,"width":22,"height":22,"shape":"round","rotation":0,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C"},{"id":"aaaaaaaa-0000-4000-8000-000000000002","name":"Table 2","number":"2","x":105.3,"y":96.4,"width":30,"height":20,"shape":"rectangle","rotation":0,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C"},{"id":"aaaaaaaa-0000-4000-8000-000000000003","name":"Table 3","number":"3","x":105.3,"y":132.1,"width":22,"height":22,"shape":"round","rotation":0,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C"}],"background":{"opacity":0.4,"visible":true},"showTableLabels":true},"canonical":"vip-geo-1\nE|bar|300|300|120|24|90\nE|dj|161|129|65|19|0\nT|aaaaaaaa-0000-4000-8000-000000000001|105|61|22|22|round|0\nT|aaaaaaaa-0000-4000-8000-000000000002|105|96|30|20|rect|0\nT|aaaaaaaa-0000-4000-8000-000000000003|105|132|22|22|round|0\nW|5|15,53;360,53;349,8;584,8","fingerprint":"sha256:99217fc32d9fcddbc5a1fe3928d02ad9db49e41eacc8d13637d4879811170283"},{"name":"element_moved","note":"La cabine DJ est déplacée.","layout":{"version":2,"canvas":{"width":600,"height":400},"walls":[{"id":"wall-1","points":[[15.3,52.5],[348.6,52.5],[348.6,8.3],[584.2,8.3]],"thickness":5}],"elements":[{"id":"el-1","kind":"dj","label":"DJ","x":220,"y":129.4,"width":65,"height":19,"rotation":0},{"id":"el-2","kind":"bar","label":"Bar","x":300,"y":300,"width":120,"height":24,"rotation":90}],"labels":[{"id":"l1","text":"Piste","x":200,"y":200}],"zoneAreas":[{"id":"za1","zoneId":"bbbbbbbb-0000-4000-8000-000000000001","x":90,"y":50,"width":60,"height":120}],"tables":[{"id":"aaaaaaaa-0000-4000-8000-000000000001","name":"Table 1","number":"1","x":105.3,"y":60.7,"width":22,"height":22,"shape":"round","rotation":0,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C"},{"id":"aaaaaaaa-0000-4000-8000-000000000002","name":"Table 2","number":"2","x":105.3,"y":96.4,"width":30,"height":20,"shape":"rectangle","rotation":0,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C"},{"id":"aaaaaaaa-0000-4000-8000-000000000003","name":"Table 3","number":"3","x":105.3,"y":132.1,"width":22,"height":22,"shape":"round","rotation":0,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C"}],"background":{"opacity":0.4,"visible":true},"showTableLabels":true},"canonical":"vip-geo-1\nE|bar|300|300|120|24|90\nE|dj|220|129|65|19|0\nT|aaaaaaaa-0000-4000-8000-000000000001|105|61|22|22|round|0\nT|aaaaaaaa-0000-4000-8000-000000000002|105|96|30|20|rect|0\nT|aaaaaaaa-0000-4000-8000-000000000003|105|132|22|22|round|0\nW|5|15,53;349,53;349,8;584,8","fingerprint":"sha256:6e60b58b0f8bd8dc7356c5d0a98a3bcc8d06e9fd089f5e097bd717ceb5e55f38"},{"name":"element_added","note":"Une scène est ajoutée, le bar retiré.","layout":{"version":2,"canvas":{"width":600,"height":400},"walls":[{"id":"wall-1","points":[[15.3,52.5],[348.6,52.5],[348.6,8.3],[584.2,8.3]],"thickness":5}],"elements":[{"id":"el-1","kind":"dj","label":"DJ","x":161.2,"y":129.4,"width":65,"height":19,"rotation":0},{"id":"el-3","kind":"stage","x":10,"y":10,"width":80,"height":40}],"labels":[{"id":"l1","text":"Piste","x":200,"y":200}],"zoneAreas":[{"id":"za1","zoneId":"bbbbbbbb-0000-4000-8000-000000000001","x":90,"y":50,"width":60,"height":120}],"tables":[{"id":"aaaaaaaa-0000-4000-8000-000000000001","name":"Table 1","number":"1","x":105.3,"y":60.7,"width":22,"height":22,"shape":"round","rotation":0,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C"},{"id":"aaaaaaaa-0000-4000-8000-000000000002","name":"Table 2","number":"2","x":105.3,"y":96.4,"width":30,"height":20,"shape":"rectangle","rotation":0,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C"},{"id":"aaaaaaaa-0000-4000-8000-000000000003","name":"Table 3","number":"3","x":105.3,"y":132.1,"width":22,"height":22,"shape":"round","rotation":0,"capacity":8,"zoneId":"bbbbbbbb-0000-4000-8000-000000000001","zoneName":"Cabina","zoneColor":"#F2B23C"}],"background":{"opacity":0.4,"visible":true},"showTableLabels":true},"canonical":"vip-geo-1\nE|dj|161|129|65|19|0\nE|stage|10|10|80|40|0\nT|aaaaaaaa-0000-4000-8000-000000000001|105|61|22|22|round|0\nT|aaaaaaaa-0000-4000-8000-000000000002|105|96|30|20|rect|0\nT|aaaaaaaa-0000-4000-8000-000000000003|105|132|22|22|round|0\nW|5|15,53;349,53;349,8;584,8","fingerprint":"sha256:70f6f6205bbc2e4a8e7cf1fa4f1cb39d46a6a074c392da3708f78f25be578550"},{"name":"v1_tables_only","note":"Plan v1 : seulement des tables, sans forme ni rotation.","layout":{"tables":[{"id":"aaaaaaaa-0000-4000-8000-000000000001","name":"Table 1","x":10,"y":20,"width":40,"height":40},{"id":"aaaaaaaa-0000-4000-8000-000000000002","name":"Table 2","x":60,"y":20}]},"canonical":"vip-geo-1\nT|aaaaaaaa-0000-4000-8000-000000000001|10|20|40|40|rect|0\nT|aaaaaaaa-0000-4000-8000-000000000002|60|20|40|40|rect|0","fingerprint":"sha256:6725b61008400c847b1685e919a69420699482f1618311a4344c66feeca7fd0b"},{"name":"v1_defaults","note":"Le même plan v1 avec ses valeurs par défaut écrites.","layout":{"version":2,"walls":[],"elements":[],"tables":[{"id":"aaaaaaaa-0000-4000-8000-000000000002","name":"x","x":60,"y":20,"width":40,"height":40,"shape":"rectangle","rotation":0},{"id":"aaaaaaaa-0000-4000-8000-000000000001","name":"y","x":10,"y":20,"width":40,"height":40,"shape":"square"}]},"canonical":"vip-geo-1\nT|aaaaaaaa-0000-4000-8000-000000000001|10|20|40|40|rect|0\nT|aaaaaaaa-0000-4000-8000-000000000002|60|20|40|40|rect|0","fingerprint":"sha256:6725b61008400c847b1685e919a69420699482f1618311a4344c66feeca7fd0b"},{"name":"junk","note":"Lignes abîmées : id illisible, doublon, pas un objet, demi négatif, valeur géante, largeur nulle, type inconnu, mur à un point, texte non numérique.","layout":{"tables":["oops",null,{"id":"table-12","x":1,"y":1},{"id":42},{"id":"aaaaaaaa-0000-4000-8000-000000000001","x":-2.5,"y":2.5,"width":0,"height":-5,"rotation":-90.5,"shape":"diamond"},{"id":"aaaaaaaa-0000-4000-8000-000000000001","x":999,"y":999},{"id":"aaaaaaaa-0000-4000-8000-000000000002","x":1000000000000,"y":"abc","width":"12.6","height":" 7 ","rotation":725}],"walls":[{"points":[[1,2]]},{"points":[[0,0],"x",[10.5,-10.5],[1]],"thickness":"épais"},"nope"],"elements":[{"kind":"piscine","x":5},{"kind":"wc","x":1,"y":2,"width":0.2,"height":0,"rotation":-45},7]},"canonical":"vip-geo-1\nE|custom|5|0|40|20|0\nE|wc|1|2|1|1|315\nT|aaaaaaaa-0000-4000-8000-000000000001|-3|3|1|1|diamond|269\nT|aaaaaaaa-0000-4000-8000-000000000002|1000000|0|13|7|rect|5\nW|3|0,0;11,-11","fingerprint":"sha256:e78e6a3024a0c8f3df973994df7bb815da1498fb7d1784592768f4b6ae47a68e"},{"name":"empty","note":"Plan vide.","layout":{},"canonical":"vip-geo-1","fingerprint":"sha256:ecb396675e6e71047971a8a5464946c5a941c7e767d90bfc8b7a850b9c49740f"},{"name":"not_a_plan","note":"Pas un plan.","layout":null,"canonical":"vip-geo-1","fingerprint":"sha256:ecb396675e6e71047971a8a5464946c5a941c7e767d90bfc8b7a850b9c49740f"}],"same":[["base","cosmetic"],["v1_tables_only","v1_defaults"],["empty","not_a_plan"]],"different":[["base","table_moved"],["base","table_rotated"],["base","table_resized"],["base","table_added"],["base","table_removed"],["base","wall_changed"],["base","element_moved"],["base","element_added"]],"diffs":[{"old":"base","new":"cosmetic","expect":{"changed":false,"tables":{"added":[],"removed":[],"moved":[],"rotated":[],"resized":[]},"walls":{"added":0,"removed":0},"elements":{"added":[],"removed":[],"moved":[]}}},{"old":"base","new":"table_moved","expect":{"changed":true,"tables":{"added":[],"removed":[],"moved":[{"id":"aaaaaaaa-0000-4000-8000-000000000001","label":"1"}],"rotated":[],"resized":[]},"walls":{"added":0,"removed":0},"elements":{"added":[],"removed":[],"moved":[]}}},{"old":"base","new":"table_rotated","expect":{"changed":true,"tables":{"added":[],"removed":[],"moved":[],"rotated":[{"id":"aaaaaaaa-0000-4000-8000-000000000002","label":"2"}],"resized":[]},"walls":{"added":0,"removed":0},"elements":{"added":[],"removed":[],"moved":[]}}},{"old":"base","new":"table_resized","expect":{"changed":true,"tables":{"added":[],"removed":[],"moved":[],"rotated":[],"resized":[{"id":"aaaaaaaa-0000-4000-8000-000000000003","label":"3"}]},"walls":{"added":0,"removed":0},"elements":{"added":[],"removed":[],"moved":[]}}},{"old":"base","new":"table_added","expect":{"changed":true,"tables":{"added":[{"id":"aaaaaaaa-0000-4000-8000-000000000004","label":"4"}],"removed":[],"moved":[],"rotated":[],"resized":[]},"walls":{"added":0,"removed":0},"elements":{"added":[],"removed":[],"moved":[]}}},{"old":"base","new":"table_removed","expect":{"changed":true,"tables":{"added":[],"removed":[{"id":"aaaaaaaa-0000-4000-8000-000000000003","label":"3"}],"moved":[],"rotated":[],"resized":[]},"walls":{"added":0,"removed":0},"elements":{"added":[],"removed":[],"moved":[]}}},{"old":"base","new":"wall_changed","expect":{"changed":true,"tables":{"added":[],"removed":[],"moved":[],"rotated":[],"resized":[]},"walls":{"added":1,"removed":1},"elements":{"added":[],"removed":[],"moved":[]}}},{"old":"base","new":"element_moved","expect":{"changed":true,"tables":{"added":[],"removed":[],"moved":[],"rotated":[],"resized":[]},"walls":{"added":0,"removed":0},"elements":{"added":[],"removed":[],"moved":["dj"]}}},{"old":"base","new":"element_added","expect":{"changed":true,"tables":{"added":[],"removed":[],"moved":[],"rotated":[],"resized":[]},"walls":{"added":0,"removed":0},"elements":{"added":["stage"],"removed":["bar"],"moved":[]}}}]}$fx$::jsonb
-- FIXTURES:END
  ;
  v_case jsonb; v_a jsonb; v_b jsonb; v_n int; v_m int; v_log text := '';
  v_event uuid; v_plan0 jsonb; v_plan jsonb; v_bg text; v_at timestamptz; v_fp text; v_fp2 text;
  v_rplan0 jsonb; v_rbg text; v_rat timestamptz;
  v_j jsonb; v_k jsonb; v_req1 uuid; v_req2 uuid; v_req3 uuid; v_req4 uuid;
  v_p1 uuid := gen_random_uuid(); v_p2 uuid := gen_random_uuid(); v_prefix text; v_man jsonb; v_bad jsonb; v_f text;
BEGIN
  -- ── 0. Empreinte : mêmes cas que le miroir TypeScript ─────────────────────────────────────────────────────────────
  IF jsonb_array_length(COALESCE(c_fx->'cases', '[]'::jsonb)) < 10 THEN
    RAISE EXCEPTION 'SMOKE_SETUP cas partagés absents : node scripts/vip-3d/sync-fingerprint-fixtures.mjs';
  END IF;
  FOR v_case IN SELECT * FROM jsonb_array_elements(c_fx->'cases') LOOP
    IF public._vip_plan_geometry_canonical(v_case->'layout') IS DISTINCT FROM v_case->>'canonical' THEN
      RAISE EXCEPTION 'SMOKE_FAIL texte canonique « % » : % ≠ %', v_case->>'name',
        public._vip_plan_geometry_canonical(v_case->'layout'), v_case->>'canonical';
    END IF;
    IF public.vip_plan_geometry_fingerprint(v_case->'layout') IS DISTINCT FROM v_case->>'fingerprint' THEN
      RAISE EXCEPTION 'SMOKE_FAIL empreinte « % »', v_case->>'name';
    END IF;
  END LOOP;
  FOR v_case IN SELECT * FROM jsonb_array_elements(c_fx->'diffs') LOOP
    SELECT c->'layout' INTO v_a FROM jsonb_array_elements(c_fx->'cases') c WHERE c->>'name' = v_case->>'old';
    SELECT c->'layout' INTO v_b FROM jsonb_array_elements(c_fx->'cases') c WHERE c->>'name' = v_case->>'new';
    IF public._vip_plan_geometry_diff(v_a, v_b) IS DISTINCT FROM v_case->'expect' THEN
      RAISE EXCEPTION 'SMOKE_FAIL écart % → % : %', v_case->>'old', v_case->>'new', public._vip_plan_geometry_diff(v_a, v_b);
    END IF;
  END LOOP;
  v_log := v_log || format('empreinte %s cas, écart %s cas · ', jsonb_array_length(c_fx->'cases'), jsonb_array_length(c_fx->'diffs'));

  -- ── Préparation (postgres) ────────────────────────────────────────────────────────────────────────────────────────
  DELETE FROM vip_3d_event_cuts WHERE event_id = c_rooftop;
  DELETE FROM vip_3d_packages WHERE venue_id = c_venue OR organizer_user_id = c_org;
  DELETE FROM vip_3d_requests WHERE venue_id = c_venue OR organizer_user_id = c_org;
  UPDATE app_settings SET vip_3d_enabled = false WHERE id = 'global';
  UPDATE venues SET vip_placement_enabled = true WHERE id = c_venue;
  UPDATE events SET tables_mode = 'elite', is_active = true, tables_enabled = true, status = 'active', cancelled_at = NULL WHERE id = c_rooftop;
  SELECT e.id INTO v_event FROM events e
   WHERE e.venue_id = c_venue AND e.is_active AND e.tables_enabled AND e.status = 'active' AND e.cancelled_at IS NULL
     AND e.tables_mode IS DISTINCT FROM 'basic' AND e.start_at > now()
     AND NOT EXISTS (SELECT 1 FROM venue_floor_plans fp WHERE fp.event_id = e.id)
   ORDER BY e.start_at LIMIT 1;
  SELECT layout, background_image_url, updated_at INTO v_plan0, v_bg, v_at FROM venue_floor_plans WHERE venue_id = c_venue AND event_id IS NULL;
  SELECT layout, background_image_url, updated_at INTO v_rplan0, v_rbg, v_rat FROM venue_floor_plans WHERE event_id = c_rooftop;
  IF v_event IS NULL OR v_plan0 IS NULL OR v_rplan0 IS NULL
     OR (SELECT count(*) FROM _vip_plan_geometry_tables(v_plan0)) < 2 OR (SELECT count(*) FROM _vip_plan_geometry_tables(v_rplan0)) < 2 THEN
    RAISE EXCEPTION 'SMOKE_SETUP données démo absentes (soirée %, plan du club %, plan Rooftop %)', v_event, v_plan0 IS NOT NULL, v_rplan0 IS NOT NULL;
  END IF;
  v_fp := vip_plan_geometry_fingerprint(v_plan0);

  -- ── 1. Compte sans droit : tout est refusé ────────────────────────────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_nobody, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_nobody::text, true);
  PERFORM set_config('role', 'authenticated', true);
  FOREACH v_f IN ARRAY ARRAY[
    format('SELECT vip_3d_state(%L)', c_venue),
    format('SELECT vip_3d_state(NULL, %L)', c_org),
    format('SELECT vip_3d_request(%L, NULL, NULL, NULL, %L, %L)', c_venue, 'X', '+33600000000'),
    format('SELECT vip_3d_set_visible(%L, NULL, false)', c_venue),
    format('SELECT vip_3d_reactivate(%L)', c_venue),
    format('SELECT vip_3d_plan_impact(%L, NULL, %L::jsonb)', c_venue, '{}'),
    'SELECT admin_vip_3d_requests()',
    format('SELECT admin_vip_3d_activate(%L, %L)', v_p1, 'x'),
    format('SELECT admin_vip_3d_disable(%L, %L)', v_p1, 'x'),
    format('SELECT admin_vip_3d_register_package(%L, %L::jsonb, NULL, %L)', v_p1, '{}', c_venue)
  ] LOOP
    BEGIN
      EXECUTE v_f;
      RAISE EXCEPTION 'SMOKE_FAIL sans droit, accepté : %', v_f;
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM NOT LIKE 'not_allowed%' THEN RAISE EXCEPTION 'SMOKE_FAIL sans droit, % → %', v_f, SQLERRM; END IF;
    END;
  END LOOP;
  -- Les tables ne se lisent pas en direct (RLS sans policy, droits retirés).
  BEGIN
    PERFORM count(*) FROM vip_3d_packages;
    RAISE EXCEPTION 'SMOKE_FAIL vip_3d_packages lisible en direct';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  v_log := v_log || 'sans droit refusé ×10 · ';

  -- ── 2. Demande d'un club ──────────────────────────────────────────────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_owner, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_owner::text, true);
  v_j := vip_3d_state(c_venue);
  IF v_j->>'scope' <> 'venue' OR v_j->'request' <> 'null'::jsonb OR v_j->'package' <> 'null'::jsonb
     OR (v_j->'plan'->>'tables')::int < 2 OR v_j->'plan'->>'fingerprint' <> v_fp OR (v_j->>'enabled')::boolean THEN
    RAISE EXCEPTION 'SMOKE_FAIL état initial du club %', v_j;
  END IF;
  BEGIN
    PERFORM vip_3d_request(c_venue, NULL, NULL, NULL, 'Sans contact');
    RAISE EXCEPTION 'SMOKE_FAIL demande sans téléphone ni e-mail acceptée';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'vip_3d_contact_required%' THEN RAISE EXCEPTION 'SMOKE_FAIL contact : %', SQLERRM; END IF;
  END;
  v_j := vip_3d_request(c_venue, NULL, NULL, NULL, 'Paul Démo', '+33612345678', 'owner@womber.fr', 'Salle refaite cet été');
  v_req1 := (v_j->>'request_id')::uuid;
  IF v_j->>'kind' <> 'new' THEN RAISE EXCEPTION 'SMOKE_FAIL première demande pas « new » : %', v_j; END IF;
  BEGIN
    PERFORM vip_3d_request(c_venue, NULL, NULL, NULL, 'Paul Démo', '+33612345678');
    RAISE EXCEPTION 'SMOKE_FAIL deux demandes ouvertes pour un club';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'vip_3d_request_open%' THEN RAISE EXCEPTION 'SMOKE_FAIL double demande : %', SQLERRM; END IF;
  END;
  IF (vip_3d_state(c_venue))->'request'->>'status' <> 'to_contact' THEN RAISE EXCEPTION 'SMOKE_FAIL demande non relue'; END IF;
  -- Le propriétaire du club n'agit pas pour un organisateur.
  BEGIN
    PERFORM vip_3d_request(NULL, c_org, c_rooftop, NULL, 'X', '+33600000000');
    RAISE EXCEPTION 'SMOKE_FAIL le club demande pour un organisateur';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'not_allowed%' THEN RAISE EXCEPTION 'SMOKE_FAIL portée : %', SQLERRM; END IF;
  END;

  -- ── 3. Demande d'un organisateur (plan de SA soirée) ──────────────────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_org, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_org::text, true);
  BEGIN
    PERFORM vip_3d_request(NULL, c_org, NULL, NULL, 'Orga', '+33600000000');
    RAISE EXCEPTION 'SMOKE_FAIL demande organisateur sans plan visé';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'vip_3d_target_required%' THEN RAISE EXCEPTION 'SMOKE_FAIL cible : %', SQLERRM; END IF;
  END;
  BEGIN
    PERFORM vip_3d_request(NULL, c_org, v_event, NULL, 'Orga', '+33600000000');
    RAISE EXCEPTION 'SMOKE_FAIL demande sur la soirée d''un autre';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'not_allowed%' THEN RAISE EXCEPTION 'SMOKE_FAIL soirée d''un autre : %', SQLERRM; END IF;
  END;
  v_req2 := (vip_3d_request(NULL, c_org, c_rooftop, NULL, 'Organisateur Démo', NULL, 'organizer@womber.fr')->>'request_id')::uuid;

  PERFORM set_config('role', 'postgres', true);
  SELECT count(*) INTO v_n FROM admin_notifications
   WHERE notification_type = 'admin_vip_3d_request' AND dedup_key IN ('vip3d_request:' || v_req1, 'vip3d_request:' || v_req2);
  IF v_n <> 2 THEN RAISE EXCEPTION 'SMOKE_FAIL alertes de demande : % au lieu de 2', v_n; END IF;
  v_log := v_log || 'demandes club + organisateur, 2 alertes · ';

  -- ── 4. Super admin : liste, détail, refus, fabrication ────────────────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_admin, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_admin::text, true);
  PERFORM set_config('role', 'authenticated', true);
  v_j := admin_vip_3d_requests();
  SELECT count(*) INTO v_n FROM jsonb_array_elements(v_j->'requests') r WHERE (r->>'id')::uuid IN (v_req1, v_req2);
  IF v_n <> 2 OR jsonb_array_length(admin_vip_3d_requests('refused')->'requests') <> 0 THEN RAISE EXCEPTION 'SMOKE_FAIL liste admin %', v_j; END IF;
  v_j := admin_vip_3d_request(v_req1);
  IF v_j->'account'->>'key' <> 'venue:womber' OR v_j->'plan_snapshot' IS DISTINCT FROM v_plan0
     OR v_j->'live_plan'->>'fingerprint' <> v_fp OR (v_j->'changed_since_request'->>'changed')::boolean THEN
    RAISE EXCEPTION 'SMOKE_FAIL détail admin';
  END IF;
  BEGIN
    PERFORM admin_vip_3d_request_set(v_req2, 'refuse');
    RAISE EXCEPTION 'SMOKE_FAIL refus sans motif';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'reason_required%' THEN RAISE EXCEPTION 'SMOKE_FAIL refus sans motif : %', SQLERRM; END IF;
  END;
  v_j := admin_vip_3d_request_set(v_req2, 'refuse', NULL, 'Une seule soirée dans cette salle');
  IF v_j->>'status' <> 'refused' OR v_j->>'refused_reason' IS NULL THEN RAISE EXCEPTION 'SMOKE_FAIL refus %', v_j; END IF;
  v_j := admin_vip_3d_request_set(v_req1, 'start', 'Rendez-vous photos mardi');
  IF v_j->>'status' <> 'in_progress' OR v_j->>'admin_note' <> 'Rendez-vous photos mardi' THEN RAISE EXCEPTION 'SMOKE_FAIL fabrication %', v_j; END IF;
  PERFORM admin_vip_3d_request_set(v_req1, 'note', 'Note changée');

  PERFORM set_config('role', 'postgres', true);
  IF NOT EXISTS (SELECT 1 FROM organizer_notifications WHERE organizer_user_id = c_org AND notification_type = 'vip_3d_refused' AND dedup_key = 'vip3d_refused:' || v_req2)
     OR (SELECT count(*) FROM admin_audit_log WHERE admin_id = c_admin AND entity_type = 'vip_3d_request'
           AND action IN ('vip_3d_request_refuse', 'vip_3d_request_start') AND entity_id IN (v_req1::text, v_req2::text)) <> 2 THEN
    RAISE EXCEPTION 'SMOKE_FAIL refus : notification ou journal d''audit absent';
  END IF;

  -- Après un refus, l'organisateur peut redemander (la demande refusée n'est plus « ouverte »).
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_org, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_org::text, true);
  PERFORM set_config('role', 'authenticated', true);
  IF (vip_3d_state(NULL, c_org))->'request'->>'status' <> 'refused' THEN RAISE EXCEPTION 'SMOKE_FAIL refus non relu par l''organisateur'; END IF;
  v_req3 := (vip_3d_request(NULL, c_org, c_rooftop, NULL, 'Organisateur Démo', '+33611111111')->>'request_id')::uuid;
  v_log := v_log || 'refus (motif, journal, notification) puis nouvelle demande · ';

  -- ── 5. Livraison d'un paquet au club : contrôle ───────────────────────────────────────────────────────────────────
  PERFORM set_config('role', 'postgres', true);
  v_prefix := 'v-' || c_venue || '/' || v_p1 || '/';
  SELECT jsonb_build_object(
           'format', 1, 'plan_fingerprint', v_fp,
           'views', jsonb_build_object('top', jsonb_build_object('image', 'top.webp', 'light', 'top_light.webp', 'size', '[1755, 2700]'::jsonb)),
           'sectors', '[]'::jsonb, 'marks', '{}'::jsonb,
           'tables', jsonb_object_agg(t.id,
              jsonb_build_object('at', jsonb_build_object('top', jsonb_build_object('c', jsonb_build_array(0.5, 0.1 * t.rn), 'r', 55)))
              || CASE WHEN t.rn > 1 THEN jsonb_build_object('seat', jsonb_build_object('image', 'seat_' || t.rn || '.jpg')) ELSE '{}'::jsonb END),
           'flights', jsonb_build_array(jsonb_build_object('from', 'top', 'to', 'seat:' || min(t.id), 'video', 'fly_1.mp4')))
    INTO v_man
    FROM (SELECT id, row_number() OVER (ORDER BY id) AS rn FROM _vip_plan_geometry_tables(v_plan0)) t;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_admin, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_admin::text, true);
  PERFORM set_config('role', 'authenticated', true);
  -- Fichiers pas encore déposés : refusé, rien n'est écrit.
  v_j := admin_vip_3d_register_package(v_p1, v_man, v_req1);
  IF (v_j->>'ok')::boolean OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_j->'checks') c WHERE c->>'code' = 'files' AND c->>'level' = 'error') THEN
    RAISE EXCEPTION 'SMOKE_FAIL paquet sans fichiers accepté %', v_j;
  END IF;

  PERFORM set_config('role', 'postgres', true);
  IF EXISTS (SELECT 1 FROM vip_3d_packages WHERE id = v_p1) THEN RAISE EXCEPTION 'SMOKE_FAIL paquet refusé mais écrit'; END IF;
  INSERT INTO storage.objects (bucket_id, name, metadata)
  SELECT 'vip-3d', v_prefix || f.name, jsonb_build_object('size', CASE WHEN f.name = 'top.webp' THEN 450000 ELSE 200000 END, 'mimetype', 'image/webp')
    FROM (SELECT DISTINCT name FROM _vip_3d_manifest_files(v_man)) f;

  PERFORM set_config('role', 'authenticated', true);
  -- Empreinte d'un autre plan ; table inconnue ; table du plan oubliée.
  v_j := admin_vip_3d_register_package(v_p1, jsonb_set(v_man, '{plan_fingerprint}', '"sha256:autre"'), v_req1);
  IF (v_j->>'ok')::boolean OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_j->'checks') c WHERE c->>'code' = 'fingerprint' AND c->>'level' = 'error') THEN
    RAISE EXCEPTION 'SMOKE_FAIL mauvaise empreinte acceptée %', v_j;
  END IF;
  v_bad := jsonb_set(v_man, '{tables,99}', '{"at": {"top": {"c": [0.1, 0.1], "r": 5}}}');
  v_j := admin_vip_3d_register_package(v_p1, v_bad, v_req1);
  IF (v_j->>'ok')::boolean OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_j->'checks') c WHERE c->>'code' = 'tables_unknown' AND c->>'level' = 'error') THEN
    RAISE EXCEPTION 'SMOKE_FAIL table inconnue acceptée %', v_j;
  END IF;
  v_bad := v_man #- ARRAY['tables', (SELECT max(k) FROM jsonb_object_keys(v_man->'tables') k)];
  v_j := admin_vip_3d_register_package(v_p1, v_bad, v_req1);
  IF (v_j->>'ok')::boolean OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_j->'checks') c WHERE c->>'code' = 'tables_placed' AND c->>'level' = 'error') THEN
    RAISE EXCEPTION 'SMOKE_FAIL table oubliée acceptée %', v_j;
  END IF;
  v_j := admin_vip_3d_register_package(v_p1, jsonb_set(v_man, '{format}', '2'), v_req1);
  IF (v_j->>'ok')::boolean THEN RAISE EXCEPTION 'SMOKE_FAIL format 2 accepté'; END IF;
  -- Le bon : accepté, avec deux avertissements (une table sans vue assise, la vue de haut trop lourde).
  v_j := admin_vip_3d_register_package(v_p1, v_man, v_req1);
  IF NOT (v_j->>'ok')::boolean OR v_j->>'status' <> 'checked' OR v_j->>'storage_prefix' <> v_prefix
     OR (SELECT count(*) FROM jsonb_array_elements(v_j->'checks') c WHERE c->>'level' = 'error') <> 0
     OR (SELECT count(*) FROM jsonb_array_elements(v_j->'checks') c WHERE c->>'level' = 'warning' AND c->>'code' IN ('seat_missing', 'weight')) <> 2 THEN
    RAISE EXCEPTION 'SMOKE_FAIL paquet correct refusé %', v_j;
  END IF;

  -- Pas encore activé : rien pour le client.
  PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('role', 'anon', true);
  IF get_event_vip_3d(v_event) IS NOT NULL THEN RAISE EXCEPTION 'SMOKE_FAIL 3D montrée avant activation'; END IF;

  -- ── 6. Activation ─────────────────────────────────────────────────────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_admin, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_admin::text, true);
  PERFORM set_config('role', 'authenticated', true);
  BEGIN
    PERFORM admin_vip_3d_activate(v_p1, '  ');
    RAISE EXCEPTION 'SMOKE_FAIL activation sans motif';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'reason_required%' THEN RAISE EXCEPTION 'SMOKE_FAIL activation sans motif : %', SQLERRM; END IF;
  END;
  v_j := admin_vip_3d_activate(v_p1, 'Livraison Casanova (smoke)');
  IF v_j->>'status' <> 'active' THEN RAISE EXCEPTION 'SMOKE_FAIL activation %', v_j; END IF;

  PERFORM set_config('role', 'postgres', true);
  IF (SELECT status FROM vip_3d_requests WHERE id = v_req1) <> 'delivered'
     OR NOT EXISTS (SELECT 1 FROM staff_notifications WHERE venue_id = c_venue AND notification_type = 'vip_3d_live' AND dedup_key = 'vip3d_live:' || v_p1)
     OR NOT EXISTS (SELECT 1 FROM admin_audit_log WHERE action = 'vip_3d_activate' AND entity_id = v_p1::text AND metadata->>'reason' = 'Livraison Casanova (smoke)') THEN
    RAISE EXCEPTION 'SMOKE_FAIL activation : demande, notification ou journal';
  END IF;
  v_log := v_log || 'paquet contrôlé (5 refus, 2 avertissements) et activé · ';

  -- ── 7. Lecture publique (interrupteur ÉTEINT : la démo seule la voit) ─────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('role', 'anon', true);
  v_j := get_event_vip_3d(v_event);
  IF v_j IS NULL OR v_j->>'package_id' <> v_p1::text OR v_j->>'storage_prefix' <> v_prefix OR NOT (v_j->>'client_picks')::boolean
     OR jsonb_array_length(v_j->'plan_tables') <> (SELECT count(*) FROM jsonb_object_keys(v_man->'tables'))
     OR v_j->'manifest'->'views'->'top'->>'image' <> 'top.webp' OR v_j->'plan_tables'->0->>'number' IS NULL THEN
    RAISE EXCEPTION 'SMOKE_FAIL lecture publique %', v_j;
  END IF;
  IF get_event_vip_3d(gen_random_uuid()) IS NOT NULL THEN RAISE EXCEPTION 'SMOKE_FAIL soirée inconnue'; END IF;

  -- Club qui place lui-même : la 3D reste, sans numéros de table (D10).
  PERFORM set_config('role', 'postgres', true);
  UPDATE venues SET vip_placement_enabled = false WHERE id = c_venue;
  PERFORM set_config('role', 'anon', true);
  v_j := get_event_vip_3d(v_event);
  IF v_j IS NULL OR (v_j->>'client_picks')::boolean OR v_j->'plan_tables'->0 ? 'number' OR NOT (v_j->'plan_tables'->0 ? 'id') THEN
    RAISE EXCEPTION 'SMOKE_FAIL club qui place %', v_j->'plan_tables'->0;
  END IF;
  PERFORM set_config('role', 'postgres', true);
  UPDATE venues SET vip_placement_enabled = true WHERE id = c_venue;
  -- Une soirée du club avec son plan propre garde la 2D.
  INSERT INTO venue_floor_plans (venue_id, event_id, layout) VALUES (c_venue, v_event, v_plan0);
  PERFORM set_config('role', 'anon', true);
  IF get_event_vip_3d(v_event) IS NOT NULL THEN RAISE EXCEPTION 'SMOKE_FAIL soirée à plan propre montrée en 3D du club'; END IF;
  PERFORM set_config('role', 'postgres', true);
  DELETE FROM venue_floor_plans WHERE event_id = v_event;
  v_log := v_log || 'lecture publique (démo, club qui place, plan propre) · ';

  -- ── 8. Interrupteur du pro ────────────────────────────────────────────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_owner, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_owner::text, true);
  PERFORM set_config('role', 'authenticated', true);
  v_j := vip_3d_state(c_venue);
  IF v_j->'package'->>'status' <> 'active' OR NOT (v_j->'package'->>'owner_visible')::boolean OR (v_j->>'can_reactivate')::boolean
     OR v_j->'request'->>'status' <> 'delivered' THEN
    RAISE EXCEPTION 'SMOKE_FAIL état du club après activation %', v_j - 'package';
  END IF;
  PERFORM vip_3d_set_visible(c_venue, NULL, false);
  IF get_event_vip_3d(v_event) IS NOT NULL THEN RAISE EXCEPTION 'SMOKE_FAIL 3D montrée, interrupteur du pro éteint'; END IF;
  PERFORM vip_3d_set_visible(c_venue, NULL, true);
  IF get_event_vip_3d(v_event) IS NULL THEN RAISE EXCEPTION 'SMOKE_FAIL 3D absente, interrupteur du pro rallumé'; END IF;
  v_log := v_log || 'interrupteur du pro · ';

  -- ── 9. Changement de prix / capacité / nom : ne coupe pas ─────────────────────────────────────────────────────────
  v_plan := jsonb_set(jsonb_set(jsonb_set(v_plan0, '{tables,0,capacity}', '14'), '{tables,0,name}', '"Table du patron"'), '{tables,1,color}', '"#00FF00"');
  v_j := vip_3d_plan_impact(c_venue, NULL, v_plan);
  IF (v_j->>'cuts')::boolean OR (v_j->>'changes_geometry')::boolean THEN RAISE EXCEPTION 'SMOKE_FAIL un changement de capacité couperait %', v_j; END IF;
  v_at := (vip_save_floor_plan(c_venue, NULL, v_plan, v_bg, v_at)->>'updated_at')::timestamptz;
  IF (vip_3d_state(c_venue))->'package'->>'status' <> 'active' OR get_event_vip_3d(v_event) IS NULL THEN
    RAISE EXCEPTION 'SMOKE_FAIL un changement de capacité a coupé la 3D';
  END IF;

  -- ── 10. Déplacer une table : coupe, prévient le club ET Yuno ──────────────────────────────────────────────────────
  v_plan := jsonb_set(v_plan0, '{tables,0,x}', to_jsonb(_fx_num.x + 30)) FROM (SELECT (v_plan0 #>> '{tables,0,x}')::numeric AS x) _fx_num;
  v_j := vip_3d_plan_impact(c_venue, NULL, v_plan);
  IF NOT (v_j->>'cuts')::boolean OR jsonb_array_length(v_j->'diff'->'tables'->'moved') <> 1 OR v_j->>'package_id' <> v_p1::text THEN
    RAISE EXCEPTION 'SMOKE_FAIL à blanc, déplacement %', v_j;
  END IF;
  v_at := (vip_save_floor_plan(c_venue, NULL, v_plan, v_bg, v_at)->>'updated_at')::timestamptz;
  v_j := vip_3d_state(c_venue);
  IF v_j->'package'->>'status' <> 'outdated' OR v_j->'package'->>'disabled_reason' <> 'plan_changed'
     OR jsonb_array_length(v_j->'package'->'plan_diff'->'tables'->'moved') <> 1 OR (v_j->>'can_reactivate')::boolean THEN
    RAISE EXCEPTION 'SMOKE_FAIL coupure %', v_j->'package' - 'manifest';
  END IF;
  IF get_event_vip_3d(v_event) IS NOT NULL THEN RAISE EXCEPTION 'SMOKE_FAIL 3D montrée après la coupure'; END IF;
  BEGIN
    PERFORM vip_3d_reactivate(c_venue);
    RAISE EXCEPTION 'SMOKE_FAIL réactivation avec un plan différent';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'vip_3d_plan_differs%' THEN RAISE EXCEPTION 'SMOKE_FAIL réactivation refusée : %', SQLERRM; END IF;
  END;
  v_fp2 := v_j->'plan'->>'fingerprint';

  PERFORM set_config('role', 'postgres', true);
  SELECT count(*) INTO v_n FROM admin_notifications WHERE notification_type = 'admin_vip_3d_cut' AND reference_id = v_p1::text;
  SELECT count(*) INTO v_m FROM staff_notifications WHERE venue_id = c_venue AND notification_type = 'vip_3d_outdated' AND reference_id = v_p1;
  IF v_n <> 1 OR v_m <> 1 OR NOT EXISTS (SELECT 1 FROM admin_notifications WHERE dedup_key = 'vip3d_cut:' || v_p1 || ':' || v_fp2) THEN
    RAISE EXCEPTION 'SMOKE_FAIL notifications de coupure : admin %, club %', v_n, v_m;
  END IF;

  -- ── 11. Remise à l'identique : la 3D ne revient PAS seule, « Réactiver la 3D » la remet ───────────────────────────
  PERFORM set_config('role', 'authenticated', true);
  v_j := vip_3d_plan_impact(c_venue, NULL, v_plan0);
  IF NOT (v_j->>'restores')::boolean OR (v_j->>'cuts')::boolean THEN RAISE EXCEPTION 'SMOKE_FAIL à blanc, remise à l''identique %', v_j; END IF;
  v_at := (vip_save_floor_plan(c_venue, NULL, v_plan0, v_bg, v_at)->>'updated_at')::timestamptz;
  v_j := vip_3d_state(c_venue);
  IF v_j->'package'->>'status' <> 'outdated' OR NOT (v_j->>'can_reactivate')::boolean OR get_event_vip_3d(v_event) IS NOT NULL THEN
    RAISE EXCEPTION 'SMOKE_FAIL la 3D est revenue seule, ou la réactivation n''est pas proposée';
  END IF;
  PERFORM vip_3d_reactivate(c_venue);
  IF (vip_3d_state(c_venue))->'package'->>'status' <> 'active' OR get_event_vip_3d(v_event) IS NULL THEN
    RAISE EXCEPTION 'SMOKE_FAIL réactivation';
  END IF;

  -- Rejoué : le même déplacement une seconde fois recoupe, sans seconde alerte (même clé).
  v_at := (vip_save_floor_plan(c_venue, NULL, v_plan, v_bg, v_at)->>'updated_at')::timestamptz;
  IF (vip_3d_state(c_venue))->'package'->>'status' <> 'outdated' THEN RAISE EXCEPTION 'SMOKE_FAIL seconde coupure'; END IF;
  PERFORM set_config('role', 'postgres', true);
  SELECT count(*) INTO v_n FROM admin_notifications WHERE notification_type = 'admin_vip_3d_cut' AND reference_id = v_p1::text;
  SELECT count(*) INTO v_m FROM staff_notifications WHERE venue_id = c_venue AND notification_type = 'vip_3d_outdated' AND reference_id = v_p1;
  IF v_n <> 1 OR v_m <> 1 THEN RAISE EXCEPTION 'SMOKE_FAIL alerte en double après rejeu : admin %, club %', v_n, v_m; END IF;
  PERFORM set_config('role', 'authenticated', true);
  v_at := (vip_save_floor_plan(c_venue, NULL, v_plan0, v_bg, v_at)->>'updated_at')::timestamptz;
  PERFORM vip_3d_reactivate(c_venue);
  v_log := v_log || 'capacité : pas de coupure ; déplacement : coupure + 1 alerte admin (1 après rejeu) ; identique + réactivation · ';

  -- Demande de mise à jour puis annulation.
  v_j := vip_3d_request(c_venue, NULL, NULL, NULL, 'Paul Démo', '+33612345678');
  v_req4 := (v_j->>'request_id')::uuid;
  IF v_j->>'kind' <> 'update' THEN RAISE EXCEPTION 'SMOKE_FAIL demande avec paquet pas « update »'; END IF;
  IF vip_3d_cancel_request(v_req4)->>'status' <> 'cancelled' THEN RAISE EXCEPTION 'SMOKE_FAIL annulation'; END IF;
  BEGIN
    PERFORM vip_3d_cancel_request(v_req4);
    RAISE EXCEPTION 'SMOKE_FAIL annulation deux fois';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'vip_3d_request_closed%' THEN RAISE EXCEPTION 'SMOKE_FAIL annulation deux fois : %', SQLERRM; END IF;
  END;

  -- ── 12. Coupure par Yuno : seul Yuno rallume ──────────────────────────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_admin, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_admin::text, true);
  IF admin_vip_3d_disable(v_p1, 'Image à refaire')->>'disabled_reason' <> 'yuno' THEN RAISE EXCEPTION 'SMOKE_FAIL coupure Yuno'; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_owner, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_owner::text, true);
  IF (vip_3d_state(c_venue)->>'can_reactivate')::boolean THEN RAISE EXCEPTION 'SMOKE_FAIL réactivation proposée après une coupure Yuno'; END IF;
  BEGIN
    PERFORM vip_3d_reactivate(c_venue);
    RAISE EXCEPTION 'SMOKE_FAIL le club rallume une 3D coupée par Yuno';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'vip_3d_plan_differs%' THEN RAISE EXCEPTION 'SMOKE_FAIL coupure Yuno : %', SQLERRM; END IF;
  END;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_admin, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_admin::text, true);
  PERFORM admin_vip_3d_activate(v_p1, 'Image refaite');
  v_log := v_log || 'coupure Yuno · ';

  -- ── 13. Organisateur : paquet pour la salle de SA soirée, coupure de la soirée, réactivation ──────────────────────
  PERFORM set_config('role', 'postgres', true);
  v_prefix := 'o-' || c_org || '/' || v_p2 || '/';
  SELECT jsonb_build_object(
           'format', 1, 'plan_fingerprint', vip_plan_geometry_fingerprint(v_rplan0),
           'views', jsonb_build_object('top', jsonb_build_object('image', 'top.webp', 'size', '[1755, 2700]'::jsonb)),
           'sectors', '[]'::jsonb, 'marks', '{}'::jsonb, 'flights', '[]'::jsonb,
           'tables', jsonb_object_agg(t.id, jsonb_build_object(
              'at', jsonb_build_object('top', jsonb_build_object('c', jsonb_build_array(0.5, 0.5), 'r', 55)),
              'seat', jsonb_build_object('image', 'seat.jpg'))))
    INTO v_man FROM _vip_plan_geometry_tables(v_rplan0) t;
  INSERT INTO storage.objects (bucket_id, name, metadata)
  VALUES ('vip-3d', v_prefix || 'top.webp', '{"size": 100000}'), ('vip-3d', v_prefix || 'seat.jpg', '{"size": 300000}');
  PERFORM set_config('role', 'authenticated', true);
  PERFORM admin_vip_3d_request_set(v_req3, 'start');
  v_j := admin_vip_3d_register_package(v_p2, v_man, v_req3);
  IF NOT (v_j->>'ok')::boolean OR (SELECT count(*) FROM jsonb_array_elements(v_j->'checks') c WHERE c->>'level' <> 'ok') <> 0 THEN
    RAISE EXCEPTION 'SMOKE_FAIL paquet organisateur %', v_j;
  END IF;
  PERFORM admin_vip_3d_activate(v_p2, 'Salle du Rooftop (smoke)');

  PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('role', 'anon', true);
  v_j := get_event_vip_3d(c_rooftop);
  IF v_j IS NULL OR v_j->>'scope' <> 'organizer' OR v_j->>'package_id' <> v_p2::text THEN RAISE EXCEPTION 'SMOKE_FAIL lecture publique organisateur %', v_j; END IF;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_org, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_org::text, true);
  PERFORM set_config('role', 'authenticated', true);
  v_plan := jsonb_set(v_rplan0, '{tables,0,y}', to_jsonb(_fx_num.y + 40)) FROM (SELECT (v_rplan0 #>> '{tables,0,y}')::numeric AS y) _fx_num;
  IF NOT (vip_3d_plan_impact(NULL, c_rooftop, v_plan)->>'cuts')::boolean THEN RAISE EXCEPTION 'SMOKE_FAIL à blanc organisateur'; END IF;
  v_rat := (vip_save_floor_plan(NULL, c_rooftop, v_plan, v_rbg, v_rat)->>'updated_at')::timestamptz;
  v_j := vip_3d_state(NULL, c_org, c_rooftop);
  IF v_j->'event_cut' = 'null'::jsonb OR v_j->'package'->>'status' <> 'active' OR (v_j->>'can_reactivate')::boolean
     OR jsonb_array_length(v_j->'packages') <> 1 OR get_event_vip_3d(c_rooftop) IS NOT NULL THEN
    RAISE EXCEPTION 'SMOKE_FAIL coupure de la soirée %', v_j - 'package' - 'packages';
  END IF;
  -- Le même plan enregistré deux fois : une seule coupure, une seule alerte.
  v_rat := (vip_save_floor_plan(NULL, c_rooftop, jsonb_set(v_plan, '{tables,0,capacity}', '20'), v_rbg, v_rat)->>'updated_at')::timestamptz;
  IF NOT (vip_3d_plan_impact(NULL, c_rooftop, v_rplan0)->>'restores')::boolean THEN RAISE EXCEPTION 'SMOKE_FAIL à blanc, remise organisateur'; END IF;
  v_rat := (vip_save_floor_plan(NULL, c_rooftop, v_rplan0, v_rbg, v_rat)->>'updated_at')::timestamptz;
  v_j := vip_3d_state(NULL, c_org, c_rooftop);
  IF NOT (v_j->>'can_reactivate')::boolean OR get_event_vip_3d(c_rooftop) IS NOT NULL THEN RAISE EXCEPTION 'SMOKE_FAIL soirée revenue seule'; END IF;
  PERFORM vip_3d_reactivate(NULL, c_org, c_rooftop);
  IF get_event_vip_3d(c_rooftop) IS NULL OR (vip_3d_state(NULL, c_org, c_rooftop))->'event_cut' <> 'null'::jsonb THEN
    RAISE EXCEPTION 'SMOKE_FAIL réactivation organisateur';
  END IF;

  PERFORM set_config('role', 'postgres', true);
  SELECT count(*) INTO v_n FROM admin_notifications WHERE notification_type = 'admin_vip_3d_cut' AND reference_id = v_p2::text;
  SELECT count(*) INTO v_m FROM organizer_notifications WHERE organizer_user_id = c_org AND notification_type = 'vip_3d_outdated' AND reference_id = v_p2;
  IF v_n <> 1 OR v_m <> 1 OR (SELECT status FROM vip_3d_packages WHERE id = v_p1) <> 'active' THEN
    RAISE EXCEPTION 'SMOKE_FAIL alertes organisateur : admin %, organisateur %', v_n, v_m;
  END IF;
  v_log := v_log || 'organisateur : paquet, coupure de la soirée + 1 alerte, réactivation';

  RAISE EXCEPTION 'SMOKE_OK vip-3d-socle : %', v_log;
END;
$smoke$;
