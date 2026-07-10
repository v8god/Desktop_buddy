import { EchoAgentConnector } from "../connectors/EchoAgentConnector";
import { FunctionAgentConnector } from "../connectors/FunctionAgentConnector";
import { InMemoryAgentSecretStore } from "../config/AgentConfigurationBoundary";
import { createAgentSystem } from "../createAgentSystem";
import type { AgentStreamEvent } from "../models/AgentTypes";

export async function runAgentConnectorSelfTest(): Promise<{
  readonly events: readonly string[];
  readonly summary: string;
  readonly checks: readonly string[];
}> {
  const checks: string[] = [];
  const secrets = new InMemoryAgentSecretStore();
  const system = createAgentSystem(secrets);
  const echo = new EchoAgentConnector();
  system.register(echo);
  system.configuration.setConfiguration(echo.manifest.id, { prefix: "Phase Alpha" });

  let duplicateRejected = false;
  try { system.register(new EchoAgentConnector()); } catch { duplicateRejected = true; }
  assert(duplicateRejected, "Duplicate registry entry was not rejected.");
  checks.push("duplicate-registration");

  const health = await system.runtime.checkHealth(echo.manifest.id);
  assert(health.status === "healthy", "Echo connector health check failed.");
  const byCapability = system.runtime.registry.findByCapabilities(["text.echo"]);
  assert(byCapability.length === 1 && byCapability[0].manifest.id === echo.manifest.id, "Capability lookup failed.");
  checks.push("health-and-capabilities");

  const handle = system.runtime.start(echo.manifest.id, {
    input: "connector ready",
    requestedCapabilities: ["text.echo"],
  });
  const events: AgentStreamEvent[] = [];
  for await (const event of handle.events) events.push(event);
  const result = await handle.result;
  assert(result.status === "completed", "Echo run did not complete.");
  assert(result.summary === "Phase Alpha: connector ready", "Echo output was not normalized correctly.");
  assert(events[0]?.type === "accepted", "Runtime did not emit accepted first.");
  assert(events.some(event => event.type === "progress"), "Streaming progress event was not observed.");
  assert(events[events.length - 1]?.type === "completed", "Runtime did not emit completed last.");
  checks.push("normalized-stream");

  let missingCapabilityRejected = false;
  try {
    system.runtime.start(echo.manifest.id, { input: "x", requestedCapabilities: ["file.write"] });
  } catch {
    missingCapabilityRejected = true;
  }
  assert(missingCapabilityRejected, "Capability boundary accepted an unsupported capability.");
  checks.push("capability-boundary");

  const secured = new FunctionAgentConnector({
    id: "desktop-buddy.secret-check",
    label: "Scoped Secret Test Agent",
    version: "1.0.0",
    description: "Validates the scoped credential boundary.",
    executionMode: "in-process",
    isolation: "trusted-in-process",
    capabilities: [{ id: "secret.verify", label: "Verify secret", description: "Reads one declared secret." }],
    configuration: [{ key: "apiKey", label: "API key", type: "secret-reference", required: true }],
  }, async function* (_request, context) {
    const secret = await context.configuration.secrets.read("apiKey");
    yield {
      type: "completed",
      runId: context.runId,
      at: Date.now(),
      summary: secret === "scoped-token" ? "Scoped secret verified." : "Wrong secret.",
    };
  });
  system.register(secured);
  const unhealthy = await system.runtime.checkHealth(secured.manifest.id);
  assert(unhealthy.status === "misconfigured", "Missing required secret was not reported as misconfigured.");
  secrets.set("agent-secret:scoped-test", "scoped-token");
  system.configuration.setConfiguration(secured.manifest.id, {}, { apiKey: "agent-secret:scoped-test" });
  const securedHealth = await system.runtime.checkHealth(secured.manifest.id);
  assert(securedHealth.status === "healthy", "Configured secret agent did not become healthy.");
  const securedRun = system.runtime.start(secured.manifest.id, { input: null, requestedCapabilities: ["secret.verify"] });
  for await (const _event of securedRun.events) { /* consume */ }
  assert((await securedRun.result).summary === "Scoped secret verified.", "Scoped secret was not available to the declared field.");
  checks.push("scoped-secret-boundary");

  const slow = new FunctionAgentConnector({
    id: "desktop-buddy.slow-test",
    label: "Cancellation Test Agent",
    version: "1.0.0",
    description: "Validates cancellation and concurrency isolation.",
    executionMode: "in-process",
    isolation: "trusted-in-process",
    maximumConcurrency: 1,
    capabilities: [{
      id: "test.slow",
      label: "Slow test",
      description: "Waits until cancelled.",
      supportsCancellation: true,
      supportsStreaming: true,
    }],
  }, async function* (_request, context) {
    yield { type: "started", runId: context.runId, at: Date.now() };
    await cancellableDelay(500, context.signal);
    yield { type: "completed", runId: context.runId, at: Date.now(), summary: "Unexpected completion." };
  });
  system.register(slow);
  const slowRun = system.runtime.start(slow.manifest.id, { input: null, requestedCapabilities: ["test.slow"] });
  let busyRejected = false;
  try {
    system.runtime.start(slow.manifest.id, { input: null, requestedCapabilities: ["test.slow"] });
  } catch {
    busyRejected = true;
  }
  assert(busyRejected, "Connector concurrency boundary did not reject a second run.");
  globalThis.setTimeout(() => slowRun.cancel("Self-test cancellation."), 10);
  const slowEvents: AgentStreamEvent[] = [];
  for await (const event of slowRun.events) slowEvents.push(event);
  const slowResult = await slowRun.result;
  assert(slowResult.status === "cancelled", "Cancelled connector did not return cancelled status.");
  assert(slowEvents[slowEvents.length - 1]?.type === "cancelled", "Cancelled terminal event was not normalized.");
  checks.push("cancellation-and-concurrency");

  await system.unregister(echo.manifest.id);
  await system.unregister(secured.manifest.id);
  await system.unregister(slow.manifest.id);
  assert(system.runtime.registry.snapshot().agents.length === 0, "Agent unregister failed.");
  checks.push("unregister-and-dispose");

  return {
    events: events.map(event => event.type),
    summary: result.summary,
    checks,
  };
}

function cancellableDelay(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error("Cancelled."));
      return;
    }
    const timeout = globalThis.setTimeout(resolve, milliseconds);
    signal.addEventListener("abort", () => {
      globalThis.clearTimeout(timeout);
      reject(new Error("Cancelled."));
    }, { once: true });
  });
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
