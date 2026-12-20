import { test } from "node:test";
import assert from "node:assert/strict";
import { diagnose } from "../src/agent.js";
import { readFixture } from "../src/mock-k8s.js";

test("mock fixtures isolate prod failure from healthy QA and dev", () => {
  assert.equal(readFixture({ environment: "prod", service: "backstage" }).status.containerState, "CrashLoopBackOff");
  for (const environment of ["dev", "qa"] as const) {
    assert.equal(readFixture({ environment, service: "backstage" }).status.ready, "1/1");
  }
});

test("offline scripted model drives the actual Pi loop and real tools", async () => {
  const calls: string[] = [];
  const result = await diagnose("排查 prod", { demo: true, onEvent: event => {
    if (event.type === "tool_execution_end") {
      assert.equal(event.isError, false);
      calls.push(event.toolName);
    }
  } });
  assert.deepEqual(calls, ["get_pod_status", "get_container_logs", "get_kubernetes_events", "get_deployment_history"]);
  assert.equal(result.turns, 5);
  assert.equal(result.toolCalls, 4);
  assert.match(result.text, /ECONNREFUSED|连接.*被拒绝/);
  assert.equal(result.messages.filter(m => m.role === "toolResult").length, 4);
});

test("turn limit prevents an incomplete diagnosis from being reported as success", async () => {
  await assert.rejects(diagnose("prod", { demo: true, maxTurns: 1 }), /limit/);
});
