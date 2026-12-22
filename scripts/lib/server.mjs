import { createServer } from 'vite';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** Start an in-process Vite dev server on a free port. */
export async function startServer() {
  const server = await createServer({
    root: ROOT,
    logLevel: 'warn',
    server: { host: '127.0.0.1', port: 0, strictPort: false },
  });
  await server.listen();
  const addr = server.httpServer.address();
  return { server, url: `http://127.0.0.1:${addr.port}/` };
}

/**
 * Launch Chromium with GPU acceleration. On Apple Silicon, ANGLE's Metal backend gives
 * hardware WebGL2 even in headless mode; other platforms fall back to the default backend.
 */
export async function launchBrowser({ headless = true } = {}) {
  const args = ['--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--disable-background-timer-throttling'];
  if (process.platform === 'darwin') args.push('--use-angle=metal');
  // CHROMIUM_PATH: use a browser that is already installed instead of the one Playwright downloads
  return chromium.launch({ headless, args, executablePath: process.env.CHROMIUM_PATH || undefined });
}

export async function gpuInfo(page) {
  return page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return 'no WebGL2';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  });
}
