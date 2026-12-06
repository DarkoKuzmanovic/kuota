.pragma library

// Plasma-independent full-view model. Maps already-validated provider records
// to the All overview rows, detail window rows, provider facts, and state
// messaging. Never imports Plasma executable APIs or touches I/O. Live
// countdowns and elapsed-time (pace) fractions are computed in QML from the
// passed-through `resetAt` / `durationSeconds` and an injected clock.

var THRESHOLD_LEVEL = Object.freeze({
    NONE: "none",
    CAUTION: "caution",
    CRITICAL: "critical"
});

var STATE_MESSAGES = Object.freeze({
    stale: "Stale data",
    "auth-needed": "Login needed",
    error: "Error"
});

var DEFAULT_CAUTION_THRESHOLD = 75;
var DEFAULT_CRITICAL_THRESHOLD = 90;

// Injected thresholds (M9, D5) override the 75/90 default. Malformed or
// inverted (caution >= critical) input falls back to the default pair —
// same semantics as config-model.js's own threshold sanitizer.
function normalizeThresholds(thresholds) {
    var caution = DEFAULT_CAUTION_THRESHOLD;
    var critical = DEFAULT_CRITICAL_THRESHOLD;
    if (isRecord(thresholds)) {
        if (typeof thresholds.caution === "number" && isFinite(thresholds.caution)) {
            caution = thresholds.caution;
        }
        if (typeof thresholds.critical === "number" && isFinite(thresholds.critical)) {
            critical = thresholds.critical;
        }
    }
    if (!(caution < critical)) {
        return { caution: DEFAULT_CAUTION_THRESHOLD, critical: DEFAULT_CRITICAL_THRESHOLD };
    }
    return { caution: caution, critical: critical };
}

function buildFullViewModel(record, thresholds, appearance) {
    var resolvedThresholds = normalizeThresholds(thresholds);
    var resolvedAppearance = normalizeAppearance(appearance);
    if (!isRecord(record) || typeof record.id !== "string") {
        return emptyModel();
    }

    var providerId = record.id;
    var state = typeof record.state === "string" ? record.state : "error";

    return {
        providerId: providerId,
        state: state,
        lastSuccessAt: optionalString(record.lastSuccessAt),
        windows: buildWindowRows(record, resolvedThresholds, resolvedAppearance.accentFor(providerId)),
        facts: buildFacts(record),
        stateMessage: stateMessageFor(state, providerId),
        textColor: resolvedAppearance.customTextColor,
        // iconName is exposed for API symmetry with the compact model; the
        // compact representation is the only current visual consumer — the
        // full representation has no per-provider icon slot (by design, icon
        // customization is compact-rep-only). Not a bug.
        iconName: resolvedAppearance.iconFor(providerId),
        labelOpacity: resolvedAppearance.labelOpacity
    };
}

function emptyModel() {
    return {
        providerId: "",
        state: "error",
        windows: [],
        facts: [],
        stateMessage: STATE_MESSAGES.error,
        // Theming fields present with V1 defaults so a representation never
        // reads `undefined` (undefined !== "" would misbehave in color guards).
        textColor: "",
        iconName: "",
        labelOpacity: 1.0
    };
}

// ---- All overview (spec 2026-11-22-overview-popup-redesign-design.md) ----

// One row per enabled provider, in the caller's (user-configured) order.
// A provider without a record yet is `pending`, never "disabled": that is the
// distinct `hasEnabledProviders === false` state. Providers are never sorted
// by headroom.
function buildOverviewModel(providerOrder, records, thresholds, appearance) {
    var providerIds = enabledProviderOrder(providerOrder);
    var rows = [];
    for (var i = 0; i < providerIds.length; i++) {
        rows.push(buildOverviewRow(providerIds[i], findProviderRecord(records, providerIds[i]), thresholds, appearance));
    }
    return {
        providerIds: providerIds,
        hasEnabledProviders: providerIds.length > 0,
        rows: rows
    };
}

