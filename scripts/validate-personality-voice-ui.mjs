import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const paths = {
  radial: "src/ui/components/CharacterRadialMenu.tsx",
  panel: "src/ui/components/CharacterQuickPanel.tsx",
  personality: "src/ui/components/PersonalityPanel.tsx",
  prop: "src/characters/live2d/Live2DPropLayer.ts",
  runtime: "src/characters/live2d/Live2DCharacterRuntime.ts",
  manifest: "src/characters/types/CharacterManifest.ts",
  overlay: "src/ui/pages/DesktopBuddyOverlay.tsx",
  css: "src/index.css",
  sourceMap: "docs/PROJECT_SOURCE_MAP.md",
  dependencyMap: "docs/FUTURE_PHASE_DEPENDENCY_MAP.md",
  snapshot: "SOURCE_SNAPSHOT_MANIFEST.json",
};

let failed = false;
const source = {};
function check(label, condition) {
  if (condition) console.log(`PASS  ${label}`);
  else { console.error(`FAIL  ${label}`); failed = true; }
}
for (const [key, relative] of Object.entries(paths)) {
  const path = join(root, relative);
  check(`${relative} exists`, existsSync(path));
  source[key] = existsSync(path) ? readFileSync(path, "utf8") : "";
}

check("radial action type includes personality", source.radial.includes('"personality"') && source.radial.includes('"settings"'));
check("radial menu renders a Personality item", source.radial.includes('id: "personality"') && source.radial.includes('label: "Personality"'));
check("radial actions include the seven current control positions", [-90, -39, 13, 64, 116, 167, 219].every(angle => source.radial.includes(`angleDegrees: ${angle}`)));
check("Personality has its own panel branch", source.panel.includes('action === "personality"') && source.panel.includes('quick-personality'));
check("Settings no longer embeds PersonalityPanel", !/action === "settings"[\s\S]{0,180}<PersonalityPanel/u.test(source.panel));
check("panel title supports Personality", source.panel.includes('case "personality": return "Personality"'));
check("system rules remain one per line", source.personality.includes('System rules, one per line') && source.personality.includes('systemRules.join("\\n")'));
check("character mount supports top headroom", source.manifest.includes('topHeadroom?: number'));
check("overlay reserves compact headroom", source.overlay.includes('topHeadroom: 42'));
check("voice indicator uses five-pixel gap", source.prop.includes('const VOICE_INDICATOR_GAP = 5;'));
check("original indicator scale range is restored", source.prop.includes('clamp(bounds.width / 460, 0.78, 1.08)'));
check("runtime recalculates headroom on mount and resize", source.runtime.includes('recalculateViewportLayout') && source.runtime.includes('contentHeight = Math.max(1, height - headroom)'));
check("voice indicator is positioned above model bounds", source.prop.includes('bounds.y - height - VOICE_INDICATOR_GAP'));
check("old face-covering placement is removed", !source.prop.includes('bounds.y + bounds.height * 0.13'));
check("voice indicator remains non-interactive", source.prop.includes('this.voiceIndicator.eventMode = "none"'));
check("source and future dependency maps are included", source.sourceMap.includes('Desktop Buddy Source Map') && source.dependencyMap.includes('Future Phase Dependency Map'));
check("snapshot manifest parses", (() => { try { JSON.parse(source.snapshot); return true; } catch { return false; } })());

if (failed) process.exit(1);
console.log("\nPersonality-tab and above-head voice-indicator validation passed.");
