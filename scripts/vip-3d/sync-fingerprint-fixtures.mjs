#!/usr/bin/env node
// Recopie les cas partagés de l'empreinte de géométrie (src/vip/plan3d/__tests__/fixtures/plan-fingerprints.json) dans
// le bloc « FIXTURES » de scripts/demo/smoke-vip-3d-socle.sql, pour que la base rejoue EXACTEMENT les cas du miroir
// TypeScript. À relancer après toute modification du JSON ; le test `fingerprint.test.ts` refuse un bloc périmé.
//   node scripts/vip-3d/sync-fingerprint-fixtures.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const fixtures = join(root, 'src/vip/plan3d/__tests__/fixtures/plan-fingerprints.json');
const smoke = join(root, 'scripts/demo/smoke-vip-3d-socle.sql');

const json = JSON.stringify(JSON.parse(readFileSync(fixtures, 'utf8')));
if (json.includes('$fx$')) throw new Error('le JSON contient « $fx$ » : délimiteur à changer');
const sql = readFileSync(smoke, 'utf8');
const re = /(-- FIXTURES:BEGIN\n)[\s\S]*?(\n-- FIXTURES:END)/;
if (!re.test(sql)) throw new Error('bloc FIXTURES introuvable dans le smoke');
writeFileSync(smoke, sql.replace(re, (_, a, b) => `${a}$fx$${json}$fx$::jsonb${b}`));
console.log(`cas recopiés dans ${smoke} (${json.length} caractères)`);
