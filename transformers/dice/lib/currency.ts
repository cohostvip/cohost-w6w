/**
 * Cohost money is a single string `"USD,1000"`: ISO currency, a comma, then the value in
 * minor units (cents). DICE already reports integer cents, so amounts carry across unchanged.
 */

/** Build a Cohost amount string from a minor-unit integer (never negative). */
export function cohostAmount(currency: string, minorUnits: number): string {
  return `${currency.toUpperCase()},${Math.max(0, Math.round(minorUnits))}`;
}

/** A DICE money field as minor units: `0` when absent or not a finite number. */
export function cents(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.round(value) : 0;
}
