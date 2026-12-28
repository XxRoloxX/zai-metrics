import { setTimeout as sleep } from 'node:timers/promises';

export interface Target {
  url: string;
  key: string;
}

export interface Run {
  target: Target;
  value: (moment: Date) => number;
  /** Number of results; 0 means until interrupted (live mode only). */
  count: number;
  /** Seconds between results. */
  interval: number;
  /** When set, send `count` past results ending at this moment, without waiting. */
  historyEnd?: Date;
  report?: (line: string) => void;
}

export interface Summary {
  accepted: number;
  rejected: number;
  failed: number;
}

export class InvalidKeyError extends Error {}

async function post({ url, key }: Target, value: number, timestamp?: string) {
  const response = await fetch(`${url.replace(/\/+$/, '')}/api/measurements`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-API-Key': key },
    body: JSON.stringify({ value, timestamp }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = (await response.json().catch(() => ({}))) as { detail?: string; timestamp?: string };
  return { status: response.status, body };
}

/** Sends one result. A network problem is an outcome; a refused key ends the run. */
async function sendOne(target: Target, value: number, moment: Date, isHistory: boolean) {
  let response;
  try {
    // Live results carry no timestamp: the server stamps them on arrival.
    response = await post(target, value, isHistory ? moment.toISOString() : undefined);
  } catch (error) {
    const cause = (error as { cause?: Error }).cause ?? (error as Error);
    return { outcome: 'failed', line: `FAILED    ${moment.toISOString()}  ${value}  (${cause.message})` } as const;
  }

  const { status, body } = response;
  if (status === 401) throw new InvalidKeyError('The API key was refused: it is wrong or the sensor has been deregistered.');
  if (status === 201) return { outcome: 'accepted', line: `OK        ${body.timestamp}  ${value}` } as const;
  const line = `REJECTED  ${moment.toISOString()}  ${value}  (${status}: ${body.detail ?? 'no details'})`;
  return { outcome: 'rejected', line } as const;
}

export async function run({ target, value, count, interval, historyEnd, report = console.log }: Run): Promise<Summary> {
  const summary: Summary = { accepted: 0, rejected: 0, failed: 0 };
  if (historyEnd && count < 1) throw new Error('A history needs a count of at least 1');

  for (let index = 0; count === 0 || index < count; index++) {
    if (!historyEnd && index > 0) await sleep(interval * 1000);
    const moment = historyEnd ? new Date(historyEnd.getTime() - (count - 1 - index) * interval * 1000) : new Date();
    const { outcome, line } = await sendOne(target, value(moment), moment, Boolean(historyEnd));
    summary[outcome]++;
    report(line);
  }
  return summary;
}
