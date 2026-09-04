import type { WorkflowGraphJSON, WorkflowNodeJSON } from '@/service/types';

export interface UpstreamVar {
  nodeId: string;
  nodeTitle: string;
  name: string;
}

/** 每种节点类型的输出变量（学习版固定 schema，P3 接变量引擎后动态化） */
function outputsOf(node: WorkflowNodeJSON): string[] {
  switch (node.type) {
    case 'start':
      return ((node.data?.inputs ?? []) as { name?: string }[])
        .map((i) => i.name ?? '')
        .filter(Boolean);
    case 'llm':
      return ['answer'];
    case 'code':
      return ['stdout', 'lines'];
    case 'condition':
      return ['result'];
    case 'intent':
      return ['intent'];
    case 'knowledge':
      return ['chunks'];
    case 'database':
      return ['rows'];
    case 'http':
      return ['body'];
    case 'text':
      return ['text'];
    case 'plugin':
      return ['result'];
    case 'variable-assign':
      return node.data?.variable ? [String(node.data.variable)] : [];
    case 'variable-agg':
      return ['value'];
    default:
      return [];
  }
}

/** 沿连线反向收集某节点的全部上游变量（BFS） */
export function collectUpstreamVars(
  graph: WorkflowGraphJSON,
  nodeId: string,
): UpstreamVar[] {
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const visited = new Set<string>();
  const queue = graph.edges
    .filter((e) => e.targetNodeID === nodeId)
    .map((e) => e.sourceNodeID);
  const result: UpstreamVar[] = [];

  while (queue.length > 0) {
    const id = queue.shift() as string;
    if (visited.has(id)) continue;
    visited.add(id);
    const node = nodeById.get(id);
    if (!node) continue;
    const title = String(node.data?.title ?? node.type);
    for (const name of outputsOf(node)) {
      result.push({ nodeId: id, nodeTitle: title, name });
    }
    for (const e of graph.edges) {
      if (e.targetNodeID === id) queue.push(e.sourceNodeID);
    }
  }
  return result;
}
