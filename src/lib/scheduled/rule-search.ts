/**
 * Every search of an RRULE for a date, with a limit on the work one search can do.
 *
 * rrule answers "the first date after X" by walking the rule from its start, one period of its
 * frequency at a time, and has no limit of its own. Three kinds of rule that it accepts make that
 * walk long or endless:
 *
 * - **Stepping that never lands.** Under `FREQ=HOURLY` or `MINUTELY`, rrule adds `INTERVAL` until
 *   the hour is in `BYHOUR` and the minute in `BYMINUTE`. `FREQ=HOURLY;INTERVAL=2;BYHOUR=9` from
 *   08:00 only ever sees even hours, so that loop never ends. `assertLands` works out the times of
 *   day the stepping can reach and refuses such a rule.
 * - **No date for a long way.** A rule nothing satisfies (`FREQ=MINUTELY;BYSETPOS=2`, the 30th of
 *   February) is walked to the year 9999. `StepBudget` stops the walk after `MAX_PERIODS`.
 * - **A start long ago.** The walk to today begins at the start, so an every-minute rule cost
 *   about a second more for each year it had been running. `anchorFor` begins the walk a whole
 *   number of intervals later instead, where that cannot change the answer.
 *
 * And one kind it answers wrongly. Under `FREQ=MINUTELY` with `BYHOUR`, rrule 2.8.1 leaves an hour
 * that is not allowed by adding whole hours, as many at a time as the last step carried, and keeps
 * the minute it had. After a day that `BYDAY`, `BYMONTHDAY`, `BYMONTH`, `BYYEARDAY` or `BYWEEKNO`
 * dropped, that is 15 or so hours at a time, which steps over allowed hours on days that pass:
 * `FREQ=MINUTELY;BYHOUR=9;BYDAY=MO` ran every third Monday. With an `INTERVAL` that neither divides
 * 60 nor is a multiple of it, the kept minute is off the rule's own grid: `INTERVAL=45;BYHOUR=9`
 * ran at 09:30 on a day whose runs were 09:00 and 09:45. So rrule is never given `BYHOUR` under
 * `FREQ=MINUTELY`: `hourFilter` takes it out of the rule, and the search keeps the dates in an
 * allowed hour itself. Without `BYHOUR`, rrule's minute stepping is plain addition.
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

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/**
 * Refuse a minutely rule none of whose minutes `BYHOUR` and `BYMINUTE` allow. Adding `INTERVAL`
 * minutes over and over reaches the times of day that differ from the start's by a multiple of
 * gcd(INTERVAL, 1440), and no others: `INTERVAL=120` from 08:00 only ever sees even hours. rrule
 * adds `INTERVAL` until `BYMINUTE` allows the minute, so without this its loop would never end.
 */
