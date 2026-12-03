import { MAX_AXIS_LABEL, axisKey } from "@smart-engineer/building-model";

/** 0 -> A, 25 -> Z, 26 -> AA, ... */
export function letterLabel(index: number): string {
  let label = "";
  for (let n = index; n >= 0; n = Math.floor(n / 26) - 1) label = String.fromCharCode(65 + (n % 26)) + label;
  return label;
}

/**
 * The next free label: letters (A, B, ...) or numbers (1, 2, ...), skipping the ones in use.
 * Grids usually name one direction with letters and the other with numbers.
 */
export function nextAxisLabel(used: string[], kind: "letter" | "number"): string {
  const taken = new Set(used.map(axisKey));
  for (let i = 0; ; i++) {
    const label = kind === "letter" ? letterLabel(i) : String(i + 1);
    if (label.length > MAX_AXIS_LABEL) return label.slice(0, MAX_AXIS_LABEL);
    if (!taken.has(axisKey(label))) return label;
  }
}
