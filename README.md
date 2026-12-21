> **当前网页使用 DeepSeek 实际模型**：复制 `.env.example` 为 `.env`，填写 `DEEPSEEK_API_KEY` 后运行 `npm run web`。模型会收到你的问题和模拟工具数据，API 调用可能产生费用；Kubernetes 数据仍为 Mock，不连接真实集群。离线演示仍可使用 `npm run demo`。

# OpsPilot

**用 Node.js + TypeScript + Pi Agent Core 构建的 Kubernetes 智能运维诊断助手。**

V2 增加 React 网页、SSE 实时工具轨迹和 DeepSeek 模型。通过 Backstage 在 OCI OKE（Kubernetes）中的启动异常场景，学习 Agent 如何根据工具结果进行多轮调用，并给出有证据的诊断建议。

> 学习原型：网页使用 **DeepSeek 模型 + Mock Kubernetes 数据**，需要 API Key，会连接 DeepSeek；执行 Agent Loop、工具、上下文及 SSE 事件链路是真实的。不执行任何集群写操作。

## 运行界面

![OpsPilot 运维诊断工作台：DeepSeek 诊断结果与 Agent 执行轨迹](docs/images/opspilot-workbench.webp)

截图展示的是 dev 环境的模拟 Kubernetes 数据，右侧为实际 Agent 工具调用轨迹。

## 1. 快速开始

要求：Node.js **22.19+**（推荐 Node 22 LTS）、npm。

```bash
git clone https://github.com/aswind7/OpsPilot.git
cd OpsPilot
nvm install 22
nvm use 22
npm ci

# 启动 V2 网页
npm run web
```

浏览器打开 **http://127.0.0.1:4173**。

已经克隆过仓库，先执行 `git pull`，再执行 `npm ci`。端口冲突可使用 `PORT=4174 npm run web`。服务只监听本地回环地址，Ctrl+C 停止。

### 网页怎么看？

```mermaid
flowchart LR
    subgraph UI["OpsPilot 工作台"]
        A["左栏：DEV / QA / PROD<br/>本次会话诊断记录"] --> B["中间：问题输入<br/>诊断结论"]
        B --> C["右栏：实时 Agent 轨迹<br/>轮次 / 工具参数 / 工具结果"]
    end
```

1. 点击一个示例卡片，或者输入自然语言问题。
2. 右栏显示 Pi Agent 的轮次与工具调用，点击工具卡片查看参数及 JSON 结果。
3. 中间展示最终诊断和证据，底部给出轮次、工具数量与耗时。
4. 执行中可以停止；新建诊断清空当前网页内的记录。每次请求相互独立，网页记录未持久化、不会作为下一次模型的上下文。

### 三个可直接试用的场景

下表的工具调用仅为示意，实际模型可能选择其他工具或顺序。

| 环境 | 示例问题 | 预期工具调用 | 结果 |
| --- | --- | --- | --- |
| PROD | 排查 prod 环境 Backstage 启动失败的原因 | 状态、日志、事件、发布记录 | CrashLoopBackOff，数据库连接失败线索 |
| QA | 检查 qa 环境 Backstage 是否健康 | 状态 | Pod Ready 1/1 |
| DEV | 查询 dev 环境 Backstage 发布记录 | 状态、部署记录 | Healthy，revision 41 |
| 未指定 | 检查 Backstage | 无 | 要求指定一个环境 |

工具只支持上述三套环境及 Backstage 场景；实际工具调用步骤由模型决定。

### 保留 V1 命令行

```bash
npm run demo
npm run demo -- "检查 qa 环境 Backstage 是否健康"
npm run demo -- "查询 dev 环境 Backstage 发布记录"
```

## 2. 整体架构图

```mermaid
flowchart TB
    subgraph FE["客户端 · React"]
        Q["输入问题 / 示例"]
        CHAT["诊断结论"]
        TRACE["Agent Loop / 工具详情"]
    end
    subgraph BE["服务端 · Node.js HTTP"]
        API["POST /api/diagnose"]
        SSE["SSE 事件编码"]
        A["diagnose() / src/agent.ts"]
        P["Pi Agent Core · agentLoop"]
        MODEL["DeepSeek LLM API"]
        TOOLS["AgentTool + TypeBox 参数 Schema"]
        DB["MOCK K8s / Argo CD 数据"]
        Q --> API --> A --> P
        P <-->|"消息与 Tool Call"| MODEL
        P <-->|"工具结果"| TOOLS
        TOOLS --> DB
        P -. "真实运行事件" .-> SSE
        A -. "最终诊断" .-> SSE
    end
    SSE --> CHAT
    SSE --> TRACE
```

