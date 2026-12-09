#!/usr/bin/env node
// Preuve du direct : ouvre la Console (club démo) sur Ce soir SANS la recharger, puis le serveur VIP démo joue ses
// gestes (vip-tonight-live.mjs) ; une capture et un relevé du texte de la page après chaque geste.
//   node scripts/demo/vip-tonight-proof.mjs <dossier de captures> [--device iphone] [--theme light]
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { open } from './drive.mjs';

const out = process.argv[2];
const phone = process.argv.includes('--device');
const live = (g) => execFileSync('node', [path.join(import.meta.dirname, 'vip-tonight-live.mjs'), g], { encoding: 'utf8' }).trim();
const page = await open({ as: 'owner', go: 'http://localhost:8080/owner/vip/tonight', device: phone ? 'iphone' : 'desktop' });
await page.waitFor('text=Ce soir');
await new Promise((r) => setTimeout(r, 3000));
const read = () => page.eval(`(() => { const t = document.body.innerText; const g = (re) => (t.match(re) || [''])[0]; return { tables: g(/TABLES INSTALLÉES\\s+\\d+/i), entered: g(/PERSONNES ENTRÉES\\s+\\d+/i), orders: g(/COMMANDES EN COURS\\s+\\d+/i), consumed: g(/CONSOMMÉ\\s+[\\d  ,]+€/i), first: t.split('ACTIVITÉ')[1]?.slice(0, 160).replace(/\\n+/g, ' | ') }; })()`);
const steps = ['arrive', 'install', 'order', 'qrorder', 'call', 'accept', 'deliver', 'finish'];
console.log('0 départ', JSON.stringify(await read()));
await page.shot(path.join(out, '00-depart.png'));
let i = 1;
for (const s of steps) {
  console.log(live(s));
  await new Promise((r) => setTimeout(r, 3500)); // le temps réel + le débounce de 400 ms, sans recharger
  console.log(`${i} ${s}`, JSON.stringify(await read()));
  await page.shot(path.join(out, `${String(i).padStart(2, '0')}-${s}.png`));
  i++;
}
await page.close();
