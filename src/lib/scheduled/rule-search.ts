/**
 * Every search of an RRULE for a date, with a limit on the work one search can do.
 *
 * rrule answers "the first date after X" by walking the rule from its start, one period of its
 * frequency at a time, and has no limit of its own. Three kinds of rule that it accepts make that
 * walk long or endless:
 *
 * - **Stepping that never lands.** Under `FREQ=HOURLY` or `MINUTELY`, rrule adds `INTERVAL` until
 *   the hour is in `BYHOUR` and the minute in `BYMINUTE`. `FREQ=HOURLY;INTERVAL=2;BYHOUR=9` from
 *   08:00 only ever sees even hours, so that loop never ends. `assertLands` replays the stepping
 *   over the 1,440 minutes of a day and refuses such a rule.
 * - **No date for a long way.** A rule nothing satisfies (`FREQ=MINUTELY;BYSETPOS=2`, the 30th of
 *   February) is walked to the year 9999. `StepBudget` stops the walk after `MAX_PERIODS`.
 * - **A start long ago.** The walk to today begins at the start, so an every-minute rule cost
 *   about a second more for each year it had been running. `anchorFor` begins the walk a whole
 *   number of intervals later instead, where that cannot change the answer.
 *
 * Dates here are "floating": a local wall-clock time written as if it were UTC, which is how
 * `schedule.ts` hands rrule a time with no zone.
 *
 * This file imports nothing from the app, so its tests can load it in a worker thread and end a
 * search that does not come back.
 */

import * as rruleModule from "rrule";
import type { RRule as RRuleType } from "rrule";

function resolveRRule(): typeof RRuleType {
  if (typeof rruleModule.RRule === "function") return rruleModule.RRule;
  const commonJs = Reflect.get(rruleModule, "default") as Partial<typeof import("rrule")> | undefined;
  if (typeof commonJs?.RRule === "function") return commonJs.RRule;
  throw new Error("rrule did not expose RRule through either its ESM or CommonJS entry point");
}

export const RRule = resolveRRule();

type RuleOptions = RRuleType["options"];

/** The most periods of its frequency one search may walk: about a quarter of a second of rrule. */
export const MAX_PERIODS = 100_000;

/** rrule reads `options.interval` twice for each period it walks. */
const READS_PER_PERIOD = 2;

const TOO_LONG = `RRULE takes too long to evaluate: no run was found within ${MAX_PERIODS.toLocaleString("en-US")} periods of its frequency`;

/** The work one search may still do. A `RangeError`, like every other refusal of a schedule. */
export class StepBudget {
  private left = MAX_PERIODS * READS_PER_PERIOD;

  spend(): void {
    if (--this.left < 0) throw new RangeError(TOO_LONG);
  }
}

function basicDate(date: Date): string {
  const two = (value: number): string => value.toString().padStart(2, "0");
  return `${date.getUTCFullYear().toString().padStart(4, "0")}${two(date.getUTCMonth() + 1)}${two(date.getUTCDate())}T${two(date.getUTCHours())}${two(date.getUTCMinutes())}00Z`;
}

/**
 * Where rrule's hour stepping lands from `hour`, or `null` when it never does. A copy of rrule's
 * `DateTime.addHours`, without the date. Hours repeat after 24 steps, so 24 turns decide it.
 */
function landHour(hour: number, step: number, filtered: boolean, byhour: number[]): number | null {
  let at = filtered ? hour + Math.floor((23 - hour) / step) * step : hour;
  for (let turn = 0; turn < 24; turn++) {
    at = (at + step) % 24;
    if (byhour.length === 0 || byhour.includes(at)) return at;
  }
  return null;
}

/** The same for rrule's `DateTime.addMinutes`, on a minute of the day. 1,440 turns decide it. */
function landMinute(minuteOfDay: number, step: number, filtered: boolean, byhour: number[], byminute: number[]): number | null {
  let hour = Math.floor(minuteOfDay / 60);
  let minute = minuteOfDay % 60;
  if (filtered) minute += Math.floor((1439 - minuteOfDay) / step) * step;
  for (let turn = 0; turn < 1440; turn++) {
    minute += step;
    const hours = Math.floor(minute / 60);
    if (hours > 0) {
      minute %= 60;
      const landed = landHour(hour, hours, false, byhour);
      if (landed === null) return null;
      hour = landed;
    }
    if ((byhour.length === 0 || byhour.includes(hour)) && (byminute.length === 0 || byminute.includes(minute))) return hour * 60 + minute;
  }
  return null;
}

const present = (values: unknown[] | null | undefined): boolean => Array.isArray(values) && values.length > 0;

/** rrule jumps to the end of a day none of whose dates pass the rule; only these parts drop a date. */
function dropsDays(options: RuleOptions): boolean {
  return (
    present(options.bymonth) || present(options.byweekno) || present(options.byweekday) || present(options.bynweekday) ||
    present(options.bymonthday) || present(options.bynmonthday) || present(options.byyearday)
  );
}

/**
 * Refuse an hourly or minutely rule whose stepping can reach a time of day it never leaves. Follows
 * every time of day the stepping can reach from the start: at most 1,440 of them.
 */
