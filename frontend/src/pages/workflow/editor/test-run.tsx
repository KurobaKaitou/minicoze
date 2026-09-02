import { useMemo, useRef, useState } from 'react';
import { Button, Drawer, Empty, Input, Tag, App } from 'antd';
import { CaretRightOutlined, CheckCircleOutlined } from '@ant-design/icons';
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
}

interface InputDef {
  name?: string;
  required?: boolean;
}

/**
 * 工作流试运行抽屉：填开始节点输入 → SSE 逐节点执行 → 状态与输出。
 * 内容组件在每次打开时重挂载（Drawer destroyOnHidden），
 * 因此用 useState 初始化器在挂载瞬间对画布 JSON 做快照，无需 effect 同步。
 */
export function TestRunDrawer({ open, onClose }: Props) {
  return (
    <Drawer
      title={
        <span>
          <CaretRightOutlined style={{ color: 'var(--mc-primary)' }} /> 试运行
        </span>
      }
      placement="right"
      width={440}
      open={open}
      onClose={onClose}
      destroyOnHidden
    >
      {open && <TestRunContent />}
    </Drawer>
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
    () =>
      ((startNode?.data?.inputs ?? []) as InputDef[]).filter((i) => i.name),
    [startNode],
  );

  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);
  const [nodeStates, setNodeStates] = useState<WorkflowRunNodeState[]>([]);
  const [finalOutputs, setFinalOutputs] = useState<RunResult['outputs'] | null>(
    null,
  );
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
            });
          } else if (event === 'workflow.run.succeeded') {
            setFinalOutputs(d.outputs ?? null);
            setFinishedAt(Date.now());
          } else if (event === 'workflow.run.failed') {
            message.error('试运行失败');
          }
        },
      );
    } catch (e) {
      message.error(e instanceof Error ? e.message : '试运行请求失败');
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
          <Button
            type="primary"
            block
            icon={<CaretRightOutlined />}
            loading={running}
            onClick={run}
          >
            运行
          </Button>
        </div>
      )}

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
                      <Tag color="processing" style={{ marginLeft: 'auto' }}>
                        执行中
                      </Tag>
                    )}
                    {s.status === 'succeeded' && (
                      <Tag color="success" style={{ marginLeft: 'auto' }}>
                        <CheckCircleOutlined /> 成功
                      </Tag>
                    )}
                  </div>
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
              <span className="text-tertiary"> {formatTime(finishedAt)}</span>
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
