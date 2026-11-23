import { now } from '../../lib/clock.js';
import { presence } from '../../socket/presence.js';
import { DemoEngine } from './engine.js';

export * from './config.js';
export * from './engine.js';
export * from './reset.js';
export * from './status.js';

/** The server's simulator (§19); stopped until a STAFF user presses Start. */
export const demoEngine = new DemoEngine({
  now,
  isHumanDriven: (doctorId, at) => presence.isHumanDriven(doctorId, at),
});
