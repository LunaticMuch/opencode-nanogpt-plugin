// src/tui.tsx
import { createComponent as _$createComponent } from "@opentui/solid";
import { effect as _$effect } from "@opentui/solid";
import { insert as _$insert } from "@opentui/solid";
import { memo as _$memo } from "@opentui/solid";
import { createTextNode as _$createTextNode } from "@opentui/solid";
import { insertNode as _$insertNode } from "@opentui/solid";
import { setProp as _$setProp } from "@opentui/solid";
import { createElement as _$createElement } from "@opentui/solid";
import { Plugin } from "@opencode/plugin/tui";
import { readFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import { createRoot, createSignal, For } from "solid-js";

// src/utils.ts
function stripJsonComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}
function utcDate(d) {
  return d.toISOString().slice(0, 10);
}
function usageDateRange(now = /* @__PURE__ */ new Date(), period = "last30Days") {
  const to = utcDate(now);
  if (period === "monthToDate") {
    const from2 = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    return { from: utcDate(from2), to };
  }
  const from = new Date(now.getTime() - 29 * 864e5);
  return { from: utcDate(from), to };
}
function buildUsageUrl(now = /* @__PURE__ */ new Date(), period = "last30Days") {
  const { from, to } = usageDateRange(now, period);
  const params = new URLSearchParams({ from, to, group_by: "day,model" });
  return `https://api.nano-gpt.com/api/v1/usage?${params.toString()}`;
}
function topModels(data, view = "byModel") {
  if (view === "lastDay") {
    const lastDate = data?.to;
    const rows2 = Array.isArray(data?.byDayModel) ? data.byDayModel.filter((r) => r?.date === lastDate) : [];
    if (rows2.length) {
      return rows2.map((r) => ({ model: r.model, requests: r.requests, netCostUsd: r.netCostUsd })).sort((a, b) => (b.requests ?? 0) - (a.requests ?? 0)).slice(0, 6);
    }
  }
  const rows = Array.isArray(data?.byModel) ? data.byModel : [];
  return rows.map((r) => ({ model: r.model, requests: r.requests, netCostUsd: r.netCostUsd })).sort((a, b) => (b.requests ?? 0) - (a.requests ?? 0)).slice(0, 6);
}
function bar(pct, width = 12) {
  if (pct == null) return "";
  const v = Number(pct);
  if (!Number.isFinite(v)) return "";
  const filled = Math.max(0, Math.min(width, Math.round(v * width)));
  return `[${"\u2588".repeat(filled)}${"\u2591".repeat(width - filled)}] ${(v * 100).toFixed(0)}%`;
}
function fmt(n) {
  if (n == null) return "?";
  const v = Number(n);
  if (!Number.isFinite(v)) return String(n);
  if (Math.abs(v) >= 1e6) return (v / 1e6).toFixed(2) + "M";
  if (Math.abs(v) >= 1e3) return (v / 1e3).toFixed(1) + "k";
  return v.toLocaleString();
}
function money(n) {
  if (n == null) return "?";
  const v = Number(n);
  if (!Number.isFinite(v)) return String(n);
  return "$" + v.toFixed(2);
}
function quotaLine(q) {
  if (!q) return "n/a";
  if (q.degraded) return "unknown (degraded)";
  const used = q.used, remaining = q.remaining, pct = q.percentUsed;
  const limit = used != null && remaining != null ? used + remaining : null;
  const parts = [
    used != null ? `used ${fmt(used)}` : "used ?",
    limit != null ? `/ ${fmt(limit)}` : "",
    pct != null ? `(${(pct * 100).toFixed(0)}%)` : ""
  ].filter(Boolean);
  return parts.join(" ");
}
function getUsagePeriodFromValue(v) {
  const s = String(v ?? "last30Days").toLowerCase().replace(/[\s_-]/g, "");
  return s === "monthtodate" || s === "mtd" ? "monthToDate" : "last30Days";
}
function getUsageModelViewFromValue(v) {
  const s = String(v ?? "byModel").toLowerCase().replace(/[\s_-]/g, "");
  return s === "lastday" ? "lastDay" : "byModel";
}
function shouldRefreshOnEvent(type) {
  return type === "session.execution.succeeded" || type === "session.execution.failed" || type === "session.idle";
}

