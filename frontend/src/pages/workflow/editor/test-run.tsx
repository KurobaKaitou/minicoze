import { useMemo, useState } from 'react';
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
  buildWorkflowDoc,
  NODE_RUN_STATUS,
  unsupportedNodesOf,
  workflowApi,
} from '@/service/workflow';
import type { WorkflowExecutionInfo } from '@/service/workflow';
import { NODE_KIND_META, type WorkflowNodeTypeValue } from './nodes/constants';

interface Props {
  open: boolean;
  onClose: () => void;
  workflowId: string;
  /** 草稿当前 commit 基准（父组件持有，保存成功后回写） */
  commitRef: { current: string };
}

const EXEC_STATUS_META: Record<
  number,
  { label: string; tone: 'info' | 'success' | 'error' | 'warning' }
> = {
  1: { label: '执行中', tone: 'info' },
  2: { label: '成功', tone: 'success' },
  3: { label: '失败', tone: 'error' },
  4: { label: '已取消', tone: 'warning' },
};

const NODE_STATUS_META: Record<
  number,
  { label: string; tone: 'info' | 'success' | 'error' | 'neutral' }
> = {
  1: { label: '执行中', tone: 'info' },
  2: { label: '成功', tone: 'success' },
  3: { label: '失败', tone: 'error' },
  4: { label: '跳过', tone: 'neutral' },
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
 * 工作流试运行面板（M2 对接真后端）：
 * 画布快照 → FlowGram↔executor 契约转换 → 自动保存（包络双表示）→ 同步试运行 → 节点时间线。
 * M2 仅支持 start / end / echo（编辑器 text 节点）/ condition；其余节点转换时剔除，
 * 试运行会按画布连通性给出后端校验错误（M3 补齐节点后放开）。
 */
export function TestRunDrawer({
  open,
  onClose,
  workflowId,
  commitRef,
}: Props) {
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

  // 打开瞬间对画布做快照（FlowGram 原生 graph）；运行前会再自动保存落库
  const [snapshot] = useState<WorkflowGraphJSON>(() => {
    try {
      return ctx.document.toJSON() as WorkflowGraphJSON;
    } catch {
      return { nodes: [], edges: [] };
    }
  });

  const unsupported = useMemo(() => unsupportedNodesOf(snapshot), [snapshot]);

  const [inputText, setInputText] = useState('{}');
  const [running, setRunning] = useState(false);
  const [summary, setSummary] = useState<WorkflowRunSummary | null>(null);
  const [nodeRuns, setNodeRuns] = useState<NodeRunRow[]>([]);
  const [finishedAt, setFinishedAt] = useState<number | null>(null);

  // 保存当前画布（包络双表示：editor 原样保真 + executor 供执行）并推进 commit 基准
  const ensureSave = async (): Promise<string> => {
    const graph = ctx.document.toJSON() as WorkflowGraphJSON;
    const { commit_id } = await workflowApi.saveDraft({
      workflow_id: workflowId,
      schema_json: buildWorkflowDoc(graph),
      base_commit_id: commitRef.current,
    });
    commitRef.current = commit_id;
    return commit_id;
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

    // 前置校验：start 恰一个 + 至少一个 end（后端也会拦，提前给出更友好的提示）
    const starts = snapshot.nodes.filter((n) => n.type === 'start');
    if (starts.length !== 1) {
      message.warning(
        starts.length === 0 ? '画布缺少「开始」节点' : '「开始」节点只能有一个',
      );
      return;
    }
    if (!snapshot.nodes.some((n) => n.type === 'end')) {
      message.warning('画布缺少「结束」节点');
      return;
    }

    setRunning(true);
    setSummary(null);
    setNodeRuns([]);
    setFinishedAt(null);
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
      setNodeRuns(
        [...(detail.nodes ?? [])].sort((a, b) => a.seq - b.seq),
      );
      if (result.execution.status === 3) {
        message.warning('试运行失败，请查看失败节点的错误信息');
      } else if (result.execution.status === 2) {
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
        </div>
      )}

      {unsupported.length > 0 && (
        <div className="testrun-section">
          <div
            className="testrun-node-error"
            style={{ display: 'block', marginBottom: 12 }}
          >
            <ExclamationCircleFilled /> 画布含 {unsupported.length} 个暂不支持
            试运行的节点（{unsupported.map((n) => n.title).join('、')}），
            M3 补齐后放开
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
              const meta = NODE_KIND_META[n.node_type as WorkflowNodeTypeValue];
              const statusMeta = NODE_STATUS_META[n.status];
              const duration =
                n.finished_at > 0 && n.started_at > 0
                  ? `${n.finished_at - n.started_at}ms`
                  : null;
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
                      {n.node_type === 'echo'
                        ? '文本'
                        : (NODE_KIND_META[n.node_type as WorkflowNodeTypeValue]?.title ??
                          n.node_id)}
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
                  {n.output_json && n.output_json !== '{}' && (
                    <pre className="testrun-node-outputs">
                      {n.output_json}
                    </pre>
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
              tone={EXEC_STATUS_META[summary.execution.status]?.tone ?? 'neutral'}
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
