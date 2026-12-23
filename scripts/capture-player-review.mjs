import { chromium } from '@playwright/test';
import { fork } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const phase = process.argv[2];
if (!['before', 'after'].includes(phase)) {
  throw new Error('Usage: node scripts/capture-player-review.mjs before|after');
}

const out = 'art/reviews/player-soldier-sketchfab';
const lobbyPort = Number(process.env.REVIEW_LOBBY_PORT ?? 3191);
const botCount = Number(process.env.REVIEW_BOTS ?? 1);
const fixturePath = process.env.REVIEW_FIXTURE_PATH
  ?? fileURLToPath(new URL('../tests/browser/fixtures/upgrade-server.ts', import.meta.url));
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const server = fork(fixturePath, [], {
  execArgv: ['--import', 'tsx'], windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
});
let requestId = 0;
const command = action => new Promise((resolve, reject) => {
  const id = ++requestId;
  const timeout = setTimeout(() => { server.off('message', listener); reject(new Error(`Fixture timeout: ${action}`)); }, 5000);
  const listener = message => {
    if (message.id !== id) return;
    clearTimeout(timeout); server.off('message', listener);
    message.error ? reject(new Error(message.error)) : resolve(message.state);
  };
  server.on('message', listener); server.send({ id, action });
});
const errors = [];
const warnings = [];
const assetResponses = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
page.on('console', message => { if (message.type() === 'warning') warnings.push(message.text()); });
page.on('requestfailed', request => errors.push(`${request.url()}: ${request.failure()?.errorText}`));
page.on('response', response => {
  if (response.url().includes('/assets/')) assetResponses.push(`${response.status()} ${response.url()}`);
});
await page.addInitScript(() => {
  localStorage.setItem('islandName', 'ScoutReview');
  localStorage.setItem('islandSkin', 'lagoon');
});
try {
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Fixture startup timed out')), 10000);
    server.once('message', () => { clearTimeout(timeout); resolve(); });
    server.once('error', reject);
  });
  await page.goto(process.env.REVIEW_LOBBY_URL ?? `http://127.0.0.1:${lobbyPort}/`, { waitUntil: 'domcontentloaded' });
  await page.locator('#menu-screen').waitFor({ state: 'visible' });
  await page.waitForTimeout(1500);
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(out, `${phase}-lobby.png`) });
  const state = await page.evaluate(() => window.__ISLAND_DUELL_DIAGNOSTICS__.snapshot());
  await writeFile(join(out, `${phase}-lobby.json`), JSON.stringify({
    lobby: state.lobby,
    renderer: state.renderer,
    errors,
  }, null, 2));
  if (errors.length) throw new Error(errors.join('\n'));
  process.stdout.write(`${phase} lobby screenshot captured; ${state.lobby.renderedCharacters} character(s)\n`);
  if (warnings.length) process.stdout.write(`${warnings.join('\n')}\n`);

  await page.goto('http://127.0.0.1:3193/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('radio', { name: /Training/ }).click();
  await page.locator('#practice-bots').selectOption(String(botCount));
  await page.getByRole('button', { name: /Training starten/ }).click();
  await page.locator('#hud.active').waitFor({ timeout: 20_000 });
  await page.locator('canvas.game').click();
  await page.waitForFunction(() => window.__ISLAND_DUELL_DIAGNOSTICS__.snapshot().state.pointerLocked);
  const poses = process.env.REVIEW_POSES?.split(',') ?? (botCount > 1 ? ['group'] : ['idle', 'run', 'sneak', 'retreat', 'aim', 'reload', 'side', 'back', 'helmet', 'prone']);
  for (const pose of poses) {
    const staged = await command(`stage-character-${pose}`);
    await page.evaluate(targetYaw => {
      const input = window.__ISLAND_DUELL_DIAGNOSTICS__.snapshot().input;
      document.dispatchEvent(new MouseEvent('mousemove', {
        movementX: (input.yaw - targetYaw) / 0.0023,
        movementY: (input.pitch + 0.16) / 0.0023,
      }));
    }, staged.yaw);
    await page.waitForTimeout(pose === 'reload' ? 250 : pose === 'run' ? 300 : 450);
    const stagedAfter = await command('inspect');
    const frame = await page.evaluate(() => window.__ISLAND_DUELL_DIAGNOSTICS__.snapshot());
    await page.screenshot({ path: join(out, `${phase}-game-${pose}.png`) });
    await writeFile(join(out, `${phase}-game-${pose}.json`), JSON.stringify({
      renderer: frame.renderer,
      entities: frame.entities,
      player: frame.player,
      input: frame.input,
      errors,
      warnings,
    }, null, 2));
    process.stdout.write(`${phase} game ${pose}: ${frame.entities?.players ?? 0} player(s), ${frame.renderer.calls} calls, server ${JSON.stringify({ player: stagedAfter.playerPos, bots: stagedAfter.bots })}, client ${JSON.stringify(frame.player.position)}\n`);
  }
  if (errors.length) throw new Error(errors.join('\n'));
} finally {
  await browser.close();
  if (server.exitCode === null && server.signalCode === null) {
    await new Promise(resolve => { server.once('exit', resolve); server.kill(); });
  }
}
