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
  shouldRefreshOnEvent,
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

type PluginContext = {
  theme?: { text?: { base?: string; muted?: string; error?: string; faint?: string } }
  ui?: {
    toast?: { show?: (opts: { message: string; variant?: string; duration?: number }) => void }
    slot?: (opts: { append: string; render: () => unknown }) => void
  }
  data?: { listen?: (cb: (event: { details?: { type?: string } }) => void) => (() => void) | void }
  keymap?: { layer?: (cb: () => unknown) => void }
}

export default Plugin.define({
  id: 'opencode-nanogpt-usage-tui',
  setup(context: any) {
    const ctx = context as PluginContext
    const theme = ctx.theme
    try {
      ctx.ui?.toast?.show?.({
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

    const Panel = () => {
      const usageData = usage()
      const usagePeriod = getUsagePeriod()
      const modelView = getUsageModelView()
      const models = usageData ? topModels(usageData, modelView) : []

      return (
      <box flexDirection="column" padding={0} gap={0}>
        <text fg={theme?.text?.base}>NanoGPT Usage</text>
        {balance() && <text>Balance: {money(balance().usd_balance)}</text>}
        {error() && <text fg={theme?.text?.error ?? '#ff5555'}>{error()}</text>}
        {_loading() && !usageData && !error() && <text fg={theme?.text?.muted}>Loading usage...</text>}

        {usageData && (
          <>
            <text fg={theme?.text?.muted}>
              {usagePeriod === 'monthToDate' ? 'Month to date' : 'Last 30 days'}:{' '}
              {usageData.from} → {usageData.to}
            </text>
            <text>
              Requests: {fmt(usageData.totals?.requests)} Net: {money(usageData.totals?.netCostUsd)}{' '}
              Gross: {money(usageData.totals?.grossCostUsd)}
            </text>
            <text>
              Tokens in: {fmt(usageData.totals?.inputTokens)} out:{' '}
              {fmt(usageData.totals?.outputTokens)}
            </text>
            <text fg={theme?.text?.muted}>
              Models ({modelView === 'lastDay' ? `last day ${usageData.to}` : 'range'}):
            </text>
            <For each={models}>
              {(r: any) => (
                <text>
                  - {r.model}: {fmt(r.requests)} req, {money(r.netCostUsd)}
                </text>
              )}
            </For>
          </>
        )}

        {sub() && (
          <>
            <text fg={theme?.text?.muted}>Subscription</text>
            <text>
              State: {sub().state ?? sub().active?.state ?? 'n/a'} Active:{' '}
              {String(sub().active?.active ?? 'n/a')}
            </text>
            {sub().active?.daily && (
              <text>Daily: {bar(sub().active.daily.percentUsed)} {quotaLine(sub().active.daily)}</text>
            )}
            {sub().active?.weekly && (
              <text>Weekly: {bar(sub().active.weekly.percentUsed)} {quotaLine(sub().active.weekly)}</text>
            )}
            {sub().active?.monthly && (
              <text>Monthly: {bar(sub().active.monthly.percentUsed)} {quotaLine(sub().active.monthly)}</text>
            )}
            {sub().period?.currentPeriodEnd && (
              <text fg={theme?.text?.muted}>Period end: {sub().period.currentPeriodEnd}</text>
            )}
          </>
        )}

        {lastRefresh() && (
          <text fg={theme?.text?.faint ?? theme?.text?.muted}>
            Updated {new Date(lastRefresh()!).toLocaleTimeString()}
          </text>
        )}
      </box>
      )
    }

    try {
      const ui = ctx.ui
      if (typeof ui?.slot === 'function') {
        ui.slot({ append: 'sidebar.content', render: () => <Panel /> })
      }
    } catch {
      /* ignore */
    }

    let stopEvents: (() => void) | undefined
    try {
      if (ctx.data?.listen && typeof ctx.data.listen === 'function') {
        stopEvents =
          ctx.data.listen(({ details }) => {
            if (shouldRefreshOnEvent(details?.type)) {
              void refresh()
            }
          }) ?? undefined
      }
    } catch {
      /* ignore */
    }

    void refresh()
    const timer = setInterval(() => void refresh(), REFRESH_MS)

    try {
      if (ctx.keymap?.layer && typeof ctx.keymap.layer === 'function') {
        ctx.keymap.layer(() => ({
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
