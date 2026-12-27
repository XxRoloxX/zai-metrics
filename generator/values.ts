export type Mode = 'random' | 'sine' | 'walk';

export interface Signal {
  mode: Mode;
  min: number;
  max: number;
  /** Length of one sine cycle in seconds. */
  period: number;
  /** Random disturbance of the sine wave, as a fraction of the range. */
  noise: number;
}

/** Returns a function giving the value at a moment; it always stays within [min, max]. */
export function createSignal({ mode, min, max, period, noise }: Signal, random = Math.random) {
  const range = max - min;
  let walk = min + range / 2;
  const clamp = (value: number) => Math.min(max, Math.max(min, value));
  const round = (value: number) => clamp(Math.round(value * 100) / 100);

  return (moment: Date): number => {
    if (mode === 'random') return round(min + random() * range);
    if (mode === 'walk') {
      walk = clamp(walk + (random() - 0.5) * range * 0.15);
      return round(walk);
    }
    const phase = (moment.getTime() / 1000 / period) * 2 * Math.PI;
    const wave = min + range / 2 + Math.sin(phase) * (range / 2) * (1 - noise);
    return round(wave + (random() - 0.5) * range * noise);
  };
}