**为什么使用 Pi？** 不需要自己手动实现 while-loop、工具调用消息协议和执行事件。Pi Agent Core 负责运行循环，业务代码负责工具定义、模型适配、安全边界以及界面。

## 3. Agent Loop 的核心流程

```mermaid
flowchart TD
    S["用户输入问题"] --> M["构造 System Prompt + 用户消息 + Tools"]
    M --> L["调用 DeepSeek LLM"]
    L --> D{"模型请求调用工具？"}
    D -- 是 --> V["Pi 校验工具名、参数与预算"]
    V --> T["执行只读 AgentTool"]
    T --> R["Tool Result 加入历史消息"]
    R --> B{"达到执行限制？"}
    B -- 否 --> L
    B -- 是 --> X["停止并返回错误"]
    D -- 否 --> F["输出最终诊断"]
```

逻辑上的最小循环：

```ts
// 仅用于解释原理，不是项目实际代码
while (step < maxSteps) {
  const answer = await llm({ messages, tools });
  messages.push(answer);
  if (!answer.toolCalls.length) return answer.text;
  for (const toolCall of answer.toolCalls) {
    const result = await executeTool(toolCall);
    messages.push(result);
  }
  step++;
}
```

项目实际使用的是 Pi 的 `agentLoop()`。具体见 `src/agent.ts`。

## 4. PROD 故障的端到端时序图

```mermaid
sequenceDiagram
    actor User as 用户
    participant Web as React
    participant Server as Node.js / SSE
    participant Pi as Pi Agent Core
    participant LLM as DeepSeek LLM
    participant K8s as MOCK Tools
    User->>Web: 排查 prod 启动失败
    Web->>Server: POST /api/diagnose
    Server->>Pi: diagnose(question)
    Pi->>LLM: Prompt + Tools
    LLM-->>Pi: Tool Call: get_pod_status
    Pi-->>Web: SSE turn / tool_start（经 Node）
    Pi->>K8s: 查询 Pod
    K8s-->>Pi: CrashLoopBackOff
    Pi-->>Web: SSE tool_end（经 Node）
    loop 根据工具结果继续
        Pi->>LLM: 历史消息 + Tool Result
        LLM-->>Pi: 查询日志 / Events / 部署记录
        Pi->>K8s: 执行只读工具
        K8s-->>Pi: 模拟证据
        Pi-->>Web: SSE 工具执行事件（经 Node）
    end
    Pi->>LLM: 完整上下文
    LLM-->>Pi: 最终诊断
    Pi-->>Server: Agent result
    Server-->>Web: SSE result
    Web-->>User: 证据、原因假设、建议
```

模型根据工具结果选择下一步；实际轮次与工具调用数量可能不同。

### Mock 与真实模型的差别

```mermaid
flowchart LR
    P["Pi Agent Loop"] <--> C{"模型适配"}
    C --> M["CLI 离线演示：确定性 Mock<br/>基于问题和工具结果选择下一步"]
    C --> R["网页及 CLI：DeepSeek API<br/>模型自主生成 Tool Call"]
    P <--> T["相同的 AgentTool / Tool Result"]
    T --> D["相同 MOCK 数据"]
```

离线 CLI 的 Mock 不直接读取 Kubernetes fixture，而是读取 Pi 返回的工具消息，模拟模型的下一步选择。Mock 模型增加了少量延时，方便观察事件，不代表模型实际推理延迟。

## 5. Function Calling：工具定义和执行

| Tool | 参数 | 返回结果 |
| --- | --- | --- |
| get_pod_status | environment, service | Pod Ready、容器状态、重启次数 |
| get_container_logs | environment, service | 容器日志 |
| get_kubernetes_events | environment, service | BackOff / Started |
| get_deployment_history | environment, service | Argo CD revision、同步状态、配置变更 |

```mermaid
flowchart LR
    A["工具描述 + JSON Schema"] --> B["模型生成 name + arguments"]
    B --> C["Pi Agent Core 参数校验"]
    C --> D["Node.js execute()"]
    D --> E["Tool Result JSON"]
    E --> F["回填模型上下文"]
```

工具通过 TypeBox 定义参数 Schema。只支持 `dev/qa/prod` 和 `backstage`，不会使用 Shell、kubeconfig 或实际集群。工具返回结构中标记 `source: MOCK`。

## 6. SSE 数据流

