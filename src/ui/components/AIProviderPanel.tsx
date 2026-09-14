import { useEffect, useMemo, useState } from "react";
import type {
  AddAICredentialInput,
  AICredentialSummary,
  AIExecuteResult,
  AIProviderConfig,
  AIProviderProtocol,
  AIProviderSnapshot,
  AIProviderTestResult,
  AIRoutingSettings,
  UpdateAICredentialInput,
} from "../../ai/models/AIProviderTypes";

interface AIProviderPanelProps {
  readonly snapshot: AIProviderSnapshot;
  readonly onRefresh: () => Promise<unknown>;
  readonly onSaveProvider: (provider: AIProviderConfig) => Promise<unknown>;
  readonly onRemoveProvider: (providerId: string) => Promise<unknown>;
  readonly onAddCredential: (input: AddAICredentialInput) => Promise<unknown>;
  readonly onUpdateCredential: (input: UpdateAICredentialInput) => Promise<unknown>;
  readonly onDeleteCredential: (credentialId: string) => Promise<unknown>;
  readonly onResetCredential: (credentialId: string) => Promise<unknown>;
  readonly onUpdateRouting: (routing: AIRoutingSettings) => Promise<unknown>;
  readonly onTestProvider: (providerId: string, credentialId?: string) => Promise<AIProviderTestResult>;
  readonly onExecuteTest: (prompt: string, preferredProviderId?: string) => Promise<AIExecuteResult>;
}

