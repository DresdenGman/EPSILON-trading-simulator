export type NumberRange = { min?: number; max?: number; integer?: boolean };
export type ParsedNumber = { value: number; error: string | null };

// isRule rejects thresholds beyond ±1,000.
export const THRESHOLD_RANGE: NumberRange = { min: -1_000, max: 1_000 };

const NUMBER = /^-?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i;

/**
 * Read the text of a number field. Empty, half-typed ("-", ".") or out-of-range
 * text gives an error that names the field and a NaN value, never 0.
 */
export function parseNumberField(label: string, text: string, range: NumberRange = {}): ParsedNumber {
  const trimmed = text.trim();
  const invalid = (error: string): ParsedNumber => ({ value: Number.NaN, error: `${label} ${error}.` });
  if (!trimmed) return invalid("is empty");
  if (!NUMBER.test(trimmed)) return invalid("is not a number");
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return invalid("is not a number");
  if (range.integer && !Number.isInteger(value)) return invalid("must be a whole number");
  const { min, max } = range;
  if ((min !== undefined && value < min) || (max !== undefined && value > max)) {
    return invalid(min !== undefined && max !== undefined ? `must be between ${min} and ${max}` : min !== undefined ? `must be at least ${min}` : `must be at most ${max}`);
  }
  return { value, error: null };
}