function enabledProviderOrder(providerOrder) {
    var ids = [];
    if (!Array.isArray(providerOrder)) {
        return ids;
    }
    for (var i = 0; i < providerOrder.length; i++) {
        var id = providerOrder[i];
        if (typeof id === "string" && id.length > 0 && ids.indexOf(id) === -1) {
            ids.push(id);
        }
    }
    return ids;
}

function findProviderRecord(records, providerId) {
    if (!Array.isArray(records)) {
        return null;
    }
    for (var i = 0; i < records.length; i++) {
        if (isRecord(records[i]) && records[i].id === providerId) {
            return records[i];
        }
    }
    return null;
}

function buildOverviewRow(providerId, record, thresholds, appearance) {
    var resolvedAppearance = normalizeAppearance(appearance);
    var row = {
        providerId: providerId,
        pending: true,
        state: "",
        stateBadge: "",
        textColor: resolvedAppearance.customTextColor,
        labelOpacity: resolvedAppearance.labelOpacity
    };
    if (!isRecord(record) || record.id !== providerId) {
        return row;
    }

    var detail = buildFullViewModel(record, thresholds, appearance);
    row.pending = false;
    row.state = detail.state;
    if (detail.state !== "ok") {
        row.stateBadge = Object.prototype.hasOwnProperty.call(STATE_MESSAGES, detail.state)
            ? STATE_MESSAGES[detail.state]
            : STATE_MESSAGES.error;
    }
    if (detail.state === "auth-needed" && Object.prototype.hasOwnProperty.call(LOGIN_HINTS, providerId)) {
        row.loginHint = LOGIN_HINTS[providerId];
    }
    if (detail.lastSuccessAt !== undefined) {
        row.lastSuccessAt = detail.lastSuccessAt;
    }

    var primaryIndex = tightestWindowIndex(detail.windows);
    if (primaryIndex === -1) {
        primaryIndex = firstCountWindowIndex(detail.windows);
    }
    if (primaryIndex !== -1) {
        row.primary = overviewPrimary(detail.windows[primaryIndex]);
    }
    return row;
}

// Highest REPORTED usedPercent wins; a tie keeps the first window. A percent
// is never synthesized from used/limit for this comparison.
function tightestWindowIndex(windows) {
    var best = -1;
    for (var i = 0; i < windows.length; i++) {
        var percent = windows[i].usedPercent;
        if (typeof percent !== "number" || !isFinite(percent)) {
            continue;
        }
        if (best === -1 || percent > windows[best].usedPercent) {
            best = i;
        }
    }
    return best;
}

function firstCountWindowIndex(windows) {
    for (var i = 0; i < windows.length; i++) {
        if (typeof windows[i].used === "number" && isFinite(windows[i].used)) {
            return i;
        }
    }
    return -1;
}

function overviewPrimary(windowRow) {
    var primary = {
        label: windowRow.label,
        thresholdLevel: windowRow.thresholdLevel,
        barColor: windowRow.barColor
    };
    if (typeof windowRow.usedPercent === "number" && isFinite(windowRow.usedPercent)) {
        primary.usedPercent = windowRow.usedPercent;
        // Remaining share derives only from the reported percent.
        primary.remainingPercent = Math.max(0, Math.min(100, 100 - windowRow.usedPercent));
        primary.progressFraction = clamp01(windowRow.usedPercent / 100);
    } else {
        // Count-only: retain genuine values and the same capped ratio as detail.
        primary.used = windowRow.used;
        if (windowRow.limit !== undefined) {
            primary.limit = windowRow.limit;
        }
        if (windowRow.progressFraction !== undefined) {
            primary.progressFraction = windowRow.progressFraction;
        }
    }
    if (windowRow.resetAt !== undefined) {
        primary.resetAt = windowRow.resetAt;
    }
    if (windowRow.durationSeconds !== undefined) {
        primary.durationSeconds = windowRow.durationSeconds;
    }
    if (windowRow.id !== undefined) {
        primary.id = windowRow.id;
    }
    if (windowRow.assumedDurationSeconds !== undefined) {
        primary.assumedDurationSeconds = windowRow.assumedDurationSeconds;
    }
    return primary;
}


