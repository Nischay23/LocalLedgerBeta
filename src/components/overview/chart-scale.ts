/** Candidate axis steps in whole rupees; the chart picks the smallest that needs 5 ticks or fewer. */
const STEPS_RUPEES = [
  1_000n,
  2_000n,
  5_000n,
  10_000n,
  20_000n,
  25_000n,
  50_000n,
  100_000n,
  200_000n,
  250_000n,
  500_000n,
  1_000_000n,
  5_000_000n,
  10_000_000n,
];

export interface ChartScale {
  /** Axis step in minor units. */
  step: bigint;
  /** Axis maximum in minor units (a multiple of step, at least one step). */
  top: bigint;
  /** Tick values in minor units, from 0 up to top. */
  ticks: bigint[];
}

/**
 * Chooses a readable axis for non-negative amounts in minor units. Uses bigint arithmetic so no
 * monetary value is ever converted to a floating point number.
 */
export function chartScale(maxMinor: bigint): ChartScale {
  const max = maxMinor > 0n ? maxMinor : 0n;
  let step = (STEPS_RUPEES[STEPS_RUPEES.length - 1] ?? 1n) * 100n;
  for (const candidate of STEPS_RUPEES) {
    const minor = candidate * 100n;
    if ((max + minor - 1n) / minor <= 5n) {
      step = minor;
      break;
    }
  }
  while (max > step * 5n) step *= 10n;
  const count = max === 0n ? 1n : (max + step - 1n) / step;
  const top = count * step;
  const ticks: bigint[] = [];
  for (let i = 0n; i <= count; i += 1n) ticks.push(i * step);
  return { step, top, ticks };
}

/** Pixel length of a bar: floor(value / top * pixels), computed in bigint. Negative values draw nothing. */
export function barLength(valueMinor: bigint, top: bigint, pixels: number): number {
  if (valueMinor <= 0n || top <= 0n) return 0;
  const clamped = valueMinor > top ? top : valueMinor;
  return Number((clamped * BigInt(pixels)) / top);
}
