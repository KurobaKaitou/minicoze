import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Empty, Input, App } from 'antd';
import {
  CaretRightOutlined,
  CloseOutlined,
  ExclamationCircleFilled,
  RedoOutlined,
} from '@ant-design/icons';
import { StatusTag } from '@/components/StatusTag';
import { useClientContext } from '@flowgram.ai/free-layout-editor';
import { streamSSE } from '@/service/sse';
import { formatTime } from '@/utils/format';
import type { WorkflowGraphJSON, WorkflowRunNodeState } from '@/service/types';
import { NODE_KIND_META, type WorkflowNodeTypeValue } from './nodes/constants';

interface Props {
  open: boolean;
  onClose: () => void;
}

interface RunResult {
  outputs: Record<string, Record<string, unknown>>;
  total_duration_ms?: number;
}

interface InputDef {
  name?: string;
  required?: boolean;
}

/**
 * 工作流试运行面板（常驻右侧，可关闭）：
 * 填开始节点输入 → SSE 逐节点执行 → 状态/耗时/输入输出，失败节点可重试。
 * 每次打开时对画布 JSON 做快照（组件挂载即快照）。
 */
export function TestRunDrawer({ open, onClose }: Props) {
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
        <TestRunContent />
      </div>
    </div>
  );
}

function TestRunContent() {
  const { message } = App.useApp();
  const ctx = useClientContext();

  // 打开瞬间对画布 JSON 做快照（unmount 后重新挂载即刷新快照）
  const [snapshot] = useState<WorkflowGraphJSON>(() => {
    try {
      return ctx.document.toJSON() as WorkflowGraphJSON;
    } catch {
      return { nodes: [], edges: [] };
    }
  });
  const snapshotRef = useRef(snapshot);

  const startNode = snapshot.nodes.find((n) => n.type === 'start');
  const inputDefs = useMemo(
    () => ((startNode?.data?.inputs ?? []) as InputDef[]).filter((i) => i.name),
    [startNode],
  );

  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);
  // 在途试运行的取消句柄：面板关闭（组件卸载）时 abort，
  // 否则后端会把整条工作流跑完，事件还在往已卸载的组件上打
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);
  const [nodeStates, setNodeStates] = useState<WorkflowRunNodeState[]>([]);
  const [finalOutputs, setFinalOutputs] = useState<RunResult['outputs'] | null>(
    null,
  );
  const [totalDuration, setTotalDuration] = useState<number | null>(null);
  const [finishedAt, setFinishedAt] = useState<number | null>(null);

  const upsert = (state: WorkflowRunNodeState) =>
    setNodeStates((prev) => {
      const idx = prev.findIndex((s) => s.nodeId === state.nodeId);
      if (idx < 0) return [...prev, state];
      const next = [...prev];
      next[idx] = { ...next[idx], ...state };
      return next;
    });

  const run = async () => {
    const missing = inputDefs.filter(
      (i) => i.required && !inputs[i.name ?? '']?.trim(),
    );
    if (missing.length > 0) {
      message.warning(`请填写输入：${missing.map((m) => m.name).join('、')}`);
      return;
    }
    setRunning(true);
    setNodeStates([]);
    setFinalOutputs(null);
    setFinishedAt(null);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await streamSSE(
        '/api/workflow/test-run',
        { graph: snapshotRef.current, inputs },
        (event, data) => {
          const d = data as {
            node_id?: string;
            title?: string;
            type?: string;
            outputs?: Record<string, Record<string, unknown>>;
            duration_ms?: number;
            error?: string;
            total_duration_ms?: number;
          };
          if (event === 'workflow.node.started') {
            upsert({
              nodeId: d.node_id ?? '',
              title: d.title ?? '',
              type: d.type ?? '',
              status: 'running',
            });
          } else if (event === 'workflow.node.succeeded') {
            upsert({
              nodeId: d.node_id ?? '',
              title: d.title ?? '',
              type: d.type ?? '',
              status: 'succeeded',
              outputs: d.outputs,
              durationMs: d.duration_ms,
            });
          } else if (event === 'workflow.node.failed') {
            upsert({
              nodeId: d.node_id ?? '',
              title: d.title ?? '',
              type: d.type ?? '',
              status: 'failed',
              error: d.error,
              durationMs: d.duration_ms,
            });
          } else if (event === 'workflow.run.succeeded') {
            setFinalOutputs(d.outputs ?? null);
            setTotalDuration(d.total_duration_ms ?? null);
            setFinishedAt(Date.now());
          } else if (event === 'workflow.run.failed') {
            setTotalDuration(d.total_duration_ms ?? null);
            message.error('试运行失败，请检查节点配置后重试');
          }
        },
        controller.signal,
      );
    } catch (e) {
      // 主动取消（关面板）不算错误，不弹提示
      if (!controller.signal.aborted) {
        message.error(e instanceof Error ? e.message : '试运行请求失败');
      }
    } finally {
      setRunning(false);
    }
  };

  const endId = snapshot.nodes.find((n) => n.type === 'end')?.id ?? null;

  return (
    <>
      {inputDefs.length > 0 && (
        <div className="testrun-section">
          <div className="testrun-section-title">开始节点输入</div>
          {inputDefs.map((def) => (
            <div key={def.name} className="testrun-input-row">
              <span className="testrun-input-name">
                {def.name}
                {def.required && <span className="text-danger"> *</span>}
              </span>
              <Input
                size="small"
                value={inputs[def.name ?? ''] ?? ''}
                onChange={(e) =>
                  setInputs((prev) => ({
                    ...prev,
                    [def.name ?? '']: e.target.value,
                  }))
                }
                placeholder={`输入 ${def.name}`}
              />
            </div>
          ))}
        </div>
      )}

      {/* 运行按钮必须始终可见：开始节点没有输入时，上面的输入区整段不渲染，
          按钮放进去就一起消失了（这种工作流会完全没有入口） */}
      <Button
        type="primary"
        block
        icon={<CaretRightOutlined />}
        loading={running}
        onClick={run}
        style={{ marginBottom: 12 }}
      >
        运行
      </Button>

      <div className="testrun-section">
        <div className="testrun-section-title">执行过程</div>
        {nodeStates.length === 0 ? (
          <Empty
            description="点击「运行」开始试跑"
            image={Empty.PRESENTED_IMAGE_SIMPLE}
          />
        ) : (
          <div className="testrun-node-list">
            {nodeStates.map((s) => {
              const meta = NODE_KIND_META[s.type as WorkflowNodeTypeValue];
              return (
                <div key={s.nodeId} className={`testrun-node ${s.status}`}>
                  <div className="testrun-node-head">
                    <span
                      className="testrun-node-icon"
                      style={{ background: meta?.color }}
                    >
                      {meta?.icon ?? '⚙️'}
                    </span>
                    <span className="testrun-node-title">{s.title}</span>
                    {s.status === 'running' && (
                      <span style={{ marginLeft: 'auto' }}>
                        <StatusTag dot tone="info">
                          执行中
                        </StatusTag>
                      </span>
                    )}
                    {s.status === 'succeeded' && (
                      <span style={{ marginLeft: 'auto' }}>
                        <StatusTag dot tone="success">
                          成功
                        </StatusTag>
                      </span>
                    )}
                  </div>
                  {typeof s.durationMs === 'number' && (
                    <span className="testrun-node-duration">
                      {s.durationMs}ms
                    </span>
                  )}
                  {s.status === 'failed' && s.error && (
                    <div className="testrun-node-error">
                      <ExclamationCircleFilled /> {s.error}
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
                  {s.outputs && (
                    <pre className="testrun-node-outputs">
                      {JSON.stringify(s.outputs, null, 2)}
                    </pre>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {finalOutputs && (
        <div className="testrun-section">
          <div className="testrun-section-title">
            最终输出
            {finishedAt && (
              <span className="text-tertiary">
                {' '}
                {formatTime(finishedAt)}
                {totalDuration ? ` · 共 ${totalDuration}ms` : ''}
              </span>
            )}
          </div>
          <pre className="testrun-final">
            {JSON.stringify(finalOutputs[endId ?? ''] ?? finalOutputs, null, 2)}
          </pre>
        </div>
      )}
    </>
  );
}
