import { createAssistantMessageEventStream, type AssistantMessage } from "@mariozechner/pi-ai";
import type { StreamFn } from "@mariozechner/pi-agent-core";
import { environments, type Environment } from "./mock-k8s.js";

const names = ["get_pod_status", "get_container_logs", "get_kubernetes_events", "get_deployment_history"];

function identifyEnvironment(question: string): Environment | undefined {
  const matches = new Set(environments.filter(env => new RegExp(`\\b${env}\\b`, "i").test(question)));
  if (/生产|线上/.test(question)) matches.add("prod");
  if (/测试环境/.test(question)) matches.add("qa");
  if (/开发环境/.test(question)) matches.add("dev");
  return matches.size === 1 ? [...matches][0] : undefined;
}

// Deterministic model substitute. Pi executes real tools and returns their results.
// This module never reads the Kubernetes fixtures directly.
export const demoStream: StreamFn = (model, context, options) => {
  const stream = createAssistantMessageEventStream();
  const user = context.messages.find(m => m.role === "user");
  const question = typeof user?.content === "string" ? user.content : "";
  const environment = identifyEnvironment(question);
  const done = context.messages.filter(m => m.role === "toolResult");
  const data = (name: string) => done.find(m => m.toolName === name && !m.isError)?.details?.data;
  const status = data("get_pod_status");
  const incident = /排查|异常|故障|失败|启动|诊断|crash|error|troubleshoot/i.test(question);
  const requested = /日志|logs?/i.test(question) ? "get_container_logs" : /发布|部署|revision|argo/i.test(question) ? "get_deployment_history" : /事件|events?/i.test(question) ? "get_kubernetes_events" : undefined;
  const queue = !environment ? [] : incident || status?.containerState === "CrashLoopBackOff" ? names : ["get_pod_status", ...(requested ? [requested] : [])];
  const next = queue.find(name => !done.some(m => m.toolName === name));
  const errors = done.filter(m => m.isError);
  let answer: string;
  if (!environment) {
    answer = "请指定一个环境（dev / qa / prod），例如「排查 prod 环境 Backstage 启动失败」。当前为 Mock 模型，只支持单一环境的 Backstage 诊断。";
  } else if (!status) {
    answer = "【模拟诊断】未获得 Pod 状态，无法判断健康情况。请检查工具执行结果后重试。";
  } else {
    const logs = data("get_container_logs"), events = data("get_kubernetes_events"), deploy = data("get_deployment_history");
    const unhealthy = status.containerState !== "Running" || status.ready !== "1/1";
    const evidence = [
      `Pod ${status.pod}：Ready ${status.ready}，${status.containerState}，重启 ${status.restartCount} 次。`,
      ...(Array.isArray(logs) ? [`日志：${logs.join("；")}`] : []),
      ...(Array.isArray(events) ? [`Events：${events.map(e => e.reason + " — " + e.message).join("；")}`] : []),
      ...(deploy ? [`Argo CD revision ${deploy.revision}：${deploy.healthStatus}；数据库地址 ${deploy.previousDatabaseHost} → ${deploy.currentDatabaseHost}。`] : []),
      ...(errors.length ? [`有 ${errors.length} 次工具执行失败，证据不完整。`] : []),
    ];
    answer = [
      `【模拟诊断】${environment} / backstage`,
      unhealthy ? "状态：服务未就绪，需要排查。" : "状态：当前采集到的 Pod 状态正常。",
      "证据：", ...evidence.map(x => "• " + x),
      unhealthy ? "可能原因：数据库连接被拒绝且部署记录显示地址发生变化，配置变更是重要线索，但尚不能排除数据库本身不可用或网络策略。" : "结论：当前模拟证据未显示启动故障；这不代表所有依赖及业务指标均正常。",
      unhealthy ? "建议：核对 Helm Values、Secret 引用、数据库 Service / Endpoint 与网络策略，人工审批后再处理。" : "建议：持续关注 Pod、错误率和依赖服务指标，无需执行变更。",
      "所有数据均为 MOCK，未连接或修改真实集群。",
    ].join("\n");
  }
  const content: AssistantMessage["content"] = next
    ? [{ type: "toolCall", id: `demo-${done.length}`, name: next, arguments: { environment, service: "backstage" } }]
    : [{ type: "text", text: answer }];
  const message: AssistantMessage = {
    role: "assistant", content, api: model.api, provider: model.provider, model: model.id,
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    stopReason: next ? "toolUse" : "stop", timestamp: Date.now(),
  };
  const finish = () => {
    if (options?.signal?.aborted) {
      const aborted: AssistantMessage = { ...message, content: [], stopReason: "aborted", errorMessage: "Cancelled" };
      stream.push({ type: "error", reason: "aborted", error: aborted }); stream.end(aborted); return;
    }
    stream.push({ type: "start", partial: message });
    if (!next) stream.push({ type: "text_delta", contentIndex: 0, delta: answer, partial: message });
    stream.push({ type: "done", reason: next ? "toolUse" : "stop", message });
    stream.end(message);
  };
  // Small artificial model latency makes the actual streamed loop visible in the UI.
  setTimeout(finish, 260);
  return stream;
};
