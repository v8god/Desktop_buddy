import {
  cursorPosition,
  getCurrentWindow,
  type PhysicalPosition,
  type PhysicalSize,
  type Window as TauriWindow,
} from "@tauri-apps/api/window";
import { isTauriRuntime } from "../../app/window/DesktopWindowService";

const SAMPLE_INTERVAL_MS = 50;
const SMOOTHING = 0.22;
const NORMALIZATION_WIDTH_FACTOR = 0.85;
const NORMALIZATION_HEIGHT_FACTOR = 0.82;
const INITIAL_RETRY_DELAY_MS = 120;
const MAX_RETRY_DELAY_MS = 2_000;
const WARNING_THROTTLE_MS = 15_000;
const GEOMETRY_REFRESH_INTERVAL_MS = 2_500;

interface WindowGeometry {
  position: PhysicalPosition;
  size: PhysicalSize;
}

export interface GlobalCursorTrackerStatus {
  readonly running: boolean;
  readonly enabled: boolean;
  readonly available: boolean;
  readonly consecutiveFailures: number;
  readonly lastError: string | null;
}

/** Polls the desktop-level cursor so the character can follow the pointer even
 * when the pointer is over another application or another monitor.
 *
 * Tauri cursor reads are asynchronous and may reject briefly while the WebView
 * reloads, the native window is being recreated, or Windows temporarily fails
 * to provide the cursor position. Those failures are contained here so they do
 * not become unhandled promise rejections or permanently stop cursor-follow.
 */
export class GlobalCursorTracker {
  private readonly appWindow: TauriWindow | null = isTauriRuntime()
    ? getCurrentWindow()
    : null;
  private geometry: WindowGeometry | null = null;
  private timerId: number | null = null;
  private unlistenMoved: (() => void) | null = null;
  private unlistenResized: (() => void) | null = null;
  private unlistenBrowserMouse: (() => void) | null = null;
  private started = false;
  private disposed = false;
  private enabled = true;
  private sampling = false;
  private generation = 0;
  private smoothedX = 0;
  private smoothedY = 0;
  private consecutiveFailures = 0;
  private retryAfter = 0;
  private lastWarningAt = 0;
  private lastGeometryRefreshAt = 0;
  private lastError: string | null = null;

  private readonly handlePageExit = () => {
    // Mark the tracker as disposed before Tauri removes the WebView callback
    // table. An already-running native request cannot be cancelled, but its
    // result is ignored and no JavaScript rejection escapes.
    this.dispose();
  };

  constructor(private readonly onTarget: (x: number, y: number) => void) {}

  getStatus(): GlobalCursorTrackerStatus {
    return {
      running: this.started,
      enabled: this.enabled,
      available: this.appWindow !== null || typeof window !== "undefined",
      consecutiveFailures: this.consecutiveFailures,
      lastError: this.lastError,
    };
  }

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    this.disposed = false;
    const generation = ++this.generation;

    window.addEventListener("pagehide", this.handlePageExit);
    window.addEventListener("beforeunload", this.handlePageExit);

