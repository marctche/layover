import { describe, expect, it } from "vitest";
import { mapLimit, runBounded, serialQueue } from "./concurrency";

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

describe("mapLimit", () => {
  it("never runs more than the limit at once and keeps the order of the items", async () => {
    let active = 0;
    let peak = 0;
    const out = await mapLimit([5, 4, 3, 2, 1, 0], 4, async (n) => {
      active++;
      peak = Math.max(peak, active);
      for (let i = 0; i < n; i++) await tick();
      active--;
      return n * 10;
    });
    expect(out).toEqual([50, 40, 30, 20, 10, 0]);
    expect(peak).toBe(4);
  });
});

describe("serialQueue", () => {
  it("runs jobs one at a time in queue order and keeps going after a failure", async () => {
    const q = serialQueue();
    const log: string[] = [];
    const a = q(async () => {
      await tick();
      await tick();
      log.push("a");
    });
    const b = q(async () => {
      log.push("b");
      throw new Error("x");
    });
    const c = q(async () => void log.push("c"));
    await expect(b).rejects.toThrow("x");
    await Promise.all([a, c]);
    expect(log).toEqual(["a", "b", "c"]);
  });
});

describe("runBounded", () => {
  it("stops at the first item that does not fit once nothing is running, and runs the earlier ones", async () => {
    let budget = 3;
    const ran: number[] = [];
    const stopped = await runBounded(
      [1, 1, 2, 1],
      4,
      async () => undefined,
      (_c, cost, i) => {
        if (budget < cost) return null;
        budget -= cost;
        return async () => {
          await tick();
          ran.push(i);
        };
      },
    );
    expect(stopped).toBe(2);
    expect(ran.sort()).toEqual([0, 1]);
  });

  it("waits for running jobs that hand budget back instead of stopping early", async () => {
    let budget = 1;
    const ran: number[] = [];
    const stopped = await runBounded(
      [1, 1],
      4,
      async () => undefined,
      (_c, _cost, i) => {
        if (budget < 1) return null;
        budget -= 1;
        return async () => {
          await tick();
          budget += 1; // handed back, like a cached answer that cost nothing
          ran.push(i);
        };
      },
    );
    expect(stopped).toBe(-1);
    expect(ran).toEqual([0, 1]);
  });

  it("never has more than the limit running", async () => {
    let active = 0;
    let peak = 0;
    await runBounded(
      Array.from({ length: 10 }),
      4,
      async () => undefined,
      () => async () => {
        active++;
        peak = Math.max(peak, active);
        await tick();
        await tick();
        active--;
      },
    );
    expect(peak).toBe(4);
  });

  it("rethrows a job failure after the others finish", async () => {
    await expect(
      runBounded([1, 2], 4, async () => undefined, (_c, n) => async () => {
        if (n === 1) throw new Error("job failed");
      }),
    ).rejects.toThrow("job failed");
  });
});
