import type { ReactNode } from 'react';
import {
  AimOutlined,
  ApiOutlined,
  BookOutlined,
  BranchesOutlined,
  CodeOutlined,
  DatabaseOutlined,
  EditOutlined,
  FileTextOutlined,
  FlagOutlined,
  GlobalOutlined,
  LinkOutlined,
  MessageOutlined,
  PlayCircleOutlined,
  RobotOutlined,
  SnippetsOutlined,
} from '@ant-design/icons';

/** 工作流节点类型（与后端/FlowGram 文档 JSON 中的 type 字段一致；note 仅编辑器可见） */
export const WorkflowNodeType = {
  Start: 'start',
  End: 'end',
  LLM: 'llm',
  Plugin: 'plugin',
  Condition: 'condition',
  Code: 'code',
  Knowledge: 'knowledge',
  Database: 'database',
  Intent: 'intent',
  Text: 'text',
  VariableAssign: 'variable-assign',
  VariableAgg: 'variable-agg',
  Http: 'http',
  Message: 'message',
  Note: 'note',
} as const;

export type WorkflowNodeTypeValue =
  (typeof WorkflowNodeType)[keyof typeof WorkflowNodeType];

export interface NodeKindMeta {
  title: string;
  /** antd 图标元素（白 colour，配 icon 块的底色使用） */
  icon: ReactNode;
  color: string;
  description: string;
  /** M3 起后端执行器支持的类型（false = 摘要卡/面板打「暂不支持执行」badge） */
  executable?: boolean;
}

export const NODE_KIND_META: Record<WorkflowNodeTypeValue, NodeKindMeta> = {
  start: {
    title: '开始',
    executable: true,
    icon: <PlayCircleOutlined />,
    color: '#2b9d8f',
    description: '定义工作流的输入参数',
  },
  end: {
    title: '结束',
    executable: true,
    icon: <FlagOutlined />,
    color: '#5147e5',
    description: '返回工作流的最终输出',
  },
  llm: {
    title: '大模型',
    executable: true,
    icon: <RobotOutlined />,
    color: '#6a8dff',
    description: '调用大模型处理输入并生成内容',
  },
  plugin: {
    title: '插件',
    executable: true,
    icon: <ApiOutlined />,
    color: '#ed8936',
    description: '调用外部插件能力（如搜索、天气）',
  },
  condition: {
    title: '条件分支',
    executable: true,
    icon: <BranchesOutlined />,
    color: '#d53f8c',
    description: '按表达式走不同分支',
  },
  code: {
    title: '代码',
    executable: true,
    icon: <CodeOutlined />,
    color: '#38b2ac',
    description: '执行一段 JS/Python 处理数据',
  },
  knowledge: {
    title: '知识库',
    executable: true,
    icon: <BookOutlined />,
    color: '#805ad5',
    description: '从知识库检索相关内容（RAG）',
  },
  database: {
    title: '数据库',
    icon: <DatabaseOutlined />,
    color: '#2b6cb0',
    description: '查询或写入结构化数据',
  },
  intent: {
    title: '意图识别',
    icon: <AimOutlined />,
    color: '#38a169',
    description: '用大模型识别用户意图并走对应分支',
  },
  text: {
    title: '文本处理',
    executable: true,
    icon: <FileTextOutlined />,
    color: '#718096',
    description: '对文本做拼接/截断/模板渲染',
  },
  'variable-assign': {
    title: '变量赋值',
    executable: true,
    icon: <EditOutlined />,
    color: '#b7791f',
    description: '把模板解析结果赋给命名变量（下游用 nodeId.name 引用）',
  },
  'variable-agg': {
    title: '变量聚合',
    executable: true,
    icon: <LinkOutlined />,
    color: '#6b46c1',
    description: '每组按顺序取第一个非空值（多分支汇合后兜底）',
  },
  http: {
    title: 'HTTP 请求',
    executable: true,
    icon: <GlobalOutlined />,
    color: '#2c7a7b',
    description: '调用外部 HTTP 接口',
  },
  message: {
    title: '消息',
    icon: <MessageOutlined />,
    color: '#d53f8c',
    description: '在工作流执行中向用户发送消息',
  },
  note: {
    title: '便签',
    icon: <SnippetsOutlined />,
    color: '#f6c344',
    description: '画布注释，不参与执行',
  },
};

/** 允许从面板添加的节点（开始/结束由文档默认提供） */
export const ADDABLE_NODE_TYPES: WorkflowNodeTypeValue[] = [
  WorkflowNodeType.LLM,
  WorkflowNodeType.Plugin,
  WorkflowNodeType.Knowledge,
  WorkflowNodeType.Database,
  WorkflowNodeType.Condition,
  WorkflowNodeType.Intent,
  WorkflowNodeType.Code,
  WorkflowNodeType.Text,
  WorkflowNodeType.Http,
  WorkflowNodeType.Message,
  WorkflowNodeType.VariableAssign,
  WorkflowNodeType.VariableAgg,
  WorkflowNodeType.Note,
];

/** 仅编辑器可见的类型：不进执行器、试运行不警告、不参与连线校验 */
export const EDITOR_ONLY_TYPES: WorkflowNodeTypeValue[] = [
  WorkflowNodeType.Note,
];
