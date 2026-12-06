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

type UsagePeriod = 'last30Days' | 'monthToDate'
type UsageModelView = 'byModel' | 'lastDay'

type UsageTotals = {
  requests?: number
  netCostUsd?: number
  grossCostUsd?: number
  inputTokens?: number
  outputTokens?: number
}

type UsageRow = { model: string; requests?: number; netCostUsd?: number }

type UsageResponse = {
  from?: string
  to?: string
  totals?: UsageTotals
  byModel?: UsageRow[]
  lastDay?: { byModel?: UsageRow[] }
}

type Quota = { percentUsed?: number; used?: number; limit?: number; remaining?: number; resetAt?: string }

type SubscriptionResponse = {
  state?: string
  active?: {
    state?: string
    active?: boolean
    daily?: Quota
    weekly?: Quota
    monthly?: Quota
  }
  period?: { currentPeriodEnd?: string }
}

type BalanceResponse = { usd_balance?: number }

type PluginContext = {
  theme?: { text?: { base?: string; muted?: string; error?: string; faint?: string } }
  ui?: {
    toast?: { show?: (opts: { message: string; variant?: string; duration?: number }) => void }
    slot?: (opts: { append: string; render: () => unknown }) => void
  }
  data?: { listen?: (cb: (event: { details?: { type?: string } }) => void) => (() => void) | void }
  keymap?: { layer?: (cb: () => unknown) => void }
}

function readText(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return undefined
  }
}

function loadConfig(): Record<string, unknown> {
  const base = process.env.XDG_CONFIG_HOME || join(homedir(), '.config')
  for (const name of ['opencode.jsonc', 'opencode.json']) {
    const raw = readText(join(base, 'opencode', name))
    if (!raw) continue
    try {
      return JSON.parse(stripJsonComments(raw)) as Record<string, unknown>
    } catch {
      /* ignore */
    }
  }
  return {}
}

function getConfigOption(cfg: Record<string, unknown>, key: string): unknown {
  const env = process.env[`NANOGPT_${key.replace(/([A-Z])/g, '_$1').toUpperCase()}`]
  if (env != null) return env
  const provider = (cfg as any)?.provider?.nanogpt?.options
  const top = (cfg as any)?.nanogpt
  return provider?.[key] ?? top?.[key]
}

function getUsagePeriod(cfg: Record<string, unknown>): UsagePeriod {
  return getUsagePeriodFromValue(getConfigOption(cfg, 'usagePeriod'))
}

function getUsageModelView(cfg: Record<string, unknown>): UsageModelView {
  return getUsageModelViewFromValue(getConfigOption(cfg, 'usageModelView'))
}

function buildUsageUrl(period: UsagePeriod): string {
  return buildUsageUrlUtil(new Date(), period)
}

function topModels(data: UsageResponse | null | undefined, view: UsageModelView): UsageRow[] {
  return topModelsUtil(data as any, view) as UsageRow[]
}

