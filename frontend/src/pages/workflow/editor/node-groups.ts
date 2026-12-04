import {
  WorkflowNodeType,
  type WorkflowNodeTypeValue,
} from './nodes/constants';

/** 节点分组：对齐 coze-studio 画布右键「添加节点」面板的分类 */
export interface NodeGroup {
  key: string;
  title: string;
  types: WorkflowNodeTypeValue[];
}

export const NODE_GROUPS: NodeGroup[] = [
  {
    key: 'model',
    title: '模型与智能',
    types: [
      WorkflowNodeType.LLM,
      WorkflowNodeType.Knowledge,
      WorkflowNodeType.Intent,
    ],
  },
  {
    key: 'data',
    title: '数据与工具',
    types: [
      WorkflowNodeType.Plugin,
      WorkflowNodeType.Database,
      WorkflowNodeType.Http,
      WorkflowNodeType.Code,
    ],
  },
  {
    key: 'flow',
    title: '流程控制',
    types: [WorkflowNodeType.Condition],
  },
  {
    key: 'variable',
    title: '变量与输出',
    types: [
      WorkflowNodeType.Text,
      WorkflowNodeType.VariableAssign,
      WorkflowNodeType.VariableAgg,
      WorkflowNodeType.Message,
    ],
  },
  {
    key: 'annotation',
    title: '注释',
    types: [WorkflowNodeType.Note],
  },
];

/**
 * 分组 + 关键词过滤后的节点分组（空分组会被剔除）。
 * 关键词同时匹配节点标题、类型名与描述。
 */
export function filterNodeGroups(
  keyword: string,
  metaOf: (type: WorkflowNodeTypeValue) => {
    title: string;
    description: string;
  },
): NodeGroup[] {
  const kw = keyword.trim().toLowerCase();
  if (!kw) return NODE_GROUPS;
  return NODE_GROUPS.map((group) => ({
    ...group,
    types: group.types.filter((type) => {
      const meta = metaOf(type);
      return (
        meta.title.toLowerCase().includes(kw) ||
        meta.description.toLowerCase().includes(kw) ||
        type.includes(kw)
      );
    }),
  })).filter((group) => group.types.length > 0);
}
