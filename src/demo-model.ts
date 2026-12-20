import { createAssistantMessageEventStream, type AssistantMessage } from "@mariozechner/pi-ai";
import type { StreamFn } from "@mariozechner/pi-agent-core";

// Scripted LLM substitute: Pi itself still executes the real agent loop and tools.
// The tool decisions below are deterministic, not live LLM reasoning.
export const demoStream: StreamFn = (model, context) => {
  const stream = createAssistantMessageEventStream();
  const done = context.messages.filter(m => m.role === "toolResult");
  const names = ["get_pod_status", "get_container_logs", "get_kubernetes_events", "get_deployment_history"];
  const remaining = names.find(name => !done.some(m => m.toolName === name));
  const content: AssistantMessage["content"] = remaining
    ? [{ type: "toolCall", id: `demo-${done.length}`, name: remaining, arguments: { environment: "prod", service: "backstage" } }]
    : [{ type: "text", text: "【模拟诊断】prod / backstage：Pod 未就绪（0/1），CrashLoopBackOff，已重启 7 次。\n证据：容器日志显示连接 10.0.3.25:5432 被拒绝；Events 显示 BackOff；部署 revision 42 将 database.host 从服务 DNS 改成该 IP，Argo CD 显示 Degraded。\n可能原因：数据库地址配置变化导致连接失败，尚不能排除数据库不可用或网络策略。\n下一步：核对 Helm Values、Secret 引用、数据库 Service / Endpoint 与网络策略；人工审批后再修复配置。未执行任何写操作。" }];
  const message: AssistantMessage = {
    role: "assistant", content, api: model.api, provider: model.provider, model: model.id,
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    stopReason: remaining ? "toolUse" : "stop", timestamp: Date.now(),
  };
  queueMicrotask(() => {
    stream.push({ type: "start", partial: message });
    stream.push({ type: "done", reason: remaining ? "toolUse" : "stop", message });
    stream.end(message);
  });
  return stream;
};
