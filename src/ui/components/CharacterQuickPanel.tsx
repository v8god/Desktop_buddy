import type { KeyboardDetectorStatus } from "../../services/desktop-hooks/GlobalKeyboardActivityMonitor";
import type {
  AddAICredentialInput,
  AIExecuteResult,
  AIProviderConfig,
  AIProviderSnapshot,
  AIProviderTestResult,
  AIRoutingSettings,
  UpdateAICredentialInput,
} from "../../ai/models/AIProviderTypes";
import type { MemoryClassificationUpdate, MemorySnapshot } from "../../memory/models/MemoryTypes";
import type { PersonalityProfile, PersonalitySnapshot } from "../../personality/models/PersonalityTypes";
import type { TaskSnapshot } from "../../tasks/models/TaskTypes";
import type { AgentRuntimeSnapshot } from "../../agents/models/AgentTypes";
import type {
  CapabilityPermissionPolicy,
  EmergencyStopState,
  PendingPermissionRequest,
  PermissionDecision,
  ScopedPermissionGrant,
  SecurityAuditEvent,
} from "../../security/models/SecurityTypes";
import type { BuddyPreferences } from "../../services/preferences/BuddyPreferenceStore";
import type { SaveCustomVoiceProfileInput } from "../../services/voice-manager/CustomVoiceProfileService";
import { LANGUAGE_OPTIONS } from "../../services/voice-manager/LanguageIntentResolver";
import { voicesForLanguage } from "../../services/voice-manager/EdgeVoiceResolver";
import type {
  CustomVoiceProfile,
  VoiceConversationOptions,
  VoiceConversationSnapshot,
  VoiceGenderHint,
} from "../../services/voice-manager/VoiceConversationTypes";
import type { RadialActionId } from "./CharacterRadialMenu";
import { CustomVoiceProfilePanel } from "./CustomVoiceProfilePanel";
import { VoiceConversationPanel } from "./VoiceConversationPanel";
import { MemoryPanel } from "./MemoryPanel";
import { AIProviderPanel } from "./AIProviderPanel";
import { PersonalityPanel } from "./PersonalityPanel";
import { TaskMonitorPanel } from "./TaskMonitorPanel";
import { SecurityPanel } from "./SecurityPanel";
import { CompanionPanel } from "./CompanionPanel";
import type { CompanionEngineSnapshot, CompanionEventType, CompanionPreferences } from "../../epsilon/models/CompanionTypes";

