import { defineConfig } from 'vitest/config'
import path from 'path'

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    setupFiles: ['./src/__tests__/setup.ts'],

    include: ['src/**/*.test.{ts,tsx}'],
    exclude: ['node_modules', 'android', 'ios'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: [
        'src/services/**/*.ts',
        'src/tokens/**/*.ts',
        'src/utils/**/*.ts',
        'src/stores/**/*.ts',
        'src/hooks/**/*.ts',
      ],
      exclude: ['src/__tests__/**', '**/*.test.{ts,tsx}', '**/*.d.ts'],
    },
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      // expo-observe resolves its native module at import time; in the Node test
      // environment, redirect it to the web no-op stub so hooks that emit
      // Observe events stay importable in tests.
      'expo-observe': path.resolve(__dirname, './src/observe/index.web.tsx'),
    },
  },
})
