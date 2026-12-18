import { useEffect, useRef } from "react";

/** Runs `task` now, then again `intervalMs` after each run ends. Starts over when `subject` changes and pauses while the tab is hidden. */
export function usePolling(task: () => Promise<void>, intervalMs: number, subject?: unknown): void {
  const latest = useRef(task);
  latest.current = task;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let isStopped = false;
    let isRunning = false;
    const run = async (): Promise<void> => {
      if (isStopped || isRunning || document.hidden) return;
      clearTimeout(timer);
      isRunning = true;
      await latest.current().catch(() => undefined);
      isRunning = false;
      if (!isStopped) timer = setTimeout(() => void run(), intervalMs);
    };
    const resume = (): void => { void run(); };
    document.addEventListener("visibilitychange", resume);
    void run();
    return () => {
      isStopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [intervalMs, subject]);
}
