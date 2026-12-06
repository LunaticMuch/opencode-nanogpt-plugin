import { Plugin } from '@opencode/plugin/tui'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createRoot, createSignal, For } from 'solid-js'
import {
  bar,
  buildUsageUrl as buildUsageUrlUtil,
  fmt,
  getUsageModelViewFromValue,
  getUsagePeriodFromValue,
  money,
  quotaLine,
  stripJsonComments,
  topModels as topModelsUtil,
} from './utils'

const SUB_URL = 'https://api.nano-gpt.com/api/subscription/v1/usage'
const BALANCE_URL = 'https://api.nano-gpt.com/api/check-balance'
const REFRESH_MS = 60_000

function readText(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return undefined
  }
}
function loadConfig(): any {
  const base = process.env.XDG_CONFIG_HOME || join(homedir(), '.config')
  for (const name of ['opencode.jsonc', 'opencode.json']) {
    const raw = readText(join(base, 'opencode', name))
    if (!raw) continue
    try {
      return JSON.parse(stripJsonComments(raw))
    } catch {
      /* ignore */
    }
  }
  return {}
}
function getConfigOption(key: string): any {
  const env = process.env[`NANOGPT_${key.replace(/([A-Z])/g, '_$1').toUpperCase()}`]
  if (env != null) return env
  const cfg = loadConfig()
  return cfg?.provider?.nanogpt?.options?.[key] ?? cfg?.nanogpt?.[key]
}
function getUsagePeriod(): 'last30Days' | 'monthToDate' {
  return getUsagePeriodFromValue(getConfigOption('usagePeriod'))
}
function getUsageModelView(): 'byModel' | 'lastDay' {
  return getUsageModelViewFromValue(getConfigOption('usageModelView'))
}
function buildUsageUrl(): string {
  return buildUsageUrlUtil(new Date(), getUsagePeriod())
}
function topModels(data: any, view: 'byModel' | 'lastDay'): Array<any> {
  return topModelsUtil(data, view)
}
function getApiKey(): string | undefined {
  if (process.env.NANOGPT_API_KEY) return process.env.NANOGPT_API_KEY
  const parsed = loadConfig()
  const key = parsed?.provider?.nanogpt?.options?.apiKey
  if (typeof key === 'string' && key) return key
  return undefined
}

