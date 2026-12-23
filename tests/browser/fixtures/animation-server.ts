import { startServer } from '../../../server/src/index';
import { freshMoveState } from '../../../shared/src/movement';
import { sampleHeight } from '../../../shared/src/terrain';
import { neutralServerInput } from '../../../server/src/input';

const server = await startServer(3194);
process.on('message', (message: { id: number; direction: number; view: number; weapon: string; aim?: boolean }) => {
  try {
    const room = (server.rooms as any).rooms.get(server.rooms.roomIds()[0]);
    const players = [...room.players.values()] as any[];
    const observer = players.find(p => !p.isBot), actor = players.find(p => p.isBot);
    room.tickBots = () => {};
    const { x, z } = observer.move.pos;
    const candidates = Array.from({ length: 24 }, (_, i) => {
      const a = i * Math.PI / 12;
      const bx = x + Math.sin(a) * 5, bz = z - Math.cos(a) * 5;
      return { x: bx, z: bz, y: sampleHeight(room.gen.params, bx, bz) + 0.1 };
    });
    const at = candidates.reduce((a, b) => Math.abs(a.y - observer.move.pos.y) < Math.abs(b.y - observer.move.pos.y) ? a : b);
    const cameraYaw = Math.atan2(x - at.x, z - at.z);
    actor.move = freshMoveState(at); actor.move.grounded = true;
    actor.yaw = cameraYaw + Math.PI + message.view;
    actor.inv.primary = { type: message.weapon, mag: 20 }; actor.inv.active = 2;
    actor.aiming = message.aim ?? false; actor.alive = true;
    actor.inputBuffer.queue = [];
    actor.lastInput = neutralServerInput(actor.lastSeq, actor.yaw, 0);
    actor.lastInput.mx = Math.sin(message.direction); actor.lastInput.mz = Math.cos(message.direction);
    actor.lastInput.aim = message.aim ?? false;
    actor.lastInputAt = Date.now() + 3000;
    room.phys.setPlayerPos(actor.id, at);
    process.send?.({ id: message.id, actor: actor.id, yaw: cameraYaw });
  } catch (error) { process.send?.({ id: message.id, error: String(error) }); }
});
process.send?.({ ready: true });
