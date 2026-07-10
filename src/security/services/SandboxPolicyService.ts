import type { SandboxEvaluation, SandboxExecutionRequest } from "../models/SecurityTypes";
import type { SecurityAuditService } from "./SecurityAuditService";

const DEFAULT_EXECUTABLES = new Set([
  "node", "node.exe", "npm", "npm.cmd", "npx", "npx.cmd",
  "python", "python.exe", "python3", "python3.exe",
  "git", "git.exe", "cargo", "cargo.exe", "rustc", "rustc.exe",
]);
const SENSITIVE_ENVIRONMENT = /^(?:AWS_|AZURE_|GOOGLE_|OPENAI_|ANTHROPIC_|GITHUB_TOKEN|NPM_TOKEN|.*(?:SECRET|TOKEN|PASSWORD|PRIVATE_KEY|API_KEY).*)/iu;

export class SandboxPolicyService {
  constructor(private readonly audit?: SecurityAuditService) {}

  evaluate(request: SandboxExecutionRequest): SandboxEvaluation {
    const executable = normalizeExecutable(request.executable);
    const reasons: string[] = [];
    if (!executable) reasons.push("Executable is missing.");
    if (request.useShell) reasons.push("Shell interpolation is disabled; use an executable plus an argument array.");
    if (!DEFAULT_EXECUTABLES.has(executable)) reasons.push(`Executable ${executable || "(empty)"} is not in the safe adapter allowlist.`);
    if (request.args.some(argument => containsShellOperators(argument))) reasons.push("Arguments contain shell control operators.");
    if (request.environmentKeys.some(key => SENSITIVE_ENVIRONMENT.test(key))) reasons.push("Sensitive environment-variable access is not allowed.");

    const allowedPaths = request.allowedPaths.map(normalizePath).filter(Boolean);
    const cwd = request.cwd ? normalizePath(request.cwd) : null;
    if (cwd && !allowedPaths.some(path => pathCovers(path, cwd))) reasons.push("Working directory is outside the approved path scope.");
    if (request.timeoutMs < 1_000 || request.timeoutMs > 30 * 60_000) reasons.push("Timeout must be between 1 second and 30 minutes.");

    const evaluation: SandboxEvaluation = {
      allowed: reasons.length === 0,
      reasons,
      normalizedExecutable: executable,
      normalizedCwd: cwd,
      timeoutMs: Math.max(1_000, Math.min(30 * 60_000, Math.round(request.timeoutMs))),
    };
    this.audit?.record({
      category: "sandbox",
      action: "sandbox-execution-evaluated",
      outcome: evaluation.allowed ? "allowed" : "denied",
      detail: evaluation.allowed
        ? `Sandbox request allowed for ${executable}.`
        : `Sandbox request denied: ${reasons.join(" ")}`,
      metadata: {
        executable,
        cwd,
        allowedPaths,
        allowedDomains: request.allowedDomains,
        timeoutMs: evaluation.timeoutMs,
      },
    });
    return evaluation;
  }
}

function normalizeExecutable(value: string): string {
  return value.trim().split(/[\\/]/u).pop()?.toLocaleLowerCase() ?? "";
}

function normalizePath(value: string): string {
  return value.trim().replace(/\\/gu, "/").replace(/\/+$/gu, "").toLocaleLowerCase();
}

function pathCovers(granted: string, requested: string): boolean {
  return requested === granted || requested.startsWith(`${granted}/`);
}

function containsShellOperators(value: string): boolean {
  return /(?:&&|\|\||[|;<>`]|\$\(|%[A-Za-z_][A-Za-z0-9_]*%)/u.test(value);
}
