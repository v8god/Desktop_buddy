import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const required = [
  "src-tauri/src/ai_provider.rs",
  "src/ai/models/AIProviderTypes.ts",
  "src/ai/services/AIProviderService.ts",
  "src/ai/agents/RoutedProviderVoiceAgent.ts",
  "src/ui/components/AIProviderPanel.tsx",
  "docs/PHASE_BETA_AI_PROVIDER.md",
];

let failed = false;
function check(condition, message) {
  if (condition) console.log(`PASS  ${message}`);
  else {
    console.error(`FAIL  ${message}`);
    failed = true;
  }
}

for (const file of required) check(existsSync(resolve(root, file)), `${file} exists`);

const cargo = readFileSync(resolve(root, "src-tauri/Cargo.toml"), "utf8");
const rust = readFileSync(resolve(root, "src-tauri/src/ai_provider.rs"), "utf8");
const lib = readFileSync(resolve(root, "src-tauri/src/lib.rs"), "utf8");
const service = readFileSync(resolve(root, "src/ai/services/AIProviderService.ts"), "utf8");
const panel = readFileSync(resolve(root, "src/ui/components/AIProviderPanel.tsx"), "utf8");

check(/keyring\s*=/.test(cargo), "OS credential-vault dependency is declared");
check(/reqwest\s*=/.test(cargo), "Rust HTTP client dependency is declared");
check(/store_secret\(&credential_id/.test(rust), "new secrets are stored through the keyring helper");
check(/masked_key/.test(rust) && /last_four/.test(rust), "frontend metadata is masked");
check(/sanitize_error/.test(rust), "provider errors redact active secrets");
check(/ai_provider_execute/.test(lib), "normalized execution command is registered");
check(/required_capabilities/.test(rust) && /provider\.capabilities/.test(rust), "routes are filtered by declared capabilities");
check(/refresh_openrouter_usage_if_stale/.test(rust) && /USAGE_REFRESH_MS/.test(rust), "OpenRouter quota metadata is refreshed with a cache");
check(/mark_provider_credentials_cooling_down/.test(rust), "provider-wide outages and global rate limits cool the provider pool");
check(/ai_provider_reset_credential/.test(lib), "credential cooldown reset command is registered");
check(/invoke<AIExecuteResult>\("ai_provider_execute"/.test(service), "frontend uses the Rust router");
check(/type="password"/.test(panel), "credential entry fields are masked");
check(!/sk-[A-Za-z0-9_-]{20,}/.test(rust + service + panel), "no obvious OpenAI-style key is hardcoded in Phase Beta files");
check(!/AIza[A-Za-z0-9_-]{20,}/.test(rust + service + panel), "no obvious Google-style key is hardcoded in Phase Beta files");

if (failed) process.exit(1);
console.log("\nPhase Beta static validation passed. Continue with npm run build and cargo check.");
