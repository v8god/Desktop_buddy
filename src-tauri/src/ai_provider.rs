use keyring::Entry;
use reqwest::{header::HeaderMap, Client, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashSet,
    fs,
    path::PathBuf,
    sync::Mutex,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

const REGISTRY_FILE: &str = "ai-provider-registry.json";
const KEYRING_SERVICE: &str = "com.pratham.desktopbuddyos.ai";
const DEFAULT_COOLDOWN_MS: u64 = 60_000;
const PROVIDER_COOLDOWN_MS: u64 = 30_000;
const USAGE_REFRESH_MS: u64 = 5 * 60_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiProviderConfig {
    pub id: String,
    pub kind: String,
    pub label: String,
    pub enabled: bool,
    pub priority: i32,
    pub base_url: String,
    pub chat_path: String,
    pub health_path: String,
    pub default_model: String,
    pub allowed_models: Vec<String>,
    #[serde(default = "default_text_capabilities")]
    pub capabilities: Vec<String>,
    pub protocol: String,
    pub requires_credential: bool,
    pub auth_mode: String,
    pub auth_header: String,
    pub auth_prefix: String,
    pub builtin: bool,
    pub created_at: u64,
    pub updated_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiCredentialMetadata {
    pub id: String,
    pub provider_id: String,
    pub label: String,
    pub priority: i32,
    pub enabled: bool,
    pub status: String,
    pub masked_key: String,
    pub last_four: String,
    pub cooldown_until: Option<u64>,
    pub exhausted_until: Option<u64>,
    pub last_success_at: Option<u64>,
    pub last_failure_at: Option<u64>,
    pub last_error: Option<String>,
    pub consecutive_failures: u32,
    pub usage_limit: Option<f64>,
    pub usage_remaining: Option<f64>,
    pub usage_reset: Option<String>,
    #[serde(default)]
    pub usage_checked_at: Option<u64>,
    pub created_at: u64,
    pub updated_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiRoutingSettings {
    pub cross_provider_failover: bool,
    pub warn_on_last_key: bool,
    pub low_quota_warning_percent: f64,
    pub request_timeout_seconds: u64,
    pub maximum_attempts: usize,
}

impl Default for AiRoutingSettings {
    fn default() -> Self {
        Self {
            cross_provider_failover: true,
            warn_on_last_key: true,
            low_quota_warning_percent: 10.0,
            request_timeout_seconds: 90,
            maximum_attempts: 12,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AiProviderRegistry {
    version: u32,
    providers: Vec<AiProviderConfig>,
    credentials: Vec<AiCredentialMetadata>,
    routing: AiRoutingSettings,
    active_provider_id: Option<String>,
    active_credential_id: Option<String>,
    updated_at: u64,
}

impl Default for AiProviderRegistry {
    fn default() -> Self {
        let now = now_ms();
        Self {
            version: 1,
            providers: builtin_providers(now),
            credentials: Vec::new(),
            routing: AiRoutingSettings::default(),
            active_provider_id: None,
            active_credential_id: None,
            updated_at: now,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiProviderSnapshot {
    providers: Vec<AiProviderConfig>,
    credentials: Vec<AiCredentialMetadata>,
    routing: AiRoutingSettings,
    active_provider_id: Option<String>,
    active_credential_id: Option<String>,
    metadata_path: String,
    secret_store: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddCredentialInput {
    provider_id: String,
    label: String,
    secret: String,
    priority: Option<i32>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCredentialInput {
    id: String,
    label: Option<String>,
    priority: Option<i32>,
    enabled: Option<bool>,
    replacement_secret: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiMessage {
    role: String,
    content: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiImageAttachment {
    media_type: String,
    data_base64: String,
    detail: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiExecuteRequest {
    messages: Vec<AiMessage>,
    images: Option<Vec<AiImageAttachment>>,
    preferred_provider_id: Option<String>,
    preferred_model: Option<String>,
    required_capabilities: Option<Vec<String>>,
    temperature: Option<f64>,
    max_output_tokens: Option<u32>,
    allow_cross_provider_failover: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiUsage {
    input_tokens: Option<u64>,
    output_tokens: Option<u64>,
    total_tokens: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiExecuteResult {
    text: String,
    provider_id: String,
    provider_label: String,
    model: String,
    credential_id: Option<String>,
    credential_label: String,
    warnings: Vec<String>,
    usage: Option<AiUsage>,
    attempts: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiProviderTestResult {
    provider_id: String,
    credential_id: Option<String>,
    ok: bool,
    status: String,
    detail: String,
    usage_limit: Option<f64>,
    usage_remaining: Option<f64>,
    usage_reset: Option<String>,
}

pub struct AiProviderState {
    registry: Mutex<AiProviderRegistry>,
    path: PathBuf,
    client: Client,
}

impl AiProviderState {
    pub fn load(app: &AppHandle) -> Result<Self, String> {
        let data_dir = app
            .path()
            .app_local_data_dir()
            .map_err(|error| format!("Unable to resolve Desktop Buddy app-data path: {error}"))?;
        fs::create_dir_all(&data_dir)
            .map_err(|error| format!("Unable to create Desktop Buddy app-data directory: {error}"))?;
        let path = data_dir.join(REGISTRY_FILE);
        let registry = if path.exists() {
            let registry_json = fs::read_to_string(&path)
                .map_err(|error| format!("Unable to read AI provider registry: {error}"))?;
            let mut parsed: AiProviderRegistry = serde_json::from_str(&registry_json)
                .map_err(|error| format!("Unable to parse AI provider registry: {error}"))?;
            merge_builtin_providers(&mut parsed.providers);
            parsed
        } else {
            AiProviderRegistry::default()
        };
        let client = Client::builder()
            .connect_timeout(Duration::from_secs(15))
            .timeout(Duration::from_secs(90))
            .user_agent("DesktopBuddy/0.1 PhaseBeta")
            .build()
            .map_err(|error| format!("Unable to initialize AI HTTP client: {error}"))?;
        let state = Self { registry: Mutex::new(registry), path, client };
        state.persist()?;
        Ok(state)
    }

    fn snapshot(&self) -> AiProviderSnapshot {
        let registry = self.registry.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        AiProviderSnapshot {
            providers: registry.providers.clone(),
            credentials: registry.credentials.clone(),
            routing: registry.routing.clone(),
            active_provider_id: registry.active_provider_id.clone(),
            active_credential_id: registry.active_credential_id.clone(),
            metadata_path: self.path.display().to_string(),
            secret_store: if cfg!(target_os = "windows") {
                "Windows Credential Manager".to_string()
            } else if cfg!(target_os = "macos") {
                "macOS Keychain".to_string()
            } else {
                "Operating-system keyring".to_string()
            },
        }
    }

    fn persist(&self) -> Result<(), String> {
        let registry = self.registry.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        persist_registry(&self.path, &registry)
    }
}

#[tauri::command]
pub fn ai_provider_initialize(state: State<'_, AiProviderState>) -> Result<AiProviderSnapshot, String> {
    state.persist()?;
    Ok(state.snapshot())
}

#[tauri::command]
pub fn ai_provider_snapshot(state: State<'_, AiProviderState>) -> AiProviderSnapshot {
    state.snapshot()
}

#[tauri::command]
pub fn ai_provider_save_provider(
    state: State<'_, AiProviderState>,
    mut provider: AiProviderConfig,
) -> Result<AiProviderSnapshot, String> {
    if provider.id.trim().is_empty() {
        provider.id = format!("custom-{}", Uuid::new_v4());
    }

    let existing_provider = {
        let registry = state.registry.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        registry.providers.iter().find(|item| item.id == provider.id).cloned()
    };

    if let Some(existing) = existing_provider.as_ref().filter(|item| item.builtin) {
        // A compromised or modified frontend must not be able to redirect a
        // built-in provider key to another host. Only user-facing routing/model
        // choices may change; protocol and authentication details stay trusted.
        provider.kind = existing.kind.clone();
        provider.label = existing.label.clone();
        provider.base_url = existing.base_url.clone();
        provider.chat_path = existing.chat_path.clone();
        provider.health_path = existing.health_path.clone();
        provider.protocol = existing.protocol.clone();
        provider.requires_credential = existing.requires_credential;
        provider.auth_mode = existing.auth_mode.clone();
        provider.auth_header = existing.auth_header.clone();
        provider.auth_prefix = existing.auth_prefix.clone();
        provider.capabilities = existing.capabilities.clone();
        provider.builtin = true;
    }

    validate_provider(&provider)?;
    let now = now_ms();
    {
        let mut registry = state.registry.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        provider.updated_at = now;
        if let Some(existing) = registry.providers.iter_mut().find(|item| item.id == provider.id) {
            provider.created_at = existing.created_at;
            provider.builtin = existing.builtin;
            *existing = provider;
        } else {
            provider.created_at = now;
            provider.builtin = false;
            registry.providers.push(provider);
        }
        registry.updated_at = now;
        persist_registry(&state.path, &registry)?;
    }
    Ok(state.snapshot())
}

#[tauri::command]
pub fn ai_provider_remove_provider(
    state: State<'_, AiProviderState>,
    provider_id: String,
) -> Result<AiProviderSnapshot, String> {
    let credential_ids = {
        let registry = state.registry.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let provider = registry.providers.iter().find(|item| item.id == provider_id)
            .ok_or_else(|| "AI provider not found.".to_string())?;
        if provider.builtin {
            return Err("Built-in providers cannot be removed; disable them instead.".to_string());
        }
        registry.credentials.iter().filter(|item| item.provider_id == provider_id)
            .map(|item| item.id.clone()).collect::<Vec<_>>()
    };
    for id in &credential_ids {
        let _ = delete_secret(id);
    }
    {
        let mut registry = state.registry.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        registry.providers.retain(|item| item.id != provider_id);
        registry.credentials.retain(|item| item.provider_id != provider_id);
        registry.updated_at = now_ms();
        persist_registry(&state.path, &registry)?;
    }
    Ok(state.snapshot())
}

#[tauri::command]
pub fn ai_provider_add_credential(
    state: State<'_, AiProviderState>,
    input: AddCredentialInput,
) -> Result<AiProviderSnapshot, String> {
    let secret = input.secret.trim();
    if secret.len() < 6 {
        return Err("The API key or endpoint token is too short.".to_string());
    }
    let now = now_ms();
    let credential_id = Uuid::new_v4().to_string();
    {
        let registry = state.registry.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if !registry.providers.iter().any(|item| item.id == input.provider_id) {
            return Err("AI provider not found.".to_string());
        }
    }
    store_secret(&credential_id, secret)?;
    let last_four = secret.chars().rev().take(4).collect::<String>().chars().rev().collect::<String>();
    let metadata = AiCredentialMetadata {
        id: credential_id.clone(),
        provider_id: input.provider_id,
        label: non_empty(input.label, "API key"),
        priority: input.priority.unwrap_or(100),
        enabled: true,
        status: "untested".to_string(),
        masked_key: format!("••••••••{last_four}"),
        last_four,
        cooldown_until: None,
        exhausted_until: None,
        last_success_at: None,
        last_failure_at: None,
        last_error: None,
        consecutive_failures: 0,
        usage_limit: None,
        usage_remaining: None,
        usage_reset: None,
        usage_checked_at: None,
        created_at: now,
        updated_at: now,
    };
    let save_result = {
        let mut registry = state.registry.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        registry.credentials.push(metadata);
        registry.updated_at = now;
        persist_registry(&state.path, &registry)
    };
    if let Err(error) = save_result {
        let _ = delete_secret(&credential_id);
        return Err(error);
    }
    Ok(state.snapshot())
}

#[tauri::command]
pub fn ai_provider_update_credential(
    state: State<'_, AiProviderState>,
    input: UpdateCredentialInput,
) -> Result<AiProviderSnapshot, String> {
    if let Some(secret) = input.replacement_secret.as_deref().map(str::trim).filter(|value| !value.is_empty()) {
        if secret.len() < 6 {
            return Err("The replacement key or token is too short.".to_string());
        }
        store_secret(&input.id, secret)?;
    }
    {
        let mut registry = state.registry.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let credential = registry.credentials.iter_mut().find(|item| item.id == input.id)
            .ok_or_else(|| "AI credential not found.".to_string())?;
        if let Some(label) = input.label { credential.label = non_empty(label, "API key"); }
        if let Some(priority) = input.priority { credential.priority = priority; }
        if let Some(enabled) = input.enabled {
            credential.enabled = enabled;
            if !enabled { credential.status = "disabled".to_string(); }
            else if credential.status == "disabled" { credential.status = "untested".to_string(); }
        }
        if let Some(secret) = input.replacement_secret.as_deref().map(str::trim).filter(|value| !value.is_empty()) {
            let last_four = secret.chars().rev().take(4).collect::<String>().chars().rev().collect::<String>();
            credential.last_four = last_four.clone();
            credential.masked_key = format!("••••••••{last_four}");
            credential.status = "untested".to_string();
            credential.last_error = None;
            credential.cooldown_until = None;
            credential.exhausted_until = None;
            credential.usage_checked_at = None;
        }
        credential.updated_at = now_ms();
        registry.updated_at = now_ms();
        persist_registry(&state.path, &registry)?;
    }
    Ok(state.snapshot())
}

#[tauri::command]
pub fn ai_provider_delete_credential(
    state: State<'_, AiProviderState>,
    credential_id: String,
) -> Result<AiProviderSnapshot, String> {
    delete_secret(&credential_id)?;
    {
        let mut registry = state.registry.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        registry.credentials.retain(|item| item.id != credential_id);
        if registry.active_credential_id.as_deref() == Some(credential_id.as_str()) {
            registry.active_credential_id = None;
        }
        registry.updated_at = now_ms();
        persist_registry(&state.path, &registry)?;
    }
    Ok(state.snapshot())
}

#[tauri::command]
pub fn ai_provider_reset_credential(
    state: State<'_, AiProviderState>,
    credential_id: String,
) -> Result<AiProviderSnapshot, String> {
    {
        let mut registry = state.registry.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let credential = registry.credentials.iter_mut().find(|item| item.id == credential_id)
            .ok_or_else(|| "AI credential not found.".to_string())?;
        credential.status = if credential.enabled { "untested".to_string() } else { "disabled".to_string() };
        credential.cooldown_until = None;
        credential.exhausted_until = None;
        credential.last_error = None;
        credential.consecutive_failures = 0;
        credential.updated_at = now_ms();
        registry.updated_at = now_ms();
        persist_registry(&state.path, &registry)?;
    }
    Ok(state.snapshot())
}

#[tauri::command]
pub fn ai_provider_update_routing(
    state: State<'_, AiProviderState>,
    routing: AiRoutingSettings,
) -> Result<AiProviderSnapshot, String> {
    if !(1.0..=50.0).contains(&routing.low_quota_warning_percent) {
        return Err("Low-quota warning must be between 1 and 50 percent.".to_string());
    }
    if !(10..=600).contains(&routing.request_timeout_seconds) {
        return Err("Request timeout must be between 10 and 600 seconds.".to_string());
    }
    if !(1..=50).contains(&routing.maximum_attempts) {
        return Err("Maximum attempts must be between 1 and 50.".to_string());
    }
    {
        let mut registry = state.registry.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        registry.routing = routing;
        registry.updated_at = now_ms();
        persist_registry(&state.path, &registry)?;
    }
    Ok(state.snapshot())
}

#[tauri::command]
pub async fn ai_provider_test(
    state: State<'_, AiProviderState>,
    provider_id: String,
    credential_id: Option<String>,
) -> Result<AiProviderTestResult, String> {
    let (provider, credential) = {
        let registry = state.registry.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let provider = registry.providers.iter().find(|item| item.id == provider_id)
            .cloned().ok_or_else(|| "AI provider not found.".to_string())?;
        let credential = match credential_id.as_deref() {
            Some(id) => Some(registry.credentials.iter().find(|item| item.id == id && item.provider_id == provider_id)
                .cloned().ok_or_else(|| "AI credential not found for this provider.".to_string())?),
            None => registry.credentials.iter().filter(|item| item.provider_id == provider_id && item.enabled)
                .min_by_key(|item| item.priority).cloned(),
        };
        if provider.requires_credential && credential.is_none() {
            return Err("This provider requires an API key.".to_string());
        }
        (provider, credential)
    };
    let secret = match credential.as_ref() {
        Some(item) => Some(read_secret(&item.id)?),
        None => None,
    };
    let mut result = test_provider_connection(&state.client, &provider, secret.as_deref()).await;
    result.credential_id = credential.as_ref().map(|item| item.id.clone());
    update_after_test(&state, &provider, credential.as_ref(), &result, true)?;
    Ok(result)
}

#[tauri::command]
pub async fn ai_provider_execute(
    state: State<'_, AiProviderState>,
    request: AiExecuteRequest,
) -> Result<AiExecuteResult, String> {
    if request.messages.is_empty() || request.messages.iter().all(|message| message.content.trim().is_empty()) {
        return Err("AI request has no message content.".to_string());
    }
    validate_image_attachments(request.images.as_deref())?;
    let mut required_capabilities = request.required_capabilities.clone().unwrap_or_else(default_text_capabilities);
    if request.images.as_ref().is_some_and(|images| !images.is_empty())
        && !required_capabilities.iter().any(|capability| capability == "vision")
    {
        required_capabilities.push("vision".to_string());
    }
    refresh_openrouter_usage_if_stale(&state).await;
    let (registry_snapshot, routing) = {
        let registry = state.registry.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        (registry.clone(), registry.routing.clone())
    };
    let allow_cross = request.allow_cross_provider_failover.unwrap_or(routing.cross_provider_failover);
    let candidates = build_candidates(
        &registry_snapshot,
        request.preferred_provider_id.as_deref(),
        allow_cross,
        routing.low_quota_warning_percent,
        &required_capabilities,
    );
    if candidates.is_empty() {
        return Err("No healthy AI provider/key is available. Add or enable a key in Settings → AI Providers.".to_string());
    }
    let usable_key_count = candidates.iter().filter(|candidate| candidate.credential.is_some()).count();
    let mut errors = Vec::new();
    let mut attempts = 0usize;
    let mut skipped_providers = HashSet::new();

    for candidate in candidates {
        if attempts >= routing.maximum_attempts { break; }
        if skipped_providers.contains(&candidate.provider.id) { continue; }
        attempts += 1;
        let secret = match candidate.credential.as_ref() {
            Some(credential) => match read_secret(&credential.id) {
                Ok(value) => Some(value),
                Err(error) => {
                    mark_credential_failure(&state, credential, FailureKind::Invalid, &error, None)?;
                    errors.push(format!("{} / {}: secure key could not be read", candidate.provider.label, credential.label));
                    continue;
                }
            },
            None => None,
        };
        let model = request.preferred_model.as_deref()
            .filter(|_| request.preferred_provider_id.as_deref() == Some(candidate.provider.id.as_str()))
            .unwrap_or(candidate.provider.default_model.as_str())
            .to_string();
        let response = execute_candidate(&state.client, &candidate.provider, secret.as_deref(), &model, &request, routing.request_timeout_seconds).await;
        match response {
            Ok(success) => {
                mark_success(&state, &candidate.provider, candidate.credential.as_ref())?;
                let mut warnings = Vec::new();
                if routing.warn_on_last_key && usable_key_count == 1 && candidate.credential.is_some() {
                    warnings.push("Desktop Buddy is using the last currently available API key. Add another key before this one reaches its limit.".to_string());
                }
                if let Some(credential) = candidate.credential.as_ref() {
                    if is_low_quota(credential, routing.low_quota_warning_percent) {
                        warnings.push(format!("{} is close to its configured/provider-reported limit.", credential.label));
                    }
                }
                return Ok(AiExecuteResult {
                    text: success.text,
                    provider_id: candidate.provider.id,
                    provider_label: candidate.provider.label,
                    model,
                    credential_id: candidate.credential.as_ref().map(|item| item.id.clone()),
                    credential_label: candidate.credential.as_ref().map(|item| item.label.clone()).unwrap_or_else(|| "No key required".to_string()),
                    warnings,
                    usage: success.usage,
                    attempts,
                });
            }
            Err(failure) => {
                if matches!(failure.kind, FailureKind::Provider | FailureKind::Network)
                    || (candidate.provider.kind == "openrouter" && failure.kind == FailureKind::RateLimited)
                {
                    mark_provider_credentials_cooling_down(
                        &state,
                        &candidate.provider.id,
                        &failure.public_message,
                        failure.retry_after_ms,
                    )?;
                } else if let Some(credential) = candidate.credential.as_ref() {
                    mark_credential_failure(&state, credential, failure.kind, &failure.public_message, failure.retry_after_ms)?;
                }
                if matches!(failure.kind, FailureKind::Request | FailureKind::Provider | FailureKind::Network)
                    || (candidate.provider.kind == "openrouter" && failure.kind == FailureKind::RateLimited)
                {
                    skipped_providers.insert(candidate.provider.id.clone());
                }
                errors.push(format!("{} / {}: {}", candidate.provider.label,
                    candidate.credential.as_ref().map(|item| item.label.as_str()).unwrap_or("no key"),
                    failure.public_message));
            }
        }
    }
    Err(format!("All compatible AI routes failed. {}", errors.join(" | ")))
}

#[derive(Clone)]
struct Candidate {
    provider: AiProviderConfig,
    credential: Option<AiCredentialMetadata>,
}

fn build_candidates(
    registry: &AiProviderRegistry,
    preferred: Option<&str>,
    allow_cross: bool,
    low_quota_threshold: f64,
    required_capabilities: &[String],
) -> Vec<Candidate> {
    let now = now_ms();
    let mut providers = registry.providers.iter()
        .filter(|provider| provider.enabled && required_capabilities.iter().all(|required| provider.capabilities.iter().any(|capability| capability == required)))
        .cloned().collect::<Vec<_>>();
    providers.sort_by_key(|provider| (if preferred == Some(provider.id.as_str()) { 0 } else { 1 }, provider.priority));
    if preferred.is_some() && !allow_cross {
        providers.retain(|provider| preferred == Some(provider.id.as_str()));
    }
    let mut result = Vec::new();
    for provider in providers {
        if provider.requires_credential {
            let mut credentials = registry.credentials.iter()
                .filter(|credential| credential.provider_id == provider.id && credential_usable(credential, now))
                .cloned().collect::<Vec<_>>();
            credentials.sort_by(|left, right| {
                is_low_quota(left, low_quota_threshold)
                    .cmp(&is_low_quota(right, low_quota_threshold))
                    .then_with(|| left.priority.cmp(&right.priority))
                    .then_with(|| left.created_at.cmp(&right.created_at))
            });
            result.extend(credentials.into_iter().map(|credential| Candidate { provider: provider.clone(), credential: Some(credential) }));
        } else {
            result.push(Candidate { provider, credential: None });
        }
    }

    // In automatic routing, preserve a nearly exhausted key by trying any
    // healthy compatible route first. An explicitly preferred provider remains
    // first, while its own healthier keys still precede low-quota keys.
    result.sort_by(|left, right| {
        let left_preferred = if preferred == Some(left.provider.id.as_str()) { 0 } else { 1 };
        let right_preferred = if preferred == Some(right.provider.id.as_str()) { 0 } else { 1 };
        let left_low = left.credential.as_ref().is_some_and(|credential| is_low_quota(credential, low_quota_threshold));
        let right_low = right.credential.as_ref().is_some_and(|credential| is_low_quota(credential, low_quota_threshold));
        let primary_order = if preferred.is_some() {
            left_preferred.cmp(&right_preferred)
                .then_with(|| left_low.cmp(&right_low))
        } else {
            left_low.cmp(&right_low)
        };
        primary_order
            .then_with(|| left.provider.priority.cmp(&right.provider.priority))
            .then_with(|| left.credential.as_ref().map(|credential| credential.priority).unwrap_or(0)
                .cmp(&right.credential.as_ref().map(|credential| credential.priority).unwrap_or(0)))
            .then_with(|| left.credential.as_ref().map(|credential| credential.created_at).unwrap_or(0)
                .cmp(&right.credential.as_ref().map(|credential| credential.created_at).unwrap_or(0)))
    });
    result
}

fn credential_usable(credential: &AiCredentialMetadata, now: u64) -> bool {
    if !credential.enabled || matches!(credential.status.as_str(), "invalid" | "revoked" | "disabled") { return false; }
    if credential.cooldown_until.is_some_and(|until| until > now) { return false; }
    if credential.exhausted_until.is_none() && credential.status == "exhausted" { return false; }
    if credential.exhausted_until.is_some_and(|until| until > now) { return false; }
    true
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum FailureKind { Invalid, RateLimited, Exhausted, Provider, Request, Network }

struct ProviderFailure {
    kind: FailureKind,
    public_message: String,
    retry_after_ms: Option<u64>,
}

struct ProviderSuccess {
    text: String,
    usage: Option<AiUsage>,
}

async fn execute_candidate(
    client: &Client,
    provider: &AiProviderConfig,
    secret: Option<&str>,
    model: &str,
    request: &AiExecuteRequest,
    timeout_seconds: u64,
) -> Result<ProviderSuccess, ProviderFailure> {
    let url = chat_url(provider, model);
    let mut builder = client.post(url).timeout(Duration::from_secs(timeout_seconds));
    builder = apply_auth(builder, provider, secret)?;
    let body = build_request_body(provider, model, request);
    let response = builder.json(&body).send().await.map_err(|error| ProviderFailure {
        kind: FailureKind::Network,
        public_message: sanitize_error(&format!("Network request failed: {error}"), secret),
        retry_after_ms: Some(PROVIDER_COOLDOWN_MS),
    })?;
    let status = response.status();
    let headers = response.headers().clone();
    let response_body = response.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(classify_http_failure(status, &headers, &response_body, secret));
    }
    let payload: Value = match serde_json::from_str(&response_body) {
        Ok(payload) => payload,
        Err(_) if provider.protocol == "simple-json" && !response_body.trim().is_empty() => {
            return Ok(ProviderSuccess { text: response_body.trim().to_string(), usage: None });
        }
        Err(_) => {
            return Err(ProviderFailure {
                kind: FailureKind::Provider,
                public_message: "Provider returned a successful response that was not valid JSON.".to_string(),
                retry_after_ms: Some(PROVIDER_COOLDOWN_MS),
            });
        }
    };
    let text = extract_response_text(provider, &payload).ok_or_else(|| ProviderFailure {
        kind: FailureKind::Provider,
        public_message: "Provider response did not contain readable text.".to_string(),
        retry_after_ms: Some(PROVIDER_COOLDOWN_MS),
    })?;
    Ok(ProviderSuccess { text, usage: extract_usage(provider, &payload) })
}

fn build_request_body(provider: &AiProviderConfig, model: &str, request: &AiExecuteRequest) -> Value {
    let temperature = request.temperature.unwrap_or(0.7);
    let max_tokens = request.max_output_tokens.unwrap_or(1024);
    let images = request.images.as_deref().unwrap_or(&[]);
    match provider.protocol.as_str() {
        "google-gemini" => {
            let system = request.messages.iter().filter(|message| message.role == "system")
                .map(|message| message.content.as_str()).collect::<Vec<_>>().join("\n\n");
            let non_system = request.messages.iter().filter(|message| message.role != "system").collect::<Vec<_>>();
            let last_user = non_system.iter().rposition(|message| message.role != "assistant");
            let contents = non_system.iter().enumerate().map(|(index, message)| {
                let mut parts = vec![json!({ "text": message.content.as_str() })];
                if Some(index) == last_user {
                    for image in images {
                        parts.push(json!({
                            "inlineData": {
                                "mimeType": image.media_type.as_str(),
                                "data": image.data_base64.as_str(),
                            }
                        }));
                    }
                }
                json!({
                    "role": if message.role == "assistant" { "model" } else { "user" },
                    "parts": parts,
                })
            }).collect::<Vec<_>>();
            let mut body = json!({
                "contents": contents,
                "generationConfig": { "temperature": temperature, "maxOutputTokens": max_tokens }
            });
            if !system.is_empty() { body["systemInstruction"] = json!({ "parts": [{ "text": system }] }); }
            body
        }
        "anthropic" => {
            let system = request.messages.iter().filter(|message| message.role == "system")
                .map(|message| message.content.as_str()).collect::<Vec<_>>().join("\n\n");
            let non_system = request.messages.iter().filter(|message| message.role != "system").collect::<Vec<_>>();
            let last_user = non_system.iter().rposition(|message| message.role != "assistant");
            let messages = non_system.iter().enumerate().map(|(index, message)| {
                let role = if message.role == "assistant" { "assistant" } else { "user" };
                if Some(index) == last_user && !images.is_empty() {
                    let mut content = images.iter().map(|image| json!({
                        "type": "image",
                        "source": {
                            "type": "base64",
                            "media_type": image.media_type.as_str(),
                            "data": image.data_base64.as_str(),
                        }
                    })).collect::<Vec<_>>();
                    content.push(json!({ "type": "text", "text": message.content.as_str() }));
                    json!({ "role": role, "content": content })
                } else {
                    json!({ "role": role, "content": message.content.as_str() })
                }
            }).collect::<Vec<_>>();
            json!({ "model": model, "system": system, "messages": messages, "max_tokens": max_tokens })
        }
        "simple-json" => {
            let prompt = request.messages.iter().map(|message| format!("{}: {}", message.role, message.content)).collect::<Vec<_>>().join("\n");
            json!({ "model": model, "prompt": prompt, "messages": request.messages, "images": images, "temperature": temperature, "max_tokens": max_tokens })
        }
        _ => {
            if images.is_empty() {
                json!({
                    "model": model,
                    "messages": request.messages,
                    "temperature": temperature,
                    "max_tokens": max_tokens,
                    "stream": false
                })
            } else {
                let last_user = request.messages.iter().rposition(|message| message.role == "user");
                let messages = request.messages.iter().enumerate().map(|(index, message)| {
                    if Some(index) == last_user {
                        let mut content = vec![json!({ "type": "text", "text": message.content.as_str() })];
                        for image in images {
                            content.push(json!({
                                "type": "image_url",
                                "image_url": {
                                    "url": format!("data:{};base64,{}", image.media_type.as_str(), image.data_base64.as_str()),
                                    "detail": image.detail.as_deref().unwrap_or("auto"),
                                }
                            }));
                        }
                        json!({ "role": message.role.as_str(), "content": content })
                    } else {
                        json!({ "role": message.role.as_str(), "content": message.content.as_str() })
                    }
                }).collect::<Vec<_>>();
                json!({
                    "model": model,
                    "messages": messages,
                    "temperature": temperature,
                    "max_tokens": max_tokens,
                    "stream": false
                })
            }
        }
    }
}

fn validate_image_attachments(images: Option<&[AiImageAttachment]>) -> Result<(), String> {
    let Some(images) = images else { return Ok(()); };
    if images.len() > 2 {
        return Err("AI requests may include at most two images.".to_string());
    }
    for image in images {
        if !matches!(image.media_type.as_str(), "image/png" | "image/jpeg") {
            return Err("Only PNG and JPEG AI image attachments are supported.".to_string());
        }
        if image.data_base64.trim().is_empty() || image.data_base64.len() > 10 * 1024 * 1024 {
            return Err("An AI image attachment was empty or exceeded the in-memory safety limit.".to_string());
        }
        if image.detail.as_deref().is_some_and(|detail| !matches!(detail, "auto" | "low" | "high")) {
            return Err("AI image detail must be auto, low, or high.".to_string());
        }
    }
    Ok(())
}

fn chat_url(provider: &AiProviderConfig, model: &str) -> String {
    let path = provider.chat_path.replace("{model}", model);
    join_url(&provider.base_url, &path)
}

fn apply_auth(
    builder: reqwest::RequestBuilder,
    provider: &AiProviderConfig,
    secret: Option<&str>,
) -> Result<reqwest::RequestBuilder, ProviderFailure> {
    if !provider.requires_credential || provider.auth_mode == "none" { return Ok(builder); }
    let secret = secret.ok_or_else(|| ProviderFailure {
        kind: FailureKind::Invalid,
        public_message: "Provider requires an API key, but no key was available.".to_string(),
        retry_after_ms: None,
    })?;
    match provider.auth_mode.as_str() {
        "bearer" => Ok(builder.bearer_auth(secret)),
        "x-goog-api-key" => Ok(builder.header("x-goog-api-key", secret)),
        "x-api-key" => Ok(builder.header("x-api-key", secret).header("anthropic-version", "2023-06-01")),
        "custom-header" => {
            let value = format!("{}{}", provider.auth_prefix, secret);
            let header_name = reqwest::header::HeaderName::from_bytes(provider.auth_header.as_bytes()).map_err(|_| ProviderFailure {
                kind: FailureKind::Request,
                public_message: "Custom provider authentication header name is invalid.".to_string(),
                retry_after_ms: None,
            })?;
            let header_value = reqwest::header::HeaderValue::from_str(&value).map_err(|_| ProviderFailure {
                kind: FailureKind::Request,
                public_message: "Custom provider authentication header value is invalid.".to_string(),
                retry_after_ms: None,
            })?;
            Ok(builder.header(header_name, header_value))
        }
        _ => Err(ProviderFailure {
            kind: FailureKind::Request,
            public_message: "Provider has an unsupported authentication mode.".to_string(),
            retry_after_ms: None,
        }),
    }
}

fn classify_http_failure(status: StatusCode, headers: &HeaderMap, body: &str, secret: Option<&str>) -> ProviderFailure {
    let lower = body.to_ascii_lowercase();
    let retry_after_ms = parse_retry_after_ms(headers);
    let kind = match status.as_u16() {
        401 | 403 => FailureKind::Invalid,
        402 => FailureKind::Exhausted,
        429 if lower.contains("quota") || lower.contains("credit") || lower.contains("billing") || lower.contains("resource_exhausted") => FailureKind::Exhausted,
        429 => FailureKind::RateLimited,
        500..=599 => FailureKind::Provider,
        400 | 404 | 405 | 409 | 422 => FailureKind::Request,
        _ => FailureKind::Provider,
    };
    let generic = match kind {
        FailureKind::Invalid => "The API key was rejected or lacks permission.",
        FailureKind::Exhausted => "The API key appears to have exhausted its quota or credits.",
        FailureKind::RateLimited => "The API key is temporarily rate limited.",
        FailureKind::Provider => "The AI provider is temporarily unavailable.",
        FailureKind::Request => "The provider rejected this model or request configuration.",
        FailureKind::Network => "The provider could not be reached.",
    };
    let detail = extract_error_message(body).unwrap_or_else(|| generic.to_string());
    ProviderFailure {
        kind,
        public_message: sanitize_error(&detail, secret),
        retry_after_ms: retry_after_ms.or_else(|| match kind {
            FailureKind::RateLimited => Some(DEFAULT_COOLDOWN_MS),
            FailureKind::Provider | FailureKind::Network => Some(PROVIDER_COOLDOWN_MS),
            _ => None,
        }),
    }
}

async fn test_provider_connection(client: &Client, provider: &AiProviderConfig, secret: Option<&str>) -> AiProviderTestResult {
    let credential_id = None;
    let result = if provider.kind == "openrouter" {
        test_get(client, provider, secret, "https://openrouter.ai/api/v1/key").await
    } else if !provider.health_path.trim().is_empty() {
        let url = join_url(&provider.base_url, &provider.health_path);
        test_get(client, provider, secret, &url).await
    } else {
        let request = AiExecuteRequest {
            messages: vec![AiMessage { role: "user".to_string(), content: "Reply only with OK".to_string() }],
            images: None,
            preferred_provider_id: Some(provider.id.clone()),
            preferred_model: None,
            required_capabilities: Some(vec!["text".to_string()]),
            temperature: Some(0.0),
            max_output_tokens: Some(8),
            allow_cross_provider_failover: Some(false),
        };
        execute_candidate(client, provider, secret, &provider.default_model, &request, 30).await.map(|_| Value::Null)
    };
    match result {
        Ok(payload) => {
            let (usage_limit, usage_remaining, usage_reset) = if provider.kind == "openrouter" {
                let data = payload.get("data").unwrap_or(&payload);
                (
                    data.get("limit").and_then(Value::as_f64),
                    data.get("limit_remaining").and_then(Value::as_f64),
                    data.get("limit_reset").and_then(Value::as_str).map(str::to_string),
                )
            } else { (None, None, None) };
            let exhausted = usage_remaining.is_some_and(|remaining| remaining <= 0.0);
            AiProviderTestResult {
                provider_id: provider.id.clone(),
                credential_id,
                ok: !exhausted,
                status: if exhausted { "exhausted".to_string() } else { "healthy".to_string() },
                detail: if exhausted {
                    "Provider accepted the key, but it reports no remaining credit.".to_string()
                } else {
                    "Provider connection succeeded.".to_string()
                },
                usage_limit,
                usage_remaining,
                usage_reset,
            }
        }
        Err(failure) => AiProviderTestResult {
            provider_id: provider.id.clone(), credential_id, ok: false,
            status: status_for_failure(failure.kind).to_string(), detail: failure.public_message,
            usage_limit: None, usage_remaining: None, usage_reset: None,
        },
    }
}

async fn test_get(client: &Client, provider: &AiProviderConfig, secret: Option<&str>, url: &str) -> Result<Value, ProviderFailure> {
    let builder = apply_auth(client.get(url).timeout(Duration::from_secs(30)), provider, secret)?;
    let response = builder.send().await.map_err(|error| ProviderFailure {
        kind: FailureKind::Network,
        public_message: sanitize_error(&format!("Network request failed: {error}"), secret),
        retry_after_ms: Some(PROVIDER_COOLDOWN_MS),
    })?;
    let status = response.status();
    let headers = response.headers().clone();
    let response_body = response.text().await.unwrap_or_default();
    if !status.is_success() { return Err(classify_http_failure(status, &headers, &response_body, secret)); }
    if response_body.trim().is_empty() { return Ok(Value::Null); }
    Ok(serde_json::from_str(&response_body).unwrap_or_else(|_| json!({ "raw": response_body })))
}

async fn refresh_openrouter_usage_if_stale(state: &AiProviderState) {
    let now = now_ms();
    let (provider, credentials) = {
        let registry = state.registry.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let provider = registry.providers.iter()
            .find(|provider| provider.id == "openrouter" && provider.enabled)
            .cloned();
        let credentials = registry.credentials.iter()
            .filter(|credential| {
                credential.provider_id == "openrouter"
                    && credential.enabled
                    && !matches!(credential.status.as_str(), "invalid" | "revoked" | "disabled")
                    && credential.usage_checked_at.map_or(true, |checked| now.saturating_sub(checked) >= USAGE_REFRESH_MS)
            })
            .cloned()
            .collect::<Vec<_>>();
        (provider, credentials)
    };
    let Some(provider) = provider else { return; };

    for credential in credentials {
        let secret = match read_secret(&credential.id) {
            Ok(secret) => secret,
            Err(error) => {
                let _ = mark_credential_failure(state, &credential, FailureKind::Invalid, &error, None);
                continue;
            }
        };
        let mut result = test_provider_connection(&state.client, &provider, Some(&secret)).await;
        result.credential_id = Some(credential.id.clone());
        if result.status == "rate-limited" || result.status == "cooling-down" {
            let _ = mark_provider_credentials_cooling_down(
                state,
                &provider.id,
                &result.detail,
                Some(DEFAULT_COOLDOWN_MS),
            );
            break;
        }
        let _ = update_after_test(state, &provider, Some(&credential), &result, false);
    }
}

fn update_after_test(
    state: &AiProviderState,
    provider: &AiProviderConfig,
    credential: Option<&AiCredentialMetadata>,
    result: &AiProviderTestResult,
    set_active: bool,
) -> Result<(), String> {
    let Some(credential) = credential else { return Ok(()); };
    let mut registry = state.registry.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some(item) = registry.credentials.iter_mut().find(|item| item.id == credential.id) {
        item.status = result.status.clone();
        item.last_error = if result.ok { None } else { Some(result.detail.clone()) };
        item.last_success_at = if result.ok { Some(now_ms()) } else { item.last_success_at };
        item.last_failure_at = if result.ok { item.last_failure_at } else { Some(now_ms()) };
        item.usage_limit = result.usage_limit;
        item.usage_remaining = result.usage_remaining;
        item.usage_reset = result.usage_reset.clone();
        item.usage_checked_at = Some(now_ms());
        item.cooldown_until = if result.status == "rate-limited" || result.status == "cooling-down" {
            Some(now_ms().saturating_add(DEFAULT_COOLDOWN_MS))
        } else {
            None
        };
        item.consecutive_failures = if result.ok { 0 } else { item.consecutive_failures.saturating_add(1) };
        item.updated_at = now_ms();
    }
    if result.ok && set_active {
        registry.active_provider_id = Some(provider.id.clone());
        registry.active_credential_id = Some(credential.id.clone());
    }
    registry.updated_at = now_ms();
    persist_registry(&state.path, &registry)
}

fn mark_success(state: &AiProviderState, provider: &AiProviderConfig, credential: Option<&AiCredentialMetadata>) -> Result<(), String> {
    let mut registry = state.registry.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    registry.active_provider_id = Some(provider.id.clone());
    registry.active_credential_id = credential.map(|item| item.id.clone());
    if let Some(credential) = credential {
        if let Some(item) = registry.credentials.iter_mut().find(|item| item.id == credential.id) {
            item.status = "healthy".to_string();
            item.last_success_at = Some(now_ms());
            item.last_error = None;
            item.cooldown_until = None;
            item.consecutive_failures = 0;
            item.updated_at = now_ms();
        }
    }
    registry.updated_at = now_ms();
    persist_registry(&state.path, &registry)
}

fn mark_credential_failure(
    state: &AiProviderState,
    credential: &AiCredentialMetadata,
    kind: FailureKind,
    message: &str,
    retry_after_ms: Option<u64>,
) -> Result<(), String> {
    let now = now_ms();
    let mut registry = state.registry.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some(item) = registry.credentials.iter_mut().find(|item| item.id == credential.id) {
        item.status = status_for_failure(kind).to_string();
        item.last_failure_at = Some(now);
        item.last_error = Some(message.to_string());
        item.consecutive_failures = item.consecutive_failures.saturating_add(1);
        item.cooldown_until = match kind {
            FailureKind::RateLimited | FailureKind::Provider | FailureKind::Network => Some(now.saturating_add(retry_after_ms.unwrap_or(DEFAULT_COOLDOWN_MS))),
            _ => None,
        };
        item.exhausted_until = if kind == FailureKind::Exhausted { None } else { item.exhausted_until };
        item.updated_at = now;
    }
    registry.updated_at = now;
    persist_registry(&state.path, &registry)
}

fn mark_provider_credentials_cooling_down(
    state: &AiProviderState,
    provider_id: &str,
    message: &str,
    retry_after_ms: Option<u64>,
) -> Result<(), String> {
    let now = now_ms();
    let cooldown_until = now.saturating_add(retry_after_ms.unwrap_or(PROVIDER_COOLDOWN_MS));
    let mut registry = state.registry.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    for item in registry.credentials.iter_mut().filter(|item| item.provider_id == provider_id) {
        item.status = "cooling-down".to_string();
        item.last_failure_at = Some(now);
        item.last_error = Some(message.to_string());
        item.consecutive_failures = item.consecutive_failures.saturating_add(1);
        item.cooldown_until = Some(cooldown_until);
        item.updated_at = now;
    }
    registry.updated_at = now;
    persist_registry(&state.path, &registry)
}

fn status_for_failure(kind: FailureKind) -> &'static str {
    match kind {
        FailureKind::Invalid => "invalid",
        FailureKind::RateLimited => "rate-limited",
        FailureKind::Exhausted => "exhausted",
        FailureKind::Provider | FailureKind::Network => "cooling-down",
        FailureKind::Request => "configuration-error",
    }
}

fn extract_response_text(provider: &AiProviderConfig, payload: &Value) -> Option<String> {
    match provider.protocol.as_str() {
        "google-gemini" => payload.pointer("/candidates/0/content/parts").and_then(Value::as_array)
            .map(|parts| parts.iter().filter_map(|part| part.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join(""))
            .filter(|text| !text.trim().is_empty()),
        "anthropic" => payload.get("content").and_then(Value::as_array)
            .map(|parts| parts.iter().filter_map(|part| part.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join(""))
            .filter(|text| !text.trim().is_empty()),
        "simple-json" => extract_simple_text(payload),
        _ => extract_openai_text(payload),
    }
}

fn extract_openai_text(payload: &Value) -> Option<String> {
    let content = payload.pointer("/choices/0/message/content")?;
    if let Some(text) = content.as_str() { return Some(text.to_string()); }
    content.as_array().map(|parts| parts.iter().filter_map(|part| {
        part.get("text").and_then(Value::as_str)
            .or_else(|| part.get("content").and_then(Value::as_str))
    }).collect::<Vec<_>>().join(""))
}

fn extract_simple_text(payload: &Value) -> Option<String> {
    for pointer in ["/response", "/text", "/answer", "/output", "/output_text", "/message/content", "/message"] {
        if let Some(text) = payload.pointer(pointer).and_then(Value::as_str).filter(|text| !text.trim().is_empty()) {
            return Some(text.to_string());
        }
    }
    extract_openai_text(payload)
}

fn extract_usage(provider: &AiProviderConfig, payload: &Value) -> Option<AiUsage> {
    if provider.protocol == "google-gemini" {
        let usage = payload.get("usageMetadata")?;
        return Some(AiUsage {
            input_tokens: usage.get("promptTokenCount").and_then(Value::as_u64),
            output_tokens: usage.get("candidatesTokenCount").and_then(Value::as_u64),
            total_tokens: usage.get("totalTokenCount").and_then(Value::as_u64),
        });
    }
    let usage = payload.get("usage")?;
    Some(AiUsage {
        input_tokens: usage.get("prompt_tokens").or_else(|| usage.get("input_tokens")).and_then(Value::as_u64),
        output_tokens: usage.get("completion_tokens").or_else(|| usage.get("output_tokens")).and_then(Value::as_u64),
        total_tokens: usage.get("total_tokens").and_then(Value::as_u64),
    })
}

fn extract_error_message(response_body: &str) -> Option<String> {
    let payload: Value = serde_json::from_str(response_body).ok()?;
    payload.pointer("/error/message").and_then(Value::as_str)
        .or_else(|| payload.pointer("/error/status").and_then(Value::as_str))
        .or_else(|| payload.get("message").and_then(Value::as_str))
        .map(|text| text.chars().take(600).collect())
}

fn parse_retry_after_ms(headers: &HeaderMap) -> Option<u64> {
    let seconds = headers.get("retry-after")?.to_str().ok()?.parse::<u64>().ok()?;
    Some(seconds.saturating_mul(1_000))
}

fn is_low_quota(credential: &AiCredentialMetadata, threshold_percent: f64) -> bool {
    match (credential.usage_limit, credential.usage_remaining) {
        (Some(limit), Some(remaining)) if limit > 0.0 => remaining / limit * 100.0 <= threshold_percent,
        _ => false,
    }
}

fn validate_provider(provider: &AiProviderConfig) -> Result<(), String> {
    if provider.label.trim().is_empty() { return Err("Provider label is required.".to_string()); }
    if !(provider.base_url.starts_with("https://") || provider.base_url.starts_with("http://127.0.0.1") || provider.base_url.starts_with("http://localhost")) {
        return Err("Provider base URL must use HTTPS, except localhost endpoints.".to_string());
    }
    if provider.chat_path.trim().is_empty() { return Err("Provider chat path is required.".to_string()); }
    if provider.default_model.trim().is_empty() { return Err("Provider default model is required.".to_string()); }
    if provider.capabilities.is_empty() { return Err("Provider must declare at least one capability.".to_string()); }
    if !matches!(provider.protocol.as_str(), "openai-compatible" | "google-gemini" | "anthropic" | "simple-json") {
        return Err("Unsupported provider protocol.".to_string());
    }
    Ok(())
}

fn store_secret(id: &str, secret: &str) -> Result<(), String> {
    let entry = Entry::new(KEYRING_SERVICE, id).map_err(|error| format!("Unable to access operating-system credential store: {error}"))?;
    entry.set_password(secret).map_err(|error| format!("Unable to save API key in operating-system credential store: {error}"))
}

fn read_secret(id: &str) -> Result<String, String> {
    let entry = Entry::new(KEYRING_SERVICE, id).map_err(|error| format!("Unable to access operating-system credential store: {error}"))?;
    entry.get_password().map_err(|error| format!("Unable to read API key from operating-system credential store: {error}"))
}

fn delete_secret(id: &str) -> Result<(), String> {
    let entry = Entry::new(KEYRING_SERVICE, id).map_err(|error| format!("Unable to access operating-system credential store: {error}"))?;
    match entry.delete_credential() {
        Ok(()) => Ok(()),
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(format!("Unable to remove API key from operating-system credential store: {error}")),
    }
}

fn persist_registry(path: &PathBuf, registry: &AiProviderRegistry) -> Result<(), String> {
    let registry_json = serde_json::to_string_pretty(registry).map_err(|error| format!("Unable to serialize AI provider registry: {error}"))?;
    let temporary = path.with_extension("json.tmp");
    fs::write(&temporary, registry_json).map_err(|error| format!("Unable to write AI provider registry: {error}"))?;
    if path.exists() { fs::remove_file(path).map_err(|error| format!("Unable to replace AI provider registry: {error}"))?; }
    fs::rename(&temporary, path).map_err(|error| format!("Unable to finalize AI provider registry: {error}"))
}

fn builtin_providers(now: u64) -> Vec<AiProviderConfig> {
    vec![
        provider("google-gemini", "google", "Google Gemini", 10, "https://generativelanguage.googleapis.com/v1beta", "/models/{model}:generateContent", "/models?pageSize=1", "gemini-2.5-flash", "google-gemini", "x-goog-api-key", now),
        provider("openrouter", "openrouter", "OpenRouter", 20, "https://openrouter.ai/api/v1", "/chat/completions", "/key", "openrouter/auto", "openai-compatible", "bearer", now),
        provider("openai", "openai", "OpenAI", 30, "https://api.openai.com/v1", "/chat/completions", "/models", "gpt-4.1-mini", "openai-compatible", "bearer", now),
        provider("anthropic", "anthropic", "Anthropic Claude", 40, "https://api.anthropic.com/v1", "/messages", "/models", "claude-sonnet-5", "anthropic", "x-api-key", now),
        provider("groq", "groq", "Groq", 50, "https://api.groq.com/openai/v1", "/chat/completions", "/models", "llama-3.3-70b-versatile", "openai-compatible", "bearer", now),
        provider("mistral", "mistral", "Mistral AI", 60, "https://api.mistral.ai/v1", "/chat/completions", "/models", "mistral-small-latest", "openai-compatible", "bearer", now),
    ]
}

fn provider(id: &str, kind: &str, label: &str, priority: i32, base_url: &str, chat_path: &str, health_path: &str, model: &str, protocol: &str, auth_mode: &str, now: u64) -> AiProviderConfig {
    AiProviderConfig {
        id: id.to_string(), kind: kind.to_string(), label: label.to_string(), enabled: true, priority,
        base_url: base_url.to_string(), chat_path: chat_path.to_string(), health_path: health_path.to_string(),
        default_model: model.to_string(), allowed_models: vec![model.to_string()], capabilities: default_text_capabilities(), protocol: protocol.to_string(),
        requires_credential: true, auth_mode: auth_mode.to_string(), auth_header: String::new(), auth_prefix: String::new(),
        builtin: true, created_at: now, updated_at: now,
    }
}

fn merge_builtin_providers(existing: &mut Vec<AiProviderConfig>) {
    let now = now_ms();
    for builtin in builtin_providers(now) {
        if !existing.iter().any(|provider| provider.id == builtin.id) { existing.push(builtin); }
    }
}

fn default_text_capabilities() -> Vec<String> {
    vec!["text".to_string()]
}

fn join_url(base: &str, path: &str) -> String {
    format!("{}/{}", base.trim_end_matches('/'), path.trim_start_matches('/'))
}

fn non_empty(value: String, fallback: &str) -> String {
    let trimmed = value.trim();
    if trimmed.is_empty() { fallback.to_string() } else { trimmed.to_string() }
}

fn sanitize_error(message: &str, secret: Option<&str>) -> String {
    let mut safe = message.chars().take(800).collect::<String>();
    if let Some(secret) = secret.filter(|secret| !secret.is_empty()) { safe = safe.replace(secret, "[REDACTED]"); }
    safe
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quota_error_is_exhausted() {
        let failure = classify_http_failure(StatusCode::TOO_MANY_REQUESTS, &HeaderMap::new(), r#"{"error":{"message":"RESOURCE_EXHAUSTED quota exceeded"}}"#, None);
        assert_eq!(failure.kind, FailureKind::Exhausted);
    }

    #[test]
    fn ordinary_429_is_rate_limited() {
        let failure = classify_http_failure(StatusCode::TOO_MANY_REQUESTS, &HeaderMap::new(), r#"{"error":{"message":"too many requests"}}"#, None);
        assert_eq!(failure.kind, FailureKind::RateLimited);
    }

    #[test]
    fn preferred_provider_is_first() {
        let mut registry = AiProviderRegistry::default();
        registry.credentials.push(AiCredentialMetadata {
            id: "google-key".into(), provider_id: "google-gemini".into(), label: "Google".into(), priority: 1,
            enabled: true, status: "healthy".into(), masked_key: "••••1234".into(), last_four: "1234".into(),
            cooldown_until: None, exhausted_until: None, last_success_at: None, last_failure_at: None, last_error: None,
            consecutive_failures: 0, usage_limit: None, usage_remaining: None, usage_reset: None, usage_checked_at: None, created_at: 0, updated_at: 0,
        });
        registry.credentials.push(AiCredentialMetadata {
            id: "or-key".into(), provider_id: "openrouter".into(), label: "OpenRouter".into(), priority: 1,
            enabled: true, status: "healthy".into(), masked_key: "••••5678".into(), last_four: "5678".into(),
            cooldown_until: None, exhausted_until: None, last_success_at: None, last_failure_at: None, last_error: None,
            consecutive_failures: 0, usage_limit: None, usage_remaining: None, usage_reset: None, usage_checked_at: None, created_at: 0, updated_at: 0,
        });
        let candidates = build_candidates(&registry, Some("openrouter"), true, 10.0, &["text".to_string()]);
        assert_eq!(candidates.first().map(|candidate| candidate.provider.id.as_str()), Some("openrouter"));
    }
    #[test]
    fn incompatible_capability_is_not_routed() {
        let mut registry = AiProviderRegistry::default();
        let mut provider = registry.providers.remove(0);
        provider.requires_credential = false;
        registry.providers = vec![provider];
        let candidates = build_candidates(&registry, None, true, 10.0, &["vision".to_string()]);
        assert!(candidates.is_empty());
    }

    #[test]
    fn low_quota_key_is_deprioritized() {
        let mut registry = AiProviderRegistry::default();
        registry.providers.retain(|provider| provider.id == "openrouter");
        registry.credentials.push(AiCredentialMetadata {
            id: "low".into(), provider_id: "openrouter".into(), label: "Low".into(), priority: 1,
            enabled: true, status: "healthy".into(), masked_key: "••••1111".into(), last_four: "1111".into(),
            cooldown_until: None, exhausted_until: None, last_success_at: None, last_failure_at: None, last_error: None,
            consecutive_failures: 0, usage_limit: Some(100.0), usage_remaining: Some(5.0), usage_reset: None, usage_checked_at: None, created_at: 0, updated_at: 0,
        });
        registry.credentials.push(AiCredentialMetadata {
            id: "healthy".into(), provider_id: "openrouter".into(), label: "Healthy".into(), priority: 2,
            enabled: true, status: "healthy".into(), masked_key: "••••2222".into(), last_four: "2222".into(),
            cooldown_until: None, exhausted_until: None, last_success_at: None, last_failure_at: None, last_error: None,
            consecutive_failures: 0, usage_limit: Some(100.0), usage_remaining: Some(80.0), usage_reset: None, usage_checked_at: None, created_at: 1, updated_at: 1,
        });
        let candidates = build_candidates(&registry, None, true, 10.0, &["text".to_string()]);
        assert_eq!(candidates.first().and_then(|candidate| candidate.credential.as_ref()).map(|credential| credential.id.as_str()), Some("healthy"));
    }

    #[test]
    fn automatic_route_preserves_low_quota_key_across_providers() {
        let mut registry = AiProviderRegistry::default();
        registry.providers.retain(|provider| provider.id == "google-gemini" || provider.id == "openrouter");
        registry.credentials.push(AiCredentialMetadata {
            id: "google-low".into(), provider_id: "google-gemini".into(), label: "Google low".into(), priority: 1,
            enabled: true, status: "healthy".into(), masked_key: "••••1111".into(), last_four: "1111".into(),
            cooldown_until: None, exhausted_until: None, last_success_at: None, last_failure_at: None, last_error: None,
            consecutive_failures: 0, usage_limit: Some(100.0), usage_remaining: Some(5.0), usage_reset: None, usage_checked_at: None, created_at: 0, updated_at: 0,
        });
        registry.credentials.push(AiCredentialMetadata {
            id: "openrouter-healthy".into(), provider_id: "openrouter".into(), label: "OpenRouter healthy".into(), priority: 1,
            enabled: true, status: "healthy".into(), masked_key: "••••2222".into(), last_four: "2222".into(),
            cooldown_until: None, exhausted_until: None, last_success_at: None, last_failure_at: None, last_error: None,
            consecutive_failures: 0, usage_limit: Some(100.0), usage_remaining: Some(80.0), usage_reset: None, usage_checked_at: None, created_at: 1, updated_at: 1,
        });
        let candidates = build_candidates(&registry, None, true, 10.0, &["text".to_string()]);
        assert_eq!(candidates.first().map(|candidate| candidate.provider.id.as_str()), Some("openrouter"));
    }

}
