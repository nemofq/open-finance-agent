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
    // Only after a day BYDAY drops: the skip to the next day is then 16 hours at a time.
    "FREQ=MINUTELY;BYHOUR=9;BYDAY=MO",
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
      ["ruleDateAfter", "2026-04-01T09:00:00Z", "FREQ=MINUTELY;BYHOUR=9;BYDAY=MO", NOW],
    ], 10_000);
    expect(outcomes).toEqual([
      { date: "2026-11-30T10:00:00.000Z" },
      { date: "2026-11-30T10:00:00.000Z" },
      { date: "2026-11-30T00:02:00.000Z" },
      { date: expect.any(String) },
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
      "FREQ=MINUTELY;INTERVAL=45;BYHOUR=9,10,16",
      "FREQ=MINUTELY;INTERVAL=90;BYMINUTE=7,37;BYDAY=MO,WE",
      "FREQ=MINUTELY;INTERVAL=5;BYMINUTE=12,42;BYMONTHDAY=12,15",
      "FREQ=MINUTELY;INTERVAL=20;BYHOUR=8;BYDAY=TU",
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
