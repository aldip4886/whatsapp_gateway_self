import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startPolling } from "../../src/workers/polling.js";

describe("startPolling", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("runs at once and then on every interval", async () => {
    const task = vi.fn(async () => undefined);
    const polling = startPolling(task, 1_000, vi.fn());
    await vi.advanceTimersByTimeAsync(2_000);

    expect(task).toHaveBeenCalledTimes(3);
    await polling.close();
  });

  it("never overlaps runs, reports errors and keeps polling", async () => {
    let finish: (() => void) | undefined;
    const onError = vi.fn();
    const task = vi.fn()
      .mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }))
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValue(undefined);
    const polling = startPolling(task, 1_000, onError);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(task).toHaveBeenCalledTimes(1);

    finish!();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "boom" }));
    expect(task.mock.calls.length).toBeGreaterThanOrEqual(3);
    await polling.close();
  });

  it("waits for the current run on close and starts no more", async () => {
    let finish: (() => void) | undefined;
    const task = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    const polling = startPolling(task, 1_000, vi.fn());
    await vi.advanceTimersByTimeAsync(0);
    let closed = false;
    const closing = polling.close().then(() => { closed = true; });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(closed).toBe(false);

    finish!();
    await closing;
    await vi.advanceTimersByTimeAsync(3_000);
    expect(task).toHaveBeenCalledTimes(1);
  });
});
