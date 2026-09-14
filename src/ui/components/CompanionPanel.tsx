import type { VoiceGenderHint } from "../../services/voice-manager/VoiceConversationTypes";
import {
  roleCatalogGender,
  roleOptionsForGender,
  resolveCompanionRole,
} from "../../epsilon/config/CompanionRoleCatalog";
import type {
  CompanionEngineSnapshot,
  CompanionEventType,
  CompanionPreferences,
} from "../../epsilon/models/CompanionTypes";

interface CompanionPanelProps {
  readonly snapshot: CompanionEngineSnapshot;
  readonly preferences: CompanionPreferences;
  readonly characterGender: VoiceGenderHint;
  readonly onChange: (preferences: CompanionPreferences) => void;
  readonly onTestEvent: (event: CompanionEventType) => void;
  readonly onCaptureScreen: () => Promise<void>;
  readonly onClearScreen: () => void;
}

const TEST_EVENTS: readonly CompanionEventType[] = [
  "battery-low",
  "laptop-unplugged",
  "wifi-disconnected",
  "long-idle",
  "typing-long",
  "midnight",
  "lunch-time",
  "compile-finished",
  "download-completed",
  "notification-received",
  "ambient-animation",
  "application-context",
  "screen-context",
  "spontaneous-comment",
];