export default Plugin.define({
  id: 'opencode-nanogpt-usage-tui',
  setup(context: any) {
    const theme = context.theme
    try {
      context.ui.toast.show({
        message: 'NanoGPT usage plugin loaded',
        variant: 'info',
        duration: 2000,
      })
    } catch {
      /* ignore */
    }

    let disposeSolid: (() => void) | undefined
    const root = createRoot((dispose) => {
      disposeSolid = dispose
      const [apiKey, setApiKey] = createSignal<string | undefined>(getApiKey())
      const [usage, setUsage] = createSignal<any>(null)
      const [sub, setSub] = createSignal<any>(null)
      const [balance, setBalance] = createSignal<any>(null)
      const [error, setError] = createSignal<string | null>(null)
      const [_loading, setLoading] = createSignal(true)
      const [lastRefresh, setLastRefresh] = createSignal<number | null>(null)
      return { apiKey, setApiKey, usage, setUsage, sub, setSub, balance, setBalance, error, setError, _loading, setLoading, lastRefresh, setLastRefresh }
    })
    const [apiKey, setApiKey] = [root.apiKey, root.setApiKey] as any
    const [usage, setUsage] = [root.usage, root.setUsage] as any
    const [sub, setSub] = [root.sub, root.setSub] as any
    const [balance, setBalance] = [root.balance, root.setBalance] as any
    const [error, setError] = [root.error, root.setError] as any
    const [_loading, setLoading] = [root._loading, root.setLoading] as any
    const [lastRefresh, setLastRefresh] = [root.lastRefresh, root.setLastRefresh] as any

    async function fetchJson(url: string, key: string) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 15000)
      try {
        const res = await fetch(url, {
          headers: { Authorization: `Bearer ${key}` },
          signal: controller.signal,
        })
        if (!res.ok) {
          let msg = `${res.status} ${res.statusText}`
          try {
            const body = await res.json()
            if (body?.error?.message) msg = `${res.status}: ${body.error.message}`
          } catch {
            /* ignore */
          }
          throw new Error(msg)
        }
        return res.json()
      } finally {
        clearTimeout(timer)
      }
    }

    async function fetchBalance(key: string) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 15000)
      try {
        const res = await fetch(BALANCE_URL, {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'x-api-key': key },
          signal: controller.signal,
        })
        if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
        return res.json()
      } finally {
        clearTimeout(timer)
      }
    }

    async function fetchSubscription(key: string) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 15000)
      try {
        const res = await fetch(SUB_URL, {
          headers: { Authorization: `Bearer ${key}` },
          signal: controller.signal,
        })
        if (!res.ok) return null
        return res.json()
      } catch {
        return null
      } finally {
        clearTimeout(timer)
      }
    }

    let refreshInFlight = false
    async function refresh() {
      if (refreshInFlight) return
      refreshInFlight = true
      try {
        if (!apiKey()) setApiKey(getApiKey())
        if (!apiKey()) {
          setError('No NanoGPT API key found')
          setLoading(false)
          return
        }
        setLoading(true)
        setError(null)
        const key = apiKey()!
        const [u, s, b] = await Promise.all([
          fetchJson(buildUsageUrl(), key),
          fetchSubscription(key),
          fetchBalance(key),
        ])
        setUsage(u)
        setSub(s)
        setBalance(b)
        setLastRefresh(Date.now())
      } catch (e: any) {
        setError(String(e?.message ?? e))
        try {
          context.ui.toast.show({
            message: 'NanoGPT usage error: ' + String(e?.message ?? e),
            variant: 'error',
            duration: 4000,
          })
        } catch {
          /* ignore */
        }
      } finally {
        setLoading(false)
        refreshInFlight = false
      }
    }

    const Panel = () => (
      <box flexDirection="column" padding={0} gap={0}>
        <text fg={theme?.text?.base}>NanoGPT Usage</text>
        {balance() && <text>Balance: {money(balance().usd_balance)}</text>}
        {error() && <text fg={theme?.text?.error ?? '#ff5555'}>{error()}</text>}
        {usage() ? (
          <box flexDirection="column">
            <text fg={theme?.text?.muted}>
              {usage().from} → {usage().to} ({usage().totals?.requests ?? 0} req)
            </text>
            <text>
              Net {money(usage().totals?.netCostUsd)} / gross {money(usage().totals?.costUsd)}
            </text>
            <text>
              Tokens {fmt(usage().totals?.totalTokens)} (in {fmt(usage().totals?.inputTokens)}, out{' '}
              {fmt(usage().totals?.outputTokens)})
            </text>
            {topModels(usage(), getUsageModelView()).length > 0 && (
              <box flexDirection="column">
                <text fg={theme?.text?.muted}>Top models:</text>
                <For each={topModels(usage(), getUsageModelView())}>
                  {(m: any) => (
                    <text>
                      {'• '}
                      {m.model}: {m.requests} {money(m.netCostUsd)}
                    </text>
                  )}
                </For>
              </box>
            )}
          </box>
        ) : null}
        {sub() ? (
          <box flexDirection="column">
            <text fg={theme?.text?.muted}>
              Subscription: {sub().state} {sub().active ? '(active)' : ''}
            </text>
            <text>Quota: {bar(sub().weeklyInputTokens?.percentUsed)}</text>
            <text>{quotaLine(sub().weeklyInputTokens)}</text>
            {sub().period?.currentPeriodEnd && (
              <text>Period ends {new Date(sub().period.currentPeriodEnd).toLocaleString()}</text>
            )}
          </box>
        ) : null}
        {lastRefresh() && (
          <text fg={theme?.text?.faint ?? theme?.text?.muted}>
            Updated {new Date(lastRefresh()!).toLocaleTimeString()}
          </text>
        )}
      </box>
    )

    try {
      const ui = context?.ui
      if (typeof ui?.slot === 'function') {
        ui.slot({ append: 'sidebar.content', render: () => <Panel /> })
      }
    } catch {
      /* ignore */
    }

    let stopEvents: (() => void) | undefined
    try {
      if (context.data?.listen && typeof context.data.listen === 'function') {
        stopEvents = context.data.listen(({ details }: any) => {
          if (
            details?.type === 'session.execution.succeeded' ||
            details?.type === 'session.execution.failed' ||
            details?.type === 'session.idle'
          ) {
            void refresh()
          }
        })
      }
    } catch {
      /* ignore */
    }

    void refresh()
    const timer = setInterval(() => void refresh(), REFRESH_MS)

    try {
      if (context.keymap?.layer && typeof context.keymap.layer === 'function') {
        context.keymap.layer(() => ({
          mode: 'global',
          commands: [
            {
              id: 'nanogpt.usage.refresh',
              title: 'Refresh NanoGPT usage',
              group: 'NanoGPT',
              palette: true,
              run: () => void refresh(),
            },
          ],
        }))
      }
    } catch {
      /* ignore */
    }

    return () => {
      try {
        stopEvents?.()
      } catch {
        /* ignore */
      }
      try {
        clearInterval(timer)
      } catch {
        /* ignore */
      }
      try {
        disposeSolid?.()
      } catch {
        /* ignore */
      }
    }
  },
})