// src/tui.tsx
var SUB_URL = "https://api.nano-gpt.com/api/subscription/v1/usage";
var BALANCE_URL = "https://api.nano-gpt.com/api/check-balance";
var REFRESH_MS = 6e4;
function readText(path) {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return void 0;
  }
}
function loadConfig() {
  const base = process.env.XDG_CONFIG_HOME || join(homedir(), ".config");
  for (const name of ["opencode.jsonc", "opencode.json"]) {
    const raw = readText(join(base, "opencode", name));
    if (!raw) continue;
    try {
      return JSON.parse(stripJsonComments(raw));
    } catch {
    }
  }
  return {};
}
function getConfigOption(cfg, key) {
  const env = process.env[`NANOGPT_${key.replace(/([A-Z])/g, "_$1").toUpperCase()}`];
  if (env != null) return env;
  const provider = cfg?.provider?.nanogpt?.options;
  const top = cfg?.nanogpt;
  return provider?.[key] ?? top?.[key];
}
function getUsagePeriod(cfg) {
  return getUsagePeriodFromValue(getConfigOption(cfg, "usagePeriod"));
}
function getUsageModelView(cfg) {
  return getUsageModelViewFromValue(getConfigOption(cfg, "usageModelView"));
}
function buildUsageUrl2(period) {
  return buildUsageUrl(/* @__PURE__ */ new Date(), period);
}
function topModels2(data, view) {
  return topModels(data, view);
}
function getApiKey(cfg) {
  if (process.env.NANOGPT_API_KEY) return process.env.NANOGPT_API_KEY;
  const key = cfg?.provider?.nanogpt?.options?.apiKey;
  if (typeof key === "string" && key) return key;
  return void 0;
}
var tui_default = Plugin.define({
  id: "opencode-nanogpt-usage-tui",
  setup(context) {
    const ctx = context;
    const theme = ctx.theme;
    try {
      ctx.ui?.toast?.show?.({
        message: "NanoGPT usage plugin loaded",
        variant: "info",
        duration: 2e3
      });
    } catch {
    }
    let disposeSolid;
    const root = createRoot((dispose) => {
      disposeSolid = dispose;
      const initialConfig = loadConfig();
      const [apiKey2, setApiKey2] = createSignal(getApiKey(initialConfig));
      const [usagePeriod2, setUsagePeriod2] = createSignal(getUsagePeriod(initialConfig));
      const [usageModelView2, setUsageModelView2] = createSignal(getUsageModelView(initialConfig));
      const [usage2, setUsage2] = createSignal(null);
      const [sub2, setSub2] = createSignal(null);
      const [balance2, setBalance2] = createSignal(null);
      const [error2, setError2] = createSignal(null);
      const [_loading2, setLoading2] = createSignal(true);
      const [lastRefresh2, setLastRefresh2] = createSignal(null);
      return {
        apiKey: apiKey2,
        setApiKey: setApiKey2,
        usagePeriod: usagePeriod2,
        setUsagePeriod: setUsagePeriod2,
        usageModelView: usageModelView2,
        setUsageModelView: setUsageModelView2,
        usage: usage2,
        setUsage: setUsage2,
        sub: sub2,
        setSub: setSub2,
        balance: balance2,
        setBalance: setBalance2,
        error: error2,
        setError: setError2,
        _loading: _loading2,
        setLoading: setLoading2,
        lastRefresh: lastRefresh2,
        setLastRefresh: setLastRefresh2
      };
    });
    const [apiKey, setApiKey] = [root.apiKey, root.setApiKey];
    const [usagePeriod, setUsagePeriod] = [root.usagePeriod, root.setUsagePeriod];
    const [usageModelView, setUsageModelView] = [root.usageModelView, root.setUsageModelView];
    const [usage, setUsage] = [root.usage, root.setUsage];
    const [sub, setSub] = [root.sub, root.setSub];
    const [balance, setBalance] = [root.balance, root.setBalance];
    const [error, setError] = [root.error, root.setError];
    const [_loading, setLoading] = [root._loading, root.setLoading];
    const [lastRefresh, setLastRefresh] = [root.lastRefresh, root.setLastRefresh];
    function syncConfig() {
      const cfg = loadConfig();
      if (!apiKey()) setApiKey(getApiKey(cfg));
      setUsagePeriod(getUsagePeriod(cfg));
      setUsageModelView(getUsageModelView(cfg));
      return cfg;
    }
    async function fetchJson(url, key) {
      const controller = new AbortController();
      const timer2 = setTimeout(() => controller.abort(), 15e3);
      try {
        const res = await fetch(url, {
          headers: {
            Authorization: `Bearer ${key}`
          },
          signal: controller.signal
        });
        if (!res.ok) {
          let msg = `${res.status} ${res.statusText}`;
          try {
            const body = await res.json();
            if (body?.error?.message) msg = `${res.status}: ${body.error.message}`;
          } catch {
          }
          throw new Error(msg);
        }
        return res.json();
      } finally {
        clearTimeout(timer2);
      }
    }
    async function fetchBalance(key) {
      const controller = new AbortController();
      const timer2 = setTimeout(() => controller.abort(), 15e3);
      try {
        const res = await fetch(BALANCE_URL, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${key}`,
            "x-api-key": key
          },
          signal: controller.signal
        });
        if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
        return res.json();
      } finally {
        clearTimeout(timer2);
      }
    }
    async function fetchSubscription(key) {
      const controller = new AbortController();
      const timer2 = setTimeout(() => controller.abort(), 15e3);
      try {
        const res = await fetch(SUB_URL, {
          headers: {
            Authorization: `Bearer ${key}`
          },
          signal: controller.signal
        });
        if (!res.ok) return null;
        return res.json();
      } catch {
        return null;
      } finally {
        clearTimeout(timer2);
      }
    }
    let refreshInFlight = false;
    async function refresh() {
      if (refreshInFlight) return;
      refreshInFlight = true;
      try {
        syncConfig();
        const key = apiKey();
        if (!key) {
          setError("No NanoGPT API key found");
          setLoading(false);
          return;
        }
        setLoading(true);
        setError(null);
        const period = usagePeriod();
        const [u, s, b] = await Promise.all([fetchJson(buildUsageUrl2(period), key), fetchSubscription(key), fetchBalance(key)]);
        setUsage(u);
        setSub(s);
        setBalance(b);
        setLastRefresh(Date.now());
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        setError(message);
        try {
          ctx.ui?.toast?.show?.({
            message: "NanoGPT usage error: " + message,
            variant: "error",
            duration: 4e3
          });
        } catch {
        }
      } finally {
        setLoading(false);
        refreshInFlight = false;
      }
    }
    const Panel = () => {
      const usageData = usage();
      const period = usagePeriod();
      const modelView = usageModelView();
      const models = usageData ? topModels2(usageData, modelView) : [];
      const subData = sub();
      const balanceData = balance();
      const last = lastRefresh();
      return (() => {
        var _el$ = _$createElement("box"), _el$2 = _$createElement("text");
        _$insertNode(_el$, _el$2);
        _$setProp(_el$, "flexDirection", "column");
        _$setProp(_el$, "padding", 0);
        _$setProp(_el$, "gap", 0);
        _$insertNode(_el$2, _$createTextNode(`NanoGPT Usage`));
        _$insert(_el$, balanceData && (() => {
          var _el$4 = _$createElement("text"), _el$5 = _$createTextNode(`Balance: `);
          _$insertNode(_el$4, _el$5);
          _$insert(_el$4, () => money(balanceData.usd_balance), null);
          return _el$4;
        })(), null);
        _$insert(_el$, (() => {
          var _c$ = _$memo(() => !!error());
          return () => _c$() && (() => {
            var _el$6 = _$createElement("text");
            _$insert(_el$6, error);
            _$effect((_$p) => _$setProp(_el$6, "fg", theme?.text?.error ?? "#ff5555", _$p));
            return _el$6;
          })();
        })(), null);
        _$insert(_el$, (() => {
          var _c$2 = _$memo(() => !!(_loading() && !usageData && !error()));
          return () => _c$2() && (() => {
            var _el$7 = _$createElement("text");
            _$insertNode(_el$7, _$createTextNode(`Loading usage...`));
            _$effect((_$p) => _$setProp(_el$7, "fg", theme?.text?.muted, _$p));
            return _el$7;
          })();
        })(), null);
        _$insert(_el$, usageData && [(() => {
          var _el$9 = _$createElement("text"), _el$0 = _$createTextNode(`: `), _el$10 = _$createTextNode(` \u2192 `);
          _$insertNode(_el$9, _el$0);
          _$insertNode(_el$9, _el$10);
          _$insert(_el$9, period === "monthToDate" ? "Month to date" : "Last 30 days", _el$0);
          _$insert(_el$9, () => usageData.from, _el$10);
          _$insert(_el$9, () => usageData.to, null);
          _$effect((_$p) => _$setProp(_el$9, "fg", theme?.text?.muted, _$p));
          return _el$9;
        })(), (() => {
          var _el$11 = _$createElement("text"), _el$12 = _$createTextNode(`Requests: `), _el$13 = _$createTextNode(` Net: `), _el$14 = _$createTextNode(` Gross: `);
          _$insertNode(_el$11, _el$12);
          _$insertNode(_el$11, _el$13);
          _$insertNode(_el$11, _el$14);
          _$insert(_el$11, () => fmt(usageData.totals?.requests), _el$13);
          _$insert(_el$11, () => money(usageData.totals?.netCostUsd), _el$14);
          _$insert(_el$11, () => money(usageData.totals?.grossCostUsd), null);
          return _el$11;
        })(), (() => {
          var _el$16 = _$createElement("text"), _el$17 = _$createTextNode(`Tokens in: `), _el$18 = _$createTextNode(` out: `);
          _$insertNode(_el$16, _el$17);
          _$insertNode(_el$16, _el$18);
          _$insert(_el$16, () => fmt(usageData.totals?.inputTokens), _el$18);
          _$insert(_el$16, () => fmt(usageData.totals?.outputTokens), null);
          return _el$16;
        })(), (() => {
          var _el$20 = _$createElement("text"), _el$21 = _$createTextNode(`Models (`), _el$22 = _$createTextNode(`):`);
          _$insertNode(_el$20, _el$21);
          _$insertNode(_el$20, _el$22);
          _$insert(_el$20, () => modelView === "lastDay" ? `last day ${usageData.to}` : "range", _el$22);
          _$effect((_$p) => _$setProp(_el$20, "fg", theme?.text?.muted, _$p));
          return _el$20;
        })(), _$createComponent(For, {
          each: models,
          children: (r) => (() => {
            var _el$23 = _$createElement("text"), _el$24 = _$createTextNode(`- `), _el$25 = _$createTextNode(`: `), _el$26 = _$createTextNode(` req, `);
            _$insertNode(_el$23, _el$24);
            _$insertNode(_el$23, _el$25);
            _$insertNode(_el$23, _el$26);
            _$insert(_el$23, () => r.model, _el$25);
            _$insert(_el$23, () => fmt(r.requests), _el$26);
            _$insert(_el$23, () => money(r.netCostUsd), null);
            return _el$23;
          })()
        })], null);
        _$insert(_el$, subData && [(() => {
          var _el$27 = _$createElement("text");
          _$insertNode(_el$27, _$createTextNode(`Subscription`));
          _$effect((_$p) => _$setProp(_el$27, "fg", theme?.text?.muted, _$p));
          return _el$27;
        })(), (() => {
          var _el$29 = _$createElement("text"), _el$30 = _$createTextNode(`State: `), _el$31 = _$createTextNode(` Active: `);
          _$insertNode(_el$29, _el$30);
          _$insertNode(_el$29, _el$31);
          _$insert(_el$29, () => subData.state ?? subData.active?.state ?? "n/a", _el$31);
          _$insert(_el$29, () => String(subData.active?.active ?? "n/a"), null);
          return _el$29;
        })(), _$memo(() => _$memo(() => !!subData.active?.daily)() && (() => {
          var _el$33 = _$createElement("text"), _el$34 = _$createTextNode(`Daily: `), _el$35 = _$createTextNode(` `);
          _$insertNode(_el$33, _el$34);
          _$insertNode(_el$33, _el$35);
          _$insert(_el$33, () => bar(subData.active.daily.percentUsed), _el$35);
          _$insert(_el$33, () => quotaLine(subData.active.daily), null);
          return _el$33;
        })()), _$memo(() => _$memo(() => !!subData.active?.weekly)() && (() => {
          var _el$36 = _$createElement("text"), _el$37 = _$createTextNode(`Weekly: `), _el$38 = _$createTextNode(` `);
          _$insertNode(_el$36, _el$37);
          _$insertNode(_el$36, _el$38);
          _$insert(_el$36, () => bar(subData.active.weekly.percentUsed), _el$38);
          _$insert(_el$36, () => quotaLine(subData.active.weekly), null);
          return _el$36;
        })()), _$memo(() => _$memo(() => !!subData.active?.monthly)() && (() => {
          var _el$39 = _$createElement("text"), _el$40 = _$createTextNode(`Monthly: `), _el$41 = _$createTextNode(` `);
          _$insertNode(_el$39, _el$40);
          _$insertNode(_el$39, _el$41);
          _$insert(_el$39, () => bar(subData.active.monthly.percentUsed), _el$41);
          _$insert(_el$39, () => quotaLine(subData.active.monthly), null);
          return _el$39;
        })()), _$memo(() => _$memo(() => !!subData.period?.currentPeriodEnd)() && (() => {
          var _el$42 = _$createElement("text"), _el$43 = _$createTextNode(`Period end: `);
          _$insertNode(_el$42, _el$43);
          _$insert(_el$42, () => subData.period.currentPeriodEnd, null);
          _$effect((_$p) => _$setProp(_el$42, "fg", theme?.text?.muted, _$p));
          return _el$42;
        })())], null);
        _$insert(_el$, last && (() => {
          var _el$44 = _$createElement("text"), _el$45 = _$createTextNode(`Updated `);
          _$insertNode(_el$44, _el$45);
          _$insert(_el$44, () => new Date(last).toLocaleTimeString(), null);
          _$effect((_$p) => _$setProp(_el$44, "fg", theme?.text?.faint ?? theme?.text?.muted, _$p));
          return _el$44;
        })(), null);
        _$effect((_$p) => _$setProp(_el$2, "fg", theme?.text?.base, _$p));
        return _el$;
      })();
    };
    try {
      const ui = ctx.ui;
      if (typeof ui?.slot === "function") {
        ui.slot({
          append: "sidebar.content",
          render: () => _$createComponent(Panel, {})
        });
      }
    } catch {
    }
    let stopEvents;
    try {
      if (ctx.data?.listen && typeof ctx.data.listen === "function") {
        stopEvents = ctx.data.listen(({
          details
        }) => {
          if (shouldRefreshOnEvent(details?.type)) {
            void refresh();
          }
        }) ?? void 0;
      }
    } catch {
    }
    void refresh();
    const timer = setInterval(() => void refresh(), REFRESH_MS);
    try {
      if (ctx.keymap?.layer && typeof ctx.keymap.layer === "function") {
        ctx.keymap.layer(() => ({
          mode: "global",
          commands: [{
            id: "nanogpt.usage.refresh",
            title: "Refresh NanoGPT usage",
            group: "NanoGPT",
            palette: true,
            run: () => void refresh()
          }]
        }));
      }
    } catch {
    }
    return () => {
      try {
        stopEvents?.();
      } catch {
      }
      try {
        clearInterval(timer);
      } catch {
      }
      try {
        disposeSolid?.();
      } catch {
      }
    };
  }
});

export {
  tui_default
};
