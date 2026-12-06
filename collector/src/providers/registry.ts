import {
  PROVIDER_IDS,
  type ProviderId,
} from "../contract/schema-v1.js";
import {
  createNormalizedProviderResult,
  type AnyProviderAdapter,
  type ProviderAdapter,
  type ProviderAdapterContext,
} from "./types.js";
import { createClaudeAdapter } from "./claude/adapter.js";
import { createCodexAdapter } from "./codex/adapter.js";
import { createGrokAdapter } from "./grok/adapter.js";
import { createKimiAdapter } from "./kimi/adapter.js";
import { createCursorAdapter } from "./cursor/adapter.js";
import { createOpencodeAdapter } from "./opencode/adapter.js";
import { createCommandCodeAdapter } from "./commandcode/adapter.js";
import { createAntigravityAdapter } from "./antigravity/adapter.js";
import { createMistralAdapter } from "./mistral/adapter.js";
import { createOpenDesignAdapter } from "./opendesign/adapter.js";
import { createMuseAdapter } from "./muse/adapter.js";

export interface ConfiguredProvider {
  readonly id: string;
  readonly enabled: boolean;
}

export type RegisteredProviderAdapter = AnyProviderAdapter;

export type ProviderRegistrationFor<TId extends ProviderId> = {
  readonly id: TId;
  readonly adapter: ProviderAdapter<TId>;
};

export type ProviderRegistration = {
  [TId in ProviderId]: ProviderRegistrationFor<TId>;
}[ProviderId];

export function createProviderRegistration<TId extends ProviderId>(
  adapter: ProviderAdapter<TId>,
): ProviderRegistrationFor<TId> {
  return { id: adapter.id, adapter };
}

export type ProviderRegistryErrorCode =
  | "unknown-provider"
  | "unknown-registration"
  | "duplicate-configuration"
  | "duplicate-registration"
  | "mismatched-registration"
  | "unregistered-provider";

const REGISTRY_ERROR_MESSAGES: Readonly<
  Record<ProviderRegistryErrorCode, string>
> = {
  "unknown-provider": "Unknown provider identifier",
  "unknown-registration": "Unknown provider registration",
  "duplicate-configuration": "Duplicate provider configuration",
  "duplicate-registration": "Duplicate provider registration",
  "mismatched-registration": "Mismatched provider registration",
  "unregistered-provider": "Provider is not registered",
};

/** Registry failures contain a category only; no supplied ID is echoed. */
export class ProviderRegistryError extends Error {
  readonly code: ProviderRegistryErrorCode;

  constructor(code: ProviderRegistryErrorCode) {
    super(REGISTRY_ERROR_MESSAGES[code]);
    this.name = "ProviderRegistryError";
    this.code = code;
  }
}

function isProviderId(value: unknown): value is ProviderId {
  return (
    typeof value === "string" &&
    PROVIDER_IDS.some((providerId) => providerId === value)
  );
}

function placeholderFor<TId extends ProviderId>(
  id: TId,
): ProviderAdapter<TId> {
  return {
    id,
    async collect(
      _context: ProviderAdapterContext,
    ) {
      return createNormalizedProviderResult(id, {
        id,
        state: "error",
        status: "Provider adapter unavailable",
      });
    },
  };
}

/** All V1 provider adapters are real; construction itself remains inert. */
export const CLAUDE_ADAPTER = createClaudeAdapter();
export const CODEX_ADAPTER = createCodexAdapter();
export const GROK_ADAPTER = createGrokAdapter();
export const KIMI_ADAPTER = createKimiAdapter();
export const CURSOR_ADAPTER = createCursorAdapter();
export const OPENCODE_ADAPTER = createOpencodeAdapter();
export const COMMANDCODE_ADAPTER = createCommandCodeAdapter();
export const ANTIGRAVITY_ADAPTER = createAntigravityAdapter();
export const MISTRAL_ADAPTER = createMistralAdapter();
export const OPENDESIGN_ADAPTER = createOpenDesignAdapter();
export const MUSE_ADAPTER = createMuseAdapter();

/** Legacy name retained for collector test seams; all entries are real adapters. */
export const PLACEHOLDER_ADAPTERS = [
  CLAUDE_ADAPTER,
  CODEX_ADAPTER,
  GROK_ADAPTER,
  KIMI_ADAPTER,
  CURSOR_ADAPTER,
  OPENCODE_ADAPTER,
  COMMANDCODE_ADAPTER,
  ANTIGRAVITY_ADAPTER,
  MISTRAL_ADAPTER,
  OPENDESIGN_ADAPTER,
  MUSE_ADAPTER,
] as const satisfies readonly RegisteredProviderAdapter[];

