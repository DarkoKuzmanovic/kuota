# Assumed window durations for elapsed-time ticks

**Date:** 2026-11-29
**Status:** Owner-approved scope, 2026-11-29 (scope: fixed-only · appearance: distinct · configuration: default-on, no setting — recorded in this session's decision checkpoint). Implemented 2026-11-29: all code gates pass. Owner reviewed the distinct hollow/solid rendering on the live panel the same day and confirmed it after weighing a unified-look alternative — the distinction stays.
**Amends:** [Overview tab and popup redesign](2026-11-22-overview-popup-redesign-design.md) — supersedes the sentence *"A duration is never inferred from a window label or a customary provider period"* for the closed set of fixed-length windows defined here.

## Purpose and boundaries

Today an elapsed-time pace tick requires the wire-reported `durationSeconds`, so only Codex, OpenDesign, Kimi's short window and Muse's current window show ticks. Several other windows are fixed-length *by the provider's own wire identity*: the kind/key the provider's API uses to name the window itself encodes the duration (`five_hour`, `seven_day`, `weekly`, `fiveHour`, …). For those windows the duration is not a guess — it is product semantics the provider advertises, merely not expressed as a number of seconds.

This amendment introduces a closed, presentation-only **assumption table** so those windows gain pace ticks. Owner decisions (2026-11-29):

1. **Scope: fixed-length windows only.** Session/short (5-hour) windows and weekly windows where the wire identity encodes the duration. Monthly and billing-period windows never receive assumed durations: a billing month is 28–31 days, so a constant approximation would misplace the tick by up to ~10% of the bar.
2. **Appearance: visually distinct.** Assumed ticks render differently from wire-reported ticks, and tooltip/accessible text says "assumed". The authoritative/inferred distinction stays visible to the user.
3. **Configuration: on by default, no setting.** No opt-out in v1 of this feature; the behavior is honest about its nature everywhere it appears.

## Non-goals and unchanged invariants

- **The collector contract is unchanged.** No adapter change, no schema change: adapters still emit `durationSeconds` only when the wire reports it, and inferred values never enter the collector document, caches, or any cross-process boundary. Assumed durations exist only inside the Plasma-independent presentation model and never travel back.
- **Reported always wins.** When `durationSeconds` is present on a window, it is used verbatim and the tick is *reported*; assumptions apply only in its absence.
- **No inference from labels.** The table is keyed on provider id + stable window id, never on human-readable labels, never on heuristics.
- Kimi's short windows (`5h`/`daily`/`month` ids) receive **no** assumption: when the wire omits `duration`/`timeUnit` the adapter already falls back to the label "5h" for a window of unknown length, so the id cannot prove duration.
- OpenCode `rolling` receives **no** assumption: the wire key carries no duration semantics and the recon documented the window as "~5h" (approximate), unlike CommandCode's literal `fiveHour` key.
- No new provider requests, no history, no configuration surface.

## Assumption table

| Provider | Window id(s) | Assumed duration | Evidence basis |
|---|---|---|---|
| claude | `session` | 18000 s (5 h) | wire kind `five_hour` |
| claude | `weekly-all`, `weekly-oauth-apps`, `weekly-*` (prefix) | 604800 s (7 d) | wire kinds `seven_day` / `weekly_scoped` |
| grok | `week` | 604800 s | wire enum `USAGE_PERIOD_TYPE_WEEKLY` |
| kimi | `week` — **only at window index 0** (the genuine weekly row the adapter emits first; a Kimi short window can also receive this id — see below) | 604800 s | recon: "weekly + short windows" |
| opencode | `weekly` | 604800 s | wire key `weekly` |
| commandcode | `fiveHour` | 18000 s | wire key `fiveHour` |
| commandcode | `weekly` | 604800 s | wire key `weekly` |
| muse | `weekly` | 604800 s | wire fields `weekly_weighted_*` |

Everything else — `month`/`monthly`/`plan`/`vibe`/`api`/`rolling`/Kimi short windows and any future window — has no entry and never gets one without a spec amendment citing wire evidence. The table is versioned source; when a provider changes its window lengths the consequence is a misplaced tick (never a crash: the fraction is clamped), and the fix is a table correction, so the table must be re-verified whenever an adapter's recon is refreshed.

Kimi `week` positional rule (added during the G-22 review correction round): a Kimi *short* window can also be emitted with the id `week` — its label is derived from loosely-parsed minutes while exact-enum seconds may be absent — so the `week` assumption applies only to window index 0, the position of the genuine weekly row the adapter always emits first. The residual hole (a missing weekly window with a loose-unit long short window promoted to index 0) is accepted: it requires an unobserved wire state, the error is a misplaced hollow tick rather than wrong data, and the underlying duplicate-id adapter behavior is a pre-existing issue outside this milestone.

## Presentation changes

- `full-model.js` gains the closed table lookup `assumedWindowDuration(providerId, windowId, windowIndex)` (exact id match, the single `weekly-*` prefix rule for Claude, and the Kimi positional rule above). Window rows and overview primaries gain the passthrough window `id` plus, when the wire duration is absent and the table matches, `assumedDurationSeconds`. Rows with a wire `durationSeconds` never carry the assumed field.
- `FullRepresentation.qml` computes the pace fraction from the wire duration first, then the assumed duration. The tick is absent exactly as before when neither exists or `resetAt` is missing/invalid; the math, clamping and live update are unchanged.
- **Reported ticks** keep the current solid 2 px rendering. **Assumed ticks** render hollow (transparent fill, 1 px border in the text color) so the user can tell them apart at a glance.

## Verification and gate

Test-first slices: table lookup (every entry, prefix rule, non-matches, Kimi short exclusion, OpenCode rolling exclusion), wire-wins precedence, rows carrying `id`/`assumedDurationSeconds` through detail and overview models, tick boundary behavior with injected clocks, hollow-vs-solid rendering and accessible/tooltip strings in the QML harness. Run the established gates (`typecheck`, Node, QML, `validate:plasma`, `build:artifact`) with a fresh `dist` and disposable synthetic HOME for each. Owner live panel acceptance and independent gate review precede any release; this feature rides the next release after it lands.
