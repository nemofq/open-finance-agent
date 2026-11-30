import path from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { describe, expect, it } from "vitest";
import { RRule, ruleDateAfter, ruleDateAtOrBefore } from "./rule-search";

type SearchName = "ruleDateAfter" | "ruleDateAtOrBefore" | "assertCountEnds";
type Call = [name: SearchName, start: string, rrule: string, at?: string];
type Outcome = { date: string | null } | { error: string };

/**
 * A search that never returns cannot be timed out from the thread it runs on, so these run in a
 * worker thread that is ended at the deadline. Node runs `rule-search.ts` there as source.
 */
const WORKER = `
const { parentPort, workerData } = require("node:worker_threads");
import(workerData.module).then((search) => {
  parentPort.postMessage(workerData.calls.map(([name, start, rrule, at]) => {
    try {
      const date = search[name](new Date(start), rrule, at === undefined ? undefined : new Date(at));
      return { date: date ? date.toISOString() : null };
    } catch (error) {
      return { error: error instanceof RangeError ? error.message : "not a RangeError: " + String(error) };
    }
  }));
});
`;

function inWorker(calls: Call[], deadlineMs: number): Promise<Outcome[]> {
  return new Promise((resolve, reject) => {
    const source = pathToFileURL(path.join(process.cwd(), "src", "lib", "scheduled", "rule-search.ts")).href;
    const worker = new Worker(WORKER, { eval: true, workerData: { module: source, calls } });
    const timer = setTimeout(() => {
      void worker.terminate();
      reject(new Error(`the search was still running after ${deadlineMs} ms`));
    }, deadlineMs);
    worker.once("message", (outcomes: Outcome[]) => {
      clearTimeout(timer);
      void worker.terminate();
      resolve(outcomes);
    });
    worker.once("error", (error) => {
      clearTimeout(timer);
      reject(error instanceof Error ? error : new Error(String(error)));
    });
  });
}

const START = "2026-04-01T08:00:00Z";
const NOW = "2026-11-30T00:00:00Z";

describe("a rule whose stepping never lands", () => {
  // rrule adds INTERVAL until the time is allowed, with no limit: each of these ran for ever.
  const endless = [
    "FREQ=HOURLY;INTERVAL=2;BYHOUR=9",
    "FREQ=HOURLY;INTERVAL=24;BYHOUR=17",
    "FREQ=MINUTELY;INTERVAL=120;BYHOUR=9",
    "FREQ=MINUTELY;INTERVAL=2;BYMINUTE=1",
    "FREQ=MINUTELY;INTERVAL=1440;BYMINUTE=30",
    "FREQ=MINUTELY;INTERVAL=90;BYHOUR=9;BYMINUTE=15",
  ];

  it("is refused instead of searched", async () => {
    const outcomes = await inWorker(endless.flatMap((rrule): Call[] => [["ruleDateAfter", START, rrule, NOW], ["ruleDateAtOrBefore", START, rrule, NOW]]), 10_000);
    for (const outcome of outcomes) expect(outcome).toEqual({ error: expect.stringMatching(/^RRULE never runs: from its start time, stepping by INTERVAL=\d+ never reaches/) });
  });

  it("is told apart from one that lands", async () => {
    const outcomes = await inWorker([
      ["ruleDateAfter", START, "FREQ=HOURLY;INTERVAL=2;BYHOUR=10", NOW],
      ["ruleDateAfter", START, "FREQ=MINUTELY;INTERVAL=120;BYHOUR=10", NOW],
      ["ruleDateAfter", START, "FREQ=MINUTELY;INTERVAL=2;BYMINUTE=2", NOW],
      ["ruleDateAfter", START, "FREQ=MINUTELY;INTERVAL=90;BYHOUR=9;BYMINUTE=30", NOW],
    ], 10_000);
    expect(outcomes).toEqual([
      { date: "2026-11-30T10:00:00.000Z" },
      { date: "2026-11-30T10:00:00.000Z" },
      { date: "2026-11-30T00:02:00.000Z" },
      { date: "2026-11-30T09:30:00.000Z" },
    ]);
  });
});

