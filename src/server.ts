import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { diagnose } from "./agent.js";
import { encodeSSE, mapAgentEvent, type WebEvent } from "./web-events.js";

const assets = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
  ["/app.css", ["app.css", "text/css; charset=utf-8"]],
]);
const root = resolve("dist");

async function readQuestion(req: IncomingMessage) {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const item of req) {
    const chunk = Buffer.from(item);
    size += chunk.length;
    if (size > 16_384) throw new Error("请求过大");
    chunks.push(chunk);
  }
  const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (typeof body.question !== "string" || !body.question.trim() || body.question.length > 2000) throw new Error("请输入 1–2000 字的问题");
  return body.question.trim();
}
export async function runMockDiagnosis(question: string, emit: (event: WebEvent) => void, signal: AbortSignal, demo = true) {
  const start = Date.now();
  let turn = 0;
  try {
    const result = await diagnose(question, { demo, signal, onEvent: event => {
      if (event.type === "turn_start") turn++;
      const mapped = mapAgentEvent(event, turn);
      if (mapped && !signal.aborted) emit(mapped);
    } });
    if (!signal.aborted) emit({ type: "result", text: result.text, turns: result.turns, toolCalls: result.toolCalls, durationMs: Date.now() - start });
  } catch (error) {
    if (!signal.aborted) emit({ type: "error", message: error instanceof Error ? error.message : "诊断失败" });
  }
}
export async function handler(req: IncomingMessage, res: ServerResponse) {
  const url = req.url?.split("?")[0] ?? "/";
  if (req.method === "GET" && assets.has(url)) {
    const [file, contentType] = assets.get(url)!;
    try {
      const data = await readFile(resolve(root, file));
      res.writeHead(200, { "Content-Type": contentType, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      res.end(data);
    } catch { res.writeHead(404); res.end("Run npm run build first."); }
    return;
  }
  if (req.method === "POST" && url === "/api/diagnose") {
    let question: string;
    try { question = await readQuestion(req); }
    catch (error) { res.writeHead(400, { "Content-Type": "application/json" }); res.end(JSON.stringify({ error: error instanceof Error ? error.message : "Invalid request" })); return; }
    const controller = new AbortController();
    res.on("close", () => controller.abort());
    res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no", "Connection": "keep-alive" });
    res.flushHeaders();
    await runMockDiagnosis(question, event => { if (!controller.signal.aborted) res.write(encodeSSE(event)); }, controller.signal, false);
    if (!res.destroyed) res.end();
    return;
  }
  res.writeHead(404); res.end("Not found");
}
export function startServer(port = Number(process.env.PORT ?? 4173)) {
  const server = createServer((req, res) => void handler(req, res).catch(() => { if (!res.headersSent) res.writeHead(500); res.end(); }));
  server.on("error", error => { console.error("Web server failed:", error.message); process.exitCode = 1; });
  server.listen(port, "127.0.0.1", () => console.log(`OpsPilot (DeepSeek): http://127.0.0.1:${port}`));
  return server;
}
