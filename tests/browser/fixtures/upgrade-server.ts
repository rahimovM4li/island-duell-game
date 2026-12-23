import { startServer } from '../../../server/src/index';
import { freshMoveState } from '../../../shared/src/movement';
import { sampleHeight } from '../../../shared/src/terrain';
import { neutralServerInput } from '../../../server/src/input';

const server = await startServer(3193);
process.on('message', (message: { id: number; action: string }) => {
  try {
    const room = (server.rooms as any).rooms.get(server.rooms.roomIds()[0]);
    const player = room && [...room.players.values()].find((p: any) => !p.isBot) as any;
    let yaw: number | undefined;
    if (message.action.startsWith('visit-')) {
      room.tickBots = () => {};
      const place = message.action.slice(6);
      const poi = room.gen.pois.find((p: any) => p.id === (place.startsWith('bunker') ? 'bunker' : place === 'wreck' ? 'wreck' : 'watchtower'));
      const rear = place === 'bunker-rear';
      const towerRear = place === 'watchtower-rear';
      const lx = rear || towerRear ? 0 : 8, lz = rear ? -5.5 : towerRear ? -13.2 : 15;
      const x = place === 'ruins' ? 0 : poi.x + Math.cos(poi.rootYaw) * lx + Math.sin(poi.rootYaw) * lz;
      const z = place === 'ruins' ? 31 : poi.z - Math.sin(poi.rootYaw) * lx + Math.cos(poi.rootYaw) * lz;
      player.move = freshMoveState({ x, y: sampleHeight(room.gen.params, x, z) + 0.25, z });
      room.phys.setPlayerPos(player.id, player.move.pos);
      player.inv.primary = { type: 'rifle', mag: 20 }; player.inv.active = 2;
      room.pushInventory(player);
      yaw = place === 'ruins' ? 0 : Math.atan2(x - poi.x, z - poi.z);
      for (const bot of room.players.values() as Iterable<any>) if (bot.isBot) {
        const bx = poi.x + Math.cos(poi.rootYaw) * -2, bz = poi.z - Math.sin(poi.rootYaw) * -2;
        bot.move = freshMoveState({ x: bx, y: sampleHeight(room.gen.params, bx, bz) + 0.1, z: bz });
        room.phys.setPlayerPos(bot.id, bot.move.pos);
        bot.yaw = poi.rootYaw;
      }
    }
    if (message.action === 'prepare') {
      room.tickBots = () => {};
      // Keep the normal validated spawn; a synthetic beach teleport can put
      // the camera below the terrain and obscure the viewmodel with water fog.
      const { x, z } = player.move.pos;
      player.inv.primary = { type: 'rifle', mag: 20 };
      player.inv.secondary = { type: 'pistol', mag: 7 };
      player.inv.active = 2;
      player.inv.ammo.rifle = 60;
      player.inv.ammo.pistol = 48;
      player.inv.throwables = { frag: 1, smoke: 1, flash: 1 };
      room.pushInventory(player);
      yaw = Math.atan2(x, z);
    }
    if (message.action.startsWith('stage-character-')) {
      room.tickBots = () => {};
      const pose = message.action.slice('stage-character-'.length);
      const { x, z } = player.move.pos;
      const candidates = Array.from({ length: 16 }, (_, i) => {
        const angle = i * Math.PI / 8;
        // Leave space for the sprint approach so the full stride stays in frame.
        const distance = pose === 'run' ? 7 : 3.6;
        const bx = x + Math.sin(angle) * distance;
        const bz = z - Math.cos(angle) * distance;
        return { x: bx, z: bz, y: sampleHeight(room.gen.params, bx, bz) + 0.1 };
      });
      const target = candidates.reduce((best, candidate) =>
        Math.abs(candidate.y - player.move.pos.y) < Math.abs(best.y - player.move.pos.y) ? candidate : best);
      const stagedBots = [...room.players.values()].filter((bot: any) => bot.isBot);
      const cameraYaw = Math.atan2(x - target.x, z - target.z);
      for (const [index, bot] of stagedBots.entries() as Iterable<[number, any]>) {
        const lateral = pose === 'group' ? (index - (stagedBots.length - 1) / 2) * 0.92 : 0;
        const bx = target.x + Math.cos(cameraYaw) * lateral;
        const bz = target.z - Math.sin(cameraYaw) * lateral;
        bot.move = freshMoveState({ x: bx, y: sampleHeight(room.gen.params, bx, bz) + 0.1, z: bz });
        bot.move.grounded = true;
        const motionSpeed = pose === 'run' ? 3 : pose === 'sneak' ? 1.5 : pose === 'retreat' ? -1.8 : 0;
        bot.move.velX = -Math.sin(cameraYaw + Math.PI) * motionSpeed;
        bot.move.velZ = -Math.cos(cameraYaw + Math.PI) * motionSpeed;
        bot.move.sprinting = pose === 'run';
        bot.move.sneaking = pose === 'sneak';
        bot.move.prone = pose === 'prone';
        bot.aiming = pose === 'aim';
        bot.inv.primary = { type: 'rifle', mag: 20 };
        bot.inv.active = pose === 'aim' || pose === 'reload' ? 2 : 1;
        bot.reloadUntil = pose === 'reload' ? room.t + 1.8 : 0;
        bot.yaw = cameraYaw + Math.PI + (pose === 'back' ? Math.PI : pose === 'side' ? Math.PI / 2 : 0);
        bot.inputBuffer.queue = [];
        bot.lastInput = neutralServerInput(bot.lastSeq, bot.yaw, 0);
        bot.lastInput.aim = pose === 'aim';
        bot.lastInput.prone = pose === 'prone';
        if (pose === 'run') { bot.lastInput.mz = 1; bot.lastInput.sprint = true; }
        if (pose === 'sneak') { bot.lastInput.mz = 1; bot.lastInput.sneak = true; }
        if (pose === 'retreat') bot.lastInput.mz = -1;
        // Hold the staged input through the screenshot. Normal network input
        // expires after 250 ms, which previously made run/aim/prone look idle.
        bot.lastInputAt = Date.now() + 1200;
        bot.inv.helmet = pose === 'helmet';
        bot.alive = true;
        room.phys.setPlayerPos(bot.id, bot.move.pos);
      }
      yaw = cameraYaw;
    }
    if (message.action === 'equip-shotgun' || message.action === 'equip-sniper') {
      const type = message.action === 'equip-shotgun' ? 'shotgun' : 'sniper';
      player.inv.primary = { type, mag: type === 'shotgun' ? 6 : 5 };
      player.inv.active = 2;
      room.pushInventory(player);
    }
    if (message.action === 'empty-slots') {
      player.inv.primary = player.inv.secondary = null;
      player.inv.throwables = { frag: 0, smoke: 0, flash: 0 };
      player.inv.active = 1;
      room.pushInventory(player);
    }
    process.send?.({ id: message.id, state: { ready: !!player, yaw, mag: player?.inv.primary?.mag, reloading: player?.reloadUntil > 0, active: player?.inv.active, throwables: player?.inv.throwables, readyToFire: !!player && room.t >= player.cooldownUntil, playerPos: player?.move.pos, bots: [...room.players.values()].filter((p: any) => p.isBot).map((p: any) => ({ pos: p.move.pos, yaw: p.yaw })) } });
  } catch (error) { process.send?.({ id: message.id, error: String(error) }); }
});
process.send?.({ ready: true });