const CLAUDE_REGISTRATION = createProviderRegistration(CLAUDE_ADAPTER);
const CODEX_REGISTRATION = createProviderRegistration(CODEX_ADAPTER);
const GROK_REGISTRATION = createProviderRegistration(GROK_ADAPTER);
const KIMI_REGISTRATION = createProviderRegistration(KIMI_ADAPTER);
const CURSOR_REGISTRATION = createProviderRegistration(CURSOR_ADAPTER);
const OPENCODE_REGISTRATION = createProviderRegistration(OPENCODE_ADAPTER);
const COMMANDCODE_REGISTRATION = createProviderRegistration(COMMANDCODE_ADAPTER);
const ANTIGRAVITY_REGISTRATION = createProviderRegistration(ANTIGRAVITY_ADAPTER);
const MISTRAL_REGISTRATION = createProviderRegistration(MISTRAL_ADAPTER);
const OPENDESIGN_REGISTRATION = createProviderRegistration(OPENDESIGN_ADAPTER);
const MUSE_REGISTRATION = createProviderRegistration(MUSE_ADAPTER);

export const PLACEHOLDER_PROVIDER_REGISTRATIONS = [
  CLAUDE_REGISTRATION,
  CODEX_REGISTRATION,
  GROK_REGISTRATION,
  KIMI_REGISTRATION,
  CURSOR_REGISTRATION,
  OPENCODE_REGISTRATION,
  COMMANDCODE_REGISTRATION,
  ANTIGRAVITY_REGISTRATION,
  MISTRAL_REGISTRATION,
  OPENDESIGN_REGISTRATION,
  MUSE_REGISTRATION,
] as const satisfies readonly ProviderRegistration[];

export class ProviderRegistry {
  readonly adapters: readonly RegisteredProviderAdapter[];
  private readonly adaptersById: ReadonlyMap<ProviderId, AnyProviderAdapter>;

  constructor(registrations: readonly ProviderRegistration[]) {
    const adaptersById = new Map<ProviderId, AnyProviderAdapter>();
    for (const registration of registrations) {
      if (!isProviderId(registration.id)) {
        throw new ProviderRegistryError("unknown-registration");
      }
      if (adaptersById.has(registration.id)) {
        throw new ProviderRegistryError("duplicate-registration");
      }
      if (registration.adapter.id !== registration.id) {
        throw new ProviderRegistryError("mismatched-registration");
      }
      adaptersById.set(registration.id, registration.adapter);
    }

    const canonicalAdapters: RegisteredProviderAdapter[] = [];
    for (const id of PROVIDER_IDS) {
      const adapter = adaptersById.get(id);
      if (adapter !== undefined) {
        canonicalAdapters.push(adapter);
      }
    }

    this.adapters = canonicalAdapters;
    this.adaptersById = adaptersById;
  }

  /**
   * Validates every configured entry, then returns enabled adapters in
   * canonical Claude, Codex, Grok, Kimi, Cursor order.
   */
  selectEnabled(
    configuredProviders: readonly ConfiguredProvider[],
  ): readonly RegisteredProviderAdapter[] {
    const configuredById = new Map<ProviderId, boolean>();
    for (const configuredProvider of configuredProviders) {
      if (!isProviderId(configuredProvider.id)) {
        throw new ProviderRegistryError("unknown-provider");
      }
      if (configuredById.has(configuredProvider.id)) {
        throw new ProviderRegistryError("duplicate-configuration");
      }
      // A configured-but-unregistered provider is allowed when disabled — this is the
      // mid-migration state where the contract recognizes a provider ID (e.g. a newly
      // added provider) before its adapter ships. Only an enabled-and-unregistered
      // provider is a hard error.
      const registered = this.adaptersById.has(configuredProvider.id);
      if (!registered && configuredProvider.enabled) {
        throw new ProviderRegistryError("unregistered-provider");
      }
      configuredById.set(configuredProvider.id, configuredProvider.enabled);
    }

    const selected: RegisteredProviderAdapter[] = [];
    for (const id of PROVIDER_IDS) {
      if (configuredById.get(id) !== true) {
        continue;
      }
      const adapter = this.adaptersById.get(id);
      if (adapter !== undefined) {
        selected.push(adapter);
      }
    }
    return Object.freeze(selected);
  }
}

export function createProviderRegistry(
  registrations: readonly ProviderRegistration[] =
    PLACEHOLDER_PROVIDER_REGISTRATIONS,
): ProviderRegistry {
  return new ProviderRegistry(registrations);
}
