import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
const target = `http://127.0.0.1:${process.env.API_PORT ?? '3001'}`;
export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1', port: Number(process.env.WEB_PORT ?? 5173), strictPort: true, proxy: { '/api': target },
    fs: { deny: ['.env', '.env.*', '*.{crt,pem,key}', '**/.git/**', '**/.data/**', '**/*.sqlite', '**/*.sqlite-*'] },
  },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true, proxy: { '/api': target } },
});
