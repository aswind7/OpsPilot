// Synthetic fixtures only. No kubeconfig, network, shell or actual cluster access.
export const environments = ["dev", "qa", "prod"] as const;
export type Environment = typeof environments[number];
export type Target = { environment: Environment; service: "backstage" };

export function readFixture(target: Target) {
  if (!environments.includes(target.environment) || target.service !== "backstage") {
    throw new Error("Unsupported target: use dev, qa or prod and service backstage.");
  }
  const failed = target.environment === "prod";
  return {
    status: {
      namespace: `backstage-${target.environment}`,
      deployment: "backstage",
      pod: `backstage-${target.environment}-7d8d9`,
      ready: failed ? "0/1" : "1/1",
      phase: "Running",
      containerState: failed ? "CrashLoopBackOff" : "Running",
      restartCount: failed ? 7 : 0,
    },
    logs: failed
      ? ["INFO starting Backstage backend", "ERROR connect ECONNREFUSED 10.0.3.25:5432", "ERROR database initialization failed; process exiting"]
      : ["INFO starting Backstage backend", "INFO database connected", "INFO server listening on 7007"],
    events: failed
      ? [{ reason: "BackOff", message: "Back-off restarting failed container backstage" }]
      : [{ reason: "Started", message: "Started container backstage" }],
    deployment: {
      revision: failed ? 42 : 41,
      previousRevision: 41,
      syncStatus: "Synced",
      healthStatus: failed ? "Degraded" : "Healthy",
      changedFields: failed ? ["database.host"] : [],
      previousDatabaseHost: "postgres.backstage.svc.cluster.local",
      currentDatabaseHost: failed ? "10.0.3.25" : "postgres.backstage.svc.cluster.local",
    },
  };
}
