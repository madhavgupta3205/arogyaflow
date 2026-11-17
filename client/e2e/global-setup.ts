import { execSync } from 'node:child_process';
import path from 'node:path';

// Reset to the demo seed so tokens and queues start from a known state.
export default function globalSetup() {
  execSync('npm run seed -w server', {
    cwd: path.resolve(import.meta.dirname, '../..'),
    stdio: 'inherit',
  });
}
