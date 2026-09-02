/** 工作流节点类型（与后端/FlowGram 文档 JSON 中的 type 字段一致） */
export const WorkflowNodeType = {
  Start: 'start',
  End: 'end',
  LLM: 'llm',
  Plugin: 'plugin',
  Condition: 'condition',
  Code: 'code',
  Knowledge: 'knowledge',
  Database: 'database',
} as const;

export type WorkflowNodeTypeValue =
  (typeof WorkflowNodeType)[keyof typeof WorkflowNodeType];

export interface NodeKindMeta {
  title: string;
  icon: string;
  color: string;
  description: string;
}

export const NODE_KIND_META: Record<WorkflowNodeTypeValue, NodeKindMeta> = {
  start: {
    title: '开始',
    icon: '▶️',
    color: '#2b9d8f',
    description: '定义工作流的输入参数',
  },
  end: {
    title: '结束',
    icon: '🏁',
    color: '#5147e5',
    description: '返回工作流的最终输出',
  },
  llm: {
    title: '大模型',
    icon: '🧠',
    color: '#6a8dff',
    description: '调用大模型处理输入并生成内容',
  },
  plugin: {
    title: '插件',
    icon: '🔌',
    color: '#ed8936',
    description: '调用外部插件能力（如搜索、天气）',
  },
  condition: {
    title: '条件分支',
    icon: '🔀',
    color: '#d53f8c',
    description: '按表达式走不同分支',
  },
  code: {
    title: '代码',
    icon: '⌨️',
    color: '#38b2ac',
    description: '执行一段 JS/Python 处理数据',
  },
  knowledge: {
    title: '知识库',
    icon: '📚',
    color: '#805ad5',
    description: '从知识库检索相关内容（RAG）',
  },
  database: {
    title: '数据库',
    icon: '🗄️',
    color: '#3182ce',
    description: '查询或写入结构化数据',
  },
};

/** 允许从面板添加的节点（开始/结束由文档默认提供） */
export const ADDABLE_NODE_TYPES: WorkflowNodeTypeValue[] = [
  WorkflowNodeType.LLM,
  WorkflowNodeType.Plugin,
  WorkflowNodeType.Condition,
  WorkflowNodeType.Code,
  WorkflowNodeType.Knowledge,
  WorkflowNodeType.Database,
];
