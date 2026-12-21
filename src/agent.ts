import { agentLoop, type AgentEvent, type AgentContext } from "@mariozechner/pi-agent-core";
import { getModel } from "@mariozechner/pi-ai";
import { tools } from "./tools.js";
import { systemPrompt } from "./prompt.js";
import { demoStream } from "./demo-model.js";

export type RunOptions = { demo?: boolean; maxTurns?: number; timeoutMs?: number; signal?: AbortSignal; onEvent?: (event: AgentEvent) => void };
export async function diagnose(question: string, options: RunOptions = {}) {
  const demo = options.demo ?? false;
  const maxTurns = options.maxTurns ?? 8;
  const timeoutMs = options.timeoutMs ?? 90_000;
  if (!question.trim()) throw new Error("Question is required");
  if (!Number.isInteger(maxTurns) || maxTurns < 1 || maxTurns > 20) throw new Error("MAX_TURNS must be 1–20");
  if (!demo && !process.env.DEEPSEEK_API_KEY) throw new Error("请在 .env 配置 DEEPSEEK_API_KEY；离线演示可运行 npm run demo。");
  const model = demo ? getModel("openai", "gpt-4o-mini") : { ...getModel("deepseek", "deepseek-v4-flash"), id: "deepseek-flash" };
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (options.signal?.aborted) controller.abort();
  options.signal?.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const context: AgentContext = { systemPrompt, messages: [], tools };
  let turns = 0;
  let capped = false;
  let toolCalls = 0;
  try {
    const stream = agentLoop([{ role: "user", content: question, timestamp: Date.now() }], context, {
      model,
      apiKey: demo ? undefined : process.env.DEEPSEEK_API_KEY,
      convertToLlm: messages => messages.filter(m => m.role === "user" || m.role === "assistant" || m.role === "toolResult"),
      toolExecution: "sequential",
      beforeToolCall: async () => ++toolCalls > 16 ? { block: true, reason: "Tool call budget exceeded" } : undefined,
      shouldStopAfterTurn: ({ message }) => {
        turns++;
        capped = message.stopReason === "toolUse" && (turns >= maxTurns || toolCalls >= 16);
        return capped;
      },
    }, controller.signal, demo ? demoStream : undefined);
    for await (const event of stream) options.onEvent?.(event);
    const messages = await stream.result();
    const last = messages.filter(m => m.role === "assistant").at(-1);
    if (controller.signal.aborted) throw new Error("Agent cancelled or timed out.");
    if (last?.stopReason === "error" || last?.stopReason === "aborted") throw new Error(last.errorMessage || "Model request failed");
    if (capped) throw new Error("Agent reached its turn or tool-call limit before finishing.");
    const text = last?.content.filter(c => c.type === "text").map(c => c.text).join("\n") ?? "";
    if (!text.trim()) throw new Error("No final answer from agent.");
    return { text, messages, turns, toolCalls };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onAbort);
  }
}
