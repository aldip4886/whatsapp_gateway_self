/** Runs `task` now and on every interval without overlapping; `close` waits for the current run. */
export function startPolling(
  task: () => Promise<unknown>,
  intervalMs: number,
  onError: (error: unknown) => void,
): { close(): Promise<void> } {
  let current: Promise<void> | undefined;
  const run = (): void => {
    if (current) return;
    current = task()
      .then(() => undefined, onError)
      .finally(() => { current = undefined; });
  };
  const timer = setInterval(run, intervalMs);
  run();
  return {
    async close() {
      clearInterval(timer);
      await current;
    },
  };
}
