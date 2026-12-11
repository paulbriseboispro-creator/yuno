#!/usr/bin/env node
// Captures de Ce soir (clair / sombre, ordinateur / téléphone) + un geste de la Console par la double validation.
// Prérequis : `vip-tonight-live.mjs setup`, puis arrive, install, order, qrorder, call.
//   node scripts/demo/vip-tonight-shots.mjs <dossier>
import path from 'node:path';
import { open } from './drive.mjs';
const out = process.argv[2];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const URL_ = 'http://localhost:8080/owner/vip/tonight';
async function session(device, theme) {
  const page = await open({ as: 'owner', go: URL_, device });
  await page.eval(`localStorage.setItem('yuno:pro-theme', '${theme}')`);
  await page.goto(URL_);
  await page.waitFor('text=Ce soir'); await sleep(2500);
  return page;
}
for (const theme of (process.argv[3] || 'dark,light').split(',')) {
  const d = await session('desktop', theme);
  await d.shot(path.join(out, `ce-soir-${theme}.png`));
  if (theme === 'dark') {
    await d.click('text=Commande à relire');
    await sleep(800); await d.shot(path.join(out, 'ce-soir-fiche-table-dark.png'));
    await d.click('text=Accepter');
    await sleep(800); await d.shot(path.join(out, 'ce-soir-validation-dark.png'));
    await d.click('text=Accepter la commande');
    await sleep(3000); await d.shot(path.join(out, 'ce-soir-apres-geste-dark.png'));
  }
  await d.close();
  const p = await session('iphone', theme);
  await p.shot(path.join(out, `ce-soir-phone-${theme}.png`));
  if (theme === 'dark') { await p.click('text=À traiter'); await sleep(600); await p.shot(path.join(out, 'ce-soir-phone-atraiter-dark.png')); }
  await p.close();
}
