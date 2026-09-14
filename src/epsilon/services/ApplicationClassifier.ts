import type { ApplicationType } from "../models/CompanionTypes";

const GROUPS: ReadonlyArray<readonly [ApplicationType, readonly RegExp[]]> = [
  ["code", [/code(?:\.exe)?$/i, /devenv/i, /idea64/i, /pycharm/i, /webstorm/i, /sublime_text/i, /notepad\+\+/i]],
  ["browser", [/chrome/i, /msedge/i, /firefox/i, /brave/i, /opera/i, /vivaldi/i]],
  ["design", [/photoshop/i, /illustrator/i, /figma/i, /blender/i, /krita/i, /gimp/i, /afterfx/i, /premiere/i]],
  ["terminal", [/cmd(?:\.exe)?$/i, /powershell/i, /pwsh/i, /windowsterminal/i, /bash/i, /wsl/i]],
  ["office", [/winword/i, /excel/i, /powerpnt/i, /onenote/i, /libreoffice/i]],
  ["files", [/explorer(?:\.exe)?$/i]],
  ["communication", [/discord/i, /slack/i, /teams/i, /telegram/i, /whatsapp/i, /zoom/i]],
  ["media", [/spotify/i, /vlc/i, /wmplayer/i, /obs64/i]],
  ["game", [/steam/i, /epicgameslauncher/i, /riotclient/i, /minecraft/i]],
  ["system", [/taskmgr/i, /control/i, /settings/i]],
];

export function classifyApplication(application: string | null): ApplicationType {
  const value = application?.trim();
  if (!value) return "unknown";
  for (const [type, patterns] of GROUPS) {
    if (patterns.some(pattern => pattern.test(value))) return type;
  }
  return "other";
}
