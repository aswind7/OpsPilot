import { test } from "node:test";
import assert from "node:assert/strict";
import { diagnose } from "../src/agent.js";
import { runMockDiagnosis } from "../src/server.js";
import { encodeSSE, readSSE, type WebEvent } from "../src/web-events.js";

test("healthy QA only needs Pod status; production expands diagnosis", async () => {
  const qa = await diagnose("检查 qa 环境 Backstage 是否健康", { demo:true });
  assert.equal(qa.toolCalls,1); assert.equal(qa.turns,2);
  assert.match(qa.text,/状态正常/);
  const prod = await diagnose("检查 prod 环境 Backstage 是否健康", { demo:true });
  assert.equal(prod.toolCalls,4); assert.match(prod.text,/CrashLoopBackOff/);
});
test("ambiguous target requests clarification without calling tools", async () => {
  const result = await diagnose("检查 Backstage", { demo:true });
  assert.equal(result.toolCalls,0); assert.match(result.text,/请指定一个环境/);
});
test("SSE events reflect actual Pi execution and final result", async () => {
  const events: WebEvent[] = [];
  await runMockDiagnosis("查看 dev 环境发布记录",e=>events.push(e),new AbortController().signal);
  assert.deepEqual(events.filter(e=>e.type==="tool_start").map(e=>e.name),["get_pod_status","get_deployment_history"]);
  assert.equal(events.at(-1)?.type,"result");
});
test("SSE parser handles fragmentation across multibyte Chinese",async()=>{
  const expected:WebEvent[]=[{type:"turn",number:1},{type:"delta",text:"诊断结果"}];
  const bytes=new TextEncoder().encode(expected.map(encodeSSE).join(""));
  const stream=new ReadableStream<Uint8Array>({start(c){for(const b of bytes)c.enqueue(Uint8Array.of(b));c.close();}});
  const actual=[];for await(const e of readSSE(stream))actual.push(e);
  assert.deepEqual(actual,expected);
});
test("cancelled event stream does not emit a success result",async()=>{
  const c=new AbortController(), events:WebEvent[]=[];
  await runMockDiagnosis("prod 排查",e=>{events.push(e);if(e.type==="tool_start")c.abort();},c.signal);
  assert.ok(events.some(e=>e.type==="tool_start"));assert.ok(!events.some(e=>e.type==="result"));
});