```mermaid
flowchart LR
    P["Pi AgentEvent"] --> M["mapAgentEvent"]
    M --> S["SSE: event + data"]
    S --> F["fetch() ReadableStream"]
    F --> R["readSSE() 分帧"]
    R --> U["React state"]
    U --> V["对话 / 工具轨迹"]
```

前端发送 POST 请求，使用 fetch ReadableStream 读取 SSE，而不是原生 EventSource（后者通常发 GET）。

| 事件 | 用途 |
| --- | --- |
| turn | 更新当前循环轮次 |
| tool_start | 创建工具卡片并显示调用参数 |
| tool_end | 更新工具结果及成功/失败 |
| delta | 模型文本内容（Mock 为单次输出） |
| result | 最终结果、轮次、工具数、耗时 |
| error | 诊断失败 |

HTTP 连接关闭时触发 AbortController，请求停止。Agent 默认最多 8 轮、16 次工具请求、90 秒超时。超过限制不会假装诊断成功。

## 7. 源码阅读顺序

```text
OpsPilot/
├── web/
│   ├── App.tsx          # React 对话界面、事件轨迹、停止请求
│   ├── style.css        # 响应式工作台样式
│   └── index.html
├── src/
│   ├── web.ts           # 本地 Web 服务入口
│   ├── server.ts        # HTTP 请求、SSE、AbortController
│   ├── web-events.ts    # Pi 事件映射、SSE 编码和解析
│   ├── index.ts         # V1 CLI
│   ├── agent.ts         # Pi agentLoop 与预算控制
│   ├── demo-model.ts    # Mock 模型按证据选择工具
│   ├── prompt.ts        # System Prompt
│   ├── tools.ts         # TypeBox + AgentTool
│   └── mock-k8s.ts      # 三种环境模拟数据
├── test/
│   ├── agent.test.ts
│   └── web.test.ts
├── scripts-build.mjs    # esbuild 构建前端
└── README.md
```

推荐先看 `mock-k8s.ts → tools.ts → demo-model.ts → agent.ts`，理解 Agent 如何运行。然后阅读 `server.ts → web-events.ts → App.tsx`，学习如何把 Agent 运行事件流式展示在 Web 页面。

## 8. 可选：真实 LLM（仅 CLI）

网页和 CLI 都使用 DeepSeek；CLI 运行方式：

```bash
cp .env.example .env
# 填入自己的 DEEPSEEK_API_KEY
npm start -- "排查 prod 环境 Backstage 启动失败问题"
```

默认 `deepseek-flash`。API Key 需自己提供，ChatGPT 订阅不自动包含 API 额度。模型服务会接收问题和模拟工具结果，可能产生费用。不要输入真实公司数据或密钥。已完成真实 API 工具调用验证。

## 9. 测试与版本边界

```bash
npm run typecheck
npm test
npm run build
```

测试覆盖环境隔离、Pi 循环、停止条件、动态 Mock 工具选择、澄清环境、SSE 事件、中文 UTF-8 分片和取消请求；无需 API Key。

| 能力 | V1 | V2 |
| --- | --- | --- |
| Pi Agent Loop + Function Calling | ✓ | ✓ |
| 模拟 K8s / Argo CD 工具 | ✓ | ✓ |
| CLI | ✓ | ✓ |
| 动态 Mock 模型 | 固定 PROD 演示 | 按环境、证据和意图选工具 |
| React 聊天工作台 | — | ✓ |
| SSE 与实时工具轨迹 | — | ✓ |
| MCP / RAG / Skills | — | 后续 |
| 真实 OKE、持久化记忆、RBAC、审计 | — | 后续 |

MCP 可以标准化外部工具接入，RAG 用于检索故障手册，Skills 用于加载特定的排障规范。它们并非 Agent 必需组成，本版本未假装实现。生产级使用之前，需要增加鉴权、工具隔离、真实数据治理、人工审批和依赖安全升级。当前安装时 npm audit 报告高严重性依赖警告，尚未完成安全升级；仅在本地模拟环境使用，不应直接部署到生产。

## 10. 参考

- [Pi 官方网站](https://pi.dev/)
- [Pi 开源仓库](https://github.com/badlogic/pi-mono)
- [Pi Agent Core 0.73.1](https://www.npmjs.com/package/@mariozechner/pi-agent-core/v/0.73.1)

当前锁定已验证的 Pi 0.73.1 旧命名空间，安装时可能出现弃用提示；后续可升级至 `@earendil-works` 命名空间。此项目属于独立个人学习示例，不隶属于 Pi、Backstage 或 OCI。