// Defensive reader for the sanitized theming settings (same contract as
// compact-model.js): custom text color only when enabled, "" / 1.0 = V1 look.
function normalizeAppearance(appearance) {
    var source = isRecord(appearance) ? appearance : {};
    return {
        customTextColor: source.customTextColorEnabled === true && typeof source.customTextColor === "string"
            ? source.customTextColor
            : "",
        labelOpacity: typeof source.labelOpacity === "number" && isFinite(source.labelOpacity)
            ? source.labelOpacity
            : 1.0,
        accentFor: function (providerId) {
            var value = source[providerId + "AccentColor"];
            return typeof value === "string" ? value : "";
        },
        iconFor: function (providerId) {
            var value = source[providerId + "CustomIcon"];
            return typeof value === "string" ? value : "";
        }
    };
}

function buildWindowRows(record, thresholds, accentColor) {
    if (!Array.isArray(record.windows)) {
        return [];
    }

    var rows = [];
    for (var i = 0; i < record.windows.length; i++) {
        var window = record.windows[i];
        if (!isRecord(window)) {
            continue;
        }
        rows.push(buildWindowRow(record.id, window, i, thresholds, accentColor));
    }
    return rows;
}

// ---- Assumed window durations (spec 2026-11-29-assumed-window-durations.md) ----
//
// Closed presentation-only table: fixed-length windows whose provider wire
// identity itself encodes the duration. NEVER inferred from labels, never
// applied to variable-length billing/monthly windows, never added to the
// collector document — a wire-reported `durationSeconds` always wins.
// Excluded by design: Kimi short windows (the adapter falls back to label
// "5h" for unknown lengths) and OpenCode `rolling` (the recon documented it
// only as "~5h"; the key carries no duration semantics).
var ASSUMED_WINDOW_DURATIONS = Object.freeze({
    claude: Object.freeze({
        exact: Object.freeze({ session: 18000 }),
        // weekly-all, weekly-oauth-apps and every dynamic per-model weekly.
        prefixes: Object.freeze({ "weekly-": 604800 })
    }),
    grok: Object.freeze({ exact: Object.freeze({ week: 604800 }) }),
    kimi: Object.freeze({ exact: Object.freeze({ week: 604800 }) }),
    opencode: Object.freeze({ exact: Object.freeze({ weekly: 604800 }) }),
    commandcode: Object.freeze({ exact: Object.freeze({ fiveHour: 18000, weekly: 604800 }) }),
    muse: Object.freeze({ exact: Object.freeze({ weekly: 604800 }) })
});

// Seconds or undefined: exact id match first, then the provider's prefix rules.
// Kimi's `week` additionally requires windowIndex 0 (the genuine weekly row,
// emitted first by the adapter): a Kimi SHORT window can also receive the id
// "week" when the wire duration parses as minutes but not as exact-enum
// seconds (G-22 review finding), and its real length can be 7–30 days.
function assumedWindowDuration(providerId, windowId, windowIndex) {
    if (typeof windowId !== "string" || windowId.length === 0 ||
        !Object.prototype.hasOwnProperty.call(ASSUMED_WINDOW_DURATIONS, providerId)) {
        return undefined;
    }
    var entry = ASSUMED_WINDOW_DURATIONS[providerId];
    if (providerId === "kimi" && windowId === "week" && windowIndex !== 0) {
        return undefined;
    }
    if (entry.exact !== undefined && Object.prototype.hasOwnProperty.call(entry.exact, windowId)) {
        return entry.exact[windowId];
    }
    if (entry.prefixes !== undefined) {
        for (var prefix in entry.prefixes) {
            if (Object.prototype.hasOwnProperty.call(entry.prefixes, prefix) &&
                windowId.length > prefix.length && windowId.indexOf(prefix) === 0) {
                return entry.prefixes[prefix];
            }
        }
    }
    return undefined;
}

