import { useId } from "react";
import { parseNumberField, type NumberRange } from "../../lib/number-field";

/**
 * A number input that keeps the typed text, so "-", "." and an empty box stay
 * as typed instead of becoming 0. Read the value with parseNumberField.
 * A non-empty invalid value shows its error next to the input, linked with
 * aria-describedby; clearing the box removes the message.
 */
export function NumberField({ label, value, onChange, range = {}, disabled }: { label: string; value: string; onChange: (text: string) => void; range?: NumberRange; disabled?: boolean }) {
  const { error } = parseNumberField(label, value, range);
  const errorId = useId();
  const shownError = value.trim() ? error : null;
  // iOS numeric keypads have no minus key.
  const inputMode = range.min !== undefined && range.min >= 0 ? range.integer ? "numeric" : "decimal" : undefined;
  return <label>{label}<input disabled={disabled} type="text" inputMode={inputMode} value={value} aria-invalid={shownError ? true : undefined} aria-describedby={shownError ? errorId : undefined} spellCheck={false} onChange={(event) => onChange(event.target.value)} />{shownError ? <span id={errorId} className="number-field-error" role="alert">{shownError}</span> : null}</label>;
}