export function AIProviderPanel(props: AIProviderPanelProps) {
  const {
    snapshot,
    onRefresh,
    onSaveProvider,
    onRemoveProvider,
    onAddCredential,
    onUpdateCredential,
    onDeleteCredential,
    onResetCredential,
    onUpdateRouting,
    onTestProvider,
    onExecuteTest,
  } = props;
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [testPrompt, setTestPrompt] = useState("Reply with: Desktop Buddy AI routing works.");
  const [testProviderId, setTestProviderId] = useState("");
  const [lowQuotaPercent, setLowQuotaPercent] = useState(snapshot.routing.lowQuotaWarningPercent);
  const [timeoutSeconds, setTimeoutSeconds] = useState(snapshot.routing.requestTimeoutSeconds);
  const [maximumAttempts, setMaximumAttempts] = useState(snapshot.routing.maximumAttempts);

  useEffect(() => {
    setLowQuotaPercent(snapshot.routing.lowQuotaWarningPercent);
    setTimeoutSeconds(snapshot.routing.requestTimeoutSeconds);
    setMaximumAttempts(snapshot.routing.maximumAttempts);
  }, [snapshot.routing]);

  const orderedProviders = useMemo(
    () => [...snapshot.providers].sort((left, right) => left.priority - right.priority || left.label.localeCompare(right.label)),
    [snapshot.providers],
  );

  async function run(action: () => Promise<unknown>, success: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      setNotice(success);
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function executeTest(): Promise<void> {
    const prompt = testPrompt.trim();
    if (!prompt) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await onExecuteTest(prompt, testProviderId || undefined);
      const warning = result.warnings.length > 0 ? ` Warning: ${result.warnings.join(" ")}` : "";
      setNotice(`${result.providerLabel} / ${result.model}: ${result.text}${warning}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  const activeProvider = snapshot.providers.find(provider => provider.id === snapshot.activeProviderId);
  const activeCredential = snapshot.credentials.find(credential => credential.id === snapshot.activeCredentialId);

  return (
    <section className="ai-provider-panel">
      <div className="ai-provider-heading">
        <div>
          <strong>AI Providers</strong>
          <small>Keys stay in {snapshot.secretStore}; saved keys are never returned to React.</small>
        </div>
        <button type="button" disabled={busy} onClick={() => void run(onRefresh, "Provider status refreshed.")}>Refresh</button>
      </div>

      <div className="ai-router-status">
        <span>Active route</span>
        <strong>{activeProvider ? `${activeProvider.label}${activeCredential ? ` · ${activeCredential.label}` : ""}` : "No routed AI request yet"}</strong>
        <small>Metadata only: {snapshot.metadataPath}</small>
      </div>

      <div className="ai-routing-options">
        <label>
          <input
            type="checkbox"
            checked={snapshot.routing.crossProviderFailover}
            disabled={busy}
            onChange={event => void run(
              () => onUpdateRouting({ ...snapshot.routing, crossProviderFailover: event.target.checked }),
              `Cross-provider failover ${event.target.checked ? "enabled" : "disabled"}.`,
            )}
          />
          <span><strong>Cross-provider failover</strong><small>After all usable keys for one provider fail, try another compatible provider.</small></span>
        </label>
        <label>
          <input
            type="checkbox"
            checked={snapshot.routing.warnOnLastKey}
            disabled={busy}
            onChange={event => void run(
              () => onUpdateRouting({ ...snapshot.routing, warnOnLastKey: event.target.checked }),
              `Last-key warnings ${event.target.checked ? "enabled" : "disabled"}.`,
            )}
          />
          <span><strong>Warn on final usable key</strong><small>Notify before the last healthy credential becomes unavailable.</small></span>
        </label>
      </div>

      <div className="ai-routing-advanced">
        <label><span>Low-quota threshold (%)</span><input type="number" min={1} max={50} value={lowQuotaPercent} onChange={event => setLowQuotaPercent(Number(event.target.value))} disabled={busy} /></label>
        <label><span>Request timeout (seconds)</span><input type="number" min={10} max={600} value={timeoutSeconds} onChange={event => setTimeoutSeconds(Math.trunc(Number(event.target.value)))} disabled={busy} /></label>
        <label><span>Maximum route attempts</span><input type="number" min={1} max={50} value={maximumAttempts} onChange={event => setMaximumAttempts(Math.trunc(Number(event.target.value)))} disabled={busy} /></label>
        <button type="button" disabled={busy} onClick={() => void run(
          () => onUpdateRouting({
            ...snapshot.routing,
            lowQuotaWarningPercent: lowQuotaPercent,
            requestTimeoutSeconds: timeoutSeconds,
            maximumAttempts,
          }),
          "Routing limits saved.",
        )}>Save routing limits</button>
      </div>

      {orderedProviders.map(provider => (
        <ProviderCard
          key={provider.id}
          provider={provider}
          credentials={snapshot.credentials.filter(credential => credential.providerId === provider.id)}
          disabled={busy}
          onSave={next => run(() => onSaveProvider(next), `${provider.label} settings saved.`)}
          onRemove={() => run(() => onRemoveProvider(provider.id), `${provider.label} removed.`)}
          onAddCredential={input => run(() => onAddCredential(input), `${provider.label} key stored securely.`)}
          onUpdateCredential={input => run(() => onUpdateCredential(input), "Credential updated.")}
          onDeleteCredential={id => run(() => onDeleteCredential(id), "Credential removed from the operating-system vault.")}
          onResetCredential={id => run(() => onResetCredential(id), "Credential cooldown and error state cleared.")}
          onTest={async credentialId => {
            setBusy(true);
            setError(null);
            setNotice(null);
            try {
              const result = await onTestProvider(provider.id, credentialId);
              const quota = result.usageRemaining === null
                ? ""
                : ` Remaining provider-reported credit: ${result.usageRemaining}${result.usageLimit === null ? "" : ` of ${result.usageLimit}`}.`;
              if (!result.ok) throw new Error(result.detail);
              setNotice(`${provider.label}: ${result.detail}${quota}`);
            } catch (caught) {
              setError(caught instanceof Error ? caught.message : String(caught));
            } finally {
              setBusy(false);
            }
          }}
        />
      ))}

      <button type="button" className="ai-add-custom-button" disabled={busy} onClick={() => setCustomOpen(open => !open)}>
        {customOpen ? "Close custom endpoint" : "Add Kaggle, ngrok, local, or custom endpoint"}
      </button>
      {customOpen && (
        <CustomProviderForm
          disabled={busy}
          onSave={async provider => {
            const saved = await run(() => onSaveProvider(provider), `${provider.label} endpoint added.`);
            if (saved) setCustomOpen(false);
            return saved;
          }}
        />
      )}

      <div className="ai-route-test">
        <strong>Routing test</strong>
        <select value={testProviderId} onChange={event => setTestProviderId(event.target.value)} disabled={busy}>
          <option value="">Automatic route and failover</option>
          {orderedProviders.filter(provider => provider.enabled).map(provider => (
            <option key={provider.id} value={provider.id}>{provider.label}</option>
          ))}
        </select>
        <textarea value={testPrompt} onChange={event => setTestPrompt(event.target.value)} rows={2} disabled={busy} />
        <button type="button" onClick={() => void executeTest()} disabled={busy || !testPrompt.trim()}>Send smallest useful test</button>
      </div>

      {notice && <p className="ai-provider-notice" role="status">{notice}</p>}
      {error && <p className="ai-provider-error" role="alert">{error}</p>}
    </section>
  );
}

interface ProviderCardProps {
  readonly provider: AIProviderConfig;
  readonly credentials: readonly AICredentialSummary[];
  readonly disabled: boolean;
  readonly onSave: (provider: AIProviderConfig) => Promise<boolean>;
  readonly onRemove: () => Promise<boolean>;
  readonly onAddCredential: (input: AddAICredentialInput) => Promise<boolean>;
  readonly onUpdateCredential: (input: UpdateAICredentialInput) => Promise<boolean>;
  readonly onDeleteCredential: (credentialId: string) => Promise<boolean>;
  readonly onResetCredential: (credentialId: string) => Promise<boolean>;
  readonly onTest: (credentialId?: string) => Promise<void>;
}

function ProviderCard(props: ProviderCardProps) {
  const { provider, credentials, disabled, onSave, onRemove, onAddCredential, onUpdateCredential, onDeleteCredential, onResetCredential, onTest } = props;
  const [expanded, setExpanded] = useState(false);
  const [model, setModel] = useState(provider.defaultModel);
  const [priority, setPriority] = useState(provider.priority);
  const [label, setLabel] = useState(provider.label);
  const [baseUrl, setBaseUrl] = useState(provider.baseUrl);
  const [chatPath, setChatPath] = useState(provider.chatPath);
  const [healthPath, setHealthPath] = useState(provider.healthPath);
  const [visionEnabled, setVisionEnabled] = useState(provider.capabilities.includes("vision"));
  const [keyLabel, setKeyLabel] = useState("");
  const [keyValue, setKeyValue] = useState("");

  useEffect(() => {
    setModel(provider.defaultModel);
    setPriority(provider.priority);
    setLabel(provider.label);
    setBaseUrl(provider.baseUrl);
    setChatPath(provider.chatPath);
    setHealthPath(provider.healthPath);
    setVisionEnabled(provider.capabilities.includes("vision"));
  }, [provider]);

  const orderedCredentials = [...credentials].sort((left, right) => left.priority - right.priority || left.createdAt - right.createdAt);

  return (
    <article className={`ai-provider-card ${provider.enabled ? "enabled" : "disabled"}`}>
      <button type="button" className="ai-provider-card-title" onClick={() => setExpanded(open => !open)}>
        <span>
          <strong>{provider.label}</strong>
          <small>{provider.protocol} · {provider.capabilities.join(", ")} · {credentials.length} key{credentials.length === 1 ? "" : "s"}</small>
        </span>
        <b>{expanded ? "−" : "+"}</b>
      </button>

      {expanded && (
        <div className="ai-provider-card-body">
          <label className="ai-inline-toggle">
            <input
              type="checkbox"
              checked={provider.enabled}
              disabled={disabled}
              onChange={event => void onSave({ ...provider, enabled: event.target.checked })}
            />
            Provider enabled
          </label>
          <label className="ai-inline-toggle">
            <input type="checkbox" checked={visionEnabled} disabled={disabled} onChange={event => setVisionEnabled(event.target.checked)} />
            Model supports image / vision input
          </label>
          <small className="ai-secret-note">Enable this only when the configured model and endpoint accept image input.</small>
          <div className="ai-provider-fields">
            <label><span>Display name</span><input value={label} onChange={event => setLabel(event.target.value)} disabled={disabled || provider.builtin} /></label>
            <label><span>Routing priority</span><input type="number" value={priority} onChange={event => setPriority(Math.trunc(Number(event.target.value)))} disabled={disabled} /></label>
            <label><span>Default model</span><input value={model} onChange={event => setModel(event.target.value)} disabled={disabled} /></label>
            {!provider.builtin && <label><span>Base URL</span><input value={baseUrl} onChange={event => setBaseUrl(event.target.value)} disabled={disabled} /></label>}
            {!provider.builtin && <label><span>Chat path</span><input value={chatPath} onChange={event => setChatPath(event.target.value)} disabled={disabled} /></label>}
            {!provider.builtin && <label><span>Health path</span><input value={healthPath} onChange={event => setHealthPath(event.target.value)} disabled={disabled} placeholder="Optional, e.g. /health" /></label>}
          </div>
          <div className="ai-provider-actions">
            <button type="button" disabled={disabled || !model.trim()} onClick={() => void onSave({
              ...provider,
              label: label.trim() || provider.label,
              priority,
              defaultModel: model.trim(),
              allowedModels: model.trim() ? [model.trim()] : provider.allowedModels,
              capabilities: visionEnabled ? ["text", "vision"] : ["text"],
              baseUrl: baseUrl.trim(),
              chatPath: chatPath.trim(),
              healthPath: healthPath.trim(),
            })}>Save provider</button>
            {!provider.requiresCredential && <button type="button" disabled={disabled} onClick={() => void onTest()}>Test endpoint</button>}
            {!provider.builtin && <button type="button" className="danger" disabled={disabled} onClick={() => { if (window.confirm(`Remove ${provider.label} and all of its stored credentials?`)) void onRemove(); }}>Remove endpoint</button>}
          </div>

          {provider.requiresCredential && (
            <>
              <div className="ai-key-add-row">
                <input value={keyLabel} onChange={event => setKeyLabel(event.target.value)} placeholder="Key label, e.g. Primary" disabled={disabled} />
                <input type="password" autoComplete="off" value={keyValue} onChange={event => setKeyValue(event.target.value)} placeholder="Paste API key or endpoint token" disabled={disabled} />
                <button type="button" disabled={disabled || keyValue.trim().length < 6} onClick={() => {
                  const input = { providerId: provider.id, label: keyLabel.trim() || `Key ${credentials.length + 1}`, secret: keyValue.trim(), priority: credentials.length + 1 };
                  void onAddCredential(input).then(saved => { if (saved) { setKeyValue(""); setKeyLabel(""); } });
                }}>Store key</button>
              </div>
              <small className="ai-secret-note">The input is cleared after storage. The saved secret is never displayed again.</small>
            </>
          )}

          <div className="ai-credential-list">
            {orderedCredentials.map(credential => (
              <CredentialRow
                key={credential.id}
                credential={credential}
                disabled={disabled}
                onUpdate={input => onUpdateCredential({ ...input, id: credential.id })}
                onTest={() => onTest(credential.id)}
                onReset={() => onResetCredential(credential.id)}
                onDelete={() => onDeleteCredential(credential.id)}
              />
            ))}
            {provider.requiresCredential && orderedCredentials.length === 0 && <p>No key is stored for this provider.</p>}
          </div>
        </div>
      )}
    </article>
  );
}

function CredentialRow({ credential, disabled, onUpdate, onTest, onReset, onDelete }: {
  readonly credential: AICredentialSummary;
  readonly disabled: boolean;
  readonly onUpdate: (input: UpdateAICredentialInput) => Promise<boolean>;
  readonly onTest: () => Promise<void>;
  readonly onReset: () => Promise<boolean>;
  readonly onDelete: () => Promise<boolean>;
}) {
  const [label, setLabel] = useState(credential.label);
  const [priority, setPriority] = useState(credential.priority);
  const [replacementSecret, setReplacementSecret] = useState("");

  useEffect(() => {
    setLabel(credential.label);
    setPriority(credential.priority);
  }, [credential.label, credential.priority]);

  const quota = credential.usageRemaining === null
    ? null
    : `${credential.usageRemaining}${credential.usageLimit === null ? " remaining" : ` / ${credential.usageLimit} remaining`}`;
  return (
    <div className="ai-credential-row">
      <div className="ai-credential-details">
        <strong>{credential.label}</strong>
        <code>{credential.maskedKey}</code>
        <small>{credential.status}{quota ? ` · ${quota}` : ""}{credential.lastError ? ` · ${credential.lastError}` : ""}</small>
        <div className="ai-credential-edit">
          <input value={label} onChange={event => setLabel(event.target.value)} placeholder="Credential label" disabled={disabled} />
          <input type="number" value={priority} onChange={event => setPriority(Number(event.target.value))} title="Lower number is tried first" disabled={disabled} />
          <input type="password" autoComplete="off" value={replacementSecret} onChange={event => setReplacementSecret(event.target.value)} placeholder="Optional replacement key" disabled={disabled} />
          <button type="button" disabled={disabled || !label.trim()} onClick={() => {
            void onUpdate({
              id: credential.id,
              label: label.trim(),
              priority,
              replacementSecret: replacementSecret.trim() || undefined,
            }).then(saved => { if (saved) setReplacementSecret(""); });
          }}>Save</button>
        </div>
      </div>
      <label><input type="checkbox" checked={credential.enabled} disabled={disabled} onChange={event => void onUpdate({ id: credential.id, enabled: event.target.checked })} /> enabled</label>
      <button type="button" disabled={disabled || !credential.enabled} onClick={() => void onTest()}>Test</button>
      <button type="button" disabled={disabled} onClick={() => void onReset()}>Retry</button>
      <button type="button" className="danger" disabled={disabled} onClick={() => { if (window.confirm(`Delete ${credential.label} from the operating-system credential vault?`)) void onDelete(); }}>Delete</button>
    </div>
  );
}

function CustomProviderForm({ disabled, onSave }: {
  readonly disabled: boolean;
  readonly onSave: (provider: AIProviderConfig) => Promise<boolean>;
}) {
  const [label, setLabel] = useState("Kaggle AI");
  const [baseUrl, setBaseUrl] = useState("");
  const [chatPath, setChatPath] = useState("/v1/chat/completions");
  const [healthPath, setHealthPath] = useState("/health");
  const [model, setModel] = useState("custom-model");
  const [protocol, setProtocol] = useState<AIProviderProtocol>("openai-compatible");
  const [requiresCredential, setRequiresCredential] = useState(true);
  const [authHeader, setAuthHeader] = useState("Authorization");
  const [authPrefix, setAuthPrefix] = useState("Bearer ");
  const [visionEnabled, setVisionEnabled] = useState(false);

  return (
    <div className="ai-custom-provider-form">
      <label><span>Name</span><input value={label} onChange={event => setLabel(event.target.value)} disabled={disabled} /></label>
      <label><span>Base URL</span><input value={baseUrl} onChange={event => setBaseUrl(event.target.value)} placeholder="https://your-tunnel.ngrok-free.app" disabled={disabled} /></label>
      <label><span>Protocol</span><select value={protocol} onChange={event => setProtocol(event.target.value as AIProviderProtocol)} disabled={disabled}>
        <option value="openai-compatible">OpenAI-compatible JSON</option>
        <option value="simple-json">Simple JSON: prompt/messages → response/text/answer</option>
      </select></label>
      <label><span>Chat path</span><input value={chatPath} onChange={event => setChatPath(event.target.value)} disabled={disabled} /></label>
      <label><span>Health path</span><input value={healthPath} onChange={event => setHealthPath(event.target.value)} placeholder="Optional" disabled={disabled} /></label>
      <label><span>Model identifier</span><input value={model} onChange={event => setModel(event.target.value)} disabled={disabled} /></label>
      <label className="ai-inline-toggle"><input type="checkbox" checked={visionEnabled} onChange={event => setVisionEnabled(event.target.checked)} disabled={disabled} /> Model supports image / vision input</label>
      <label className="ai-inline-toggle"><input type="checkbox" checked={requiresCredential} onChange={event => setRequiresCredential(event.target.checked)} disabled={disabled} /> Endpoint requires a token</label>
      {requiresCredential && (
        <>
          <label><span>Authentication header</span><input value={authHeader} onChange={event => setAuthHeader(event.target.value)} disabled={disabled} /></label>
          <label><span>Value prefix</span><input value={authPrefix} onChange={event => setAuthPrefix(event.target.value)} placeholder="Bearer " disabled={disabled} /></label>
        </>
      )}
      <button type="button" disabled={disabled || !label.trim() || !baseUrl.trim() || !chatPath.trim() || !model.trim()} onClick={() => void onSave({
        id: "",
        kind: "custom",
        label: label.trim(),
        enabled: true,
        priority: 100,
        baseUrl: baseUrl.trim(),
        chatPath: chatPath.trim(),
        healthPath: healthPath.trim(),
        defaultModel: model.trim(),
        allowedModels: [model.trim()],
        capabilities: visionEnabled ? ["text", "vision"] : ["text"],
        protocol,
        requiresCredential,
        authMode: requiresCredential ? "custom-header" : "none",
        authHeader: requiresCredential ? authHeader.trim() || "Authorization" : "",
        authPrefix: requiresCredential ? authPrefix : "",
        builtin: false,
        createdAt: 0,
        updatedAt: 0,
      })}>Add endpoint</button>
    </div>
  );
}
