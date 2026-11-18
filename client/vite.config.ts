import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defaultPublicBaseUrl, pickLanAddress } from './scripts/lan.ts';

const SERVER = 'http://localhost:4000';
const PORT = 5173;

// Prompt 7 (LAN demo): phones on the same Wi-Fi open http://{Mac's LAN IP}:5173; /api and
// /socket.io go through the proxy below, so only this port has to be reachable.
// PUBLIC_BASE_URL (env or .env in the repo root or client/) sets the address the slip QR
// points at; it defaults to the LAN address, never localhost unless there is no network.
function lanBanner(lan: string | null, publicBase: string): Plugin {
  return {
    name: 'arogya-lan-banner',
    configureServer(server) {
      server.httpServer?.once('listening', () => {
        setTimeout(() => {
          server.config.logger.info(
            `\n  AROGYAflow on this Wi-Fi: ${lan ? `http://${lan}:${PORT}` : 'no LAN address found (offline?)'}` +
              `\n  Slip QR / patient links:  ${publicBase}/p/…\n`,
          );
        }, 50);
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = {
    ...loadEnv(mode, path.resolve(import.meta.dirname, '..'), ''),
    ...loadEnv(mode, import.meta.dirname, ''),
    ...process.env,
  };
  const lan = pickLanAddress(networkInterfaces());
  const publicBase = defaultPublicBaseUrl(env.PUBLIC_BASE_URL, lan, PORT);

  return {
    plugins: [react(), tailwindcss(), lanBanner(lan, publicBase)],
    resolve: {
      alias: { '@': path.resolve(import.meta.dirname, 'src') },
    },
    define: {
      'import.meta.env.VITE_PUBLIC_BASE_URL': JSON.stringify(publicBase),
    },
    server: {
      host: true, // listen on 0.0.0.0 so other devices on the Wi-Fi can connect
      port: PORT,
      strictPort: true,
      proxy: {
        '/api': SERVER,
        '/socket.io': { target: SERVER, ws: true },
      },
    },
  };
});
