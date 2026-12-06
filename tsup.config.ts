import { defineConfig } from 'tsup'
import { solidPlugin } from 'esbuild-plugin-solid'

export default defineConfig({
  entry: ['src/index.ts', 'src/tui.tsx'],
  format: ['esm'],
  clean: true,
  outDir: 'dist',
  esbuildPlugins: [
    solidPlugin({
      solid: {
        moduleName: '@opentui/solid',
        generate: 'universal',
      },
    }),
  ],
})
