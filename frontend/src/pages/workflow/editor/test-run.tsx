import { useEffect, useMemo, useState } from 'react';
import { Button, Empty, Input, App } from 'antd';
import {
  CaretRightOutlined,
  CloseOutlined,
  ExclamationCircleFilled,
  RedoOutlined,
} from '@ant-design/icons';
import { StatusTag } from '@/components/StatusTag';
import { useClientContext } from '@flowgram.ai/free-layout-editor';
import { formatTime } from '@/utils/format';
import type { WorkflowGraphJSON } from '@/service/types';
import {
  NODE_RUN_STATUS,
  toCanvasDocJSON,
  unsupportedNodesOf,
  validateGraph,
  workflowApi,
} from '@/service/workflow';
import type { WorkflowExecutionInfo } from '@/service/workflow';
import { useRunStatusStore } from '@/stores/run-status';
import { NODE_KIND_META, type WorkflowNodeTypeValue } from './nodes/constants';

interface Props {
  open: boolean;
  onClose: () => void;
  workflowId: string;
  /** 草稿当前 commit 基准（父组件持有，保存成功后回写） */
  commitRef: { current: string };
}

// 状态值 0 起始（与 DDL / 后端 entity 对齐，见 service/workflow.ts 的常量注释）
const EXEC_STATUS_META: Record<
  number,
  { label: string; tone: 'info' | 'success' | 'error' | 'warning' }
> = {
  0: { label: '执行中', tone: 'info' },
  1: { label: '成功', tone: 'success' },
  2: { label: '失败', tone: 'error' },
  3: { label: '已取消', tone: 'warning' },
};

const NODE_STATUS_META: Record<
  number,
  { label: string; tone: 'info' | 'success' | 'error' | 'neutral' }
> = {
  0: { label: '执行中', tone: 'info' },
  1: { label: '成功', tone: 'success' },
  2: { label: '失败', tone: 'error' },
  3: { label: '跳过', tone: 'neutral' },
};

interface WorkflowRunSummary {
  execution: WorkflowExecutionInfo;
  output_json: string;
  node_total: number;
  node_skipped: number;
}

interface NodeRunRow {
  id: string;
  node_id: string;
  node_type: string;
  seq: number;
  status: number;
  output_json: string;
  error?: string;
  started_at: number;
  finished_at: number;
}

/**
 * 节点时间线展示的输出：后端落库的 output_json 是**全 state 快照**
 * （{"input":…, "nodes":{…}}，见 executor/eino.go 的 wrapNode），
 * 单个节点的专属输出在 nodes[node_id] 里，这里提取出来，别把整份 state 喊给用户。
 */
function nodeOutputOf(row: NodeRunRow): string | null {
  if (!row.output_json || row.output_json === '{}') return null;
  try {
    const parsed = JSON.parse(row.output_json) as Record<string, unknown>;
    const stateNodes = parsed?.nodes as Record<string, unknown> | undefined;
    if (stateNodes && typeof stateNodes === 'object') {
      const own = stateNodes[row.node_id];
      return own === undefined ? null : JSON.stringify(own, null, 2);
    }
    // 没有 nodes 键的就是节点级输出本身（start/echo/condition）
    return JSON.stringify(parsed, null, 2);
  } catch {
    return row.output_json;
  }
}

/**
 * 工作流试运行面板（M2 对接真后端）：
 * 运行时重新快照画布 → 前置校验 → 自动保存（混合 schema）→ 同步试运行 →
 * 节点时间线 + 画布状态高亮。
 * M2 仅支持 start / end / echo（编辑器 text 节点）/ condition；其余节点不进执行器，
 * 运行按钮禁用并给出清单（M3 补齐节点后放开）。
 */
export function TestRunDrawer({ open, onClose, workflowId, commitRef }: Props) {
  if (!open) return null;
  return (
    <div className="testrun-panel">
      <div className="testrun-panel-head">
        <span>
          <CaretRightOutlined style={{ color: 'var(--mc-primary)' }} /> 试运行
        </span>
        <Button
          type="text"
          size="small"
          icon={<CloseOutlined />}
          onClick={onClose}
        />
      </div>
      <div className="testrun-panel-body">
        <TestRunContent workflowId={workflowId} commitRef={commitRef} />
      </div>
    </div>
  );
}

