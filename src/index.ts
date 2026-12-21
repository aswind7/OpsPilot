import "dotenv/config";
import { diagnose } from "./agent.js";

const args = process.argv.slice(2);
const demo = args.includes("--demo");
const question = args.filter(x => x !== "--demo").join(" ").trim() || (demo ? "排查 prod 环境 Backstage 服务无法启动的问题" : "");
if (!question) {
  console.error('Usage: npm start -- "排查 prod 环境 Backstage 服务" 或 npm run demo');
  process.exitCode = 1;
} else {
  const controller = new AbortController();
  process.once("SIGINT", () => controller.abort());
  console.log(demo ? "[OFFLINE DEMO] scripted model + real Pi loop + MOCK K8s" : "[LIVE LLM] DeepSeek + real Pi loop + MOCK K8s");
  try {
    const result = await diagnose(question, {
      demo, signal: controller.signal,
      maxTurns: Number(process.env.MAX_TURNS ?? 8),
      onEvent: event => {
        if (event.type === "turn_start") console.log("\n→ Agent turn");
        if (event.type === "tool_execution_start") console.log(`  → ${event.toolName} ${JSON.stringify(event.args)}`);
        if (event.type === "tool_execution_end") console.log(`  ← ${event.toolName} ${event.isError ? "ERROR" : "OK [MOCK]"}\n${JSON.stringify(event.result.details ?? event.result.content, null, 2)}`);
      },
    });
    console.log(`\n--- 诊断结论（${result.turns} 轮 / ${result.toolCalls} 次工具请求）---\n${result.text}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Agent failed");
    process.exitCode = 1;
  }
}