describe("a rule with no date for a long way", () => {
  it("is stopped at the step budget", async () => {
    // rrule walked each of these to the year 9999: minutes for the first, hours for the others.
    const empty = ["FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30", "FREQ=HOURLY;BYSETPOS=3", "FREQ=MINUTELY;BYSETPOS=2"];
    const outcomes = await inWorker(empty.flatMap((rrule): Call[] => [["ruleDateAfter", START, rrule, NOW], ["ruleDateAtOrBefore", START, rrule, NOW]]), 15_000);
    for (const outcome of outcomes) expect(outcome).toEqual({ error: "RRULE takes too long to evaluate: no run was found within 100,000 periods of its frequency" });
  });

  it("still ends when the rule itself ends first", async () => {
    const outcomes = await inWorker([
      ["ruleDateAfter", START, "FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30", NOW],
      ["ruleDateAfter", START, "FREQ=MINUTELY;UNTIL=20260402T000000Z", NOW],
      ["ruleDateAfter", START, "FREQ=MINUTELY;BYMONTH=2;BYMONTHDAY=29", NOW],
    ], 15_000);
    expect(outcomes).toEqual([{ date: null }, { date: null }, { date: "2028-02-29T00:00:00.000Z" }]);
  });

  it("refuses a COUNT that cannot be walked to its end", async () => {
    const outcomes = await inWorker([
      ["assertCountEnds", START, "FREQ=MINUTELY;COUNT=100001"],
      ["assertCountEnds", START, "FREQ=HOURLY;BYSETPOS=3;COUNT=2"],
      ["assertCountEnds", START, "FREQ=MINUTELY;COUNT=50000"],
      ["assertCountEnds", START, "FREQ=MINUTELY;BYSETPOS=2"],
    ], 15_000);
    expect(outcomes).toEqual([{ error: expect.stringContaining("takes too long") }, { error: expect.stringContaining("takes too long") }, { date: null }, { date: null }]);
  });
});

describe("a rule that started long ago", () => {
  it("is not walked from its start", async () => {
    // From the start these are 5.6 million minutes and 1.1 million hours of walking.
    const outcomes = await inWorker([
      ["ruleDateAfter", "2016-04-01T08:00:00Z", "FREQ=MINUTELY", NOW],
      ["ruleDateAtOrBefore", "2016-04-01T08:00:00Z", "FREQ=MINUTELY", NOW],
      ["ruleDateAfter", "1900-04-01T08:30:00Z", "FREQ=HOURLY;BYHOUR=9,17", NOW],
      ["ruleDateAtOrBefore", "1900-04-01T08:30:00Z", "FREQ=HOURLY;BYHOUR=9,17", NOW],
    ], 3_000);
    expect(outcomes).toEqual([
      { date: "2026-11-30T00:01:00.000Z" },
      { date: "2026-11-30T00:00:00.000Z" },
      { date: "2026-11-30T09:30:00.000Z" },
      { date: "2026-11-29T17:30:00.000Z" },
    ]);
  });

  it("gives the dates rrule gives when walked from the start", () => {
    const rules = [
      "FREQ=MINUTELY",
      "FREQ=MINUTELY;INTERVAL=7",
      "FREQ=MINUTELY;INTERVAL=15;BYHOUR=9,10,16",
      "FREQ=MINUTELY;INTERVAL=90;BYMINUTE=7,37;BYDAY=MO,WE",
      "FREQ=MINUTELY;INTERVAL=5;BYMINUTE=12,42;BYMONTHDAY=12,15",
      "FREQ=MINUTELY;INTERVAL=30;UNTIL=20260520T000000Z",
      "FREQ=HOURLY",
      "FREQ=HOURLY;INTERVAL=5",
      "FREQ=HOURLY;INTERVAL=3;BYHOUR=13,16;BYDAY=MO,FR",
      "FREQ=HOURLY;BYMINUTE=0,20,40;BYSETPOS=2",
      "FREQ=HOURLY;INTERVAL=36;COUNT=40",
      "FREQ=DAILY",
      "FREQ=DAILY;INTERVAL=3;BYHOUR=9,17;BYSETPOS=-1",
      "FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR",
      "FREQ=DAILY;INTERVAL=2;BYMONTHDAY=-1,1,2",
      "FREQ=WEEKLY",
      "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,FR;BYSETPOS=2",
      "FREQ=WEEKLY;INTERVAL=3;BYDAY=SU,WE;WKST=SU",
      "FREQ=WEEKLY;BYDAY=TU,TH;BYSETPOS=-1;WKST=WE",
      "FREQ=WEEKLY;BYDAY=SA;COUNT=9",
      "FREQ=MONTHLY;BYMONTHDAY=31",
      "FREQ=MONTHLY;INTERVAL=2;BYDAY=1MO,-1FR",
      "FREQ=YEARLY;BYMONTH=6;BYDAY=2TU",
    ];
    const start = new Date("2026-03-11T10:07:00Z");
    for (const rrule of rules) {
      const fromStart = RRule.fromString(`DTSTART:20260311T100700Z\nRRULE:${rrule}`);
      // Walking a minutely rule from its start is the slow thing under test, so it gets six days
      // and the others ten weeks: 24 targets each, on and off a date, at every hour.
      const span = (rrule.startsWith("FREQ=MINUTELY") ? 6 : 70) * 86_400_000;
      for (let at = start.getTime() - span / 24; at < start.getTime() + span; at += span / 24 + 3_420_000) {
        const target = new Date(at);
        expect(ruleDateAfter(start, rrule, target)?.toISOString(), `${rrule} after ${target.toISOString()}`).toBe(fromStart.after(target, false)?.toISOString());
        expect(ruleDateAtOrBefore(start, rrule, target)?.toISOString(), `${rrule} at or before ${target.toISOString()}`).toBe(fromStart.before(target, true)?.toISOString());
      }
    }
  });
});

