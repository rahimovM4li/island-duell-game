import { chromium } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage();
  await page.goto('http://localhost:5173/animation-review.html');
  await page.waitForFunction(() => window.__animationReview);
  const results = await page.evaluate(() => {
    const r = window.__animationReview; r.stop(); r.entities.removePlayer('review');
    const results = [];
    for (const count of [1, 8, 16]) {
      r.entities.clearPlayers();
      for (let i = 0; i < count; i++) r.entities.ensurePlayer(`bench-${i}`, i % 4);
      const times = [];
      for (let f = 0; f < 420; f++) {
        for (let i = 0; i < count; i++) {
          const angle = i / count * Math.PI * 2, speed = i % 3 ? 4 : 6.3;
          const vx = Math.sin(angle) * speed, vz = -Math.cos(angle) * speed;
          r.entities.updatePlayer(`bench-${i}`, i * 2 + vx * f / 60, .1, vz * f / 60, 0, 0, true, 'rifle', false, false, false, false,
            { speed, vx, vz, grounded: true, sprinting: false });
        }
        const start = performance.now();
        r.entities.update(1 / 60, f / 60);
        if (f >= 120) times.push(performance.now() - start);
      }
      times.sort((a,b)=>a-b);
      results.push({ actors: count, samples: times.length, meanMs: times.reduce((a,b)=>a+b,0)/times.length,
        medianMs: times[Math.floor(times.length*.5)], p95Ms: times[Math.floor(times.length*.95)] });
    }
    return { environment: navigator.userAgent, scope: 'Entities.update CPU only; warm cache, no draw or diagnostics in timed region', results };
  });
  await writeFile('art/reviews/directional-2026-10-05/performance.json', JSON.stringify(results,null,2));
  console.log(results);
} finally { await browser.close(); }
