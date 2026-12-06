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
function getConfigOption(key) {
  const env = process.env[`NANOGPT_${key.replace(/([A-Z])/g, "_$1").toUpperCase()}`];
  if (env != null) return env;
  const cfg = loadConfig();
  return cfg?.provider?.nanogpt?.options?.[key] ?? cfg?.nanogpt?.[key];
}
function getUsagePeriod() {
  return getUsagePeriodFromValue(getConfigOption("usagePeriod"));
}
function getUsageModelView() {
  return getUsageModelViewFromValue(getConfigOption("usageModelView"));
}
function buildUsageUrl2() {
  return buildUsageUrl(/* @__PURE__ */ new Date(), getUsagePeriod());
}
function topModels2(data, view) {
  return topModels(data, view);
}
function getApiKey() {
  if (process.env.NANOGPT_API_KEY) return process.env.NANOGPT_API_KEY;
  const parsed = loadConfig();
  const key = parsed?.provider?.nanogpt?.options?.apiKey;
  if (typeof key === "string" && key) return key;
  return void 0;
}
var tui_default = Plugin.define({
  id: "opencode-nanogpt-usage-tui",
  setup(context) {
    const theme = context.theme;
    try {
      context.ui.toast.show({
        message: "NanoGPT usage plugin loaded",
        variant: "info",
        duration: 2e3
      });
    } catch {
    }
    let disposeSolid;
    const root = createRoot((dispose) => {
      disposeSolid = dispose;
      const [apiKey2, setApiKey2] = createSignal(getApiKey());
      const [usage2, setUsage2] = createSignal(null);
      const [sub2, setSub2] = createSignal(null);
      const [balance2, setBalance2] = createSignal(null);
      const [error2, setError2] = createSignal(null);
      const [_loading2, setLoading2] = createSignal(true);
      const [lastRefresh2, setLastRefresh2] = createSignal(null);
      return {
        apiKey: apiKey2,
        setApiKey: setApiKey2,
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
    const [usage, setUsage] = [root.usage, root.setUsage];
    const [sub, setSub] = [root.sub, root.setSub];
    const [balance, setBalance] = [root.balance, root.setBalance];
    const [error, setError] = [root.error, root.setError];
    const [_loading, setLoading] = [root._loading, root.setLoading];
    const [lastRefresh, setLastRefresh] = [root.lastRefresh, root.setLastRefresh];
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
        if (!apiKey()) setApiKey(getApiKey());
        if (!apiKey()) {
          setError("No NanoGPT API key found");
          setLoading(false);
          return;
        }
        setLoading(true);
        setError(null);
        const key = apiKey();
        const [u, s, b] = await Promise.all([fetchJson(buildUsageUrl2(), key), fetchSubscription(key), fetchBalance(key)]);
        setUsage(u);
        setSub(s);
        setBalance(b);
        setLastRefresh(Date.now());
      } catch (e) {
        setError(String(e?.message ?? e));
        try {
          context.ui.toast.show({
            message: "NanoGPT usage error: " + String(e?.message ?? e),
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
    const Panel = () => (() => {
      var _el$ = _$createElement("box"), _el$2 = _$createElement("text");
      _$insertNode(_el$, _el$2);
      _$setProp(_el$, "flexDirection", "column");
      _$setProp(_el$, "padding", 0);
      _$setProp(_el$, "gap", 0);
      _$insertNode(_el$2, _$createTextNode(`NanoGPT Usage`));
      _$insert(_el$, (() => {
        var _c$ = _$memo(() => !!balance());
        return () => _c$() && (() => {
          var _el$4 = _$createElement("text"), _el$5 = _$createTextNode(`Balance: `);
          _$insertNode(_el$4, _el$5);
          _$insert(_el$4, () => money(balance().usd_balance), null);
          return _el$4;
        })();
      })(), null);
      _$insert(_el$, (() => {
        var _c$2 = _$memo(() => !!error());
        return () => _c$2() && (() => {
          var _el$6 = _$createElement("text");
          _$insert(_el$6, error);
          _$effect((_$p) => _$setProp(_el$6, "fg", theme?.text?.error ?? "#ff5555", _$p));
          return _el$6;
        })();
      })(), null);
      _$insert(_el$, (() => {
        var _c$3 = _$memo(() => !!usage());
        return () => _c$3() ? (() => {
          var _el$7 = _$createElement("box"), _el$8 = _$createElement("text"), _el$9 = _$createTextNode(` \u2192 `), _el$0 = _$createTextNode(` (`), _el$1 = _$createTextNode(` req)`), _el$10 = _$createElement("text"), _el$11 = _$createTextNode(`Net `), _el$12 = _$createTextNode(` / gross `), _el$13 = _$createElement("text"), _el$14 = _$createTextNode(`Tokens `), _el$15 = _$createTextNode(` (in `), _el$16 = _$createTextNode(`, out `), _el$18 = _$createTextNode(`)`);
          _$insertNode(_el$7, _el$8);
          _$insertNode(_el$7, _el$10);
          _$insertNode(_el$7, _el$13);
          _$setProp(_el$7, "flexDirection", "column");
          _$insertNode(_el$8, _el$9);
          _$insertNode(_el$8, _el$0);
          _$insertNode(_el$8, _el$1);
          _$insert(_el$8, () => usage().from, _el$9);
          _$insert(_el$8, () => usage().to, _el$0);
          _$insert(_el$8, () => usage().totals?.requests ?? 0, _el$1);
          _$insertNode(_el$10, _el$11);
          _$insertNode(_el$10, _el$12);
          _$insert(_el$10, () => money(usage().totals?.netCostUsd), _el$12);
          _$insert(_el$10, () => money(usage().totals?.costUsd), null);
          _$insertNode(_el$13, _el$14);
          _$insertNode(_el$13, _el$15);
          _$insertNode(_el$13, _el$16);
          _$insertNode(_el$13, _el$18);
          _$insert(_el$13, () => fmt(usage().totals?.totalTokens), _el$15);
          _$insert(_el$13, () => fmt(usage().totals?.inputTokens), _el$16);
          _$insert(_el$13, () => fmt(usage().totals?.outputTokens), _el$18);
          _$insert(_el$7, (() => {
            var _c$6 = _$memo(() => topModels2(usage(), getUsageModelView()).length > 0);
            return () => _c$6() && (() => {
              var _el$19 = _$createElement("box"), _el$20 = _$createElement("text");
              _$insertNode(_el$19, _el$20);
              _$setProp(_el$19, "flexDirection", "column");
              _$insertNode(_el$20, _$createTextNode(`Top models:`));
              _$insert(_el$19, _$createComponent(For, {
                get each() {
                  return topModels2(usage(), getUsageModelView());
                },
                children: (m) => (() => {
                  var _el$22 = _$createElement("text"), _el$23 = _$createTextNode(`\u2022 `), _el$24 = _$createTextNode(`: `), _el$25 = _$createTextNode(` `);
                  _$insertNode(_el$22, _el$23);
                  _$insertNode(_el$22, _el$24);
                  _$insertNode(_el$22, _el$25);
                  _$insert(_el$22, () => m.model, _el$24);
                  _$insert(_el$22, () => m.requests, _el$25);
                  _$insert(_el$22, () => money(m.netCostUsd), null);
                  return _el$22;
                })()
              }), null);
              _$effect((_$p) => _$setProp(_el$20, "fg", theme?.text?.muted, _$p));
              return _el$19;
            })();
          })(), null);
          _$effect((_$p) => _$setProp(_el$8, "fg", theme?.text?.muted, _$p));
          return _el$7;
        })() : null;
      })(), null);
      _$insert(_el$, (() => {
        var _c$4 = _$memo(() => !!sub());
        return () => _c$4() ? (() => {
          var _el$26 = _$createElement("box"), _el$27 = _$createElement("text"), _el$28 = _$createTextNode(`Subscription: `), _el$29 = _$createTextNode(` `), _el$30 = _$createElement("text"), _el$31 = _$createTextNode(`Quota: `), _el$32 = _$createElement("text");
          _$insertNode(_el$26, _el$27);
          _$insertNode(_el$26, _el$30);
          _$insertNode(_el$26, _el$32);
          _$setProp(_el$26, "flexDirection", "column");
          _$insertNode(_el$27, _el$28);
          _$insertNode(_el$27, _el$29);
          _$insert(_el$27, () => sub().state, _el$29);
          _$insert(_el$27, () => sub().active ? "(active)" : "", null);
          _$insertNode(_el$30, _el$31);
          _$insert(_el$30, () => bar(sub().weeklyInputTokens?.percentUsed), null);
          _$insert(_el$32, () => quotaLine(sub().weeklyInputTokens));
          _$insert(_el$26, (() => {
            var _c$7 = _$memo(() => !!sub().period?.currentPeriodEnd);
            return () => _c$7() && (() => {
              var _el$33 = _$createElement("text"), _el$34 = _$createTextNode(`Period ends `);
              _$insertNode(_el$33, _el$34);
              _$insert(_el$33, () => new Date(sub().period.currentPeriodEnd).toLocaleString(), null);
              return _el$33;
            })();
          })(), null);
          _$effect((_$p) => _$setProp(_el$27, "fg", theme?.text?.muted, _$p));
          return _el$26;
        })() : null;
      })(), null);
      _$insert(_el$, (() => {
        var _c$5 = _$memo(() => !!lastRefresh());
        return () => _c$5() && (() => {
          var _el$35 = _$createElement("text"), _el$36 = _$createTextNode(`Updated `);
          _$insertNode(_el$35, _el$36);
          _$insert(_el$35, () => new Date(lastRefresh()).toLocaleTimeString(), null);
          _$effect((_$p) => _$setProp(_el$35, "fg", theme?.text?.faint ?? theme?.text?.muted, _$p));
          return _el$35;
        })();
      })(), null);
      _$effect((_$p) => _$setProp(_el$2, "fg", theme?.text?.base, _$p));
      return _el$;
    })();
    try {
      const ui = context?.ui;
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
      if (context.data?.listen && typeof context.data.listen === "function") {
        stopEvents = context.data.listen(({
          details
        }) => {
          if (details?.type === "session.execution.succeeded" || details?.type === "session.execution.failed" || details?.type === "session.idle") {
            void refresh();
          }
        });
      }
    } catch {
    }
    void refresh();
    const timer = setInterval(() => void refresh(), REFRESH_MS);
    try {
      if (context.keymap?.layer && typeof context.keymap.layer === "function") {
        context.keymap.layer(() => ({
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