function assertReaches(start: Date, interval: number, byhour: number[], byminute: number[]): void {
  if (byhour.length === 0 && byminute.length === 0) return;
  const stride = gcd(interval, 1440);
  for (let at = (start.getUTCHours() * 60 + start.getUTCMinutes()) % stride; at < 1440; at += stride) {
    if ((byhour.length === 0 || byhour.includes(Math.floor(at / 60))) && (byminute.length === 0 || byminute.includes(at % 60))) return;
  }
  throw new RangeError(`RRULE never runs: from its start time, stepping by INTERVAL=${interval} never reaches a time its BYHOUR or BYMINUTE allows`);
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
 * Refuse an hourly or minutely rule whose stepping never lands. An hourly rule is followed through
 * every hour its stepping can reach from the start: at most 24 of them.
 */
function assertLands(options: RuleOptions): void {
  if (options.freq === RRule.MINUTELY) return assertReaches(options.dtstart, options.interval, options.byhour ?? [], options.byminute ?? []);
  const byhour = options.byhour ?? [];
  if (options.freq !== RRule.HOURLY || byhour.length === 0) return;
  const jumps = dropsDays(options) ? [false, true] : [false];
  const start = options.dtstart.getUTCHours();
  const seen = new Set([start]);
  const queue = [start];
  for (let at = queue.pop(); at !== undefined; at = queue.pop()) {
    for (const filtered of jumps) {
      const next = landHour(at, options.interval, filtered, byhour);
      if (next === null) throw new RangeError(`RRULE never runs: from its start time, stepping by INTERVAL=${options.interval} never reaches a time its BYHOUR allows`);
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
 */
function movableStep(options: RuleOptions): number | null {
  const period = PERIOD_MS[options.freq];
  if (period === undefined || (options.count !== null && options.count !== undefined)) return null;
  return period * options.interval;
}

/** The start, or the point `back` whole steps before the last one at or before `target`. */
function anchorFor(start: Date, step: number | null, target: Date, back: number): Date {
  if (step === null) return start;
  const steps = Math.floor((target.getTime() - start.getTime()) / step) - back;
  return steps > 0 ? new Date(start.getTime() + steps * step) : start;
}

/** The first date strictly after `after` of a rule rrule answers correctly. */
function walkAfter(start: Date, rrule: string, after: Date, budget: StepBudget): Date | null {
  const step = movableStep(ruleFrom(start, rrule).options);
  // Two steps back: the first week a weekly rule walks is cut short at its start, and BYSETPOS
  // counts within the week, so the dates of that first week must all fall before `after`.
  return metered(ruleFrom(anchorFor(start, step, after, 2), rrule), budget).after(after, false);
}

/** The last date at or before `at` of a rule rrule answers correctly. */
function walkAtOrBefore(start: Date, rrule: string, at: Date, budget: StepBudget): Date | null {
  const step = movableStep(ruleFrom(start, rrule).options);
  for (let back = 8; ; back *= 8) {
    const anchor = anchorFor(start, step, at, back);
    const found = metered(ruleFrom(anchor, rrule), budget).before(at, true);
    if (step === null || anchor.getTime() === start.getTime()) return found;
    // A date in the anchor's own, possibly cut-short, period is not trusted: look further back.
    if (found && found.getTime() >= anchor.getTime() + step) return found;
  }
}

/** A minutely rule's `BYHOUR`, kept out of rrule: the rest of the rule, its hours and its `COUNT`. */
interface HourFilter {
  /** The rule without `BYHOUR` and `COUNT`. rrule would count the dates in hours the rule drops. */
  rrule: string;
  /** In ascending order. */
  byhour: number[];
  count: number | null;
}

/** The `BYHOUR` of a `FREQ=MINUTELY` rule, or `null` for a rule rrule is given whole. */
function hourFilter(start: Date, rrule: string): HourFilter | null {
  const options = RRule.fromString(`DTSTART:${basicDate(start)}\nRRULE:${rrule}`).options;
  const byhour = options.byhour ?? [];
  if (options.freq !== RRule.MINUTELY || byhour.length === 0) return null;
  assertReaches(start, options.interval, byhour, options.byminute ?? []);
  const rest = rrule.split(";").filter((part) => !/^\s*(BYHOUR|COUNT)\s*=/i.test(part));
  return { rrule: rest.join(";"), byhour: byhour.toSorted((a, b) => a - b), count: options.count ?? null };
}

/** The first date after `after` in an allowed hour. Each turn moves to a later allowed hour. */
function afterInHours(start: Date, filter: HourFilter, after: Date, budget: StepBudget): Date | null {
  for (let cursor = after; ; ) {
    budget.spend();
    const date = walkAfter(start, filter.rrule, cursor, budget);
    if (!date || filter.byhour.includes(date.getUTCHours())) return date;
    // Not this hour: ask again from the start of the next allowed one, today or tomorrow.
    const later = filter.byhour.find((hour) => hour > date.getUTCHours());
    cursor = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + (later === undefined ? 1 : 0), later ?? filter.byhour[0]) - 1);
  }
}

/** The last date at or before `at` in an allowed hour. Each turn moves to an earlier allowed hour. */
function atOrBeforeInHours(start: Date, filter: HourFilter, at: Date, budget: StepBudget): Date | null {
  for (let cursor = at; ; ) {
    budget.spend();
    const date = walkAtOrBefore(start, filter.rrule, cursor, budget);
    if (!date || filter.byhour.includes(date.getUTCHours())) return date;
    const earlier = filter.byhour.findLast((hour) => hour < date.getUTCHours());
    cursor = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - (earlier === undefined ? 1 : 0), earlier ?? filter.byhour.at(-1), 59));
  }
}

/**
 * The date `COUNT` ends an hour-filtered rule on, or `null` when it has no `COUNT` or ends some
 * other way first. Counted from the start on every search, one search of rrule for each date, so
 * the budget allows a `COUNT` of 20,000 or so.
 */
function countedEnd(start: Date, filter: HourFilter, budget: StepBudget): Date | null {
  if (filter.count === null) return null;
  // COUNT=0 has no dates: an end before the start says so.
  let last = new Date(start.getTime() - 1);
  for (let counted = 0; counted < filter.count; counted++) {
    const next = afterInHours(start, filter, last, budget);
    if (!next) return null;
    last = next;
  }
  return last;
}

/** The first date of the rule strictly after `after`, or `null` when the rule has ended. */
export function ruleDateAfter(start: Date, rrule: string, after: Date, budget = new StepBudget()): Date | null {
  const filter = hourFilter(start, rrule);
  if (!filter) return walkAfter(start, rrule, after, budget);
  const end = countedEnd(start, filter, budget);
  const found = afterInHours(start, filter, after, budget);
  return found && end && found.getTime() > end.getTime() ? null : found;
}

/** The last date of the rule at or before `at`, or `null` when it has none yet. */
export function ruleDateAtOrBefore(start: Date, rrule: string, at: Date, budget = new StepBudget()): Date | null {
  const filter = hourFilter(start, rrule);
  if (!filter) return walkAtOrBefore(start, rrule, at, budget);
  const end = countedEnd(start, filter, budget);
  return atOrBeforeInHours(start, filter, end && end.getTime() < at.getTime() ? end : at, budget);
}

const LAST_DATE = new Date(Date.UTC(9999, 11, 31, 23, 59));

/**
 * Refuse a `COUNT` rule that cannot be walked to its end within the budget. Every later search of
 * such a rule walks from its start, so one that ends within the budget stays within it for good.
 */
export function assertCountEnds(start: Date, rrule: string): void {
  const filter = hourFilter(start, rrule);
  if (filter) {
    countedEnd(start, filter, new StepBudget());
    return;
  }
  const rule = ruleFrom(start, rrule);
  if (rule.options.count === null || rule.options.count === undefined) return;
  metered(rule, new StepBudget()).after(LAST_DATE, false);
}