export function CompanionPanel({
  snapshot,
  preferences,
  characterGender,
  onChange,
  onTestEvent,
  onCaptureScreen,
  onClearScreen,
}: CompanionPanelProps) {
  const patch = (next: Partial<CompanionPreferences>) => onChange({ ...preferences, ...next });
  const awareness = snapshot.awareness;
  const roleGender = roleCatalogGender(preferences.roleCatalogMode, characterGender);
  const roleOptions = roleOptionsForGender(roleGender);
  const effectiveRole = resolveCompanionRole(preferences, characterGender);
  const screen = snapshot.screenUnderstanding;

  const changeRoleCatalog = (mode: CompanionPreferences["roleCatalogMode"]) => {
    const nextGender = roleCatalogGender(mode, characterGender);
    const roleStillAvailable = roleOptionsForGender(nextGender).some(role => role.id === preferences.rolePreset);
    patch({ roleCatalogMode: mode, rolePreset: roleStillAvailable ? preferences.rolePreset : "standard" });
  };

  return (
    <div className="quick-panel-content quick-companion">
      <ToggleRow
        label="Enable Companion Mode"
        description="Allow the context engine to choose occasional comments and silent reactions."
        checked={preferences.enabled}
        onChange={enabled => patch({ enabled })}
      />

      <label className="quick-select-row">
        <span><strong>Conversation frequency</strong><small>Controls the minimum spacing between spontaneous comments.</small></span>
        <select value={preferences.conversationFrequency} onChange={event => patch({ conversationFrequency: event.target.value as CompanionPreferences["conversationFrequency"] })}>
          <option value="quiet">Quiet</option><option value="balanced">Balanced</option><option value="chatty">Chatty</option>
        </select>
      </label>
      <NumberRow label="Idle timer" description="Minutes before a long-idle context is eligible." value={preferences.idleTimerMinutes} minimum={2} maximum={180} suffix=" min" onChange={idleTimerMinutes => patch({ idleTimerMinutes })} />
      <NumberRow label="Max comments/hour" description="Silent reactions do not use this allowance." value={preferences.maxCommentsPerHour} minimum={0} maximum={20} onChange={maxCommentsPerHour => patch({ maxCommentsPerHour })} />
      <label className="quick-select-row">
        <span><strong>Relationship style</strong><small>Shapes Companion wording without replacing the Phase 8 personality.</small></span>
        <select value={preferences.relationshipStyle} onChange={event => patch({ relationshipStyle: event.target.value as CompanionPreferences["relationshipStyle"] })}>
          <option value="supportive">Supportive</option><option value="playful">Playful</option><option value="direct">Direct</option><option value="calm">Calm</option>
        </select>
      </label>

      <section className="companion-section">
        <h4>Companion role</h4>
        <label className="quick-select-row">
          <span><strong>Role catalog</strong><small>Follow the current model or manually choose the female/male role catalog.</small></span>
          <select value={preferences.roleCatalogMode} onChange={event => changeRoleCatalog(event.target.value as CompanionPreferences["roleCatalogMode"])}>
            <option value="follow-character">Follow current model</option>
            <option value="feminine">Female-model roles</option>
            <option value="masculine">Male-model roles</option>
          </select>
        </label>
        <label className="quick-select-row">
          <span><strong>Role preset</strong><small>Changes tone and behaviour while preserving accuracy, privacy and safety.</small></span>
          <select value={effectiveRole} onChange={event => patch({ rolePreset: event.target.value as CompanionPreferences["rolePreset"] })}>
            {roleOptions.map(role => <option value={role.id} key={role.id}>{role.label}</option>)}
          </select>
        </label>
        <p className="companion-muted">{roleOptions.find(role => role.id === effectiveRole)?.description}</p>
      </section>

      <RangeRow label="Sarcasm" value={preferences.sarcasmLevel} onChange={sarcasmLevel => patch({ sarcasmLevel })} />
      <RangeRow label="Teasing" value={preferences.teasingLevel} onChange={teasingLevel => patch({ teasingLevel })} />
      <RangeRow label="Caring" value={preferences.caringLevel} onChange={caringLevel => patch({ caringLevel })} />
      <RangeRow label="Anger" value={preferences.angerLevel} onChange={angerLevel => patch({ angerLevel })} />
      <NumberRow label="Random animation frequency" description="0 disables ambient silent reactions." value={preferences.randomAnimationFrequencyMinutes} minimum={0} maximum={120} suffix=" min" onChange={randomAnimationFrequencyMinutes => patch({ randomAnimationFrequencyMinutes })} />

      <section className="companion-section">
        <h4>Spontaneous conversation</h4>
        <ToggleRow label="Spontaneous comments" description="Allows occasional unrelated lines, jokes, facts, caring remarks and role-based comments." checked={preferences.spontaneousCommentsEnabled} onChange={spontaneousCommentsEnabled => patch({ spontaneousCommentsEnabled })} />
        <ToggleRow label="Use AI for spontaneous comments" description="Uses the configured text provider when available; safe local variety remains as a fallback." checked={preferences.spontaneousAIEnabled} onChange={spontaneousAIEnabled => patch({ spontaneousAIEnabled })} />
        <NumberRow label="Spontaneous interval" description="Base interval. Quiet mode waits longer; Chatty mode speaks sooner. Cooldowns and active typing still apply." value={preferences.spontaneousIntervalMinutes} minimum={1} maximum={120} suffix=" min" onChange={spontaneousIntervalMinutes => patch({ spontaneousIntervalMinutes })} />
        <label className="quick-select-row">
          <span><strong>Spontaneous variety</strong><small>Mixed may include jokes, facts, reflection, mild sarcasm, caring and affectionate role-safe lines.</small></span>
          <select value={preferences.spontaneousStyle} onChange={event => patch({ spontaneousStyle: event.target.value as CompanionPreferences["spontaneousStyle"] })}>
            <option value="mixed">Mixed</option>
            <option value="fun">Jokes and playful</option>
            <option value="facts">Harmless facts</option>
            <option value="caring">Caring and warm</option>
            <option value="role-driven">Role-driven</option>
          </select>
        </label>
        <button type="button" onClick={() => onTestEvent("spontaneous-comment")}>Speak a spontaneous line now</button>
      </section>

      <section className="companion-section">
        <h4>Desktop awareness and privacy</h4>
        <ToggleRow label="Screen awareness" description="Master switch for app and permitted window context." checked={preferences.screenAwarenessEnabled} onChange={screenAwarenessEnabled => patch({ screenAwarenessEnabled })} />
        <label className="quick-select-row">
          <span><strong>Privacy rule</strong><small>Application-only never keeps the foreground window title.</small></span>
          <select value={preferences.privacyMode} onChange={event => patch({ privacyMode: event.target.value as CompanionPreferences["privacyMode"] })}>
            <option value="app-only">Application name only</option><option value="window-titles">Allow window titles locally</option><option value="paused">Pause awareness</option>
          </select>
        </label>
        <ToggleRow label="Observe active application" description="Read the foreground process name." checked={preferences.observeApplication} onChange={observeApplication => patch({ observeApplication })} />
        <ToggleRow label="Observe window titles" description="Works only with the Window titles privacy rule." checked={preferences.observeWindowTitles} onChange={observeWindowTitles => patch({ observeWindowTitles })} />
        <ToggleRow label="Observe activity" description="Uses idle and typing activity only; typed content is not recorded." checked={preferences.observeActivity} onChange={observeActivity => patch({ observeActivity })} />
        <ToggleRow label="Observe battery" description="Read battery percentage and charging state." checked={preferences.observeBattery} onChange={observeBattery => patch({ observeBattery })} />
        <ToggleRow label="Observe Wi-Fi" description="Read connected or disconnected state and SSID locally." checked={preferences.observeConnectivity} onChange={observeConnectivity => patch({ observeConnectivity })} />
        <ToggleRow label="Observe notifications" description="Covers Desktop Buddy events; OS-wide capture remains a later Epsilon increment." checked={preferences.observeNotifications} onChange={observeNotifications => patch({ observeNotifications })} />
      </section>

      <section className="companion-section">
        <h4>Context intelligence</h4>
        <ToggleRow label="Application context reactions" description="After staying in an app, allow one low-priority contextual reaction." checked={preferences.applicationContextReactionsEnabled} onChange={applicationContextReactionsEnabled => patch({ applicationContextReactionsEnabled })} />
        <NumberRow label="Application context delay" description="How long the same context must stay active before it is eligible." value={preferences.applicationContextDelayMinutes} minimum={1} maximum={120} suffix=" min" onChange={applicationContextDelayMinutes => patch({ applicationContextDelayMinutes })} />
        <ToggleRow label="AI context wording" description="Use the configured AI route only when local reactions are insufficient." checked={preferences.aiContextEnabled} onChange={aiContextEnabled => patch({ aiContextEnabled })} />
        <NumberRow label="Max proactive AI comments/hour" description="Shared token-saving limit for contextual and spontaneous AI remarks." value={preferences.aiContextMaxPerHour} minimum={0} maximum={10} onChange={aiContextMaxPerHour => patch({ aiContextMaxPerHour })} />
        <ToggleRow label="Relationship memory" description="Use only relevant confirmed Phase 8 facts; unrelated memories are excluded." checked={preferences.relationshipMemoryEnabled} onChange={relationshipMemoryEnabled => patch({ relationshipMemoryEnabled })} />
        <ToggleRow label="Share permitted window titles with AI" description="Off by default. Requires both Window titles privacy and Observe window titles." checked={preferences.shareWindowTitlesWithAI} onChange={shareWindowTitlesWithAI => patch({ shareWindowTitlesWithAI })} />
      </section>

      <section className="companion-section">
        <h4>Active-window understanding</h4>
        <label className="quick-select-row">
          <span><strong>Understanding mode</strong><small>On-demand is safest; sampled and active modes inspect only the foreground window at controlled intervals.</small></span>
          <select value={preferences.screenUnderstandingMode} onChange={event => patch({ screenUnderstandingMode: event.target.value as CompanionPreferences["screenUnderstandingMode"] })}>
            <option value="off">Off</option>
            <option value="on-demand">On demand</option>
            <option value="sampled">Sample occasionally</option>
            <option value="active">Active contextual observation</option>
          </select>
        </label>
        <NumberRow label="Sample interval" description="Active mode may sample up to three times more often, never faster than every 15 seconds." value={preferences.screenSampleIntervalSeconds} minimum={15} maximum={900} suffix=" sec" onChange={screenSampleIntervalSeconds => patch({ screenSampleIntervalSeconds })} />
        <ToggleRow label="Read accessible window text" description="Reads visible accessibility names and values locally. Password fields are excluded by the native reader." checked={preferences.readAccessibleWindowText} onChange={readAccessibleWindowText => patch({ readAccessibleWindowText })} />
        <ToggleRow label="AI screen analysis" description="Uses a configured provider only after local reading and privacy filtering." checked={preferences.screenAIAnalysisEnabled} onChange={screenAIAnalysisEnabled => patch({ screenAIAnalysisEnabled })} />
        <ToggleRow label="Share active-window image with AI" description="Explicit permission for a memory-only PNG. Nothing is saved to disk. Requires a provider marked with vision capability." checked={preferences.shareActiveWindowImageWithAI} onChange={shareActiveWindowImageWithAI => patch({ shareActiveWindowImageWithAI })} />
        <NumberRow label="Max screen analyses/hour" description="Separate budget for active-window AI analysis." value={preferences.screenAIAnalysisMaxPerHour} minimum={0} maximum={10} onChange={screenAIAnalysisMaxPerHour => patch({ screenAIAnalysisMaxPerHour })} />
        <ToggleRow label="Block sensitive screens" description="Blocks login, payment, password-manager, authenticator and private-browsing contexts." checked={preferences.blockSensitiveScreens} onChange={blockSensitiveScreens => patch({ blockSensitiveScreens })} />
        <label className="companion-text-row">
          <span><strong>Blocked applications</strong><small>Comma-separated process names or title fragments.</small></span>
          <textarea
            value={preferences.blockedApplications.join(", ")}
            onChange={event => patch({ blockedApplications: event.target.value.split(",").map(value => value.trim().toLocaleLowerCase()).filter(Boolean).slice(0, 40) })}
            rows={2}
          />
        </label>
        <div className="companion-action-row">
          <button type="button" disabled={snapshot.intelligenceBusy} onClick={() => void onCaptureScreen()}>Read active window now</button>
          <button type="button" onClick={onClearScreen}>Clear screen context</button>
        </div>
        <p className="companion-muted">This reads the visible foreground window only. It does not intentionally retrieve hidden passwords, concealed fields or background windows.</p>
      </section>

      <section className="companion-section">
        <h4>Silent hours and sleep</h4>
        <ToggleRow label="Silent hours" description="Suppress spontaneous reactions during the selected period." checked={preferences.silentHoursEnabled} onChange={silentHoursEnabled => patch({ silentHoursEnabled })} />
        <div className="companion-time-grid">
          <label><span>Start</span><input type="time" value={preferences.silentHoursStart} onChange={event => patch({ silentHoursStart: event.target.value })} /></label>
          <label><span>End</span><input type="time" value={preferences.silentHoursEnd} onChange={event => patch({ silentHoursEnd: event.target.value })} /></label>
        </div>
        <ToggleRow label="Sleep mode" description="Stops Companion reactions until disabled." checked={preferences.sleepMode} onChange={sleepMode => patch({ sleepMode })} />
      </section>

      <section className="companion-section companion-status" aria-live="polite">
        <h4>Live awareness</h4>
        <div><span>Application</span><strong>{awareness.activeApplication ?? "private / unavailable"}</strong></div>
        <div><span>Type</span><strong>{awareness.applicationType}</strong></div>
        <div><span>Window</span><strong>{awareness.activeWindowTitle ?? "not captured"}</strong></div>
        <div><span>Companion role</span><strong>{effectiveRole.replace(/-/g, " ")}</strong></div>
        <div><span>Battery</span><strong>{awareness.batteryPercent === null ? "unknown" : `${awareness.batteryPercent}%${awareness.charging ? " · charging" : ""}`}</strong></div>
        <div><span>Wi-Fi</span><strong>{awareness.wifiConnected === null ? "unknown" : awareness.wifiConnected ? awareness.wifiName ?? "connected" : "disconnected"}</strong></div>
        <div><span>Activity</span><strong>{awareness.keyboardActive ? "typing" : awareness.mouseActive ? "mouse" : `${Math.round(awareness.idleMs / 1000)}s idle`}</strong></div>
        <div><span>Comments this hour</span><strong>{snapshot.commentsThisHour} / {preferences.maxCommentsPerHour}</strong></div>
        <div><span>AI context this hour</span><strong>{snapshot.aiCommentsThisHour} / {preferences.aiContextMaxPerHour}</strong></div>
        <div><span>Screen AI this hour</span><strong>{snapshot.screenAnalysesThisHour} / {preferences.screenAIAnalysisMaxPerHour}</strong></div>
        <div><span>Screen AI status</span><strong>{screen.aiStatus} · {screen.aiInput}</strong></div>
        <div><span>Context engine</span><strong>{snapshot.intelligenceBusy ? "working" : "ready"}</strong></div>
        <div><span>Screen understanding</span><strong>{screen.status}</strong></div>
        <div><span>Accessible text</span><strong>{screen.accessibleCharacterCount} characters</strong></div>
        <div><span>Image shared</span><strong>{screen.imageSharedWithAI ? "yes · memory only" : "no"}</strong></div>
        <div><span>Last source</span><strong>{snapshot.lastReaction?.source ?? "none"}</strong></div>
        {screen.localSummary && <p className="companion-screen-summary"><strong>Local summary:</strong> {screen.localSummary}</p>}
        {screen.aiSummary && <p className="companion-screen-summary"><strong>AI summary:</strong> {screen.aiSummary}</p>}
        {screen.blockedReason && <p className="companion-muted">Screen blocked: {screen.blockedReason}</p>}
        {screen.lastError && <p className="companion-muted">Screen understanding: {screen.lastError}</p>}
        {snapshot.lastSuppressedReason && <p className="companion-muted">Last suppression: {snapshot.lastSuppressedReason}</p>}
        {snapshot.lastIntelligenceError && <p className="companion-muted">Context intelligence: {snapshot.lastIntelligenceError}</p>}
        {awareness.lastNativeError && <p className="companion-muted">Native awareness: {awareness.lastNativeError}</p>}
      </section>

      <section className="companion-section">
        <h4>Epsilon test events</h4>
        <div className="companion-test-grid">
          {TEST_EVENTS.map(event => <button type="button" key={event} onClick={() => onTestEvent(event)}>{event.replace(/-/g, " ")}</button>)}
        </div>
      </section>
    </div>
  );
}

function ToggleRow({ label, description, checked, onChange }: { readonly label: string; readonly description: string; readonly checked: boolean; readonly onChange: (checked: boolean) => void }) {
  return <label className="quick-toggle-row"><span><strong>{label}</strong><small>{description}</small></span><input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} /><i aria-hidden="true" /></label>;
}

function RangeRow({ label, value, onChange }: { readonly label: string; readonly value: number; readonly onChange: (value: number) => void }) {
  return <label className="companion-range-row"><span><strong>{label}</strong><small>{value}%</small></span><input type="range" min={0} max={100} step={5} value={value} onChange={event => onChange(Number(event.target.value))} /></label>;
}

function NumberRow({ label, description, value, minimum, maximum, suffix = "", onChange }: { readonly label: string; readonly description: string; readonly value: number; readonly minimum: number; readonly maximum: number; readonly suffix?: string; readonly onChange: (value: number) => void }) {
  return <label className="quick-select-row"><span><strong>{label}</strong><small>{description}</small></span><span className="companion-number"><input type="number" min={minimum} max={maximum} value={value} onChange={event => onChange(Math.max(minimum, Math.min(maximum, Number(event.target.value))))} />{suffix}</span></label>;
}