describe("a minutely rule with BYHOUR", () => {
  // rrule 2.8.1 leaves an hour BYHOUR drops by adding whole hours, several at a time, so it steps
  // over runs. These are checked against the rule read literally: add INTERVAL minutes from the
  // start, over and over, and keep each time every part of the rule allows.
  const MINUTE = 60_000;
  const DAY = 86_400_000;
  const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

  function literalDates(start: Date, rrule: string, end: Date): number[] {
    const parts = new Map(rrule.split(";").map((part) => part.split("=") as [string, string]));
    const numbers = (key: string): number[] | undefined => parts.get(key)?.split(",").map(Number);
    const byday = parts.get("BYDAY")?.split(",");
    const [byhour, byminute, bymonthday, bymonth] = [numbers("BYHOUR"), numbers("BYMINUTE"), numbers("BYMONTHDAY"), numbers("BYMONTH")];
    const dates: number[] = [];
    for (let at = start.getTime(); at <= end.getTime(); at += Number(parts.get("INTERVAL") ?? "1") * MINUTE) {
      const date = new Date(at);
      if (byday && !byday.includes(WEEKDAYS[date.getUTCDay()] ?? "")) continue;
      if (bymonthday && !bymonthday.includes(date.getUTCDate())) continue;
      if (bymonth && !bymonth.includes(date.getUTCMonth() + 1)) continue;
      if (byhour && !byhour.includes(date.getUTCHours())) continue;
      if (byminute && !byminute.includes(date.getUTCMinutes())) continue;
      dates.push(at);
    }
    return parts.has("COUNT") ? dates.slice(0, Number(parts.get("COUNT"))) : dates;
  }

  it("runs every Monday, not every third one", () => {
    const monday = new Date("2026-11-30T09:00:00Z");
    const rrule = "FREQ=MINUTELY;BYHOUR=9;BYDAY=MO";
    expect(ruleDateAfter(monday, rrule, new Date("2026-11-30T09:59:00Z"))?.toISOString()).toBe("2026-12-07T09:00:00.000Z");
    expect(ruleDateAtOrBefore(monday, rrule, new Date("2026-12-16T12:00:00Z"))?.toISOString()).toBe("2026-12-14T09:59:00.000Z");
    // From a start outside the hour, this rule used to be refused as one that never runs.
    expect(ruleDateAfter(new Date("2026-11-27T08:00:00Z"), rrule, new Date("2026-11-27T08:00:00Z"))?.toISOString()).toBe("2026-11-30T09:00:00.000Z");
  });

  it("keeps to every INTERVAL minutes from the start when the hour changes", () => {
    const start = new Date("2026-11-30T09:00:00Z");
    // Every 45 minutes is 09:00 and 09:45 on each day; rrule gave 09:30 on the second day.
    expect(ruleDateAfter(start, "FREQ=MINUTELY;INTERVAL=45;BYHOUR=9", new Date("2026-11-30T09:45:00Z"))?.toISOString()).toBe("2026-12-01T09:00:00.000Z");
    expect(ruleDateAtOrBefore(start, "FREQ=MINUTELY;INTERVAL=45;BYHOUR=9", new Date("2026-12-01T09:40:00Z"))?.toISOString()).toBe("2026-12-01T09:00:00.000Z");
  });

  it("counts COUNT in the allowed hours only", () => {
    const start = new Date("2026-11-30T09:00:00Z");
    const rrule = "FREQ=MINUTELY;INTERVAL=30;BYHOUR=9;COUNT=3";
    expect(ruleDateAfter(start, rrule, new Date("2026-11-30T09:30:00Z"))?.toISOString()).toBe("2026-12-01T09:00:00.000Z");
    expect(ruleDateAfter(start, rrule, new Date("2026-12-01T09:00:00Z"))).toBeNull();
    expect(ruleDateAtOrBefore(start, rrule, new Date("2027-01-01T00:00:00Z"))?.toISOString()).toBe("2026-12-01T09:00:00.000Z");
    expect(ruleDateAfter(start, "FREQ=MINUTELY;BYHOUR=9;COUNT=0", start)).toBeNull();
  });

  it("gives the dates the rule says, whatever it is combined with", () => {
    const rules = [
      "FREQ=MINUTELY;BYHOUR=9;BYDAY=MO",
      "FREQ=MINUTELY;INTERVAL=15;BYHOUR=9,10,11,12,13,14,15;BYDAY=MO,TU,WE,TH,FR",
      "FREQ=MINUTELY;INTERVAL=20;BYHOUR=8;BYDAY=TU",
      "FREQ=MINUTELY;INTERVAL=30;BYHOUR=16,9;BYMONTHDAY=1,15",
      "FREQ=MINUTELY;INTERVAL=120;BYHOUR=9,10;BYMONTHDAY=1",
      "FREQ=MINUTELY;INTERVAL=5;BYHOUR=23,0;BYMONTH=1",
      "FREQ=MINUTELY;BYHOUR=9;BYMINUTE=0,30;BYDAY=MO",
      "FREQ=MINUTELY;INTERVAL=45;BYHOUR=9,10,16",
      "FREQ=MINUTELY;INTERVAL=7;BYHOUR=9",
      "FREQ=MINUTELY;INTERVAL=90;BYHOUR=9,10,12;BYMINUTE=0,17,29",
      "FREQ=MINUTELY;INTERVAL=7;BYHOUR=9;BYMINUTE=0,1,2,3,4,5,6;BYDAY=MO",
      "FREQ=MINUTELY;INTERVAL=1450;BYHOUR=9,10,11;BYDAY=MO,WE",
      "FREQ=MINUTELY;INTERVAL=45;BYHOUR=9;BYDAY=MO;COUNT=40",
      // rrule has these right; they take the same path.
      "FREQ=MINUTELY;BYHOUR=9",
      "FREQ=MINUTELY;INTERVAL=15;BYHOUR=9,10,16",
      "FREQ=MINUTELY;INTERVAL=180;BYHOUR=9,10,11",
    ];
    for (const from of ["2026-11-30T09:00:00Z", "2026-11-25T10:17:00Z", "2026-11-29T23:59:00Z"]) {
      const start = new Date(from);
      for (const rrule of rules) {
        const dates = literalDates(start, rrule, new Date(start.getTime() + 500 * DAY));
        expect(dates.length, `${rrule} from ${from}`).toBeGreaterThan(5);
        for (let at = start.getTime() - DAY; at < start.getTime() + 300 * DAY; at += 13 * DAY + 3_420_000) {
          const label = `${rrule} from ${from} at ${new Date(at).toISOString()}`;
          const next = dates.find((date) => date > at);
          const last = dates.findLast((date) => date <= at);
          expect(ruleDateAfter(start, rrule, new Date(at))?.getTime() ?? null, `after: ${label}`).toBe(next ?? null);
          expect(ruleDateAtOrBefore(start, rrule, new Date(at))?.getTime() ?? null, `at or before: ${label}`).toBe(last ?? null);
        }
      }
    }
  });
});

