import { chromium } from '@playwright/test';
import { fork } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const out = 'art/reviews/butterfly';
const performanceOnly = process.argv.includes('--performance-only');
const videoReview = process.argv.includes('--video');
await mkdir(out, { recursive: true });
const server = fork(fileURLToPath(new URL('../tests/browser/fixtures/upgrade-server.ts', import.meta.url)), [], {
  execArgv: ['--import', 'tsx'], windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
});
let requestId = 0;
const command = action => new Promise((resolve, reject) => {
  const id = ++requestId;
  const timeout = setTimeout(() => reject(new Error(`Fixture timeout: ${action}`)), 5000);
  const listener = message => {
    if (message.id !== id) return;
    clearTimeout(timeout); server.off('message', listener);
    message.error ? reject(new Error(message.error)) : resolve(message.state);
  };
  server.on('message', listener); server.send({ id, action });
});
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const errors = [], frames = [];
let performanceReport;
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => { if (['error', 'warning'].includes(message.type())) errors.push(message.text()); });
const snapshot = () => page.evaluate(() => window.__ISLAND_DUELL_DIAGNOSTICS__.snapshot());
const capture = async name => {
  const state = await snapshot();
  frames.push({ name, renderer: state.renderer, view: state.entities?.viewmodel });
  await page.screenshot({ path: `${out}/${name}.png` });
};
try {
  if (!performanceOnly && !videoReview) await page.clock.install();
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Fixture startup timed out')), 10000);
    server.once('message', () => { clearTimeout(timeout); resolve(); });
    server.once('error', reject);
  });
  await page.goto('http://127.0.0.1:3193/');
  await page.getByRole('radio', { name: /Training/ }).click();
  await page.locator('#practice-bots').selectOption('1');
  await page.getByRole('button', { name: /Training starten/ }).click();
  await page.locator('#hud.active').waitFor({ timeout: 20000 });
  const setup = await command('prepare');
  await page.locator('canvas.game').click();
  await page.waitForFunction(() => window.__ISLAND_DUELL_DIAGNOSTICS__.snapshot().state.pointerLocked);
  await page.evaluate(yaw => {
    const input = window.__ISLAND_DUELL_DIAGNOSTICS__.snapshot().input;
    document.dispatchEvent(new MouseEvent('mousemove', { movementX: (input.yaw - yaw) / .0023, movementY: input.pitch / .0023 }));
  }, setup.yaw);
  await page.waitForTimeout(500);
  await page.keyboard.press('1');
  await page.waitForFunction(() => window.__ISLAND_DUELL_DIAGNOSTICS__.snapshot().entities?.viewmodel.weapon === 'knife');
  await page.waitForTimeout(1200);
  performanceReport = await page.evaluate(async () => {
    const samples = [];
    let last = performance.now();
    for (let i = 0; i < 120; i++) {
      const now = await new Promise(resolve => requestAnimationFrame(resolve));
      samples.push(now - last); last = now;
    }
    samples.sort((a,b) => a-b);
    return { sampledFrames: samples.length, medianFrameMs: samples[60], p95FrameMs: samples[114],
      renderer: window.__ISLAND_DUELL_DIAGNOSTICS__.snapshot().renderer };
  });
  if (videoReview) {
    await page.evaluate(() => {
      const stream = document.querySelector('canvas.game').captureStream(60);
      const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 6000000 });
      const chunks = [];
      recorder.ondataavailable = event => chunks.push(event.data);
      window.__finishHandReview = () => new Promise(resolve => {
        recorder.onstop = async () => {
          const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
          let binary = '';
          for (let i = 0; i < bytes.length; i += 16384) binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
          stream.getTracks().forEach(track => track.stop()); resolve(btoa(binary));
        };
        recorder.stop();
      });
      recorder.start();
    });
    await page.keyboard.press('f'); await page.waitForTimeout(2700);
    await page.keyboard.press('f'); await page.waitForTimeout(550);
    await page.keyboard.press('f'); await page.waitForTimeout(2700);
    await page.keyboard.press('f'); await page.waitForTimeout(950);
    await page.keyboard.press('1'); await page.waitForTimeout(1200);
    await page.keyboard.press('f'); await page.waitForTimeout(650);
    await page.mouse.click(720, 450); await page.waitForTimeout(450);
    await page.keyboard.press('2'); await page.waitForTimeout(500);
    await page.mouse.click(720, 450); await page.waitForTimeout(250);
    await page.keyboard.press('r'); await page.waitForTimeout(2600);
    await page.keyboard.press('1'); await page.waitForTimeout(1100);
    await page.keyboard.press('f'); await page.waitForTimeout(2700);
    const video = await page.evaluate(() => window.__finishHandReview());
    await writeFile(`${out}/hand-animation-review.webm`, Buffer.from(video, 'base64'));
    await writeFile(`${out}/hand-animation-video.json`, JSON.stringify({ errors, performanceReport }, null, 2));
    if (errors.length) throw new Error(errors.join('\n'));
    console.log('Recorded real-input inspect, repeated F, same-slot draw, interruption, fire, reload and draw.');
  } else if (performanceOnly) {
    await writeFile(`${out}/performance-native.json`, JSON.stringify({ errors, ...performanceReport }, null, 2));
    console.log(JSON.stringify(performanceReport));
  } else {
  await capture('ready');
  // Freeze the real game clock after entering the round. Input still runs the
  // normal game code; fixed steps make every hinge phase reproducible.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 2000));
  await page.keyboard.press('f');
  for (let i = 0; i < 18; i++) {
    await page.clock.runFor(140);
    await capture(`inspect-${String(i).padStart(2,'0')}`);
  }
  await page.clock.resume();
  await page.mouse.down();
  await page.waitForFunction(() => window.__ISLAND_DUELL_DIAGNOSTICS__.snapshot().entities?.viewmodel.stabbing);
  await capture('attack');
  await page.mouse.up();
  await page.keyboard.press('2');
  await page.waitForFunction(() => window.__ISLAND_DUELL_DIAGNOSTICS__.snapshot().entities?.viewmodel.weapon === 'rifle');
  await page.waitForTimeout(450);
  // Pause before the draw input; a future margin tolerates command latency
  // without skipping the animation that we want to inspect.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 2000));
  await page.keyboard.press('1');
  for (let i = 0; i < 40; i++) {
    await page.clock.runFor(16);
    if ((await snapshot()).entities?.viewmodel.weapon === 'knife') break;
    await page.waitForTimeout(25);
  }
  for (let i = 0; i < 7; i++) {
    await capture(`draw-${i}`);
    await page.clock.runFor(140);
  }
  await writeFile(`${out}/runtime.json`, JSON.stringify({ errors, performanceReport, frames }, null, 2));
  if (errors.length) throw new Error(errors.join('\n'));
  for (const frame of frames) {
    if (!frame.view.referenceKnife) throw new Error(`${frame.name}: reference knife was not loaded`);
    if (frame.view.primaryGripError > .001) throw new Error(`${frame.name}: detached hand`);
    if (frame.view.centerObstruction) throw new Error(`${frame.name}: blocked crosshair`);
  }
  const inspection = frames.filter(frame => frame.name.startsWith('inspect-'));
  if (inspection.some(frame => frame.view.knifeSkinnedHands < 1)) throw new Error('F inspection has no skinned hand');
  if (Math.max(...inspection.map(frame => frame.view.knifeWristAngle)) < 0.60) throw new Error('F does not articulate the wrist');
  if (Math.max(...inspection.map(frame => Math.abs(frame.view.knifeForearmRoll))) < 0.95) throw new Error('F does not rotate the forearm');
  console.log(JSON.stringify({ screenshots: frames.length, ready: frames[0], errors }));
  }
} finally {
  await browser.close();
  if (server.exitCode === null && server.signalCode === null) {
    await new Promise(resolve => { server.once('exit', resolve); server.kill(); });
  }
}
