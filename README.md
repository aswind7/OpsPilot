# OpsPilot · AI 运维诊断助手 v0.1

基于 **Node.js + TypeScript + Pi Agent Core** 的最小可运行 Agent。模拟一个 Backstage 开发者平台部署在 OCI OKE（Kubernetes）中的故障排查过程。

这是个人学习原型，不是生产运维工具。K8s、日志、Argo CD 等数据均为虚构样例；没有连接真实集群，也不会执行 kubectl、修改资源或自动修复故障。

## 1. 想解决什么问题？

开发者遇到服务启动失败时，通常需要依次查 Pod 状态、容器日志、Kubernetes Events 和最近的部署记录，最后综合判断可能原因。

OpsPilot 把查询能力定义为可调用工具，由模型决定调用哪些工具，并根据结果继续判断下一步，最后给出有证据的诊断建议。

## 2. 安装与运行

要求：Node.js **22.19+**、npm、可访问 npm registry。推荐 Node 22 LTS。

```bash
cd ~/projects
git clone https://github.com/aswind7/OpsPilot.git
cd OpsPilot
# 若使用 nvm：
nvm install 22
nvm use 22
npm install
```

### 方式 A：离线演示（推荐先运行）

```bash
npm run demo
```

无需 API Key。模型输出由确定性的脚本模拟，**工具执行、事件流和 Agent Loop 是真实的 Pi Agent Core**。演示固定使用 prod 故障场景，不会根据自然语言自行规划。这一方式适合快速确认程序能运行以及理解循环机制。

预期输出（省略工具 JSON）：

```text
[OFFLINE DEMO] scripted model + real Pi loop + MOCK K8s

→ Agent turn
  → get_pod_status {"environment":"prod","service":"backstage"}
  ← get_pod_status OK [MOCK]

→ Agent turn
  → get_container_logs ...
  ← get_container_logs OK [MOCK]

→ Agent turn
  → get_kubernetes_events ...
  ← get_kubernetes_events OK [MOCK]

→ Agent turn
  → get_deployment_history ...
  ← get_deployment_history OK [MOCK]

→ Agent turn
--- 诊断结论（5 轮 / 4 次工具请求）---
【模拟诊断】prod / backstage：Pod 未就绪……
```

### 方式 B：接入真实模型

```bash
cp .env.example .env
# 编辑 .env，填入自己的 OpenAI API Key
npm start -- "帮我排查 prod 环境 Backstage 服务无法启动的问题"
npm start -- "检查 qa 环境 Backstage 是否健康"
npm start -- "dev 环境的 Backstage 有异常吗？"
```

默认通过 Pi AI 调用 OpenAI 的 `gpt-4o-mini`。API Key 需自己提供，ChatGPT 订阅不自动包含 API 额度。请求会发送用户问题和模拟工具结果到模型服务，可能产生 API 费用。不要输入真实公司数据、密钥或客户信息。

- 不填写 Key 时，实时模式会明确报错。
- 可在 `src/agent.ts` 更换模型适配器；其他供应商和自定义 API 尚未在 v1 集成验证。
- `.env` 已被 Git 忽略，绝不要提交 API Key。
- `MAX_TURNS=8` 控制最多循环轮数（1–20），最多允许 16 次工具调用，默认整体超时 90 秒；Ctrl+C 请求取消。
- 实时模型的工具选择、顺序与答案可能有所差异；离线模式不使用模型 API。

## 3. 技术架构与 Agent Loop

```mermaid
flowchart TD
    U[用户问题 / CLI] --> A[Node.js diagnose]
    A --> P[Pi Agent Core: agentLoop]
    P --> C[System Prompt + 历史消息 + 工具定义]
    C --> L[LLM API / scripted demo model]
    L --> D{需要调用工具?}
    D -- 是 --> V[参数 Schema 校验与预算检查]
    V --> T[执行只读工具]
    T --> M[读取 MOCK K8s 数据]
    M --> R[Tool Result 加入上下文]
    R --> P
    D -- 否 --> F[返回诊断结论]
    P -. 事件流 .-> E[CLI 展示工具调用过程]
```

