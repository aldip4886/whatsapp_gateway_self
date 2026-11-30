export type HealthDependency = { name: string; check(): Promise<void> };

export type ReadinessResult = { ready: boolean; checks: Record<string, "ok" | "failed"> };

export class HealthChecks {
  constructor(private readonly dependencies: readonly HealthDependency[]) {}

  async readiness(): Promise<ReadinessResult> {
    const checks: Record<string, "ok" | "failed"> = {};
    for (const dependency of this.dependencies) {
      try {
        await dependency.check();
        checks[dependency.name] = "ok";
      } catch {
        checks[dependency.name] = "failed";
      }
    }
    return { ready: Object.values(checks).every((status) => status === "ok"), checks };
  }
}
