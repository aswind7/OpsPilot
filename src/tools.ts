import type { AgentTool } from "@mariozechner/pi-agent-core";
import { Type } from "typebox";
import { readFixture, type Target } from "./mock-k8s.js";

const parameters = Type.Object({
  environment: Type.Union([Type.Literal("dev"), Type.Literal("qa"), Type.Literal("prod")]),
  service: Type.Literal("backstage"),
}, { additionalProperties: false });

function reader(name: string, label: string, description: string, field: keyof ReturnType<typeof readFixture>): AgentTool<typeof parameters> {
  return {
    name, label, description, parameters,
    execute: async (_id, params, signal) => {
      if (signal?.aborted) throw new Error("Cancelled");
      const data = readFixture(params as Target)[field];
      const details = { source: "MOCK", environment: params.environment, service: params.service, data };
      return { content: [{ type: "text", text: JSON.stringify(details, null, 2) }], details };
    },
  };
}

export const tools = [
  reader("get_pod_status", "Pod 状态", "Read simulated Kubernetes Pod readiness, container state and restarts.", "status"),
  reader("get_container_logs", "容器日志", "Read simulated Backstage container logs.", "logs"),
  reader("get_kubernetes_events", "Kubernetes Events", "Read simulated Kubernetes warning or normal events.", "events"),
  reader("get_deployment_history", "部署记录", "Read simulated Argo CD deployment health, revision and database host changes.", "deployment"),
];
