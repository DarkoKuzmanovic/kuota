.pragma library

// Bundled provider facts, not a configurable registry. PROVIDER_IDS is also
// the allowlist for the collector command and the response validator, so a
// new ID widens both.
var PROVIDER_IDS = Object.freeze(["claude", "codex", "grok", "kimi", "cursor", "opencode", "commandcode", "antigravity", "mistral", "opendesign", "muse"]);
// Browser-session providers read Firefox cookies, so they start hidden (not collected).
var OPT_IN_PROVIDER_IDS = Object.freeze(["mistral", "opendesign", "muse"]);
var PROVIDER_LABELS = Object.freeze({
    claude: "Claude",
    codex: "Codex",
    grok: "Grok",
    kimi: "Kimi",
    cursor: "Cursor",
    opencode: "OpenCode",
    commandcode: "CommandCode",
    antigravity: "Antigravity",
    mistral: "Mistral",
    opendesign: "OpenDesign",
    muse: "Muse Code"
});

// Static known window IDs per selectable provider (M15). Cursor exposes a
// single "plan" window and is deliberately absent — a selector with one choice
// is a dead control. Kimi's short window id is duration-derived
// (windowLabelFromMinutes), so its catalog carries every stable id the adapter
// can emit; compact falls back to the primary window when a selection is
// absent from the live record.
var SELECTABLE_WINDOWS = Object.freeze({
    claude: Object.freeze(["session", "weekly-all", "weekly-oauth-apps"]),
    codex: Object.freeze(["primary", "secondary"]),
    grok: Object.freeze(["week", "month"]),
    kimi: Object.freeze(["week", "5h", "daily", "month"]),
    opencode: Object.freeze(["rolling", "weekly", "monthly"]),
    commandcode: Object.freeze(["fiveHour", "weekly"]),
    antigravity: Object.freeze(["gemini-5h", "gemini-weekly", "claude-gpt-5h", "claude-gpt-weekly"]),
    mistral: Object.freeze(["vibe", "api"]),
    opendesign: Object.freeze(["5h", "weekly"]),
    muse: Object.freeze(["current", "weekly"])
});

function defaultVisibility() {
    var visibility = {};
    for (var i = 0; i < PROVIDER_IDS.length; i++) visibility[PROVIDER_IDS[i]] = OPT_IN_PROVIDER_IDS.indexOf(PROVIDER_IDS[i]) === -1;
    return visibility;
}