每轮模型调用前会收到 system prompt、用户问题、相关消息和工具 schema。模型返回文本或结构化的 tool call，而 **Pi runtime** 负责执行工具，并把结果回填给模型；这就是 Agent Loop。Pi 的 `agentLoop()` 还提供事件流、参数校验、工具调用钩子以及循环停止机制。

本项目没有自行重复实现 while-loop，而是采用 Pi 提供的低层 API 并补上业务工具和停止条件。离线模型通过 Pi AI 的 `createAssistantMessageEventStream()` 提供标准响应，同样走真实循环。

## 4. 工具与故障样例

| 工具 | 参数 | 返回的信息 |
| --- | --- | --- |
| get_pod_status | environment, service | Ready、容器状态、重启次数 |
| get_container_logs | environment, service | 模拟容器日志 |
| get_kubernetes_events | environment, service | BackOff 或 Started |
| get_deployment_history | environment, service | 模拟 Argo CD revision、状态与配置变更 |

只支持 `backstage` 服务，以及 `dev`、`qa`、`prod` 三套环境。模拟 prod 配置变更使数据库连接被拒绝并引发容器重启，dev 和 qa 健康。

注意：容器启动失败是观测事实，数据库地址变化是重要线索，但不能仅凭这些排除数据库本身故障或网络策略问题。真实环境应先核实证据，再由有权限的人员处理。

## 5. 从哪里阅读源码？

```text
src/
├── index.ts       # CLI、事件展示、Ctrl+C
├── agent.ts       # Pi agentLoop、模型选择、超时、工具预算
├── prompt.ts      # 系统指令与输出规范
├── tools.ts       # TypeBox schema + AgentTool 执行函数
├── mock-k8s.ts    # 三套环境的模拟数据
└── demo-model.ts  # 确定性模拟模型，离线驱动真实 Pi 循环
test/
└── agent.test.ts  # 环境隔离、完整循环、停止机制测试
```

建议阅读顺序：

1. `mock-k8s.ts`：数据从哪里来。
2. `tools.ts`：怎么把 API 转成模型可以调用的工具。
3. `prompt.ts`：模型需要遵守什么业务规则。
4. `agent.ts`：怎么组织模型调用、消息、工具与停止条件。
5. `demo-model.ts`：怎么在没有 API Key 时构造模型响应测试整个循环。
6. `index.ts`：怎么订阅事件、展示输出。

## 6. 如何验证

```bash
npm run typecheck
npm test
npm run demo
```

测试不依赖网络模型或实际 Kubernetes。实时 AI 模式必须有有效 API Key 才能端到端验证。

## 7. v1 与后续规划

| 能力 | v1 |
| --- | --- |
| LLM API、System Prompt、上下文消息 | 已实现 |
| Function Calling / Tool Calling | 已实现 |
| Pi Agent Loop | 已实现 |
| K8s / Argo CD 只读模拟工具 | 已实现 |
| CLI 执行事件、超时、工具预算 | 已实现 |
| MCP / RAG / Embedding / Skills | 后续扩展 |
| React 聊天界面与 SSE | 后续扩展 |
| 真实 OKE 集群、权限、审计、人工审批 | 后续扩展 |

后续可以增加真实 Kubernetes API 的只读适配器，把工具通过 MCP 暴露给不同 Agent，再引入内部故障手册的 RAG 检索、版本化评测和 Backstage 插件 UI。真实部署前必须实现可靠的权限、环境隔离、数据脱敏和审计。

## 8. 参考资料

- [Pi 官网](https://pi.dev/)
- [Pi 开源仓库](https://github.com/badlogic/pi-mono)
- [使用的 Pi Agent Core 固定版本](https://www.npmjs.com/package/@mariozechner/pi-agent-core/v/0.73.1)
- [Pi AI 固定版本](https://www.npmjs.com/package/@mariozechner/pi-ai/v/0.73.1)

本项目固定使用旧包名下的 0.73.1 版本，安装时可能出现 Pi 包名迁移的弃用提示；本版本已完成离线验证，后续可升级至 `@earendil-works` 命名空间。

本项目是独立学习示例，不隶属于 Pi、Backstage 或任何云服务提供商。
