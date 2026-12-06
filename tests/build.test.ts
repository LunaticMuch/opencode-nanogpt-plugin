import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')

describe('build config (Solid reactivity)', () => {
  it('uses esbuild-plugin-solid for universal OpenTUI JSX transform', () => {
    const config = readFileSync(join(root, 'tsup.config.ts'), 'utf8')
    expect(config).toContain("esbuild-plugin-solid")
    expect(config).toContain("solidPlugin")
    expect(config).toContain("moduleName: '@opentui/solid'")
    expect(config).toContain("generate: 'universal'")
    expect(config).not.toContain("jsx: 'automatic'")
  })
})

describe('compiled tui output', () => {
  it('contains Solid reactive DOM markers (not eager JSX snapshot)', () => {
    const dist = readFileSync(join(root, 'dist/tui.js'), 'utf8')
    const chunkName = dist.match(/\.\/(chunk-[A-Z0-9]+\.js)/)?.[1]
    expect(chunkName).toBeTruthy()
    const chunk = readFileSync(join(root, 'dist', chunkName!), 'utf8')
    // Solid universal transform emits createElement/insert/effect helpers
    expect(chunk).toMatch(/_\$createElement|_\$insert|_\$effect|_\$memo/)
    // old broken build eagerly evaluated signals in jsxs() props snapshot
    expect(chunk).not.toMatch(/jsxs\("box"/)
  })
})