function buildWindowRow(providerId, window, windowIndex, thresholds, accentColor) {
    var row = {
        label: typeof window.label === "string" ? window.label : "",
        thresholdLevel: THRESHOLD_LEVEL.NONE
    };

    if (typeof window.id === "string" && window.id.length > 0) {
        row.id = window.id;
    }

    if (typeof window.usedPercent === "number") {
        row.usedPercent = window.usedPercent;
    }
    if (typeof window.used === "number") {
        row.used = window.used;
    }
    if (typeof window.limit === "number") {
        row.limit = window.limit;
    }
    if (typeof window.resetAt === "string" && window.resetAt.length > 0) {
        row.resetAt = window.resetAt;
    }
    // Reported window length (schema v2 optional `durationSeconds`) wins.
    // When absent, the closed fixed-length table may still assume one —
    // presentation-only, never inferred from a label or billing period.
    if (typeof window.durationSeconds === "number" && isFinite(window.durationSeconds) && window.durationSeconds > 0) {
        row.durationSeconds = window.durationSeconds;
    } else {
        var assumed = assumedWindowDuration(providerId, row.id, windowIndex);
        if (assumed !== undefined) {
            row.assumedDurationSeconds = assumed;
        }
    }
    var utilization = utilizationPercent(window);
    row.thresholdLevel = thresholdLevelFromUtilization(utilization, thresholds);
    // Accent tints the bar only when no threshold is active; "" = rep default.
    row.barColor = row.thresholdLevel !== THRESHOLD_LEVEL.NONE ? "" : (typeof accentColor === "string" ? accentColor : "");

    var fraction = progressFractionFromWindow(window);
    if (fraction !== undefined) {
        row.progressFraction = fraction;
    }

    var remaining = remainingFromWindow(window);
    if (remaining !== undefined) {
        row.remaining = remaining;
    }

    return row;
}

function progressFractionFromWindow(window) {
    if (typeof window.usedPercent === "number" && isFinite(window.usedPercent)) {
        return clamp01(window.usedPercent / 100);
    }
    if (typeof window.used === "number" && typeof window.limit === "number" && window.limit > 0) {
        return clamp01(window.used / window.limit);
    }
    return undefined;
}

function remainingFromWindow(window) {
    if (typeof window.used === "number" && typeof window.limit === "number") {
        return window.limit - window.used;
    }
    return undefined;
}

function utilizationPercent(window) {
    if (typeof window.usedPercent === "number") {
        return window.usedPercent;
    }
    if (typeof window.used === "number" && typeof window.limit === "number" && window.limit > 0) {
        return (window.used / window.limit) * 100;
    }
    return undefined;
}

function thresholdLevelFromUtilization(utilization, thresholds) {
    if (typeof utilization !== "number" || !isFinite(utilization)) {
        return THRESHOLD_LEVEL.NONE;
    }
    var resolved = isRecord(thresholds) ? thresholds : normalizeThresholds(undefined);
    if (utilization >= resolved.critical) {
        return THRESHOLD_LEVEL.CRITICAL;
    }
    if (utilization >= resolved.caution) {
        return THRESHOLD_LEVEL.CAUTION;
    }
    return THRESHOLD_LEVEL.NONE;
}

function clamp01(value) {
    if (value < 0) {
        return 0;
    }
    if (value > 1) {
        return 1;
    }
    return value;
}

function buildFacts(record) {
    var details = record.details;
    if (!isRecord(details)) {
        return [];
    }

    var id = record.id;
    if (id === "claude" && isRecord(details.claude)) {
        return claudeFacts(details.claude);
    }
    if (id === "codex" && isRecord(details.codex)) {
        return codexFacts(details.codex);
    }
    if (id === "grok" && isRecord(details.grok)) {
        return grokFacts(details.grok);
    }
    if (id === "kimi" && isRecord(details.kimi)) {
        return kimiFacts(details.kimi);
    }
    if (id === "cursor" && isRecord(details.cursor)) {
        return cursorFacts(details.cursor);
    }
    if (id === "commandcode" && isRecord(details.commandcode)) {
        return commandCodeFacts(details.commandcode);
    }
    if (id === "mistral" && isRecord(details.mistral)) {
        return mistralFacts(details.mistral, record.windows);
    }
    if (id === "opendesign" && isRecord(details.opendesign)) {
        return openDesignFacts(details.opendesign);
    }
    if (id === "muse" && isRecord(details.muse)) {
        var facts = [];
        pushStringFact(facts, "Plan", details.muse.tier);
        return facts;
    }
    return [];
}