interface CharacterQuickPanelProps {
  readonly action: RadialActionId | null;
  readonly preferences: BuddyPreferences;
  readonly companionSnapshot: CompanionEngineSnapshot;
  readonly companionPreferences: CompanionPreferences;
  readonly onCompanionPreferencesChange: (next: CompanionPreferences) => void;
  readonly onCompanionTestEvent: (event: CompanionEventType) => void;
  readonly onCompanionCaptureScreen: () => Promise<void>;
  readonly onCompanionClearScreen: () => void;
  readonly characterGender: VoiceGenderHint;
  readonly activeAnimation: string | null;
  readonly activeState: string | null;
  readonly idleStage: string;
  readonly keyboardStatus: KeyboardDetectorStatus;
  readonly voiceSnapshot: VoiceConversationSnapshot;
  readonly voiceOptions: VoiceConversationOptions;
  readonly memorySnapshot: MemorySnapshot;
  readonly aiProviderSnapshot: AIProviderSnapshot;
  readonly taskSnapshot: TaskSnapshot;
  readonly personalitySnapshot: PersonalitySnapshot;
  readonly securityPolicies: readonly CapabilityPermissionPolicy[];
  readonly pendingPermissions: readonly PendingPermissionRequest[];
  readonly securityAuditEvents: readonly SecurityAuditEvent[];
  readonly securityTemporaryGrants: readonly ScopedPermissionGrant[];
  readonly securityTestResult: string | null;
  readonly emergencyStopState: EmergencyStopState;
  readonly agentRuntimeSnapshot: AgentRuntimeSnapshot;
  readonly onMemorySearch: (query: string) => void;
  readonly onMemoryAdd: (content: string) => Promise<void>;
  readonly onMemoryDelete: (id: string) => Promise<void>;
  readonly onMemoryEdit: (id: string, content: string) => Promise<void>;
  readonly onMemoryClassify: (id: string, patch: MemoryClassificationUpdate) => Promise<void>;
  readonly onMemoryPin: (id: string, pinned: boolean) => Promise<void>;
  readonly onMemoryConfirmCandidate: (id: string) => Promise<void>;
  readonly onMemoryClear: (scope: "all" | "turns" | "facts" | "summaries" | "candidates") => Promise<void>;
  readonly onMemoryRefresh: () => Promise<void>;
  readonly onMemoryOpenGraph: () => Promise<void>;
  readonly onMemoryOpenVault: () => Promise<void>;
  readonly onMemorySyncVault: () => Promise<void>;
  readonly onAIProviderRefresh: () => Promise<unknown>;
  readonly onAIProviderSave: (provider: AIProviderConfig) => Promise<unknown>;
  readonly onAIProviderRemove: (providerId: string) => Promise<unknown>;
  readonly onAIProviderAddCredential: (input: AddAICredentialInput) => Promise<unknown>;
  readonly onAIProviderUpdateCredential: (input: UpdateAICredentialInput) => Promise<unknown>;
  readonly onAIProviderDeleteCredential: (credentialId: string) => Promise<unknown>;
  readonly onAIProviderResetCredential: (credentialId: string) => Promise<unknown>;
  readonly onAIProviderUpdateRouting: (routing: AIRoutingSettings) => Promise<unknown>;
  readonly onAIProviderTest: (providerId: string, credentialId?: string) => Promise<AIProviderTestResult>;
  readonly onAIProviderExecuteTest: (prompt: string, preferredProviderId?: string) => Promise<AIExecuteResult>;
  readonly onTaskRefresh: () => Promise<void>;
  readonly onTaskRunDemo: (kind: "success" | "failure" | "approval") => Promise<void>;
  readonly onTaskPause: (id: string) => Promise<void>;
  readonly onTaskResume: (id: string) => Promise<void>;
  readonly onTaskCancel: (id: string) => Promise<void>;
  readonly onTaskRetry: (id: string) => Promise<void>;
  readonly onTaskDelete: (id: string) => Promise<void>;
  readonly onTaskClearCompleted: () => Promise<void>;
  readonly onSecurityPolicyChange: (capability: string, decision: PermissionDecision) => void;
  readonly onSecurityResetPolicies: () => void;
  readonly onSecurityRunPermissionTest: () => void;
  readonly onSecurityRunSafeAgentTest: () => void;
  readonly onSecurityRunInjectionTest: () => void;
  readonly onSecurityRunSandboxTest: () => void;
  readonly onSecurityRunNativeProcessTest: () => void;
  readonly onSecurityPickFolderScope: () => void;
  readonly onSecurityNormalizeDomainScope: () => void;
  readonly onSecurityApprovePendingOnce: (requestId: string) => void;
  readonly onSecurityApprovePendingTask: (requestId: string) => void;
  readonly onSecurityApprovePendingSession: (requestId: string) => void;
  readonly onSecurityDenyPending: (requestId: string) => void;
  readonly onSecurityRevokeGrant: (grantId: string) => void;
  readonly onSecurityRevokeSessionGrants: () => void;
  readonly onSecurityEngageEmergencyStop: (reason: string) => void;
  readonly onSecurityResetEmergencyStop: () => void;
  readonly onSecurityClearAudit: () => void;
  readonly onPersonalitySave: (profile: PersonalityProfile) => Promise<void>;
  readonly onPersonalityReset: () => Promise<void>;
  readonly onStartListening: () => void;
  readonly onStopListening: () => void;
  readonly onEndContinuous: () => void;
  readonly onCancelVoice: () => void;
  readonly onSubmitVoiceText: (text: string) => void;
  readonly onRepeatVoiceResponse: () => void;
  readonly onPauseVoice: () => void;
  readonly onResumeVoice: () => void;
  readonly onInterruptVoice: () => void;
  readonly onRestartVoice: () => void;
  readonly onSaveCustomVoice: (input: SaveCustomVoiceProfileInput) => Promise<CustomVoiceProfile>;
  readonly onProcessCustomVoice: (id: string) => Promise<void>;
  readonly onDeleteCustomVoice: (id: string) => Promise<void>;
  readonly onRefreshVoiceEngine: () => Promise<void>;
  readonly onStartXttsEngine: () => Promise<void>;
  readonly onStopXttsEngine: () => Promise<void>;
  readonly onStopLocalVoiceEngine: () => Promise<void>;
  readonly onInstallPiperVoice: (id: string) => Promise<void>;
  readonly onRefreshEdgeVoices: () => Promise<void>;
  readonly onPreferencesChange: (next: BuddyPreferences) => void;
  readonly onClose: () => void;
}

