import adapter from '@sveltejs/adapter-node';
import { defineConfig } from 'vite';
import { sveltekit } from '@sveltejs/kit/vite';

export default defineConfig({
  plugins: [sveltekit({ adapter: adapter() })],
  server: { proxy: { '/auth': 'http://127.0.0.1:3000' } }
});