function assertLands(options: RuleOptions): void {
  const hourly = options.freq === RRule.HOURLY;
  if (!hourly && options.freq !== RRule.MINUTELY) return;
  const byhour = options.byhour ?? [];
  const byminute = hourly ? [] : (options.byminute ?? []);
  if (byhour.length === 0 && byminute.length === 0) return;
  const jumps = dropsDays(options) ? [false, true] : [false];
  const start = options.dtstart.getUTCHours() * 60 + options.dtstart.getUTCMinutes();
  const seen = new Set([start]);
  const queue = [start];
  for (let at = queue.pop(); at !== undefined; at = queue.pop()) {
    for (const filtered of jumps) {
      const hour = Math.floor(at / 60);
      const landedHour = hourly ? landHour(hour, options.interval, filtered, byhour) : null;
      const next = hourly ? (landedHour === null ? null : landedHour * 60 + (at % 60)) : landMinute(at, options.interval, filtered, byhour, byminute);
      if (next === null) throw new RangeError(`RRULE never runs: from its start time, stepping by INTERVAL=${options.interval} never reaches a time its ${hourly ? "BYHOUR" : "BYHOUR or BYMINUTE"} allows`);
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
}

/** The rule from `start`, refused if its stepping never lands. */
function ruleFrom(start: Date, rrule: string): RRuleType {
  const rule = RRule.fromString(`DTSTART:${basicDate(start)}\nRRULE:${rrule}`);
  assertLands(rule.options);
  return rule;
}

/**
 * Charge `budget` for every period the rule walks. rrule has no hook for this, but its loop reads
 * `options.interval` on each turn, so that read is the meter. If a later rrule stopped reading it,
 * the limit would stop working and the tests that walk an empty rule in a worker would time out.
 */
function metered(rule: RRuleType, budget: StepBudget): RRuleType {
  const { interval } = rule.options;
  rule.options = Object.defineProperty({ ...rule.options }, "interval", {
    enumerable: true,
    get: () => {
      budget.spend();
      return interval;
    },
  });
  return rule;
}

const PERIOD_MS: Partial<Record<number, number>> = {
  [RRule.MINUTELY]: 60_000,
  [RRule.HOURLY]: 3_600_000,
  [RRule.DAILY]: 86_400_000,
  [RRule.WEEKLY]: 604_800_000,
};

/**
 * The length of one `INTERVAL` when the walk may begin any whole number of them after the start
 * and give the same dates, or `null` when it must begin at the start:
 *
 * - `COUNT` counts from the start.
 * - Months and years are not a fixed length, and a rule that old is still a short walk.
 * - Under `FREQ=MINUTELY` with `BYHOUR`, rrule skips whole hours to reach an allowed one. That
 *   keeps the minutes in step only when `INTERVAL` divides 60 or is a multiple of it, and after a
 *   day it dropped the skip is many hours long, so where it lands depends on where it began.
 */
function movableStep(options: RuleOptions): number | null {
  const period = PERIOD_MS[options.freq];
  if (period === undefined || (options.count !== null && options.count !== undefined)) return null;
  const { interval } = options;
  if (options.freq === RRule.MINUTELY && present(options.byhour) && (dropsDays(options) || (60 % interval !== 0 && interval % 60 !== 0))) return null;
  return period * interval;
}

/** The start, or the point `back` whole steps before the last one at or before `target`. */
function anchorFor(start: Date, step: number | null, target: Date, back: number): Date {
  if (step === null) return start;
  const steps = Math.floor((target.getTime() - start.getTime()) / step) - back;
  return steps > 0 ? new Date(start.getTime() + steps * step) : start;
}

/** The first date of the rule strictly after `after`, or `null` when the rule has ended. */
export function ruleDateAfter(start: Date, rrule: string, after: Date, budget = new StepBudget()): Date | null {
  const step = movableStep(ruleFrom(start, rrule).options);
  // Two steps back: the first week a weekly rule walks is cut short at its start, and BYSETPOS
  // counts within the week, so the dates of that first week must all fall before `after`.
  return metered(ruleFrom(anchorFor(start, step, after, 2), rrule), budget).after(after, false);
}

/** The last date of the rule at or before `at`, or `null` when it has none yet. */
export function ruleDateAtOrBefore(start: Date, rrule: string, at: Date, budget = new StepBudget()): Date | null {
  const step = movableStep(ruleFrom(start, rrule).options);
  for (let back = 8; ; back *= 8) {
    const anchor = anchorFor(start, step, at, back);
    const found = metered(ruleFrom(anchor, rrule), budget).before(at, true);
    if (step === null || anchor.getTime() === start.getTime()) return found;
    // A date in the anchor's own, possibly cut-short, period is not trusted: look further back.
    if (found && found.getTime() >= anchor.getTime() + step) return found;
  }
}

const LAST_DATE = new Date(Date.UTC(9999, 11, 31, 23, 59));

/**
 * Refuse a `COUNT` rule that cannot be walked to its end within the budget. Every later search of
 * such a rule walks from its start, so one that ends within the budget stays within it for good.
 */
export function assertCountEnds(start: Date, rrule: string): void {
  const rule = ruleFrom(start, rrule);
  if (rule.options.count === null || rule.options.count === undefined) return;
  metered(rule, new StepBudget()).after(LAST_DATE, false);
}