function claudeFacts(d) {
    var facts = [];
    pushStringFact(facts, "Model", d.model);
    pushNumberFact(facts, "Tokens", d.tokens);
    if (typeof d.extraUsageEnabled === "boolean") {
        facts.push({ label: "Extra usage", value: d.extraUsageEnabled ? "Enabled" : "Disabled" });
    }
    pushCreditFact(facts, "Extra usage used", d.extraUsageUsedCredits, d);
    pushCreditFact(facts, "Extra usage limit", d.extraUsageMonthlyLimit, d);
    pushStringFact(facts, "Extra usage disabled reason", d.extraUsageDisabledReason);
    return facts;
}

function codexFacts(d) {
    var facts = [];
    pushStringFact(facts, "Plan", d.plan);
    pushNumberFact(facts, "Credits", d.credits);
    pushNumberFact(facts, "Cost", d.cost);
    pushNumberFact(facts, "Tokens", d.tokens);
    return facts;
}

function grokFacts(d) {
    var facts = [];
    pushNumberFact(facts, "Monthly used", d.monthlyUsed);
    pushNumberFact(facts, "Monthly limit", d.monthlyLimit);
    return facts;
}

function kimiFacts(d) {
    var facts = [];
    pushNumberFact(facts, "Concurrency", d.concurrency);
    pushNumberFact(facts, "Concurrency limit", d.concurrencyLimit);
    return facts;
}

function cursorFacts(d) {
    var facts = [];
    pushStringFact(facts, "Membership", d.membershipType);
    pushDollarCentsFact(facts, "On-demand used", d.onDemandUsed);
    pushDollarCentsFact(facts, "On-demand limit", d.onDemandLimit);
    pushPercentFact(facts, "Auto usage", d.autoPercentUsed);
    pushPercentFact(facts, "API usage", d.apiPercentUsed);
    pushPercentFact(facts, "Total usage", d.totalPercentUsed);
    return facts;
}

// Closed allowlist over details.commandcode (design V14): plan name, credit
// allowance counts (caps, not spend), and the exceeded flags.
function commandCodeFacts(d) {
    var facts = [];
    pushStringFact(facts, "Plan", d.planName);
    pushNumberFact(facts, "Monthly credits", d.monthlyCredits);
    pushNumberFact(facts, "Purchased credits", d.purchasedCredits);
    pushNumberFact(facts, "Free credits", d.freeCredits);
    pushFlagFact(facts, "5-hour window exceeded", d.exceeded);
    pushFlagFact(facts, "Weekly window exceeded", d.weeklyExceeded);
    return facts;
}

// Closed allowlist over details.mistral: spend of each monthly budget (the percent alone
// reads 0% at low usage), plus pay-as-you-go.
function mistralFacts(d, windows) {
    var facts = [];
    var currency = typeof d.currency === "string" ? d.currency : "";
    pushBudgetFact(facts, "Vibe Code", d.vibeBudget, windowPercent(windows, "vibe"), currency);
    pushBudgetFact(facts, "API", d.apiBudget, windowPercent(windows, "api"), currency);
    pushFlagFact(facts, "Pay-as-you-go", d.paygEnabled);
    return facts;
}

// Closed allowlist over details.opendesign: plan tier and wallet balance.
function openDesignFacts(d) {
    var facts = [];
    pushStringFact(facts, "Plan", d.tier);
    if (typeof d.walletBalanceUsd === "number" && isFinite(d.walletBalanceUsd)) {
        facts.push({ label: "Wallet balance", value: formatMoney(d.walletBalanceUsd, "USD") });
    }
    return facts;
}

function windowPercent(windows, id) {
    if (!Array.isArray(windows)) {
        return undefined;
    }
    for (var i = 0; i < windows.length; i++) {
        if (isRecord(windows[i]) && windows[i].id === id && typeof windows[i].usedPercent === "number") {
            return windows[i].usedPercent;
        }
    }
    return undefined;
}

function pushBudgetFact(facts, label, budget, usedPercent, currency) {
    if (typeof budget !== "number" || !isFinite(budget)) {
        return;
    }
    var value = formatMoney(budget, currency);
    if (typeof usedPercent === "number" && isFinite(usedPercent)) {
        value = formatMoney(budget * usedPercent / 100, currency) + " of " + value;
    }
    facts.push({ label: label + " budget", value: value });
}

