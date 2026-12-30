import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '')
  const apiBase = (env.API_BASE_URL || '').replace(/\/+$/, '')
  const apiKey = env.API_KEY || ''
  const apiModels = (env.API_MODELS || env.API_MODEL || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)

  return {
    plugins: [vue()],
    define: {
      __API_MODELS__: JSON.stringify(apiModels),
    },
    server: {
      port: 5174,
      strictPort: true,
      proxy: {
        '/api/backend': {
          target: 'http://127.0.0.1:8105',
          changeOrigin: true,
          timeout: 120_000,
          proxyTimeout: 120_000,
          rewrite: (path) => path.replace(/^\/api\/backend/, ''),
        },
        '/api/navigator': {
          target: 'http://127.0.0.1:8105',
          changeOrigin: true,
          timeout: 120_000,
          proxyTimeout: 120_000,
          rewrite: (path) => path.replace(/^\/api\/navigator/, ''),
        },
        ...(apiBase
          ? {
              '/api/vlm': {
                target: apiBase,
                changeOrigin: true,
                timeout: 300_000,
                proxyTimeout: 300_000,
                rewrite: (path) => path.replace(/^\/api\/vlm/, ''),
                headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined,
              },
            }
          : {}),
      },
    },
  }
})
