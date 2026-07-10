import type { AgentConnectorRuntime } from "../runtime/AgentConnectorRuntime";
import type { AgentPlanStep, AgentRouteCandidate, AgentRouteDecision } from "./AgentPlanningTypes";

const HEALTH_SCORE: Readonly<Record<string, number>> = {
  healthy: 60,
  degraded: 25,
  unknown: 10,
  unavailable: -1_000,
  misconfigured: -1_000,
};

/** Selects a connector using declared capabilities, health and current load. */
export class AgentCapabilityRouter {
  constructor(private readonly runtime: AgentConnectorRuntime) {}

  route(step: AgentPlanStep, excludedAgentIds: readonly string[] = []): AgentRouteDecision {
    const excluded = new Set(excludedAgentIds);
    const rejectionReasons: string[] = [];
    const active = this.runtime.snapshot().activeRuns;
    const candidates: AgentRouteCandidate[] = [];

    for (const connector of this.runtime.registry.list()) {
      const manifest = connector.manifest;
      if (excluded.has(manifest.id)) continue;
      const available = new Set(manifest.capabilities.map(capability => capability.id));
      const missing = step.requiredCapabilities.filter(capability => !available.has(capability));
      if (missing.length > 0) {
        rejectionReasons.push(`${manifest.id}: missing ${missing.join(", ")}`);
        continue;
      }

      const health = this.runtime.registry.getHealth(manifest.id)?.status ?? "unknown";
      const healthScore = HEALTH_SCORE[health] ?? 0;
      if (healthScore < 0) {
        rejectionReasons.push(`${manifest.id}: ${health}`);
        continue;
      }

      const activeCount = active.filter(run => run.agentId === manifest.id).length;
      const maximumConcurrency = Math.max(1, manifest.maximumConcurrency ?? 1);
      if (activeCount >= maximumConcurrency) {
        rejectionReasons.push(`${manifest.id}: busy ${activeCount}/${maximumConcurrency}`);
        continue;
      }

      const reasons: string[] = [
        `capabilities:${step.requiredCapabilities.join("+") || "none"}`,
        `health:${health}`,
        `load:${activeCount}/${maximumConcurrency}`,
      ];
      let score = 100 + healthScore - activeCount * 18;
      if (step.preferredAgentId === manifest.id) {
        score += 80;
        reasons.push("preferred-agent");
      }
      if (manifest.capabilities.some(capability => capability.supportsStreaming)) {
        score += 4;
        reasons.push("streaming");
      }
      if (manifest.capabilities.some(capability => capability.supportsCancellation)) {
        score += 4;
        reasons.push("cancellable");
      }
      candidates.push({ agentId: manifest.id, score, reasons });
    }

    candidates.sort((left, right) => right.score - left.score || left.agentId.localeCompare(right.agentId));
    return {
      requiredCapabilities: [...step.requiredCapabilities],
      candidates,
      selectedAgentId: candidates[0]?.agentId ?? null,
      rejectionReasons,
    };
  }
}