function TestRunContent({
  workflowId,
  commitRef,
}: {
  workflowId: string;
  commitRef: { current: string };
}) {
  const { message } = App.useApp();
  const ctx = useClientContext();
  const setRunStatuses = useRunStatusStore((s) => s.setAll);
  const clearRunStatuses = useRunStatusStore((s) => s.clear);

  // 抽屉关闭即清高亮；重跑时也会重置
  useEffect(() => () => clearRunStatuses(), [clearRunStatuses]);

  // 打开瞬间快照一次，仅供提示区展示；运行时永远用实时画布（防 stale 校验）
  const [mountSnapshot] = useState<WorkflowGraphJSON>(() => {
    try {
      return ctx.document.toJSON() as WorkflowGraphJSON;
    } catch {
      return { nodes: [], edges: [] };
    }
  });
  const unsupported = useMemo(
    () => unsupportedNodesOf(mountSnapshot),
    [mountSnapshot],
  );

  const [inputText, setInputText] = useState('{}');
  const [running, setRunning] = useState(false);
  const [summary, setSummary] = useState<WorkflowRunSummary | null>(null);
  const [nodeRuns, setNodeRuns] = useState<NodeRunRow[]>([]);
  const [finishedAt, setFinishedAt] = useState<number | null>(null);

  const graphOf = (): WorkflowGraphJSON => {
    try {
      return ctx.document.toJSON() as WorkflowGraphJSON;
    } catch {
      return { nodes: [], edges: [] };
    }
  };

  // 保存当前画布（混合 schema：根 = executor Canvas + editor 保真字段）并推进 commit 基准
  const saveCurrent = async (): Promise<string> => {
    const { commit_id } = await workflowApi.saveDraft({
      workflow_id: workflowId,
      schema_json: toCanvasDocJSON(graphOf()),
      base_commit_id: commitRef.current,
    });
    commitRef.current = commit_id;
    return commit_id;
  };

  /** 乐观锁冲突（自动保存可能刚推进 commit）→ 拉最新基准重试一次 */
  const ensureSave = async (): Promise<string> => {
    try {
      return await saveCurrent();
    } catch {
      const detail = await workflowApi.get(workflowId);
      commitRef.current = detail.draft.commit_id;
      return await saveCurrent();
    }
  };

  const run = async () => {
    // 输入必须是合法 JSON 对象（start 节点入参，M2 用 JSON 文本框，M5 换表单）
    let inputJson: string;
    try {
      const parsed = JSON.parse(inputText || '{}');
      if (
        typeof parsed !== 'object' ||
        parsed === null ||
        Array.isArray(parsed)
      ) {
        message.warning('输入必须是 JSON 对象（如 {"x": "go"}）');
        return;
      }
      inputJson = JSON.stringify(parsed);
    } catch {
      message.warning('输入不是合法 JSON');
      return;
    }

    // 一切校验都基于实时画布：先试运行校验、再跑前置检查
    const graph = graphOf();
    const liveUnsupported = unsupportedNodesOf(graph);
    if (liveUnsupported.length > 0) {
      message.warning(
        `画布含 ${liveUnsupported.length} 个暂不支持试运行的节点（${liveUnsupported
          .map((n) => n.title)
          .join('、')}），M3 补齐后放开`,
      );
      return;
    }
    const issues = validateGraph(graph);
    if (issues.length > 0) {
      message.warning(issues[0].message);
      return;
    }

    setRunning(true);
    setSummary(null);
    setNodeRuns([]);
    setFinishedAt(null);
    clearRunStatuses();
    try {
      // 试运行执行的是不可变快照 —— 先自动保存落库，拿到当前 commit_id
      const commitId = await ensureSave();
      const result = await workflowApi.run({
        workflow_id: workflowId,
        commit_id: commitId || undefined,
        input_json: inputJson,
      });
      setSummary(result);
      const detail = await workflowApi.getExecution(result.execution.id);
      const rows = [...(detail.nodes ?? [])].sort((a, b) => a.seq - b.seq);
      setNodeRuns(rows);
      // 结果映射回画布：nodeId → 状态（高亮边框）
      setRunStatuses(
        Object.fromEntries(rows.map((r) => [r.node_id, r.status])),
      );
      if (result.execution.status === 2) {
        message.warning('试运行失败，请查看失败节点的错误信息');
      } else if (result.execution.status === 1) {
        message.success('试运行完成');
      }
      setFinishedAt(Date.now());
    } catch (e) {
      message.error(e instanceof Error ? e.message : '试运行请求失败');
    } finally {
      setRunning(false);
    }
  };

  const skippedCount = summary
    ? nodeRuns.filter((n) => n.status === NODE_RUN_STATUS.SKIPPED).length
    : 0;

  return (
    <>
      {unsupported.length === 0 && (
        <div className="testrun-section">
          <div className="testrun-section-title">开始节点输入（JSON）</div>
          <Input.TextArea
            rows={3}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder='{"x": "go"}'
            style={{ fontFamily: 'monospace', fontSize: 12 }}
          />
          <div className="text-tertiary" style={{ fontSize: 11, marginTop: 6 }}>
            M2 支持开始 / 文本处理 / 条件分支 / 结束；文本节点输出静态模板值，
            {'{{}}'} 变量渲染将在 M3 大模型节点接入后生效
          </div>
        </div>
      )}

      {unsupported.length > 0 && (
        <div className="testrun-section">
          <div
            className="testrun-node-error"
            style={{ display: 'block', marginBottom: 12 }}
          >
            <ExclamationCircleFilled /> 画布含 {unsupported.length} 个暂不支持
            试运行的节点（{unsupported.map((n) => n.title).join('、')}）， M3
            补齐后放开
          </div>
        </div>
      )}

      <Button
        type="primary"
        block
        icon={<CaretRightOutlined />}
        loading={running}
        onClick={run}
        disabled={unsupported.length > 0}
        style={{ marginBottom: 12 }}
      >
        运行
      </Button>

      <div className="testrun-section">
        <div className="testrun-section-title">执行过程</div>
        {nodeRuns.length === 0 ? (
          <Empty
            description="点击「运行」开始试跑"
            image={Empty.PRESENTED_IMAGE_SIMPLE}
          />
        ) : (
          <div className="testrun-node-list">
            {nodeRuns.map((n) => {
              const meta =
                NODE_KIND_META[
                  (n.node_type === 'echo'
                    ? 'text'
                    : n.node_type) as WorkflowNodeTypeValue
                ];
              const statusMeta = NODE_STATUS_META[n.status];
              const duration =
                n.finished_at > 0 && n.started_at > 0
                  ? `${n.finished_at - n.started_at}ms`
                  : null;
              const output = nodeOutputOf(n);
              return (
                <div
                  key={n.id}
                  className={`testrun-node ${
                    n.status === NODE_RUN_STATUS.OK
                      ? 'succeeded'
                      : n.status === NODE_RUN_STATUS.FAILED
                        ? 'failed'
                        : 'skipped'
                  }`}
                >
                  <div className="testrun-node-head">
                    <span
                      className="testrun-node-icon"
                      style={{ background: meta?.color }}
                    >
                      {meta?.icon ?? '⚙️'}
                    </span>
                    <span className="testrun-node-title">
                      {meta?.title ?? n.node_id}
                    </span>
                    <span style={{ marginLeft: 'auto' }}>
                      <StatusTag dot tone={statusMeta.tone}>
                        {statusMeta.label}
                      </StatusTag>
                    </span>
                  </div>
                  {duration && (
                    <span className="testrun-node-duration">{duration}</span>
                  )}
                  {n.error && (
                    <div className="testrun-node-error">
                      <ExclamationCircleFilled /> {n.error}
                      <Button
                        size="small"
                        icon={<RedoOutlined />}
                        disabled={running}
                        onClick={run}
                      >
                        重试
                      </Button>
                    </div>
                  )}
                  {output && (
                    <pre className="testrun-node-outputs">{output}</pre>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {summary && (
        <div className="testrun-section">
          <div className="testrun-section-title">
            执行结果
            {finishedAt && (
              <span className="text-tertiary">
                {' '}
                {formatTime(finishedAt)}
                {` · 跳过 ${skippedCount} 节点`}
              </span>
            )}
          </div>
          <div style={{ marginBottom: 8 }}>
            <StatusTag
              dot
              tone={
                EXEC_STATUS_META[summary.execution.status]?.tone ?? 'neutral'
              }
            >
              {EXEC_STATUS_META[summary.execution.status]?.label ??
                summary.execution.status}
            </StatusTag>
          </div>
          {summary.execution.error && (
            <div className="testrun-node-error" style={{ marginBottom: 8 }}>
              <ExclamationCircleFilled /> {summary.execution.error}
            </div>
          )}
          <pre className="testrun-final">
            {summary.output_json
              ? JSON.stringify(JSON.parse(summary.output_json), null, 2)
              : '—'}
          </pre>
        </div>
      )}
    </>
  );
}
