import type {
  EmergencyStopState,
  NativeSecuritySnapshot,
  RestrictedProcessRequest,
  RestrictedProcessSnapshot,
  SecurityAuditEvent,
} from "../models/SecurityTypes";

export class NativeSecurityBridge {
  get available(): boolean {
    return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  }

  initialize(): Promise<NativeSecuritySnapshot> {
    return nativeInvoke<NativeSecuritySnapshot>("security_initialize");
  }

  appendAudit(event: SecurityAuditEvent): Promise<SecurityAuditEvent> {
    return nativeInvoke<SecurityAuditEvent>("security_append_audit", { input: event });
  }

  listAudit(limit = 500): Promise<readonly SecurityAuditEvent[]> {
    return nativeInvoke<SecurityAuditEvent[]>("security_list_audit", { limit });
  }

  clearAudit(): Promise<void> {
    return nativeInvoke("security_clear_audit");
  }

  getEmergencyStop(): Promise<EmergencyStopState> {
    return nativeInvoke<EmergencyStopState>("security_get_emergency_stop");
  }

  setEmergencyStop(engaged: boolean, reason: string | null, source: string): Promise<EmergencyStopState> {
    return nativeInvoke<EmergencyStopState>("security_set_emergency_stop", {
      input: { engaged, reason, source },
    });
  }

  pickFolder(initialDirectory: string | null = null): Promise<string | null> {
    return nativeInvoke<string | null>("security_pick_folder", { initialDirectory });
  }

  normalizeDomain(input: string): Promise<string> {
    return nativeInvoke<string>("security_normalize_domain", { input });
  }

  startProcess(input: RestrictedProcessRequest): Promise<RestrictedProcessSnapshot> {
    return nativeInvoke<RestrictedProcessSnapshot>("security_process_start", { input });
  }

  pollProcess(runId: string): Promise<RestrictedProcessSnapshot> {
    return nativeInvoke<RestrictedProcessSnapshot>("security_process_poll", { runId });
  }

  cancelProcess(runId: string): Promise<RestrictedProcessSnapshot> {
    return nativeInvoke<RestrictedProcessSnapshot>("security_process_cancel", { runId });
  }

  listProcesses(): Promise<readonly RestrictedProcessSnapshot[]> {
    return nativeInvoke<RestrictedProcessSnapshot[]>("security_process_list");
  }
}

async function nativeInvoke<T = void>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
    throw new Error("Native Desktop Buddy security is available only in the Tauri desktop build.");
  }
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(command, args);
}