describe("every hourly and minutely rule", () => {
  it("is refused or answered, never left running", async () => {
    const calls: Call[] = [];
    for (const freq of ["HOURLY", "MINUTELY"])
      for (const interval of [1, 2, 7, 45, 60, 90, 120, 1440])
        for (const byhour of ["", ";BYHOUR=9", ";BYHOUR=8,17", ";BYHOUR=1,3,5,7,9,11,13,15,17,19,21,23"])
          for (const byminute of ["", ";BYMINUTE=0", ";BYMINUTE=1,31"])
            for (const byday of ["", ";BYDAY=MO"])
              for (const start of ["2026-04-01T08:00:00Z", "2026-04-01T23:59:00Z"]) calls.push(["ruleDateAfter", start, `FREQ=${freq};INTERVAL=${interval}${byhour}${byminute}${byday}`, "2026-06-10T12:34:00Z"]);
    const outcomes = await inWorker(calls, 30_000);
    expect(outcomes).toHaveLength(768);
    const refused = outcomes.filter((outcome) => "error" in outcome);
    for (const outcome of refused) expect(outcome).toEqual({ error: expect.stringMatching(/^RRULE (never runs|takes too long)/) });
    // Both happen in this grid; a model that refused or allowed everything would pass the loop above.
    expect(refused.length).toBeGreaterThan(100);
    expect(outcomes.length - refused.length).toBeGreaterThan(300);
  }, 40_000);
});
