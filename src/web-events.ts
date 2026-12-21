import type { AgentEvent } from "@mariozechner/pi-agent-core";

export type WebEvent =
  | { type: "turn"; number: number }
  | { type: "tool_start"; id: string; name: string; args: unknown }
  | { type: "tool_end"; id: string; name: string; result: unknown; error: boolean }
  | { type: "delta"; text: string }
  | { type: "result"; text: string; turns: number; toolCalls: number; durationMs: number }
  | { type: "error"; message: string };

export function mapAgentEvent(event: AgentEvent, turn: number): WebEvent | undefined {
  switch (event.type) {
    case "turn_start": return { type: "turn", number: turn };
    case "tool_execution_start": return { type: "tool_start", id: event.toolCallId, name: event.toolName, args: event.args };
    case "tool_execution_end": return { type: "tool_end", id: event.toolCallId, name: event.toolName, result: event.result.details ?? event.result.content, error: event.isError };
    case "message_update": return event.assistantMessageEvent.type === "text_delta" ? { type: "delta", text: event.assistantMessageEvent.delta } : undefined;
  }
}
export const encodeSSE = (event: WebEvent) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;

export async function* readSSE(stream: ReadableStream<Uint8Array>): AsyncGenerator<WebEvent> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      let end: number;
      while ((end = buffer.indexOf("\n\n")) >= 0) {
        const frame = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const data = frame.split("\n").filter(line => line.startsWith("data: ")).map(line => line.slice(6)).join("\n");
        if (data) yield JSON.parse(data) as WebEvent;
      }
      if (done) break;
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}
