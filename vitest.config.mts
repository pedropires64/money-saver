import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// Testes das regras puras (src/lib/**/*.test.ts) — sem browser nem servidor.
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
})