function getApiKey(cfg: Record<string, unknown>): string | undefined {
  if (process.env.NANOGPT_API_KEY) return process.env.NANOGPT_API_KEY
  const key = (cfg as any)?.provider?.nanogpt?.options?.apiKey
  if (typeof key === 'string' && key) return key
  return undefined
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
      const initialConfig = loadConfig()
      const [apiKey, setApiKey] = createSignal<string | undefined>(getApiKey(initialConfig))
      const [usagePeriod, setUsagePeriod] = createSignal<UsagePeriod>(getUsagePeriod(initialConfig))
      const [usageModelView, setUsageModelView] = createSignal<UsageModelView>(getUsageModelView(initialConfig))
      const [usage, setUsage] = createSignal<UsageResponse | null>(null)
      const [sub, setSub] = createSignal<SubscriptionResponse | null>(null)
      const [balance, setBalance] = createSignal<BalanceResponse | null>(null)
      const [error, setError] = createSignal<string | null>(null)
      const [_loading, setLoading] = createSignal(true)
      const [lastRefresh, setLastRefresh] = createSignal<number | null>(null)
      return { apiKey, setApiKey, usagePeriod, setUsagePeriod, usageModelView, setUsageModelView, usage, setUsage, sub, setSub, balance, setBalance, error, setError, _loading, setLoading, lastRefresh, setLastRefresh }
    })
    const [apiKey, setApiKey] = [root.apiKey, root.setApiKey] as any
    const [usagePeriod, setUsagePeriod] = [root.usagePeriod, root.setUsagePeriod] as any
    const [usageModelView, setUsageModelView] = [root.usageModelView, root.setUsageModelView] as any
    const [usage, setUsage] = [root.usage, root.setUsage] as any
    const [sub, setSub] = [root.sub, root.setSub] as any
    const [balance, setBalance] = [root.balance, root.setBalance] as any
    const [error, setError] = [root.error, root.setError] as any
    const [_loading, setLoading] = [root._loading, root.setLoading] as any
    const [lastRefresh, setLastRefresh] = [root.lastRefresh, root.setLastRefresh] as any

    function syncConfig() {
      const cfg = loadConfig()
      if (!apiKey()) setApiKey(getApiKey(cfg))
      setUsagePeriod(getUsagePeriod(cfg))
      setUsageModelView(getUsageModelView(cfg))
      return cfg
    }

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
        syncConfig()
        const key = apiKey()
        if (!key) {
          setError('No NanoGPT API key found')
          setLoading(false)
          return
        }
        setLoading(true)
        setError(null)
        const period = usagePeriod()
        const [u, s, b] = await Promise.all([
          fetchJson(buildUsageUrl(period), key) as Promise<UsageResponse>,
          fetchSubscription(key) as Promise<SubscriptionResponse | null>,
          fetchBalance(key) as Promise<BalanceResponse>,
        ])
        setUsage(u)
        setSub(s)
        setBalance(b)
        setLastRefresh(Date.now())
      } catch (e: unknown) {
        const message = e instanceof Error ? e.message : String(e)
        setError(message)
        try {
          ctx.ui?.toast?.show?.({
            message: 'NanoGPT usage error: ' + message,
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
      const period = usagePeriod()
      const modelView = usageModelView()
      const models = usageData ? topModels(usageData, modelView) : []
      const subData = sub()
      const balanceData = balance()
      const last = lastRefresh()

      return (
      <box flexDirection="column" padding={0} gap={0}>
        <text fg={theme?.text?.base}>NanoGPT Usage</text>
        {balanceData && <text>Balance: {money(balanceData.usd_balance)}</text>}
        {error() && <text fg={theme?.text?.error ?? '#ff5555'}>{error()}</text>}
        {_loading() && !usageData && !error() && <text fg={theme?.text?.muted}>Loading usage...</text>}

        {usageData && (
          <>
            <text fg={theme?.text?.muted}>
              {period === 'monthToDate' ? 'Month to date' : 'Last 30 days'}:{' '}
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
              {(r: UsageRow) => (
                <text>
                  - {r.model}: {fmt(r.requests)} req, {money(r.netCostUsd)}
                </text>
              )}
            </For>
          </>
        )}

        {subData && (
          <>
            <text fg={theme?.text?.muted}>Subscription</text>
            <text>
              State: {subData.state ?? subData.active?.state ?? 'n/a'} Active:{' '}
              {String(subData.active?.active ?? 'n/a')}
            </text>
            {subData.active?.daily && (
              <text>Daily: {bar(subData.active.daily.percentUsed)} {quotaLine(subData.active.daily)}</text>
            )}
            {subData.active?.weekly && (
              <text>Weekly: {bar(subData.active.weekly.percentUsed)} {quotaLine(subData.active.weekly)}</text>
            )}
            {subData.active?.monthly && (
              <text>Monthly: {bar(subData.active.monthly.percentUsed)} {quotaLine(subData.active.monthly)}</text>
            )}
            {subData.period?.currentPeriodEnd && (
              <text fg={theme?.text?.muted}>Period end: {subData.period.currentPeriodEnd}</text>
            )}
          </>
        )}

        {last && (
          <text fg={theme?.text?.faint ?? theme?.text?.muted}>
            Updated {new Date(last).toLocaleTimeString()}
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
