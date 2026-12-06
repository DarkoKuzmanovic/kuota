import QtQuick
import QtTest

import "../../plasmoid/contents/ui/full-model.js" as FullModel
import "helpers/collector-fixtures.js" as Fixtures

TestCase {
    name: "FullModel"

    function windowRow(model, index) {
        if (!model.windows || model.windows.length <= index) {
            return null;
        }
        return model.windows[index];
    }

    function factValue(model, label) {
        for (var i = 0; i < model.facts.length; i++) {
            if (model.facts[i].label === label) {
                return model.facts[i].value;
            }
        }
        return null;
    }

    function test_progressFractionFromUsedPercent() {
        var record = Fixtures.validClaudeProvider({
            windows: [Fixtures.validWindow({ usedPercent: 42, used: 42, limit: 100 })]
        });
        var model = FullModel.buildFullViewModel(record);
        var row = windowRow(model, 0);
        verify(row !== null);
        compare(row.progressFraction, 0.42);
        compare(row.usedPercent, 42);
    }

    function test_progressFractionFromUsedAndLimit() {
        var record = Fixtures.validClaudeProvider({
            windows: [Fixtures.validWindow({ usedPercent: undefined, used: 25, limit: 100 })]
        });
        var model = FullModel.buildFullViewModel(record);
        compare(windowRow(model, 0).progressFraction, 0.25);
    }

    function test_progressFractionClampedAboveOne() {
        var record = Fixtures.validClaudeProvider({
            windows: [Fixtures.validWindow({ usedPercent: 150, used: 150, limit: 100 })]
        });
        var model = FullModel.buildFullViewModel(record);
        compare(windowRow(model, 0).progressFraction, 1);
    }

    function test_progressFractionClampedBelowZero() {
        var record = Fixtures.validClaudeProvider({
            windows: [Fixtures.validWindow({ usedPercent: -5, used: 0, limit: 100 })]
        });
        var model = FullModel.buildFullViewModel(record);
        compare(windowRow(model, 0).progressFraction, 0);
    }

    function test_progressFractionOmittedWhenNeitherPercentNorRatio() {
        var record = {
            id: "grok",
            state: "ok",
            windows: [Fixtures.validWindow({
                usedPercent: undefined,
                used: 500,
                limit: undefined
            })]
        };
        var model = FullModel.buildFullViewModel(record);
        var row = windowRow(model, 0);
        verify(row.progressFraction === undefined);
    }

    function test_remainingDerivedFromLimitAndUsed() {
        var record = Fixtures.validClaudeProvider({
            windows: [Fixtures.validWindow({ used: 30, limit: 100, usedPercent: 30 })]
        });
        var model = FullModel.buildFullViewModel(record);
        compare(windowRow(model, 0).remaining, 70);
    }

    function test_remainingOmittedWhenNotDerivable() {
        var record = {
            id: "grok",
            state: "ok",
            windows: [Fixtures.validWindow({ used: 12, limit: undefined, usedPercent: undefined })]
        };
        var model = FullModel.buildFullViewModel(record);
        verify(windowRow(model, 0).remaining === undefined);
    }

    function test_resetAtPassedThroughNotCountdown() {
        var resetAt = "2026-07-14T10:00:00.000Z";
        var record = Fixtures.validClaudeProvider({
            windows: [Fixtures.validWindow({ resetAt: resetAt })]
        });
        var model = FullModel.buildFullViewModel(record);
        compare(windowRow(model, 0).resetAt, resetAt);
        var serialized = JSON.stringify(model);
        verify(serialized.toLowerCase().indexOf("countdown") === -1);
        verify(serialized.toLowerCase().indexOf("time left") === -1);
    }

    function test_thresholdBoundary74_9IsNone() {
        var record = Fixtures.validClaudeProvider({
            windows: [Fixtures.validWindow({ usedPercent: 74.9 })]
        });
        compare(windowRow(FullModel.buildFullViewModel(record), 0).thresholdLevel, "none");
    }

    function test_thresholdBoundary75IsCaution() {
        var record = Fixtures.validClaudeProvider({
            windows: [Fixtures.validWindow({ usedPercent: 75 })]
        });
        compare(windowRow(FullModel.buildFullViewModel(record), 0).thresholdLevel, "caution");
    }

    function test_thresholdBoundary89_9IsCaution() {
        var record = Fixtures.validClaudeProvider({
            windows: [Fixtures.validWindow({ usedPercent: 89.9 })]
        });
        compare(windowRow(FullModel.buildFullViewModel(record), 0).thresholdLevel, "caution");
    }

    function test_thresholdBoundary90IsCritical() {
        var record = Fixtures.validClaudeProvider({
            windows: [Fixtures.validWindow({ usedPercent: 90 })]
        });
        compare(windowRow(FullModel.buildFullViewModel(record), 0).thresholdLevel, "critical");
    }

    function test_thresholdFromUsedAndLimitAt75() {
        var record = Fixtures.validClaudeProvider({
            windows: [Fixtures.validWindow({ usedPercent: undefined, used: 75, limit: 100 })]
        });
        compare(windowRow(FullModel.buildFullViewModel(record), 0).thresholdLevel, "caution");
    }

    function test_claudeFactsFullDetails() {
        var record = Fixtures.validClaudeProvider({
            details: {
                claude: {
                    model: "opus",
                    tokens: 9000,
                    extraUsageEnabled: true,
                    extraUsageUsedCredits: 1250,
                    extraUsageMonthlyLimit: 10000,
                    extraUsageCurrency: "USD",
                    extraUsageDecimalPlaces: 2,
                    extraUsageDisabledReason: "Plan limit"
                }
            }
        });
        var model = FullModel.buildFullViewModel(record);
        compare(factValue(model, "Model"), "opus");
        compare(factValue(model, "Tokens"), "9000");
        compare(factValue(model, "Extra usage"), "Enabled");
        compare(factValue(model, "Extra usage used"), "$12.50");
        compare(factValue(model, "Extra usage limit"), "$100.00");
        compare(factValue(model, "Extra usage disabled reason"), "Plan limit");
    }

    function test_claudeCreditsMinorUnitScaling() {
        // decimal_places present => credits are minor units, scaled by 10^dp for display.
        var scaled = FullModel.buildFullViewModel(Fixtures.validClaudeProvider({
            details: { claude: { extraUsageEnabled: true, extraUsageUsedCredits: 4, extraUsageMonthlyLimit: 500, extraUsageCurrency: "EUR", extraUsageDecimalPlaces: 3 } }
        }));
        compare(factValue(scaled, "Extra usage used"), "0.004 EUR");
        compare(factValue(scaled, "Extra usage limit"), "0.500 EUR");

        // No decimal_places hint => units unknown, show the raw integer count as-is.
        var raw = FullModel.buildFullViewModel(Fixtures.validClaudeProvider({
            details: { claude: { extraUsageEnabled: true, extraUsageUsedCredits: 1250, extraUsageCurrency: "USD" } }
        }));
        compare(factValue(raw, "Extra usage used"), "$1250");
    }

    function test_claudeFactsPartialDetailsOmitAbsent() {
        var record = Fixtures.validClaudeProvider({
            details: { claude: { model: "sonnet" } }
        });
        var model = FullModel.buildFullViewModel(record);
        compare(model.facts.length, 1);
        compare(factValue(model, "Model"), "sonnet");
        verify(factValue(model, "Tokens") === null);
    }

    function test_claudeFactsEmptyDetails() {
        var record = Fixtures.validClaudeProvider({ details: { claude: {} } });
        compare(FullModel.buildFullViewModel(record).facts.length, 0);
    }

    function test_codexFactsExtraction() {
        var record = {
            id: "codex",
            state: "ok",
            windows: [Fixtures.validWindow({ usedPercent: 10 })],
            details: { codex: { plan: "Plus", credits: 3, cost: 1.25, tokens: 500 } }
        };
        var model = FullModel.buildFullViewModel(record);
        compare(factValue(model, "Plan"), "Plus");
        compare(factValue(model, "Credits"), "3");
        compare(factValue(model, "Cost"), "1.25");
        compare(factValue(model, "Tokens"), "500");
    }

    function test_grokFactsExtraction() {
        var record = {
            id: "grok",
            state: "ok",
            windows: [Fixtures.validWindow()],
            details: { grok: { monthlyUsed: 250, monthlyLimit: 1000, monthlyResetAt: "2026-08-01T00:00:00.000Z" } }
        };
        var model = FullModel.buildFullViewModel(record);
        compare(factValue(model, "Monthly used"), "250");
        compare(factValue(model, "Monthly limit"), "1000");
        // monthlyResetAt is surfaced via the window countdown, never as a raw fact.
        compare(model.facts.length, 2);
    }

    function test_kimiFactsFullAndPartial() {
        var full = {
            id: "kimi",
            state: "ok",
            windows: [Fixtures.validWindow()],
            details: { kimi: { concurrency: 2, concurrencyLimit: 5 } }
        };
        var modelFull = FullModel.buildFullViewModel(full);
        compare(factValue(modelFull, "Concurrency"), "2");
        compare(factValue(modelFull, "Concurrency limit"), "5");

        var partial = {
            id: "kimi",
            state: "ok",
            windows: [],
            details: { kimi: { concurrency: 3 } }
        };
        var modelPartial = FullModel.buildFullViewModel(partial);
        compare(modelPartial.facts.length, 1);
        compare(factValue(modelPartial, "Concurrency"), "3");
    }

    function test_cursorFactsExtraction() {
        var record = {
            id: "cursor",
            state: "ok",
            windows: [Fixtures.validWindow({ id: "plan", label: "Plan", usedPercent: 40 })],
            details: {
                cursor: {
                    membershipType: "pro",
                    onDemandUsed: 250,
                    onDemandLimit: 1000,
                    autoPercentUsed: 12.5,
                    apiPercentUsed: 8,
                    totalPercentUsed: 40
                }
            }
        };
        var model = FullModel.buildFullViewModel(record);
        compare(factValue(model, "Membership"), "pro");
        compare(factValue(model, "On-demand used"), "$2.50");
        compare(factValue(model, "On-demand limit"), "$10.00");
        compare(factValue(model, "Auto usage"), "12.5%");
        compare(factValue(model, "API usage"), "8%");
        compare(factValue(model, "Total usage"), "40%");
        compare(model.facts.length, 6);
    }

    function test_cursorFactsIgnoreMismatchedNamespace() {
        var record = {
            id: "cursor",
            state: "ok",
            windows: [Fixtures.validWindow({ id: "plan", label: "Plan", usedPercent: 40 })],
            details: { kimi: { concurrency: 1 } }
        };
        var model = FullModel.buildFullViewModel(record);
        compare(model.facts.length, 0);
    }

    function test_commandCodeFactsExtraction() {
        var record = {
            id: "commandcode",
            state: "ok",
            windows: [
                Fixtures.validWindow({ id: "fiveHour", label: "5h", usedPercent: 35, used: 35, limit: 100 }),
                Fixtures.validWindow({ id: "weekly", label: "Weekly", usedPercent: 70, used: 70, limit: 100 })
            ],
            details: {
                commandcode: {
                    planName: "GOAT",
                    monthlyCredits: 5000,
                    purchasedCredits: 2000,
                    freeCredits: 500,
                    exceeded: false,
                    weeklyExceeded: true
                }
            }
        };
        var model = FullModel.buildFullViewModel(record);
        compare(factValue(model, "Plan"), "GOAT");
        compare(factValue(model, "Monthly credits"), "5000");
        compare(factValue(model, "Purchased credits"), "2000");
        compare(factValue(model, "Free credits"), "500");
        compare(factValue(model, "5-hour window exceeded"), "No");
        compare(factValue(model, "Weekly window exceeded"), "Yes");
        compare(model.facts.length, 6);
    }

    function test_commandCodeFactsAreClosedAllowlist() {
        var record = {
            id: "commandcode",
            state: "ok",
            windows: [Fixtures.validWindow({ id: "fiveHour", label: "5h", usedPercent: 1 })],
            details: { commandcode: { someUnknownField: "pwn", planName: "GOAT" } }
        };
        var model = FullModel.buildFullViewModel(record);
        compare(factValue(model, "Plan"), "GOAT");
        // Unknown fields never become facts.
        compare(model.facts.length, 1);
    }

    function test_commandCodeFactsIgnoreMismatchedNamespace() {
        var record = {
            id: "commandcode",
            state: "ok",
            windows: [Fixtures.validWindow({ id: "fiveHour", label: "5h", usedPercent: 1 })],
            details: { cursor: { membershipType: "pro" } }
        };
        var model = FullModel.buildFullViewModel(record);
        compare(model.facts.length, 0);
    }

    function test_opencodeRecordFactsEmptyButWindowsRender() {
        var record = {
            id: "opencode",
            state: "ok",
            windows: [
                Fixtures.validWindow({ id: "rolling", label: "5h", usedPercent: 42 }),
                Fixtures.validWindow({ id: "weekly", label: "Weekly", usedPercent: 60 }),
                Fixtures.validWindow({ id: "monthly", label: "Monthly", usedPercent: 80 })
            ]
        };
        var model = FullModel.buildFullViewModel(record);
        compare(model.windows.length, 3);
        compare(model.facts.length, 0);
        compare(model.windows[0].label, "5h");
        compare(model.windows[0].usedPercent, 42);
    }

    function test_unlimitedGrokWindowNoInventedPercent() {
        var record = {
            id: "grok",
            state: "ok",
            windows: [{
                id: "rolling",
                label: "Rolling window",
                used: 1200,
                resetAt: "2026-07-15T00:00:00.000Z"
            }],
            details: { grok: { monthlyUsed: 1200 } }
        };
        var model = FullModel.buildFullViewModel(record);
        var row = windowRow(model, 0);
        compare(row.used, 1200);
        verify(row.usedPercent === undefined);
        verify(row.limit === undefined);
        verify(row.progressFraction === undefined);
        compare(row.thresholdLevel, "none");
        compare(row.resetAt, "2026-07-15T00:00:00.000Z");
    }

    function test_stateOkOmitsOrEmptyStateMessage() {
        var record = Fixtures.validClaudeProvider({ state: "ok" });
        var model = FullModel.buildFullViewModel(record);
        compare(model.state, "ok");
        verify(model.stateMessage === undefined || model.stateMessage === "");
    }

    function test_stateStaleMessage() {
        var record = Fixtures.validStaleClaudeProvider();
        var model = FullModel.buildFullViewModel(record);
        compare(model.state, "stale");
        compare(model.stateMessage, "Stale data");
    }

    function test_stateAuthNeededMessage() {
        var record = Fixtures.validCodexProvider({ state: "auth-needed" });
        var model = FullModel.buildFullViewModel(record);
        compare(model.state, "auth-needed");
        compare(model.stateMessage, "Login needed — run in a terminal: kuota login codex");
    }

    // Spec 2026-10-02-standalone-credentials-design.md: the hint names the fix, never a secret.
    function test_authNeededHintPerProvider() {
        var cases = [
            ["claude", "Login needed — sign in to Claude Code"],
            ["cursor", "Login needed — sign in to the Cursor app"],
            ["grok", "Login needed — run in a terminal: kuota login grok"],
            ["kimi", "Login needed — run in a terminal: kuota login kimi"],
            ["opencode", "Login needed — run in a terminal: kuota login opencode"],
            ["commandcode", "Login needed — run in a terminal: kuota login commandcode"],
            ["future-provider", "Login needed"]
        ];
        for (var i = 0; i < cases.length; i++) {
            var model = FullModel.buildFullViewModel({ id: cases[i][0], state: "auth-needed", status: "Authentication required" });
            compare(model.stateMessage, cases[i][1], cases[i][0]);
        }
    }

    function test_stateErrorMessage() {
        var record = Fixtures.validCodexProvider({ state: "error" });
        var model = FullModel.buildFullViewModel(record);
        compare(model.state, "error");
        compare(model.stateMessage, "Error");
    }

    function test_lastSuccessAtPassthrough() {
        var ts = "2026-07-11T10:00:01.000Z";
        var record = Fixtures.validClaudeProvider({ lastSuccessAt: ts });
        compare(FullModel.buildFullViewModel(record).lastSuccessAt, ts);
    }

    function test_missingWindowsEmptyArray() {
        var record = Fixtures.validCodexProvider({ windows: undefined });
        compare(FullModel.buildFullViewModel(record).windows.length, 0);
    }

    function test_nonRecordInputSafeEmptyModel() {
        var model = FullModel.buildFullViewModel(null);
        compare(model.windows.length, 0);
        compare(model.facts.length, 0);
        verify(model.providerId === "" || model.providerId === undefined);
    }

    function test_outputContainsNoSecretPatterns() {
        var record = Fixtures.validClaudeProvider({
            status: "Usage is current",
            windows: [Fixtures.validWindow({ usedPercent: 50 })]
        });
        var serialized = JSON.stringify(FullModel.buildFullViewModel(record));
        var forbidden = ["oauth", "Bearer", "sk-", "accountId", "refresh", "access", "api_key", "authorization"];
        for (var i = 0; i < forbidden.length; i++) {
            verify(serialized.toLowerCase().indexOf(forbidden[i].toLowerCase()) === -1,
                   "output must not contain '" + forbidden[i] + "'");
        }
    }

    function test_multipleWindowsPreserveOrder() {
        var record = Fixtures.validClaudeProvider({
            windows: [
                Fixtures.validWindow({ id: "a", label: "A", usedPercent: 10 }),
                Fixtures.validWindow({ id: "b", label: "B", usedPercent: 20 })
            ]
        });
        var model = FullModel.buildFullViewModel(record);
        compare(model.windows.length, 2);
        compare(model.windows[0].label, "A");
        compare(model.windows[1].label, "B");
    }

    function test_injectedThresholdBoundariesOverrideDefaults() {
        var thresholds = { caution: 50, critical: 60 };

        var below = windowRow(FullModel.buildFullViewModel(
            Fixtures.validClaudeProvider({ windows: [Fixtures.validWindow({ usedPercent: 49 })] }),
            thresholds
        ), 0);
        compare(below.thresholdLevel, "none");

        var atCaution = windowRow(FullModel.buildFullViewModel(
            Fixtures.validClaudeProvider({ windows: [Fixtures.validWindow({ usedPercent: 50 })] }),
            thresholds
        ), 0);
        compare(atCaution.thresholdLevel, "caution");

        var justBelowCritical = windowRow(FullModel.buildFullViewModel(
            Fixtures.validClaudeProvider({ windows: [Fixtures.validWindow({ usedPercent: 59 })] }),
            thresholds
        ), 0);
        compare(justBelowCritical.thresholdLevel, "caution");

        var atCritical = windowRow(FullModel.buildFullViewModel(
            Fixtures.validClaudeProvider({ windows: [Fixtures.validWindow({ usedPercent: 60 })] }),
            thresholds
        ), 0);
        compare(atCritical.thresholdLevel, "critical");
    }

    function test_omittedThresholdsStillDefaultTo75And90() {
        var record = Fixtures.validClaudeProvider({ windows: [Fixtures.validWindow({ usedPercent: 80 })] });
        var row = windowRow(FullModel.buildFullViewModel(record), 0);
        compare(row.thresholdLevel, "caution");
    }

    function test_invertedInjectedThresholdsFallBackToDefaults() {
        var record = Fixtures.validClaudeProvider({ windows: [Fixtures.validWindow({ usedPercent: 80 })] });
        var row = windowRow(FullModel.buildFullViewModel(record, { caution: 90, critical: 50 }), 0);
        // Invalid (caution >= critical) → falls back to the 75/90 default rule.
        compare(row.thresholdLevel, "caution");
    }

    // ---- M-T2 theming consumption + precedence ----

    function test_fullNoAppearanceArgReproducesV1() {
        var record = Fixtures.validClaudeProvider({ windows: [Fixtures.validWindow({ usedPercent: 42 })] });
        var model = FullModel.buildFullViewModel(record);
        compare(model.textColor, "");
        compare(model.iconName, "");
        compare(model.labelOpacity, 1.0);
        compare(windowRow(model, 0).barColor, "");
    }

    function test_fullAccentOnProgressBarYieldsToThresholdPerRow() {
        var record = Fixtures.validClaudeProvider({
            windows: [
                Fixtures.validWindow({ usedPercent: 95 }),
                Fixtures.validWindow({ usedPercent: 10 })
            ]
        });
        var model = FullModel.buildFullViewModel(record, undefined, { claudeAccentColor: "#123456" });
        // Critical row: threshold color (rep-resolved) wins → no accent override.
        compare(windowRow(model, 0).thresholdLevel, "critical");
        compare(windowRow(model, 0).barColor, "");
        // Calm row: accent tints the progress-bar fill.
        compare(windowRow(model, 1).thresholdLevel, "none");
        compare(windowRow(model, 1).barColor, "#123456");
    }

    function test_fullCustomTextColorAndIcon() {
        var record = Fixtures.validClaudeProvider({ windows: [Fixtures.validWindow({ usedPercent: 95 })] });
        var model = FullModel.buildFullViewModel(record, undefined, {
            customTextColorEnabled: true,
            customTextColor: "#00ff00",
            claudeCustomIcon: "utilities-terminal",
            labelOpacity: 0.6
        });
        // Facts/labels are never threshold-tinted, so the custom text color applies
        // even with a critical row present; the bar still yields to the threshold.
        compare(model.textColor, "#00ff00");
        compare(model.iconName, "utilities-terminal");
        compare(model.labelOpacity, 0.6);
        compare(windowRow(model, 0).barColor, "");
    }

    function test_fullCustomTextColorDisabledIsIgnored() {
        var record = Fixtures.validClaudeProvider({ windows: [Fixtures.validWindow({ usedPercent: 42 })] });
        var model = FullModel.buildFullViewModel(record, undefined, {
            customTextColorEnabled: false,
            customTextColor: "#00ff00"
        });
        compare(model.textColor, "");
    }

    // 2026-11-06 Mistral/OpenDesign design: budget spend is shown in money, wallet in USD.
    function test_mistralBudgetFactsShowSpendOfEachBudget() {
        var model = FullModel.buildFullViewModel({
            id: "mistral", state: "ok", lastSuccessAt: "2026-11-06T10:00:00.000Z",
            windows: [
                { id: "vibe", label: "Vibe Code", usedPercent: 0.2441 },
                { id: "api", label: "API", usedPercent: 50 }
            ],
            details: { mistral: { vibeBudget: 300, apiBudget: 30, currency: "EUR", paygEnabled: true } }
        });
        compare(factValue(model, "Vibe Code budget"), "\u20ac0.73 of \u20ac300.00");
        compare(factValue(model, "API budget"), "\u20ac15.00 of \u20ac30.00");
        compare(factValue(model, "Pay-as-you-go"), "Yes");
    }

    // 2026-11-15: the tRPC budget wire no longer reports payg_enabled; the row must vanish, not read "No".
    function test_mistralPaygFactIsAbsentWhenTheWireOmitsIt() {
        var model = FullModel.buildFullViewModel({
            id: "mistral", state: "ok", lastSuccessAt: "2026-11-15T10:00:00.000Z",
            windows: [{ id: "vibe", label: "Vibe Code", usedPercent: 17.4 }],
            details: { mistral: { vibeBudget: 300, currency: "USD" } }
        });
        compare(factValue(model, "Pay-as-you-go"), null);
    }

    function test_openDesignFactsShowPlanAndWallet() {
        var model = FullModel.buildFullViewModel({
            id: "opendesign", state: "ok", lastSuccessAt: "2026-11-06T10:00:00.000Z",
            windows: [{ id: "5h", label: "5h", used: 120, limit: 2000, usedPercent: 6 }],
            details: { opendesign: { tier: "go", walletBalanceUsd: 12.345 } }
        });
        compare(factValue(model, "Plan"), "go");
        compare(factValue(model, "Wallet balance"), "$12.35");
    }

    // ---- 2026-11-22 overview popup redesign ----

    function overviewRow(model, providerId) {
        for (var i = 0; i < model.rows.length; i++) {
            if (model.rows[i].providerId === providerId) {
                return model.rows[i];
            }
        }
        return null;
    }

    function test_durationSecondsPassesThroughOnlyWhenReported() {
        var model = FullModel.buildFullViewModel(Fixtures.validClaudeProvider({
            windows: [
                Fixtures.validWindow({ id: "session", label: "Session", durationSeconds: 18000 }),
                Fixtures.validWindow({ id: "weekly", label: "Weekly" })
            ]
        }));
        compare(windowRow(model, 0).durationSeconds, 18000);
        verify(windowRow(model, 1).durationSeconds === undefined, "never inferred from a label");
    }

    function test_durationSecondsInvalidValuesAreDropped() {
        var values = [0, -60, NaN, Infinity, "18000"];
        for (var i = 0; i < values.length; i++) {
            var model = FullModel.buildFullViewModel(Fixtures.validClaudeProvider({
                windows: [Fixtures.validWindow({ durationSeconds: values[i] })]
            }));
            verify(windowRow(model, 0).durationSeconds === undefined, String(values[i]));
        }
    }

    function test_overviewFollowsConfiguredOrderAndDedupes() {
        var model = FullModel.buildOverviewModel(
            ["grok", "claude", "grok", "", 7, "codex"],
            [Fixtures.validClaudeProvider(), Fixtures.validGrokProvider(), Fixtures.validCodexProvider()]
        );
        compare(model.providerIds, ["grok", "claude", "codex"]);
        compare(model.rows.map(function (r) { return r.providerId; }), ["grok", "claude", "codex"]);
        compare(model.hasEnabledProviders, true);
    }

    function test_overviewDoesNotSortByHeadroom() {
        var model = FullModel.buildOverviewModel(["claude", "grok"], [
            Fixtures.validClaudeProvider({ windows: [Fixtures.validWindow({ usedPercent: 5 })] }),
            Fixtures.validGrokProvider({ windows: [Fixtures.validWindow({ usedPercent: 95 })] })
        ]);
        compare(model.rows[0].providerId, "claude");
        compare(model.rows[1].providerId, "grok");
    }

    function test_overviewNoEnabledProvidersIsDistinctFromPending() {
        var none = FullModel.buildOverviewModel([], [Fixtures.validClaudeProvider()]);
        compare(none.hasEnabledProviders, false);
        compare(none.rows.length, 0);

        var invalid = FullModel.buildOverviewModel(undefined, undefined);
        compare(invalid.hasEnabledProviders, false);

        var waiting = FullModel.buildOverviewModel(["claude", "codex"], undefined);
        compare(waiting.hasEnabledProviders, true);
        compare(waiting.rows.length, 2);
        compare(waiting.rows[0].pending, true);
        compare(waiting.rows[1].pending, true);
        verify(waiting.rows[0].primary === undefined);
        compare(waiting.rows[0].stateBadge, "");
    }

    function test_overviewRecordsOutsideTheEnabledOrderAreIgnored() {
        var model = FullModel.buildOverviewModel(["codex"], [Fixtures.validClaudeProvider()]);
        compare(model.rows.length, 1);
        compare(model.rows[0].providerId, "codex");
        compare(model.rows[0].pending, true);
    }

    function test_overviewTightestIsHighestReportedPercent() {
        var row = overviewRow(FullModel.buildOverviewModel(["claude"], [Fixtures.validClaudeProvider({
            windows: [
                Fixtures.validWindow({ id: "session", label: "Session", usedPercent: 30 }),
                Fixtures.validWindow({ id: "weekly", label: "Weekly", usedPercent: 79.4 }),
                Fixtures.validWindow({ id: "opus", label: "Opus", usedPercent: 12 })
            ]
        })]), "claude");
        compare(row.pending, false);
        compare(row.primary.label, "Weekly");
        compare(row.primary.usedPercent, 79.4);
        compare(row.primary.thresholdLevel, "caution");
        verify(Math.abs(row.primary.remainingPercent - 20.6) < 1e-9);
        verify(Math.abs(row.primary.progressFraction - 0.794) < 1e-9);
    }

    function test_overviewTightestTieKeepsFirstWindow() {
        var row = overviewRow(FullModel.buildOverviewModel(["opencode"], [Fixtures.validOpencodeProvider({
            windows: [
                Fixtures.validWindow({ id: "rolling", label: "5h", usedPercent: 60 }),
                Fixtures.validWindow({ id: "weekly", label: "Weekly", usedPercent: 60 }),
                Fixtures.validWindow({ id: "monthly", label: "Monthly", usedPercent: 20 })
            ]
        })]), "opencode");
        compare(row.primary.label, "5h");
    }

    function test_overviewNeverSynthesizesPercentForSelection() {
        // 90/100 without a reported percent must not outrank a reported 10%.
        var row = overviewRow(FullModel.buildOverviewModel(["claude"], [Fixtures.validClaudeProvider({
            windows: [
                { id: "credits", label: "Credits", used: 90, limit: 100 },
                { id: "weekly", label: "Weekly", usedPercent: 10 }
            ]
        })]), "claude");
        compare(row.primary.label, "Weekly");
        compare(row.primary.usedPercent, 10);
    }

    function test_overviewRemainingPercentIsClampedComplement() {
        var over = overviewRow(FullModel.buildOverviewModel(["claude"], [Fixtures.validClaudeProvider({
            windows: [Fixtures.validWindow({ usedPercent: 130 })]
        })]), "claude");
        compare(over.primary.remainingPercent, 0);
        compare(over.primary.progressFraction, 1);

        var under = overviewRow(FullModel.buildOverviewModel(["claude"], [Fixtures.validClaudeProvider({
            windows: [Fixtures.validWindow({ usedPercent: -4 })]
        })]), "claude");
        compare(under.primary.remainingPercent, 100);
        compare(under.primary.progressFraction, 0);
    }

    function test_overviewCountFallbackUsesGenuineValuesOnly() {
        var row = overviewRow(FullModel.buildOverviewModel(["grok"], [{
            id: "grok",
            state: "ok",
            windows: [
                { id: "flag", label: "Flag only", resetAt: "2026-07-15T00:00:00.000Z" },
                { id: "rolling", label: "Rolling window", used: 1200 },
                { id: "capped", label: "Capped", used: 21, limit: 100 }
            ]
        }]), "grok");
        compare(row.primary.label, "Rolling window");
        compare(row.primary.used, 1200);
        verify(row.primary.limit === undefined);
        verify(row.primary.usedPercent === undefined);
        verify(row.primary.remainingPercent === undefined);
        verify(row.primary.progressFraction === undefined, "no bar without a reported percent");

        var capped = overviewRow(FullModel.buildOverviewModel(["kimi"], [{
            id: "kimi",
            state: "ok",
            windows: [{ id: "week", label: "Weekly", used: 21, limit: 100 }]
        }]), "kimi");
        compare(capped.primary.used, 21);
        compare(capped.primary.limit, 100);
        compare(capped.primary.progressFraction, 0.21);
    }

    function test_overviewWithoutAnyMetricOmitsPrimary() {
        var row = overviewRow(FullModel.buildOverviewModel(["claude"], [{
            id: "claude",
            state: "stale",
            lastSuccessAt: "2026-07-10T10:00:01.000Z",
            windows: [{ id: "weekly", label: "Weekly", resetAt: "2026-07-15T00:00:00.000Z" }]
        }]), "claude");
        verify(row.primary === undefined);
    }

    function test_overviewPrimaryKeepsItsOwnReset() {
        var row = overviewRow(FullModel.buildOverviewModel(["claude"], [Fixtures.validClaudeProvider({
            windows: [
                Fixtures.validWindow({ id: "weekly", label: "Weekly", usedPercent: 80, resetAt: "2026-07-20T00:00:00.000Z" }),
                Fixtures.validWindow({ id: "session", label: "Session", usedPercent: 20, resetAt: "2026-07-14T12:00:00.000Z" })
            ]
        })]), "claude");
        compare(row.primary.label, "Weekly");
        compare(row.primary.resetAt, "2026-07-20T00:00:00.000Z");
    }

    function test_overviewPrimaryCarriesReportedDurationForPace() {
        var withDuration = overviewRow(FullModel.buildOverviewModel(["codex"], [{
            id: "codex", state: "ok",
            windows: [{ id: "primary", label: "5h", usedPercent: 40, resetAt: "2026-07-14T12:00:00.000Z", durationSeconds: 18000 }]
        }]), "codex");
        compare(withDuration.primary.durationSeconds, 18000);
        compare(withDuration.primary.resetAt, "2026-07-14T12:00:00.000Z");

        var without = overviewRow(FullModel.buildOverviewModel(["codex"], [{
            id: "codex", state: "ok",
            windows: [{ id: "primary", label: "5h", usedPercent: 40, resetAt: "2026-07-14T12:00:00.000Z" }]
        }]), "codex");
        verify(without.primary.durationSeconds === undefined);
    }

    function test_overviewStateBadgesAndLoginHints() {
        var model = FullModel.buildOverviewModel(["claude", "codex", "grok", "kimi"], [
            Fixtures.validStaleClaudeProvider(),
            Fixtures.validCodexProvider({ state: "auth-needed" }),
            Fixtures.validGrokProvider({ state: "error", windows: undefined, details: undefined, lastSuccessAt: undefined }),
            Fixtures.validKimiProvider()
        ]);
        var stale = overviewRow(model, "claude");
        compare(stale.state, "stale");
        compare(stale.stateBadge, "Stale data");
        verify(stale.primary !== undefined, "stale keeps retained data");
        verify(stale.loginHint === undefined);

        var auth = overviewRow(model, "codex");
        compare(auth.stateBadge, "Login needed");
        compare(auth.loginHint, "run in a terminal: kuota login codex");

        var error = overviewRow(model, "grok");
        compare(error.stateBadge, "Error");
        verify(error.primary === undefined);

        var ok = overviewRow(model, "kimi");
        compare(ok.stateBadge, "");
        compare(ok.lastSuccessAt, "2026-07-11T10:00:01.000Z");
    }

    function test_overviewUnknownProviderAuthHasNoHint() {
        var row = overviewRow(FullModel.buildOverviewModel(["future-provider"], [{ id: "future-provider", state: "auth-needed" }]), "future-provider");
        compare(row.stateBadge, "Login needed");
        verify(row.loginHint === undefined);
    }

    function test_overviewAppliesThresholdsAndAppearance() {
        var model = FullModel.buildOverviewModel(["claude"], [Fixtures.validClaudeProvider({
            windows: [Fixtures.validWindow({ usedPercent: 55 })]
        })], { caution: 50, critical: 60 }, {
            claudeAccentColor: "#d97757", customTextColorEnabled: true, customTextColor: "#123456", labelOpacity: 0.5
        });
        var row = model.rows[0];
        compare(row.primary.thresholdLevel, "caution");
        compare(row.primary.barColor, "", "threshold wins over accent");
        compare(row.textColor, "#123456");
        compare(row.labelOpacity, 0.5);

        var calm = FullModel.buildOverviewModel(["claude"], [Fixtures.validClaudeProvider({
            windows: [Fixtures.validWindow({ usedPercent: 10 })]
        })], undefined, { claudeAccentColor: "#d97757" }).rows[0];
        compare(calm.primary.barColor, "#d97757");
        compare(calm.textColor, "");
        compare(calm.labelOpacity, 1.0);
    }

    function test_overviewCarriesNoCountdownOrSecrets() {
        var model = FullModel.buildOverviewModel(["claude", "codex"], [
            Fixtures.validClaudeProvider({ status: "Usage is current" }),
            Fixtures.validCodexProvider({ state: "auth-needed" })
        ]);
        var serialized = JSON.stringify(model).toLowerCase();
        verify(serialized.indexOf("countdown") === -1);
        verify(serialized.indexOf("usage is current") === -1, "status text is not echoed");
        var forbidden = ["oauth", "bearer", "sk-", "accountid", "refresh_token", "api_key", "authorization"];
        for (var i = 0; i < forbidden.length; i++) {
            verify(serialized.indexOf(forbidden[i]) === -1, forbidden[i]);
        }
    }

    function test_antigravityHasNoFactsAndAnInstallHint() {
        var model = FullModel.buildFullViewModel({
            id: "antigravity", state: "ok",
            windows: [{ id: "claude-gpt-5h", label: "Claude/GPT 5h", durationSeconds: 18000, usedPercent: 0 }]
        });
        compare(model.facts.length, 0);
        verify(FullModel.buildFullViewModel({ id: "antigravity", state: "auth-needed" }).stateMessage.indexOf("install the Antigravity CLI (agy)") !== -1);
    }

    function test_musePlanAndLoginHint() {
        var model = FullModel.buildFullViewModel({
            id: "muse", state: "ok",
            windows: [{ id: "current", label: "Current", usedPercent: 15 }],
            details: { muse: { tier: "pro", teamId: "synthetic-team" } }
        });
        compare(model.facts.length, 1);
        compare(factValue(model, "Plan"), "pro");
        compare(factValue(FullModel.buildFullViewModel({ id: "muse", state: "ok", details: { muse: {} } }), "Plan"), null);
        verify(FullModel.buildFullViewModel({ id: "muse", state: "auth-needed" }).stateMessage.indexOf("sign in at dev.meta.ai in Firefox") !== -1);
    }

    // ---- 2026-11-29 assumed window durations (M22) ----

    function test_windowIdPassesThroughToRows() {
        var model = FullModel.buildFullViewModel(Fixtures.validClaudeProvider({
            windows: [Fixtures.validWindow({ id: "session", label: "Session (5-hour)" })]
        }));
        compare(windowRow(model, 0).id, "session");

        var row = overviewRow(FullModel.buildOverviewModel(["claude"], [Fixtures.validClaudeProvider({
            windows: [Fixtures.validWindow({ id: "weekly-all", usedPercent: 42 })]
        })]), "claude");
        compare(row.primary.id, "weekly-all");
    }

    function test_assumedDurationTableEntries() {
        function assumedFor(providerId, windowId, label) {
            var model = FullModel.buildFullViewModel({
                id: providerId, state: "ok",
                windows: [{ id: windowId, label: label, usedPercent: 10, resetAt: "2026-07-14T10:00:00.000Z" }]
            });
            return windowRow(model, 0).assumedDurationSeconds;
        }
        compare(assumedFor("claude", "session", "Session (5-hour)"), 18000);
        compare(assumedFor("claude", "weekly-all", "Weekly (all)"), 604800);
        compare(assumedFor("claude", "weekly-oauth-apps", "OAuth apps"), 604800);
        compare(assumedFor("claude", "weekly-opus", "Weekly Opus"), 604800);
        compare(assumedFor("grok", "week", "7d"), 604800);
        compare(assumedFor("kimi", "week", "Week"), 604800);
        compare(assumedFor("opencode", "weekly", "Weekly"), 604800);
        compare(assumedFor("commandcode", "fiveHour", "5h"), 18000);
        compare(assumedFor("commandcode", "weekly", "Weekly"), 604800);
        compare(assumedFor("muse", "weekly", "Weekly"), 604800);
    }

    function test_kimiWeekAssumptionOnlyInGenuineWeeklyPosition() {
        // G-22 review finding: a Kimi SHORT window can also receive the id
        // "week" (minutes loosely parsed but seconds not exact-enum), so the
        // assumption applies only to windows[0], the genuine weekly position.
        var collision = FullModel.buildFullViewModel({
            id: "kimi", state: "ok",
            windows: [
                { id: "week", label: "Week", usedPercent: 30 },
                { id: "week", label: "Week", usedPercent: 10 }
            ]
        });
        compare(windowRow(collision, 0).assumedDurationSeconds, 604800, "genuine weekly keeps the assumption");
        verify(windowRow(collision, 1).assumedDurationSeconds === undefined, "colliding short window never assumes");

        // A week id anywhere but the first position gets nothing, even alone in id terms.
        var shifted = FullModel.buildFullViewModel({
            id: "kimi", state: "ok",
            windows: [
                { id: "5h", label: "5h", usedPercent: 30 },
                { id: "week", label: "Week", usedPercent: 10 }
            ]
        });
        verify(windowRow(shifted, 1).assumedDurationSeconds === undefined, "week outside the weekly position");
    }

    function test_reportedDurationWinsOverAssumption() {
        // A provider that starts reporting a real duration: the wire value is
        // used verbatim and the row never claims an assumption.
        var model = FullModel.buildFullViewModel(Fixtures.validClaudeProvider({
            windows: [Fixtures.validWindow({ id: "session", label: "Session", durationSeconds: 14400 })]
        }));
        compare(windowRow(model, 0).durationSeconds, 14400);
        verify(windowRow(model, 0).assumedDurationSeconds === undefined, "reported wins, no assumption recorded");
    }

    function test_noAssumptionForUnknownMonthlyOrExcludedWindows() {
        function assumedFor(providerId, windowId) {
            var model = FullModel.buildFullViewModel({
                id: providerId, state: "ok",
                windows: [{ id: windowId, label: windowId, usedPercent: 10 }]
            });
            return windowRow(model, 0).assumedDurationSeconds;
        }
        // Billing-period / monthly windows: variable length, never assumed.
        verify(assumedFor("grok", "month") === undefined, "grok month");
        verify(assumedFor("opencode", "monthly") === undefined, "opencode monthly");
        verify(assumedFor("cursor", "plan") === undefined, "cursor plan");
        verify(assumedFor("mistral", "vibe") === undefined, "mistral vibe");
        verify(assumedFor("mistral", "api") === undefined, "mistral api");
        verify(assumedFor("kimi", "month") === undefined, "kimi month");
        // OpenCode rolling: the wire key carries no duration semantics.
        verify(assumedFor("opencode", "rolling") === undefined, "opencode rolling");
        // Kimi short windows: the id can be the adapter's unknown-length fallback label.
        verify(assumedFor("kimi", "5h") === undefined, "kimi 5h");
        verify(assumedFor("kimi", "daily") === undefined, "kimi daily");
        // Unknown ids, wrong provider, and ids that merely resemble the prefix rule.
        verify(assumedFor("claude", "weeklyx") === undefined, "prefix needs the dash");
        verify(assumedFor("claude", "weekly") === undefined, "claude never emits a bare weekly id");
        verify(assumedFor("codex", "primary") === undefined, "codex primary");
        verify(assumedFor("opendesign", "5h") === undefined, "opendesign reports real durations");
        verify(assumedFor("claude", "weekly-") === undefined, "empty suffix");
    }

    function test_overviewPrimaryCarriesAssumedDuration() {
        var row = overviewRow(FullModel.buildOverviewModel(["claude"], [Fixtures.validClaudeProvider({
            windows: [Fixtures.validWindow({ id: "session", label: "Session", usedPercent: 40, resetAt: "2026-07-14T12:00:00.000Z" })]
        })]), "claude");
        compare(row.primary.assumedDurationSeconds, 18000);
        verify(row.primary.durationSeconds === undefined);

        // Reported duration still wins in the overview primary too.
        var reported = overviewRow(FullModel.buildOverviewModel(["codex"], [{
            id: "codex", state: "ok",
            windows: [{ id: "primary", label: "5h", usedPercent: 40, resetAt: "2026-07-14T12:00:00.000Z", durationSeconds: 18000 }]
        }]), "codex");
        compare(reported.primary.durationSeconds, 18000);
        verify(reported.primary.assumedDurationSeconds === undefined);
    }
}