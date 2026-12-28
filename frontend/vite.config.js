import { createHash } from 'node:crypto';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Tells the browser which addresses the finished website may use. A script from anywhere else does
 * not run, and nothing can be sent to a stranger. Not for npm run dev, which needs more.
 */
function contentRules(env) {
  const api = env.VITE_API_URL || 'http://127.0.0.1:8000';
  const login = env.VITE_KEYCLOAK_URL || 'http://127.0.0.1:8080';
  const pay = 'https://*.razorpay.com';
  return {
    name: 'content-rules',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        if (!env.VITE_API_URL || !env.VITE_KEYCLOAK_URL) {
          console.warn('\nThis build only works on this computer. Set VITE_API_URL and VITE_KEYCLOAK_URL before building the website that goes online.');
        }
        const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
          ([, code]) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`,
        );
        const rules = [
          "default-src 'self'",
          `script-src 'self' ${inline.join(' ')} ${pay}`,
          `connect-src 'self' ${new URL(api).origin} ${new URL(login).origin} ${pay}`,
          "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
          'font-src https://fonts.gstatic.com',
          `img-src 'self' data: blob: ${pay}`,
          "media-src 'self' blob:",
          `frame-src 'self' blob: ${pay}`,
          "object-src 'self' blob:",
          "base-uri 'none'",
          "form-action 'self' https://*.razorpay.com",
        ].join('; ');
        return html.replace(
          '<meta charset="UTF-8" />',
          `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${rules}" />\n    <meta name="referrer" content="strict-origin-when-cross-origin" />`,
        );
      },
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), contentRules(loadEnv(mode, '.'))],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
          react: ['react', 'react-dom', 'react-router-dom'],
        },
      },
    },
  },
  server: {
    fs: { allow: ['.', '../agents/safety', '../backend/app/catalog'] },
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  preview: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
}));
