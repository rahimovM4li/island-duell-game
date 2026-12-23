import { expect, test } from '@playwright/test';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('observer sees armed directional animation through real server snapshots', async ({ page }, info) => {
  test.setTimeout(90_000);
  const server = fork(fileURLToPath(new URL('./fixtures/animation-server.ts', import.meta.url)), [], {
    execArgv: ['--import', 'tsx'], windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  let request = 0;
  const stage = (direction: number, view: number, weapon: string): Promise<any> => new Promise((resolve, reject) => {
    const id = ++request;
    const timer = setTimeout(() => reject(new Error('Actor staging timed out')), 5000);
    const listener = (message: any) => {
      if (message.id !== id) return;
      clearTimeout(timer); server.off('message', listener);
      message.error ? reject(new Error(message.error)) : resolve(message);
    };
    server.on('message', listener); server.send({ id, direction, view, weapon });
  });
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Animation fixture startup timed out')), 10000);
      server.once('message', () => { clearTimeout(timer); resolve(); }); server.once('error', reject);
    });
    await page.goto('http://127.0.0.1:3194');
    await page.getByRole('radio', { name: /Training/ }).click();
    await page.locator('#practice-bots').selectOption('1');
    await page.getByRole('button', { name: /Training starten/ }).click();
    await expect(page.locator('#hud')).toHaveClass(/active/, { timeout: 20000 });
    await page.locator('canvas.game').click();
    const samples = [];
    for (const [direction, view, weapon] of [
      [90, 0, 'rifle'], [270, 0, 'rifle'], [45, 180, 'shotgun'], [135, 90, 'sniper'],
      [180, 0, 'pistol'], [315, 0, 'rifle'], [225, 180, 'rifle'], [0, 90, 'rifle'],
    ] as const) {
      const state = await stage(direction * Math.PI / 180, view * Math.PI / 180, weapon);
      await page.evaluate((yaw: number) => {
        const input = (window as any).__ISLAND_DUELL_DIAGNOSTICS__.snapshot().input;
        document.dispatchEvent(new MouseEvent('mousemove', { movementX: (input.yaw - yaw) / 0.0023, movementY: (input.pitch + 0.08) / 0.0023 }));
      }, state.yaw);
      let sample: any;
      await expect.poll(async () => {
        sample = await page.evaluate((id: string) => (window as any).__ISLAND_DUELL_DIAGNOSTICS__.snapshot().entities.characters.find((c: any) => c.id === id), state.actor);
        return sample?.grounded && sample?.gait?.active && sample.gait.speed > 1;
        // Sample as soon as the gait starts: the actor walks sideways from 5 m
        // away, so the default back-off (up to 1 s) can let it leave the frame.
      }, { intervals: [50] }).toBe(true);
      expect(sample.gait.source).toBe('blocky-procedural');
      expect(sample.gait.cycleLength).toBeGreaterThan(1);
      expect(sample.gait.active).toBe(true);
      expect(Math.abs(sample.ndcX)).toBeLessThan(1.15);
      samples.push({ direction, view, weapon, sample });
      await page.screenshot({ path: info.outputPath(`opponent-${direction}-${view}-${weapon}.png`) });
    }
    await info.attach('remote-animation-samples', { body: JSON.stringify(samples, null, 2), contentType: 'application/json' });
    expect(errors).toEqual([]);
  } finally { server.kill(); }
});