    if (!this.appWindow) {
      const listener = (event: MouseEvent) => {
        if (!this.enabled || this.disposed || generation !== this.generation) return;
        const x = (event.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
        const y = -((event.clientY / Math.max(1, window.innerHeight)) * 2 - 1);
        this.pushTarget(x, y);
      };
      window.addEventListener("mousemove", listener);
      this.unlistenBrowserMouse = () => window.removeEventListener("mousemove", listener);
      return;
    }

    // Initial geometry/listener failures are recoverable. The polling loop
    // refreshes geometry periodically, so cursor-follow can heal without a
    // page restart.
    try {
      await this.refreshGeometry();
      this.markSuccess();
    } catch (caught) {
      this.handleFailure(caught, "initial window geometry");
    }

    if (this.disposed || generation !== this.generation) return;

    try {
      this.unlistenMoved = await this.appWindow.onMoved(({ payload }) => {
        if (this.disposed || generation !== this.generation || !this.geometry) return;
        this.geometry = { ...this.geometry, position: payload };
      });
    } catch (caught) {
      this.handleFailure(caught, "window-move listener");
    }

    try {
      this.unlistenResized = await this.appWindow.onResized(({ payload }) => {
        if (this.disposed || generation !== this.generation || !this.geometry) return;
        this.geometry = { ...this.geometry, size: payload };
      });
    } catch (caught) {
      this.handleFailure(caught, "window-resize listener");
    }

    if (this.disposed || generation !== this.generation) return;
    this.timerId = window.setInterval(() => {
      // sample() contains its own error boundary. Keeping this call detached is
      // safe and prevents one native failure from terminating the polling loop.
      void this.sample(generation);
    }, SAMPLE_INTERVAL_MS);
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.smoothedX = 0;
      this.smoothedY = 0;
      this.onTarget(0, 0);
      return;
    }
    this.retryAfter = 0;
  }

  dispose(): void {
    if (this.disposed && !this.started) return;
    this.disposed = true;
    this.started = false;
    this.generation += 1;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    this.unlistenMoved?.();
    this.unlistenResized?.();
    this.unlistenBrowserMouse?.();
    this.unlistenMoved = null;
    this.unlistenResized = null;
    this.unlistenBrowserMouse = null;
    this.sampling = false;
    window.removeEventListener("pagehide", this.handlePageExit);
    window.removeEventListener("beforeunload", this.handlePageExit);
  }

  private async sample(generation: number): Promise<void> {
    if (
      !this.enabled
      || this.disposed
      || generation !== this.generation
      || this.sampling
      || performance.now() < this.retryAfter
    ) return;

    this.sampling = true;
    try {
      const now = performance.now();
      if (!this.geometry || now - this.lastGeometryRefreshAt >= GEOMETRY_REFRESH_INTERVAL_MS) {
        await this.refreshGeometry();
      }
      if (!this.geometry || this.disposed || generation !== this.generation || !this.enabled) return;

      const pointer = await cursorPosition();
      if (this.disposed || generation !== this.generation || !this.enabled) return;

      const centerX = this.geometry.position.x + this.geometry.size.width / 2;
      const centerY = this.geometry.position.y + this.geometry.size.height * 0.42;
      const x = (pointer.x - centerX) /
        Math.max(1, this.geometry.size.width * NORMALIZATION_WIDTH_FACTOR);
      const y = -(pointer.y - centerY) /
        Math.max(1, this.geometry.size.height * NORMALIZATION_HEIGHT_FACTOR);
      this.pushTarget(x, y);
      this.markSuccess();
    } catch (caught) {
      if (!this.disposed && generation === this.generation) {
        this.handleFailure(caught, "cursor position");
      }
    } finally {
      if (generation === this.generation) this.sampling = false;
    }
  }

  private pushTarget(x: number, y: number): void {
    const targetX = clamp(x, -1, 1);
    const targetY = clamp(y, -1, 1);
    this.smoothedX += (targetX - this.smoothedX) * SMOOTHING;
    this.smoothedY += (targetY - this.smoothedY) * SMOOTHING;
    this.onTarget(this.smoothedX, this.smoothedY);
  }

  private async refreshGeometry(): Promise<void> {
    if (!this.appWindow) return;
    const [position, size] = await Promise.all([
      this.appWindow.outerPosition(),
      this.appWindow.outerSize(),
    ]);
    this.geometry = { position, size };
    this.lastGeometryRefreshAt = performance.now();
  }

  private markSuccess(): void {
    if (this.consecutiveFailures > 0 && import.meta.env.DEV) {
      console.debug("Desktop Buddy cursor tracking recovered.");
    }
    this.consecutiveFailures = 0;
    this.retryAfter = 0;
    this.lastError = null;
  }

  private handleFailure(caught: unknown, operation: string): void {
    const message = conciseError(caught);
    this.lastError = message;
    this.consecutiveFailures += 1;
    const exponent = Math.min(5, Math.max(0, this.consecutiveFailures - 1));
    const delay = Math.min(MAX_RETRY_DELAY_MS, INITIAL_RETRY_DELAY_MS * 2 ** exponent);
    this.retryAfter = performance.now() + delay;

    // Force a fresh geometry read after repeated failures in case Windows moved
    // or recreated the transparent overlay window.
    if (this.consecutiveFailures % 3 === 0) this.geometry = null;

    const now = Date.now();
    if (import.meta.env.DEV && now - this.lastWarningAt >= WARNING_THROTTLE_MS) {
      this.lastWarningAt = now;
      console.debug(
        `Desktop Buddy ${operation} temporarily unavailable; retrying automatically in ${delay} ms.`,
        message,
      );
    }
  }
}

export function cursorRetryDelayMs(consecutiveFailures: number): number {
  const exponent = Math.min(5, Math.max(0, Math.floor(consecutiveFailures) - 1));
  return Math.min(MAX_RETRY_DELAY_MS, INITIAL_RETRY_DELAY_MS * 2 ** exponent);
}

function conciseError(caught: unknown): string {
  if (caught instanceof Error) return caught.message;
  if (typeof caught === "string") return caught;
  try {
    return JSON.stringify(caught);
  } catch {
    return "Unknown cursor tracking error";
  }
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}
