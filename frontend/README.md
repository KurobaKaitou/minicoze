# MiniCoze Frontend

AI 智能体开发平台（coze-studio 手写学习版）的前端，React 18 + TypeScript + Vite + Ant Design 6。

## 快速开始

```bash
pnpm install
pnpm dev        # http://localhost:5173
```

## 与后端对接

前端所有请求都走 `/api/**`（统一响应壳 `{ code, msg, data }`，`code=0` 成功）。

- **Mock 模式**（默认）：`.env.development` 里 `VITE_ENABLE_MOCK=true`，MSW 拦截 `/api/*`，无需后端即可开发全部页面，刷新重置数据。
- **真实后端**：把 `VITE_ENABLE_MOCK` 改为 `false`，启动 Go 后端（监听 `127.0.0.1:8080`），Vite 会把 `/api` 代理过去。后端接口契约见 `src/service/`（字段均为 snake_case，与后端 json tag 对齐）与 `src/mocks/handlers/`（每个接口的路径、入参、出参示例）。

流式对话契约：`POST /api/chat/stream` 返回 `text/event-stream`，事件序
`conversation.chat.created → conversation.message.delta×N → conversation.message.completed → conversation.chat.completed → done`。

## 目录

```
src/
  app/          路由、登录守卫
  layouts/      主布局（侧边栏）
  pages/        login / bot(列表+IDE) / model / library
  components/
  service/      API 层：http 封装 + 各域接口 + SSE 客户端（唯一与后端耦合处）
  stores/       zustand：auth / space / theme（暗色由 algorithm + html[data-theme] 双通道驱动）
  mocks/        MSW：handlers 按域拆分，data.ts 种子数据
  styles/       全局样式（--mc-* 设计 token 层，与 antd 组件视觉对齐）
```

## 规划

P1 工作流（FlowGram 画布）→ P2 资源库（知识库/插件/数据库/提示词）→ P3 记忆/变量/API 与 SDK/i18n。
