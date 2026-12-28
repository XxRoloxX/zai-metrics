import { parseArgs } from 'node:util';
import { InvalidKeyError, run } from './send.ts';
import { createSignal, type Mode } from './values.ts';

const HELP = `Sensor emulator: sends results to POST /api/measurements.

Usage: node generator/generate.ts --key <API key> [options]

  --url <address>     API address (default: $API_URL or http://localhost:3000)
  --key <key>         sensor API key (default: $SENSOR_API_KEY)
  --count <n>         number of results, 0 = until Ctrl+C (default: 10)
  --interval <s>      seconds between results (default: 5)
  --mode <mode>       random | sine | walk (default: random)
  --min <x> --max <x> value range (default: 0 and 100)
  --period <s>        length of one sine cycle (default: 86400)
  --noise <0..1>      disturbance of the sine wave (default: 0.1)
  --history           send past results immediately, spaced by --interval
  --end <ISO time>    time of the last historical result (default: now)
  --help              show this text

Examples:
  node generator/generate.ts --key KEY --history --count 48 --interval 3600 --mode sine --min 20 --max 60
  node generator/generate.ts --key KEY --count 0 --interval 10 --mode walk --min 5 --max 60
`;

function fail(message: string): never {
  console.error(`${message}\nRun with --help to see the options.`);
  process.exit(2);
}

// parseArgs refuses `--min -5`; write it as `--min=-5` first.
function joinNegativeNumbers(argv: string[]): string[] {
  const joined: string[] = [];
  for (const arg of argv) {
    const previous = joined.at(-1);
    if (/^-\.?\d/.test(arg) && previous?.startsWith('--') && !previous.includes('=')) {
      joined[joined.length - 1] = `${previous}=${arg}`;
    } else joined.push(arg);
  }
  return joined;
}

function options() {
  try {
    return parseArgs({
      args: joinNegativeNumbers(process.argv.slice(2)),
      options: {
        url: { type: 'string', default: process.env.API_URL || 'http://localhost:3000' },
        key: { type: 'string', default: process.env.SENSOR_API_KEY },
        count: { type: 'string', default: '10' },
        interval: { type: 'string', default: '5' },
        mode: { type: 'string', default: 'random' },
        min: { type: 'string', default: '0' },
        max: { type: 'string', default: '100' },
        period: { type: 'string', default: '86400' },
        noise: { type: 'string', default: '0.1' },
        history: { type: 'boolean', default: false },
        end: { type: 'string' },
        help: { type: 'boolean', default: false },
      },
    }).values;
  } catch (error) {
    return fail((error as Error).message);
  }
}

const args = options();
if (args.help) {
  console.log(HELP);
  process.exit(0);
}

function number(name: 'count' | 'interval' | 'min' | 'max' | 'period' | 'noise'): number {
  const raw = args[name]!;
  const value = Number(raw);
  if (raw.trim() === '' || !Number.isFinite(value)) fail(`--${name} must be a number`);
  return value;
}

const [count, interval, min, max, period, noise] = [
  number('count'),
  number('interval'),
  number('min'),
  number('max'),
  number('period'),
  number('noise'),
];
const mode = args.mode as Mode;
const historyEnd = args.history ? new Date(args.end ?? Date.now()) : undefined;

if (!args.key) fail('Give the sensor API key with --key or SENSOR_API_KEY');
if (!['random', 'sine', 'walk'].includes(mode)) fail('--mode must be random, sine or walk');
if (!Number.isInteger(count) || count < 0) fail('--count must be a whole number, 0 or more');
if (interval <= 0 || period <= 0) fail('--interval and --period must be positive');
if (min > max) fail('--min must not be greater than --max');
if (noise < 0 || noise > 1) fail('--noise must be between 0 and 1');
if (historyEnd && Number.isNaN(historyEnd.getTime())) fail('--end is not a valid time');
if (historyEnd && count < 1) fail('--history needs --count of at least 1');
if (!historyEnd && args.end) fail('--end only works together with --history');

try {
  const summary = await run({
    target: { url: args.url!, key: args.key },
    value: createSignal({ mode, min, max, period, noise }),
    count,
    interval,
    historyEnd,
  });
  console.log(`Done: ${summary.accepted} accepted, ${summary.rejected} rejected, ${summary.failed} failed.`);
  process.exitCode = summary.rejected || summary.failed ? 1 : 0;
} catch (error) {
  if (!(error instanceof InvalidKeyError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
