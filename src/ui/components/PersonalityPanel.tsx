import { useEffect, useState } from "react";
import type { PersonalityBehaviour, PersonalityProfile, PersonalitySnapshot, PersonalityTone } from "../../personality/models/PersonalityTypes";

interface PersonalityPanelProps {
  readonly snapshot: PersonalitySnapshot;
  readonly onSave: (profile: PersonalityProfile) => Promise<void>;
  readonly onReset: () => Promise<void>;
}

const TONE_FIELDS: readonly { key: keyof PersonalityTone; label: string }[] = [
  { key: "confidence", label: "Confidence" },
  { key: "warmth", label: "Warmth" },
  { key: "flirtiness", label: "Flirtiness" },
  { key: "teasing", label: "Teasing" },
  { key: "strictness", label: "Strictness" },
  { key: "tsundere", label: "Tsundere" },
  { key: "humor", label: "Humor" },
  { key: "formality", label: "Formality" },
];

const BEHAVIOUR_FIELDS: readonly { key: keyof PersonalityBehaviour; label: string }[] = [
  { key: "correctUserWhenNecessary", label: "Correct me when necessary" },
  { key: "avoidConstantFlirting", label: "Avoid constant flirting" },
  { key: "showConcernIndirectly", label: "Show concern indirectly" },
  { key: "admitUncertainty", label: "Admit uncertainty" },
  { key: "avoidFakeActions", label: "Never pretend an action happened" },
  { key: "preferDirectAnswers", label: "Prefer direct answers" },
];

export function PersonalityPanel({ snapshot, onSave, onReset }: PersonalityPanelProps) {
  const [draft, setDraft] = useState(snapshot.profile);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => setDraft(snapshot.profile), [snapshot.profile]);

  const run = async (action: () => Promise<void>, success: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      setMessage(success);
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="personality-panel">
      <div className="personality-heading">
        <div><strong>Personality</strong><small>{snapshot.source === "factory" ? "Factory default" : "Custom runtime profile"}</small></div>
        <span>{snapshot.gender === "feminine" ? "Female character" : "Male character"}</span>
      </div>

      <label><span>Profile name</span><input value={draft.displayName} onChange={event => setDraft({ ...draft, displayName: event.target.value })} /></label>
      <label><span>Description</span><textarea rows={3} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })} /></label>

      <div className="personality-tone-grid">
        {TONE_FIELDS.map(field => (
          <label key={field.key}>
            <span>{field.label}<b>{Math.round(draft.tone[field.key] * 100)}%</b></span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={draft.tone[field.key]}
              onChange={event => setDraft({
                ...draft,
                tone: { ...draft.tone, [field.key]: Number(event.target.value) },
              })}
            />
          </label>
        ))}
      </div>

      <fieldset className="personality-behaviour-grid">
        <legend>Behaviour switches</legend>
        {BEHAVIOUR_FIELDS.map(field => (
          <label key={field.key}>
            <input
              type="checkbox"
              checked={draft.behaviour[field.key]}
              onChange={event => setDraft({
                ...draft,
                behaviour: { ...draft.behaviour, [field.key]: event.target.checked },
              })}
            />
            <span>{field.label}</span>
          </label>
        ))}
      </fieldset>

      <label><span>System rules, one per line</span><textarea
        rows={7}
        value={draft.systemRules.join("\n")}
        onChange={event => setDraft({ ...draft, systemRules: event.target.value.split(/\r?\n/u).map(line => line.trim()).filter(Boolean) })}
      /></label>

      <div className="personality-actions">
        <button type="button" disabled={busy} onClick={() => void run(() => onSave(draft), "Personality saved.")}>Save personality</button>
        <button type="button" disabled={busy} onClick={() => void run(onReset, "Factory personality restored.")}>Reset to factory</button>
      </div>
      <small>Factory files: <code>src/config/personalities/{snapshot.gender === "feminine" ? "female" : "male"}.default.json</code></small>
      {message && <p className="personality-message">{message}</p>}
    </section>
  );
}