export function CharacterQuickPanel(props: CharacterQuickPanelProps) {
  const {
    action, preferences, characterGender,
    companionSnapshot, companionPreferences, onCompanionPreferencesChange, onCompanionTestEvent, onCompanionCaptureScreen, onCompanionClearScreen,
    keyboardStatus, voiceSnapshot, voiceOptions, memorySnapshot, aiProviderSnapshot, taskSnapshot, personalitySnapshot,
    securityPolicies, pendingPermissions, securityAuditEvents, securityTemporaryGrants, securityTestResult, emergencyStopState, agentRuntimeSnapshot,
    onMemorySearch, onMemoryAdd, onMemoryDelete, onMemoryEdit, onMemoryClassify, onMemoryPin, onMemoryConfirmCandidate,
    onMemoryClear, onMemoryRefresh, onMemoryOpenGraph, onMemoryOpenVault, onMemorySyncVault,
    onAIProviderRefresh, onAIProviderSave, onAIProviderRemove,
    onAIProviderAddCredential, onAIProviderUpdateCredential, onAIProviderDeleteCredential,
    onAIProviderResetCredential, onAIProviderUpdateRouting, onAIProviderTest, onAIProviderExecuteTest,
    onTaskRefresh, onTaskRunDemo, onTaskPause, onTaskResume, onTaskCancel, onTaskRetry, onTaskDelete, onTaskClearCompleted,
    onSecurityPolicyChange, onSecurityResetPolicies, onSecurityRunPermissionTest, onSecurityRunSafeAgentTest,
    onSecurityRunInjectionTest, onSecurityRunSandboxTest, onSecurityRunNativeProcessTest,
    onSecurityPickFolderScope, onSecurityNormalizeDomainScope, onSecurityApprovePendingOnce,
    onSecurityApprovePendingTask, onSecurityApprovePendingSession, onSecurityDenyPending, onSecurityRevokeGrant, onSecurityRevokeSessionGrants,
    onSecurityEngageEmergencyStop, onSecurityResetEmergencyStop, onSecurityClearAudit,
    onPersonalitySave, onPersonalityReset,
    onStartListening, onStopListening, onEndContinuous, onCancelVoice, onSubmitVoiceText, onRepeatVoiceResponse,
    onPauseVoice, onResumeVoice, onInterruptVoice, onRestartVoice,
    onSaveCustomVoice, onProcessCustomVoice, onDeleteCustomVoice, onRefreshVoiceEngine,
    onStartXttsEngine, onStopXttsEngine, onStopLocalVoiceEngine,
    onInstallPiperVoice, onRefreshEdgeVoices, onPreferencesChange, onClose,
  } = props;
  if (!action || action === "voice") return null;

  const preferredGender = preferences.voiceGenderPreference === "follow-character"
    ? characterGender
    : preferences.voiceGenderPreference;
  const filteredVoices = voiceSnapshot.voices.filter(voice => voice.genderHint === preferredGender);
  const filteredPiper = voiceSnapshot.piperVoices.filter(voice => voice.genderHint === preferredGender);
  const edgeConfigLanguage = preferences.edgeVoiceConfigLanguage || preferences.voiceReplyLanguage || preferences.voiceInputLanguage;
  const filteredEdge = voicesForLanguage(voiceSnapshot.edgeVoices, edgeConfigLanguage, preferredGender);
  const savedEdgeVoiceId = preferences.edgeVoiceByLanguage[edgeConfigLanguage]
    ?? preferences.edgeVoiceByLanguage[edgeConfigLanguage.split("-")[0]]
    ?? preferences.edgeVoiceId
    ?? "";
  const configuredEdgeVoiceId = filteredEdge.some(voice => voice.id === savedEdgeVoiceId)
    ? savedEdgeVoiceId
    : "";
  const filteredCustom = voiceSnapshot.customVoices.filter(voice => voice.genderHint === preferredGender);
  const detectedLanguageLabel = voiceSnapshot.detectedInputLanguage
    ? LANGUAGE_OPTIONS.find(language => language.tag.split("-")[0] === voiceSnapshot.detectedInputLanguage?.split("-")[0])?.label
      ?? voiceSnapshot.detectedInputLanguage
    : null;

  return (
    <aside className="character-quick-panel" onPointerDown={event => event.stopPropagation()} onContextMenu={event => event.preventDefault()}>
      <header>
        <div><span>DESKTOP BUDDY</span><strong>{panelTitle(action)}</strong></div>
        <button type="button" onClick={onClose} aria-label="Close panel">×</button>
      </header>

      {action === "talk" && (
        <div className="quick-panel-content quick-talk-content">
          <div className="voice-playback-controls" aria-label="Speech playback controls">
            <button
              type="button"
              onClick={onPauseVoice}
              disabled={voiceSnapshot.phase !== "speaking" || voiceSnapshot.playbackState !== "playing"}
            >Pause</button>
            <button
              type="button"
              onClick={onResumeVoice}
              disabled={voiceSnapshot.playbackState !== "paused"}
            >Resume</button>
            <button
              type="button"
              onClick={onInterruptVoice}
              disabled={voiceSnapshot.phase !== "speaking" && voiceSnapshot.playbackState !== "paused"}
            >Stop</button>
            <button
              type="button"
              onClick={onRestartVoice}
              disabled={!voiceSnapshot.response || !preferences.voiceEnabled}
            >Restart</button>
          </div>

          <VoiceConversationPanel
            snapshot={voiceSnapshot}
            options={voiceOptions}
            onStartListening={onStartListening}
            onStopListening={onStopListening}
            onEndContinuous={onEndContinuous}
            onCancel={onCancelVoice}
            onSubmitText={onSubmitVoiceText}
            onRepeatResponse={onRepeatVoiceResponse}
            onModeChange={mode => onPreferencesChange({ ...preferences, voiceConversationMode: mode })}
            onSilenceTimeoutChange={voiceSilenceTimeoutMs => onPreferencesChange({ ...preferences, voiceSilenceTimeoutMs })}
            onPushToTalkChange={voicePushToTalkEnabled => onPreferencesChange({ ...preferences, voicePushToTalkEnabled })}
          />

          <div className="talk-listening-safety">
            <ToggleRow
              label="Prompt when nothing is heard"
              description="Say a short retry message instead of listening forever in silence."
              checked={preferences.voiceNoSpeechPromptEnabled}
              onChange={voiceNoSpeechPromptEnabled => onPreferencesChange({ ...preferences, voiceNoSpeechPromptEnabled })}
            />
            <label className="quick-select-row">
              <span><strong>Stop after empty attempts</strong><small>Continuous listening ends after this many consecutive missed turns.</small></span>
              <select
                value={preferences.voiceNoSpeechRetryLimit}
                onChange={event => onPreferencesChange({ ...preferences, voiceNoSpeechRetryLimit: Number(event.target.value) })}
              >
                {[1, 2, 3, 4, 5, 6, 8, 10].map(value => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <label className="quick-select-row">
              <span><strong>No-speech wait</strong><small>How long continuous mode waits before counting an empty attempt.</small></span>
              <select
                value={preferences.voiceNoSpeechTimeoutMs}
                onChange={event => onPreferencesChange({ ...preferences, voiceNoSpeechTimeoutMs: Number(event.target.value) })}
              >
                <option value={4_000}>4 seconds</option>
                <option value={6_000}>6 seconds</option>
                <option value={7_000}>7 seconds</option>
                <option value={10_000}>10 seconds</option>
                <option value={15_000}>15 seconds</option>
              </select>
            </label>
            <small className="talk-empty-attempt-status">
              Consecutive empty attempts: {voiceSnapshot.consecutiveNoSpeechCount} / {preferences.voiceNoSpeechRetryLimit}
            </small>
          </div>

          {(detectedLanguageLabel || voiceSnapshot.recognitionEngine) && (
            <div className="talk-language-status" aria-live="polite">
              <span>Input engine: <strong>{voiceSnapshot.recognitionEngine ?? "unknown"}</strong></span>
              <span>Detected language: <strong>{detectedLanguageLabel ?? "waiting"}</strong></span>
            </div>
          )}

          <div className="talk-behaviour-control">
            <ToggleRow
              label="Voice commands can end casual talk"
              description="Bye, goodbye, go to sleep, shut up, or shut down stop continuous casual listening. This never shuts down Windows."
              checked={preferences.casualStopCommandsEnabled}
              onChange={casualStopCommandsEnabled => onPreferencesChange({ ...preferences, casualStopCommandsEnabled })}
            />
          </div>
        </div>
      )}

      {action === "memory" && (
        <MemoryPanel
          mode={preferences.memoryMode}
          snapshot={memorySnapshot}
          onModeChange={memoryMode => onPreferencesChange({ ...preferences, memoryMode })}
          onSearch={onMemorySearch}
          onAdd={onMemoryAdd}
          onDelete={onMemoryDelete}
          onEdit={onMemoryEdit}
          onClassify={onMemoryClassify}
          onPin={onMemoryPin}
          onConfirmCandidate={onMemoryConfirmCandidate}
          onClear={onMemoryClear}
          onRefresh={onMemoryRefresh}
          onOpenGraph={onMemoryOpenGraph}
          onOpenVault={onMemoryOpenVault}
          onSyncVault={onMemorySyncVault}
        />
      )}

      {action === "tasks" && (
        <TaskMonitorPanel
          snapshot={taskSnapshot}
          onRefresh={onTaskRefresh}
          onRunDemo={onTaskRunDemo}
          onPause={onTaskPause}
          onResume={onTaskResume}
          onCancel={onTaskCancel}
          onRetry={onTaskRetry}
          onDelete={onTaskDelete}
          onClearCompleted={onTaskClearCompleted}
        />
      )}

      {action === "security" && (
        <SecurityPanel
          policies={securityPolicies}
          pending={pendingPermissions}
          auditEvents={securityAuditEvents}
          grants={securityTemporaryGrants}
          testResult={securityTestResult}
          emergency={emergencyStopState}
          runtime={agentRuntimeSnapshot}
          onPolicyDecisionChange={onSecurityPolicyChange}
          onResetPolicies={onSecurityResetPolicies}
          onRunPermissionTest={onSecurityRunPermissionTest}
          onRunSafeAgentTest={onSecurityRunSafeAgentTest}
          onRunInjectionTest={onSecurityRunInjectionTest}
          onRunSandboxTest={onSecurityRunSandboxTest}
          onRunNativeProcessTest={onSecurityRunNativeProcessTest}
          onPickFolderScope={onSecurityPickFolderScope}
          onNormalizeDomainScope={onSecurityNormalizeDomainScope}
          onApprovePendingOnce={onSecurityApprovePendingOnce}
          onApprovePendingTask={onSecurityApprovePendingTask}
          onApprovePendingSession={onSecurityApprovePendingSession}
          onDenyPending={onSecurityDenyPending}
          onRevokeGrant={onSecurityRevokeGrant}
          onRevokeSessionGrants={onSecurityRevokeSessionGrants}
          onEngageEmergencyStop={onSecurityEngageEmergencyStop}
          onResetEmergencyStop={onSecurityResetEmergencyStop}
          onClearAudit={onSecurityClearAudit}
        />
      )}

      {action === "personality" && (
        <div className="quick-panel-content quick-personality">
          <PersonalityPanel
            snapshot={personalitySnapshot}
            onSave={onPersonalitySave}
            onReset={onPersonalityReset}
          />
        </div>
      )}

      {action === "companion" && (
        <CompanionPanel
          snapshot={companionSnapshot}
          preferences={companionPreferences}
          characterGender={characterGender}
          onChange={onCompanionPreferencesChange}
          onTestEvent={onCompanionTestEvent}
          onCaptureScreen={onCompanionCaptureScreen}
          onClearScreen={onCompanionClearScreen}
        />
      )}
      {action === "settings" && (
        <div className="quick-panel-content quick-settings">
          <ToggleRow label="Follow desktop cursor" description="Move the eyes and head toward the global pointer." checked={preferences.cursorTrackingEnabled} onChange={checked => onPreferencesChange({ ...preferences, cursorTrackingEnabled: checked })} />
          <ToggleRow label="React while I type" description="Show the keyboard prop after a real burst of typing." checked={preferences.keyboardReactionsEnabled} onChange={checked => onPreferencesChange({ ...preferences, keyboardReactionsEnabled: checked })} />
          <label className="quick-select-row">
            <span><strong>Typing trigger</strong><small>Changes apply live.</small></span>
            <select value={preferences.typingTriggerKeyCount} onChange={event => onPreferencesChange({ ...preferences, typingTriggerKeyCount: Number(event.target.value) })}>
              <option value={2}>Sensitive — 2 keys</option><option value={4}>Balanced — 4 keys</option><option value={6}>Deliberate — 6 keys</option>
            </select>
          </label>
          <div className="typing-detector-status" aria-live="polite">
            <div><strong>Typing detector</strong><span>{keyboardStatus.typing ? "typing" : keyboardStatus.running ? "listening" : "off"}</span></div>
            <div><small>Burst</small><b>{Math.min(keyboardStatus.burstCount, keyboardStatus.threshold)} / {keyboardStatus.threshold}</b></div>
            <div><small>Backend</small><b>{keyboardStatus.backendRevision ?? "connecting"}</b></div>
          </div>

          <label className="quick-select-row">
            <span><strong>Speech input engine</strong><small>Browser mode is light and fast. Auto multilingual uses optional local Whisper transcription.</small></span>
            <select value={preferences.voiceInputMode} onChange={event => onPreferencesChange({ ...preferences, voiceInputMode: event.target.value as BuddyPreferences["voiceInputMode"] })}>
              <option value="browser">Selected language — browser recognition</option>
              <option value="auto-multilingual">Auto multilingual — local Whisper</option>
            </select>
          </label>

          {preferences.voiceInputMode === "browser" ? (
            <label className="quick-select-row">
              <span><strong>Recognition language</strong><small>The browser recognizer listens primarily for this language.</small></span>
              <select value={preferences.voiceInputLanguage} onChange={event => onPreferencesChange({ ...preferences, voiceInputLanguage: event.target.value, voiceLanguage: event.target.value })}>
                {LANGUAGE_OPTIONS.map(language => <option key={language.tag} value={language.tag}>{language.label}</option>)}
              </select>
            </label>
          ) : (
            <label className="quick-select-row">
              <span><strong>Local recognition model</strong><small>Tiny is fastest; Base is balanced; Small is more accurate but heavier. The first use downloads the model.</small></span>
              <select value={preferences.voiceWhisperModel} onChange={event => onPreferencesChange({ ...preferences, voiceWhisperModel: event.target.value as BuddyPreferences["voiceWhisperModel"] })}>
                <option value="tiny">Tiny — fastest</option>
                <option value="base">Base — balanced</option>
                <option value="small">Small — better accuracy</option>
              </select>
            </label>
          )}

          <label className="quick-select-row">
            <span><strong>Reply language behaviour</strong><small>Follow what you speak, force one language, or allow a natural English mix.</small></span>
            <select value={preferences.voiceReplyLanguageMode} onChange={event => onPreferencesChange({ ...preferences, voiceReplyLanguageMode: event.target.value as BuddyPreferences["voiceReplyLanguageMode"] })}>
              <option value="follow-input">Follow the language I use</option>
              <option value="fixed">Always answer in the selected language</option>
              <option value="mixed">Mixed language allowed</option>
            </select>
          </label>

          {preferences.voiceReplyLanguageMode !== "follow-input" && (
            <label className="quick-select-row">
              <span><strong>Reply language</strong><small>Used for AI replies, local utilities, presets, and voice selection.</small></span>
              <select value={preferences.voiceReplyLanguage} onChange={event => onPreferencesChange({ ...preferences, voiceReplyLanguage: event.target.value })}>
                {LANGUAGE_OPTIONS.map(language => <option key={language.tag} value={language.tag}>{language.label}</option>)}
              </select>
            </label>
          )}

          <label className="quick-select-row">
            <span><strong>Voice gender</strong><small>Follow the current model or force female/male.</small></span>
            <select value={preferences.voiceGenderPreference} onChange={event => onPreferencesChange({ ...preferences, voiceGenderPreference: event.target.value as BuddyPreferences["voiceGenderPreference"], voiceURI: null, piperVoiceId: null, customVoiceProfileId: null })}>
              <option value="follow-character">Follow character ({characterGender === "feminine" ? "female" : "male"})</option>
              <option value="feminine">Female</option>
              <option value="masculine">Male</option>
            </select>
          </label>

          <label className="quick-select-row">
            <span><strong>Voice source</strong><small>Choose a live TTS engine or a pre-generated custom clip pack.</small></span>
            <select value={preferences.voiceSource} onChange={event => onPreferencesChange({ ...preferences, voiceSource: event.target.value as BuddyPreferences["voiceSource"] })}>
              <option value="system">Windows system voice</option>
              <option value="piper">Free offline Piper voice</option>
              <option value="gtts">Google online voice (gTTS)</option>
              <option value="edge">Microsoft Edge neural voice</option>
              <option value="voice-pack">Pre-generated custom voice pack</option>
              <option value="custom">Custom cloned voice (XTTS)</option>
            </select>
          </label>

          {preferences.voiceSource === "system" && (
            <label className="quick-select-row">
              <span><strong>{preferredGender === "feminine" ? "Female" : "Male"} system voice</strong><small>Install additional Windows voices if this list is empty.</small></span>
              <select value={preferences.voiceURI ?? ""} onChange={event => onPreferencesChange({ ...preferences, voiceURI: event.target.value || null })}>
                <option value="">Automatically choose matching voice</option>
                {filteredVoices.map(voice => <option key={voice.voiceURI} value={voice.voiceURI}>{voice.name} · {voice.lang}</option>)}
              </select>
            </label>
          )}

          {preferences.voiceSource === "gtts" && (
            <label className="quick-select-row">
              <span><strong>Google online voice accent</strong><small>Uses gTTS/Google Translate speech. Internet required; this is not the Google Assistant voice and does not clone speakers.</small></span>
              <select value={preferences.gttsTld} onChange={event => onPreferencesChange({ ...preferences, gttsTld: event.target.value })}>
                <option value="co.in">English — India</option>
                <option value="us">English — United States</option>
                <option value="co.uk">English — United Kingdom</option>
                <option value="com.au">English — Australia</option>
                <option value="ca">English — Canada</option>
                <option value="com">Automatic/local accent</option>
              </select>
            </label>
          )}

          {preferences.voiceSource === "edge" && (
            <section className="edge-voice-settings">
              <label className="quick-select-row">
                <span><strong>Edge voice language to configure</strong><small>Save a separate preferred voice for each reply language.</small></span>
                <select value={edgeConfigLanguage} onChange={event => onPreferencesChange({ ...preferences, edgeVoiceConfigLanguage: event.target.value })}>
                  {LANGUAGE_OPTIONS.map(language => <option key={language.tag} value={language.tag}>{language.label}</option>)}
                </select>
              </label>
              <label className="quick-select-row">
                <span><strong>{preferredGender === "feminine" ? "Female" : "Male"} Edge neural voice</strong><small>The catalogue is loaded dynamically from Edge TTS and cached for offline settings access.</small></span>
                <select value={configuredEdgeVoiceId} onChange={event => {
                  const nextId = event.target.value;
                  const nextMap = { ...preferences.edgeVoiceByLanguage };
                  if (nextId) nextMap[edgeConfigLanguage] = nextId;
                  else delete nextMap[edgeConfigLanguage];
                  onPreferencesChange({ ...preferences, edgeVoiceId: nextId || null, edgeVoiceByLanguage: nextMap });
                }}>
                  <option value="">Automatically choose a matching voice</option>
                  {filteredEdge.map(voice => <option key={voice.id} value={voice.id}>{voice.label} · {voice.language}{voice.multilingual ? " · multilingual" : ""}</option>)}
                </select>
              </label>
              <label className="quick-select-row">
                <span><strong>Edge failure fallback</strong><small>Used only after Edge retries the selected and compatible backup voices.</small></span>
                <select value={preferences.edgeFallbackSource} onChange={event => onPreferencesChange({ ...preferences, edgeFallbackSource: event.target.value as BuddyPreferences["edgeFallbackSource"] })}>
                  <option value="system">Windows system voice</option>
                  <option value="gtts">gTTS online voice</option>
                  <option value="none">No automatic fallback</option>
                </select>
              </label>
              <button type="button" onClick={() => void onRefreshEdgeVoices()}>Refresh Edge voice catalogue</button>
            </section>
          )}

          {preferences.voiceSource === "voice-pack" && (
            <section className="voice-pack-help">
              <strong>Pre-generated custom voice pack</strong>
              <p>Desktop Buddy plays your exported custom-voice clips for fixed local replies. Put the files and manifest in <code>public/assets/voice-packs/custom/</code>. Dynamic replies fall back to gTTS.</p>
              <small>See <code>docs/VOICE_PACK_GUIDE.md</code> for every supported response ID.</small>
            </section>
          )}

          {preferences.voiceSource === "piper" && (
            <section className="piper-voice-list">
              <strong>{preferredGender === "feminine" ? "Female" : "Male"} offline voices</strong>
              {filteredPiper.map(voice => (
                <div key={voice.id} className="piper-voice-row">
                  <label><input type="radio" checked={preferences.piperVoiceId === voice.id} onChange={() => onPreferencesChange({ ...preferences, piperVoiceId: voice.id })} /> {voice.label}</label>
                  {!voice.installed && <button type="button" onClick={() => void onInstallPiperVoice(voice.id)}>Download</button>}
                  {voice.installed && <span>installed</span>}
                </div>
              ))}
              {filteredPiper.length === 0 && <p>Refresh the local voice engine to load Piper voices.</p>}
            </section>
          )}

          {preferences.voiceSource === "custom" && (
            <label className="quick-select-row">
              <span><strong>{preferredGender === "feminine" ? "Female" : "Male"} custom voice</strong><small>XTTS must prepare the profile successfully; there is no silent system fallback.</small></span>
              <select value={preferences.customVoiceProfileId ?? ""} onChange={event => onPreferencesChange({ ...preferences, customVoiceProfileId: event.target.value || null })}>
                <option value="">Choose a prepared custom voice</option>
                {filteredCustom.map(profile => <option key={profile.id} value={profile.id}>{profile.name} · {profile.processingState}</option>)}
              </select>
            </label>
          )}

          <label className="quick-select-row"><span><strong>Speech speed</strong><small>Base output speed.</small></span><select value={preferences.voiceRate} onChange={event => onPreferencesChange({ ...preferences, voiceRate: Number(event.target.value) })}><option value={0.8}>Slow</option><option value={1}>Normal</option><option value={1.2}>Fast</option><option value={1.4}>Very fast</option></select></label>
          <label className="quick-select-row"><span><strong>Voice pitch</strong><small>Used by system and Edge voices; some other engines may ignore it.</small></span><select value={preferences.voicePitch} onChange={event => onPreferencesChange({ ...preferences, voicePitch: Number(event.target.value) })}><option value={0.8}>Lower</option><option value={1}>Normal</option><option value={1.2}>Higher</option><option value={1.4}>Very high</option></select></label>

          <CustomVoiceProfilePanel
            profiles={voiceSnapshot.customVoices}
            engine={voiceSnapshot.cloneEngine}
            selectedProfileId={preferences.customVoiceProfileId}
            defaultGender={preferredGender}
            onSave={onSaveCustomVoice}
            onProcess={onProcessCustomVoice}
            onDelete={onDeleteCustomVoice}
            onSelect={customVoiceProfileId => onPreferencesChange({ ...preferences, voiceSource: "custom", customVoiceProfileId })}
            onRefreshEngine={onRefreshVoiceEngine}
            onStartXtts={onStartXttsEngine}
            onStopXtts={onStopXttsEngine}
            onStopEngine={onStopLocalVoiceEngine}
          />

          <AIProviderPanel
            snapshot={aiProviderSnapshot}
            onRefresh={onAIProviderRefresh}
            onSaveProvider={onAIProviderSave}
            onRemoveProvider={onAIProviderRemove}
            onAddCredential={onAIProviderAddCredential}
            onUpdateCredential={onAIProviderUpdateCredential}
            onDeleteCredential={onAIProviderDeleteCredential}
            onResetCredential={onAIProviderResetCredential}
            onUpdateRouting={onAIProviderUpdateRouting}
            onTestProvider={onAIProviderTest}
            onExecuteTest={onAIProviderExecuteTest}
          />

          <label className="quick-select-row"><span><strong>Menu auto-close</strong><small>Close unused radial controls.</small></span><select value={preferences.radialMenuAutoCloseMs} onChange={event => onPreferencesChange({ ...preferences, radialMenuAutoCloseMs: Number(event.target.value) })}><option value={5_000}>5 seconds</option><option value={10_000}>10 seconds</option><option value={20_000}>20 seconds</option><option value={60_000}>1 minute</option></select></label>
        </div>
      )}
    </aside>
  );
}

function panelTitle(action: RadialActionId): string {
  switch (action) {
    case "talk": return "Talk";
    case "tasks": return "AI activity";
    case "companion": return "Companion";
    case "settings": return "Settings";
    case "personality": return "Personality";
    case "security": return "Security";
    case "voice": return "Voice";
    case "memory": return "Memory";
    default: return "Desktop Buddy";
  }
}

function ToggleRow({ label, description, checked, onChange }: { readonly label: string; readonly description: string; readonly checked: boolean; readonly onChange: (checked: boolean) => void }) {
  return <label className="quick-toggle-row"><span><strong>{label}</strong><small>{description}</small></span><input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} /><i aria-hidden="true" /></label>;
}
