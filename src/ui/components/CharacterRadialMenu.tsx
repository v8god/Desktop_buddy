import type { CSSProperties } from "react";
import type { MemoryCaptureMode } from "../../services/preferences/BuddyPreferenceStore";

export type RadialActionId = "talk" | "voice" | "memory" | "tasks" | "personality" | "security" | "settings" | "companion";

interface CharacterRadialMenuProps {
  readonly open: boolean;
  readonly centerX: number;
  readonly centerY: number;
  readonly voiceEnabled: boolean;
  readonly memoryMode: MemoryCaptureMode;
  readonly activeAction: RadialActionId | null;
  readonly onAction: (action: RadialActionId) => void;
}

interface RadialItem {
  readonly id: RadialActionId;
  readonly label: string;
  readonly icon: string;
  readonly angleDegrees: number;
}

const LEGACY_RADIUS = 116;
const EXPANDED_RADIUS = 132;
const MAX_ITEMS_PER_RING = 8;
const RING_GAP = 88;

interface RadialPlacement {
  readonly angleDegrees: number;
  readonly radius: number;
}

function radialPlacement(
  index: number,
  totalItems: number,
  legacyAngleDegrees: number,
): RadialPlacement {
  if (totalItems <= 7) {
    return { angleDegrees: legacyAngleDegrees, radius: LEGACY_RADIUS };
  }

  const ringIndex = Math.floor(index / MAX_ITEMS_PER_RING);
  const ringStart = ringIndex * MAX_ITEMS_PER_RING;
  const itemsInRing = Math.min(MAX_ITEMS_PER_RING, totalItems - ringStart);
  const indexInRing = index - ringStart;

  return {
    angleDegrees: -90 + (indexInRing * 360) / itemsInRing,
    radius: EXPANDED_RADIUS + ringIndex * RING_GAP,
  };
}

export function CharacterRadialMenu({
  open,
  centerX,
  centerY,
  voiceEnabled,
  memoryMode,
  activeAction,
  onAction,
}: CharacterRadialMenuProps) {
  if (!open) return null;

  const items: readonly RadialItem[] = [
    { id: "talk", label: "Talk", icon: "◉", angleDegrees: -90 },
    {
      id: "voice",
      label: voiceEnabled ? "Mute voice" : "Enable voice",
      icon: voiceEnabled ? "♪" : "×",
      angleDegrees: -39,
    },
    { id: "settings", label: "Settings", icon: "⚙", angleDegrees: 13 },
    { id: "personality", label: "Personality", icon: "✦", angleDegrees: 64 },
    { id: "security", label: "Security", icon: "▣", angleDegrees: 116 },
    { id: "tasks", label: "AI activity", icon: "✓", angleDegrees: 167 },
    {
      id: "memory",
      label: memoryMode === "private" ? "Resume memory" : "Private mode",
      icon: memoryMode === "private" ? "◇" : "◆",
      angleDegrees: 219,
    },
    { id: "companion", label: "Companion", icon: "☼", angleDegrees: 244 },
  ];

  return (
    <div
      className="character-radial-menu"
      style={{ left: centerX, top: centerY }}
      role="menu"
      aria-label="Desktop Buddy controls"
      onPointerDown={event => event.stopPropagation()}
      onContextMenu={event => event.preventDefault()}
    >
      <div className="radial-menu-core" aria-hidden="true">•••</div>
      {items.map((item, index) => {
        const placement = radialPlacement(index, items.length, item.angleDegrees);
      const angle = (placement.angleDegrees * Math.PI) / 180;
      const style = {
        "--radial-x": `${Math.cos(angle) * placement.radius}px`,
        "--radial-y": `${Math.sin(angle) * placement.radius}px`,
          "--radial-delay": `${index * 35}ms`,
        } as CSSProperties;

        return (
          <button
            type="button"
            role="menuitem"
            key={item.id}
            className={`radial-menu-button ${activeAction === item.id ? "active" : ""}`}
            style={style}
            onClick={() => onAction(item.id)}
            aria-label={item.label}
            title={item.label}
          >
            <span className="radial-menu-icon" aria-hidden="true">{item.icon}</span>
            <span className="radial-menu-label">{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
