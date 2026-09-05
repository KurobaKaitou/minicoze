# MiniCoze Frontend

AI 智能体开发平台（coze-studio 手写学习版）的前端。

- 技术栈：React 18 + TypeScript + Vite 5 + Ant Design 6 + Zustand + TanStack Query
- 工作流画布：[@flowgram.ai/free-layout-editor](https://flowgram.ai)（coze-studio 同款引擎）
- 工程规范：ESLint 9 (flat config) + Prettier + Stylelint + husky + lint-staged + commitlint

## 快速开始

```bash
pnpm install
pnpm dev        # http://localhost:5173
pnpm build      # tsc + vite 生产构建
pnpm lint       # ESLint 检查
pnpm lint:style # Stylelint 检查
pnpm format     # Prettier 格式化
pnpm typecheck  # TypeScript 检查
```

提交代码走约定式提交（feat/fix/chore...），pre-commit 钩子会自动执行 lint-staged。

## 与后端对接

前端所有请求都走 `/api/**`（统一响应壳 `{ code, msg, data }`，`code=0` 成功）。

- **Mock 模式**（默认）：`.env.development` 里 `VITE_ENABLE_MOCK=true`，MSW 拦截 REST 接口、Vite 中间件提供 SSE 流式接口，无需后端即可开发全部页面（刷新重置数据）。
- **真实后端**：把 `VITE_ENABLE_MOCK` 改为 `false`，启动 Go 后端（监听 `127.0.0.1:8080`），Vite 会把 `/api` 代理过去。

**接口契约**（后端实现时对照即可）：

- 字段命名均为 snake_case，类型定义见 `src/service/types.ts`
- 各域接口的路径/入参/出参示例见 `src/service/*.ts` 与 `src/mocks/handlers/*.ts`
- 流式接口（不走 MSW，由 `build/mock-sse-plugin.ts` 提供）：
  - 对话 `POST /api/chat/stream`：`conversation.chat.created → conversation.message.delta×N → conversation.message.completed → conversation.chat.completed → done`
  - 工作流试运行 `POST /api/workflow/test-run`：`workflow.run.started → (workflow.node.started → workflow.node.succeeded)×N → workflow.run.succeeded → done`

## 功能地图

| 模块      | 说明                                                                                                                                                                                                                          |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 登录/注册 | 邮箱+密码，路由守卫，401 自动跳转                                                                                                                                                                                             |
| 工作空间  | 智能体列表（创建/发布/删除/搜索）                                                                                                                                                                                             |
| Agent IDE | 三栏编排：人设 Prompt（变量高亮/插入变量/引用提示词库/兜底回复）、模型参数、技能挂载（接真实资源库）、对话体验（开场白/建议问题/聊天背景）、记忆（长期记忆/变量/快捷指令）、SSE 流式调试聊天（Markdown + 工作流执行过程卡片） |
| 工作流    | FlowGram 自由布局画布，8 种节点（开始/结束/LLM/插件/条件/代码/知识库/数据库），自动保存，试运行抽屉（逐节点执行状态），发布后可被智能体挂载                                                                                   |
| 资源库    | 知识库（文档上传/分段管理/检索测试）、插件（OpenAPI/cURL 导入/工具调试）、数据库（建表/字段/记录 CRUD）、提示词库                                                                                                             |
| 应用      | 以工作流为业务逻辑的业务应用                                                                                                                                                                                                  |
| 模板商店  | 按分类浏览模板，一键创建智能体                                                                                                                                                                                                |
| 模型服务  | OpenAI/火山方舟/Ollama/自定义模型接入管理                                                                                                                                                                                     |
| 开发      | PAT 个人访问令牌管理 + API 接入示例                                                                                                                                                                                           |
| 全局      | 全局搜索、亮/暗双主题、路由级代码分割                                                                                                                                                                                         |

## UI 规范(扁平化设计语言)

- **圆角**:全局 4px(聊天气泡 6px),禁用大圆角
- **层次**:靠 1px 边框与底色区分,不用阴影;唯一例外是浮层(右键菜单/自动补全)用轻阴影
- **色彩**:品牌靛蓝 `#5147e5`(src/styles/brand.ts),语义色走 antd token;节点头部用类型浅色底
- **头像/图标**:纯色底 + 边框,禁用渐变
- **顶栏**:所有工作台页面统一 52px 高、白底、底部 1px 分隔
- **暗色**:algorithm + `html[data-theme]` 双通道,新增颜色必须同时提供两套(--mc-* token)

## 目录

```
src/
  app/          路由（懒加载）、登录守卫、主题 Provider
  layouts/      主布局（侧边栏 + 全局搜索）
  pages/        login / bot(列表+IDE) / workflow(画布) / library(资源库)
                knowledge / database(详情) / apps / templates / models / develop
  components/   PageHeader / EmptyState / TableCard 等公共组件
  service/      API 层：http 封装 + 各域接口 + SSE 客户端（唯一与后端耦合处）
  stores/       zustand：auth / space / theme
  i18n/         轻量双语骨架（默认中文）
  mocks/        MSW handlers 按域拆分 + 种子数据
  styles/       全局样式（--mc-* 设计 token，亮/暗两套）
build/          Vite 插件（SSE mock 中间件）
```