function formatMoney(amount, currency) {
    var symbols = { USD: "$", EUR: "\u20ac", GBP: "\u00a3" };
    var text = amount.toFixed(2);
    if (Object.prototype.hasOwnProperty.call(symbols, currency)) {
        return symbols[currency] + text;
    }
    return currency.length > 0 ? text + " " + currency : text;
}

function pushFlagFact(facts, label, value) {
    if (typeof value === "boolean") {
        facts.push({ label: label, value: value ? "Yes" : "No" });
    }
}

function pushStringFact(facts, label, value) {
    if (typeof value === "string" && value.length > 0) {
        facts.push({ label: label, value: value });
    }
}

function pushNumberFact(facts, label, value) {
    if (typeof value === "number" && isFinite(value)) {
        facts.push({ label: label, value: formatNumber(value) });
    }
}

function pushCreditFact(facts, label, amount, details) {
    if (typeof amount !== "number" || !isFinite(amount)) {
        return;
    }
    facts.push({ label: label, value: formatCreditAmount(amount, details) });
}

function pushDollarCentsFact(facts, label, cents) {
    if (typeof cents !== "number" || !isFinite(cents)) {
        return;
    }
    facts.push({ label: label, value: "$" + (cents / 100).toFixed(2) });
}

function pushPercentFact(facts, label, value) {
    if (typeof value !== "number" || !isFinite(value)) {
        return;
    }
    facts.push({ label: label, value: String(value) + "%" });
}

function formatCreditAmount(amount, details) {
    var currency = typeof details.extraUsageCurrency === "string" ? details.extraUsageCurrency : "";
    var formatted;
    if (typeof details.extraUsageDecimalPlaces === "number" && isFinite(details.extraUsageDecimalPlaces)) {
        var decimals = Math.max(0, Math.floor(details.extraUsageDecimalPlaces));
        // Credit counts are encoded in minor units; scale to major units for display.
        formatted = (amount / Math.pow(10, decimals)).toFixed(decimals);
    } else {
        // No decimal-places hint: units are unknown, show the raw integer count as-is.
        formatted = String(amount);
    }
    if (currency === "USD") {
        return "$" + formatted;
    }
    if (currency.length > 0) {
        return formatted + " " + currency;
    }
    return formatted;
}

function formatNumber(value) {
    if (Math.floor(value) === value) {
        return String(value);
    }
    return String(value);
}

// Spec 2026-10-02-standalone-credentials-design.md: auth-needed names the fix.
// Fixed strings keyed by a closed provider list; nothing from the record is echoed.
var LOGIN_HINTS = Object.freeze({
    claude: "sign in to Claude Code",
    cursor: "sign in to the Cursor app",
    codex: "run in a terminal: kuota login codex",
    grok: "run in a terminal: kuota login grok",
    kimi: "run in a terminal: kuota login kimi",
    opencode: "run in a terminal: kuota login opencode",
    commandcode: "run in a terminal: kuota login commandcode",
    antigravity: "install the Antigravity CLI (agy) and run it once",
    mistral: "sign in at admin.mistral.ai in Firefox",
    opendesign: "sign in at open-design.ai in Firefox",
    muse: "sign in at dev.meta.ai in Firefox"
});

function stateMessageFor(state, providerId) {
    if (state === "ok") {
        return undefined;
    }
    if (state === "auth-needed" && Object.prototype.hasOwnProperty.call(LOGIN_HINTS, providerId)) {
        return STATE_MESSAGES["auth-needed"] + " — " + LOGIN_HINTS[providerId];
    }
    if (Object.prototype.hasOwnProperty.call(STATE_MESSAGES, state)) {
        return STATE_MESSAGES[state];
    }
    return STATE_MESSAGES.error;
}

function optionalString(value) {
    if (typeof value === "string" && value.length > 0) {
        return value;
    }
    return undefined;
}

function isRecord(input) {
    return typeof input === "object" && input !== null && !Array.isArray(input);
}