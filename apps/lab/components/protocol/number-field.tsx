import { parseNumberField, type NumberRange } from "../../lib/number-field";

/**
 * A number input that keeps the typed text, so "-", "." and an empty box stay
 * as typed instead of becoming 0. Read the value with parseNumberField.
 */
export function NumberField({ label, value, onChange, range = {}, disabled }: { label: string; value: string; onChange: (text: string) => void; range?: NumberRange; disabled?: boolean }) {
  const { error } = parseNumberField(label, value, range);
  // iOS numeric keypads have no minus key.
  const inputMode = range.min !== undefined && range.min >= 0 ? range.integer ? "numeric" : "decimal" : undefined;
  return <label>{label}<input disabled={disabled} type="text" inputMode={inputMode} value={value} aria-invalid={error ? true : undefined} spellCheck={false} onChange={(event) => onChange(event.target.value)} /></label>;
}
