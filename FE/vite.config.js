import { defineConfig } from 'vite';

const proxy = {
  '/api': process.env.AIRC_BACKEND_URL || 'http://127.0.0.1:18000',
};

export default defineConfig({ server: { proxy }, preview: { proxy } });
