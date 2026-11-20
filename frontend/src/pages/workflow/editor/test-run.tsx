import { useEffect, useMemo, useState } from 'react';
import {
  Button,
  Empty,
  Input,
  InputNumber,
  Segmented,
  Select,
  App,
} from 'antd';
import {
  AimOutlined,
  CaretRightOutlined,
  CloseOutlined,
  DownOutlined,
  ExclamationCircleFilled,
  RedoOutlined,
  UpOutlined,
} from '@ant-design/icons';
import { StatusTag } from '@/components/StatusTag';
import { useClientContext } from '@flowgram.ai/free-layout-editor';
import { formatTime } from '@/utils/format';
import type { WorkflowGraphJSON } from '@/service/types';
import {
  executableNodeIdsOf,
  EXECUTION_STATUS,
  NODE_RUN_STATUS,
  pollExecution,
  startInputsOf,
  toCanvasDocJSON,
  unsupportedNodesOf,
  validateGraph,
  workflowApi,
} from '@/service/workflow';
import type { StartInputInfo, WorkflowExecutionInfo } from '@/service/workflow';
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
  /** M4 节点时间线用；老 execution 没有这三列时按 0 处理 */
  prompt_tokens?: number;
  completion_tokens?: number;
  cost?: number;
  started_at: number;
  finished_at: number;
}

/**
 * 节点时间线展示的输出。
 *
 * M3 起后端落库的 output_json 就是**该节点自己的输出**（IO 已收窄，见
 * backend/domain/workflow/executor/eino.go 的 wrapNode）；历史 execution 里仍是全 state 快照
 * （{"input":…, "nodes":{…}}），两种形状都要能读。
 */
function nodeOutputOf(row: NodeRunRow): string | null {
  if (!row.output_json || row.output_json === '{}') return null;
  try {
    const parsed = JSON.parse(row.output_json) as Record<string, unknown>;
    const stateNodes = parsed?.nodes as Record<string, unknown> | undefined;
    if (stateNodes && typeof stateNodes === 'object') {
      const own = stateNodes[row.node_id];
      // 旧快照：节点专属输出在 nodes[node_id]；没有就回退整份（如 end 节点）
      return JSON.stringify(own === undefined ? parsed : own, null, 2);
    }
    return JSON.stringify(parsed, null, 2);
  } catch {
    return row.output_json;
  }
}

/** 节点输出里的降级告警（变量未解析 / 检索无命中等，契约 §3） */
function nodeWarningsOf(row: NodeRunRow): string[] {
  if (!row.output_json) return [];
  try {
    const parsed = JSON.parse(row.output_json) as Record<string, unknown>;
    const warnings = parsed?.warnings;
    return Array.isArray(warnings) ? warnings.map(String) : [];
  } catch {
    return [];
  }
}

/** 画布上开始节点声明的入参（没有 start 时为空） */
function declaredStartInputs(graph: WorkflowGraphJSON): StartInputInfo[] {
  const start = graph.nodes.find((n) => n.type === 'start');
  return start ? startInputsOf(start) : [];
}

/** 按声明生成入参模板：有默认值用默认值，否则空串 */
function inputTemplateOf(inputs: StartInputInfo[]): string {
  const template: Record<string, string> = {};
  for (const item of inputs) template[item.name] = item.default;
  return JSON.stringify(template, null, 2);
}

/**
 * 表单值 → 入参对象（按声明类型转换：string/number/boolean）。
 * 空值回落到声明的 default，再回落到类型零值。
 */
function formInputsToObject(
  inputs: StartInputInfo[],
  values: Record<string, string>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const item of inputs) {
    const raw = values[item.name] ?? item.default;
    if (item.type === 'number') {
      const n = Number(String(raw ?? '').trim());
      out[item.name] =
        Number.isFinite(n) && String(raw ?? '').trim() !== '' ? n : 0;
    } else if (item.type === 'boolean') {
      out[item.name] = String(raw ?? '').trim() === 'true';
    } else {
      out[item.name] = String(raw ?? '');
    }
  }
  return out;
}
/**
 * 工作流试运行面板（M2 对接真后端）：
 * 运行时重新快照画布 → 前置校验 → 自动保存（混合 schema）→ 同步试运行 →
 * 节点时间线 + 画布状态高亮。
 * M3 支持 start / end / echo（编辑器 text 节点）/ condition / llm / knowledge / plugin；
 * 其余节点不进执行器，运行按钮禁用并给出清单。
 */
export function TestRunDrawer({ open, onClose, workflowId, commitRef }: Props) {
  if (!open) return null;
  return (
    <div className="testrun-dock">
      <div className="testrun-dock-head">
        <span>
          <CaretRightOutlined style={{ color: 'var(--mc-primary)' }} /> 预览
        </span>
        <Button
          type="text"
          size="small"
          icon={<CloseOutlined />}
          onClick={onClose}
        />
      </div>
      <div className="testrun-dock-body">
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
  // 表单模式：按开始节点声明的入参生成控件；没有声明时只有 JSON 模式
  const [inputMode, setInputMode] = useState<'form' | 'json'>('form');
  const [formInputs, setFormInputs] = useState<Record<string, string>>({});
  // 时间线里展开输出的节点（长输出默认折叠）
  const [expandedOutputs, setExpandedOutputs] = useState<Set<string>>(
    new Set(),
  );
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

  const declaredInputs = declaredStartInputs(graphOf());
  const formAvailable = declaredInputs.length > 0;

  /** 时间线 → 画布定位：选中并居中该节点 */
  const locateNode = (nodeId: string) => {
    const node = ctx.document
      .getAllNodes()
      .find((n) => String(n.id) === nodeId);
    if (!node) {
      message.warning('画布上找不到该节点（可能已被删除）');
      return;
    }
    (
      ctx.playground as unknown as {
        config: {
          fitView: (
            bounds: { x: number; y: number; width: number; height: number },
            easing?: boolean,
            padding?: number,
          ) => Promise<void>;
        };
      }
    ).config.fitView(node.bounds, true, 120);
  };

  const toggleOutput = (id: string) => {
    setExpandedOutputs((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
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
    // 一切校验都基于实时画布
    const graph = graphOf();
    // 输入是开始节点的入参：表单模式按声明转换，JSON 模式自由编辑
    let inputJson: string;
    let inputObject: Record<string, unknown>;
    const liveDeclared = declaredStartInputs(graph);
    if (inputMode === 'form' && liveDeclared.length > 0) {
      inputObject = formInputsToObject(liveDeclared, formInputs);
      inputJson = JSON.stringify(inputObject);
    } else {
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
        inputObject = parsed as Record<string, unknown>;
        inputJson = JSON.stringify(parsed);
      } catch {
        message.warning('输入不是合法 JSON');
        return;
      }
    }

    // 开始节点声明的必填入参必须齐全（契约 §1：required + default 都由 start.config.inputs 声明）
    const missing = declaredStartInputs(graph).filter(
      (item) => item.required && !String(inputObject[item.name] ?? '').trim(),
    );
    if (missing.length > 0) {
      message.warning(
        `缺少开始节点的必填入参：${missing.map((item) => item.name).join('、')}`,
      );
      return;
    }

    const liveUnsupported = unsupportedNodesOf(graph);
    if (liveUnsupported.length > 0) {
      message.warning(
        `画布含 ${liveUnsupported.length} 个暂不支持试运行的节点（${liveUnsupported
          .map((n) => n.title)
          .join('、')}），后续批次补齐后放开`,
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
    setExpandedOutputs(new Set());
    clearRunStatuses();
    // 过程反馈：执行子树全部先置 running（后端同步返回，结束后按 seq 落终态）
    setRunStatuses(
      Object.fromEntries(
        executableNodeIdsOf(graph).map((id) => [id, NODE_RUN_STATUS.RUNNING]),
      ),
    );
    try {
      // 试运行执行的是不可变快照 —— 先自动保存落库，拿到当前 commit_id
      const commitId = await ensureSave();
      const result = await workflowApi.run({
        workflow_id: workflowId,
        commit_id: commitId || undefined,
        input_json: inputJson,
      });
      setSummary(result);
      // M4：后端异步执行，轮询到终态；每轮把节点行与画布高亮刷成最新（这就是执行进度）
      const detail = await pollExecution(result.execution.id, {
        onTick: (tick) => {
          const tickRows = [...(tick.nodes ?? [])].sort(
            (a, b) => a.seq - b.seq,
          );
          setNodeRuns(tickRows);
          setRunStatuses(
            Object.fromEntries(tickRows.map((r) => [r.node_id, r.status])),
          );
        },
      });
      const rows = [...(detail.nodes ?? [])].sort((a, b) => a.seq - b.seq);
      setNodeRuns(rows);
      // 结果映射回画布：nodeId → 状态（高亮边框）
      setRunStatuses(
        Object.fromEntries(rows.map((r) => [r.node_id, r.status])),
      );
      // 终态以 detail 为准（/run 返回的可能是 running）
      setSummary({ ...result, execution: detail.execution });
      if (detail.execution.status === EXECUTION_STATUS.FAILED) {
        message.warning('试运行失败，请查看失败节点的错误信息');
      } else if (detail.execution.status === EXECUTION_STATUS.SUCCESS) {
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
    <div className="testrun-dock-columns">
      <div className="testrun-dock-left">
        {unsupported.length === 0 && (
          <div className="testrun-section">
            <div className="testrun-section-title">
              开始节点输入
              {formAvailable && (
                <span style={{ float: 'right' }}>
                  <Segmented
                    size="small"
                    value={inputMode}
                    onChange={(v) => setInputMode(v as 'form' | 'json')}
                    options={[
                      { value: 'form', label: '表单' },
                      { value: 'json', label: 'JSON' },
                    ]}
                  />
                </span>
              )}
            </div>

            {formAvailable && inputMode === 'form' ? (
              <div className="testrun-form">
                {declaredInputs.map((item) => (
                  <div key={item.name} className="testrun-form-row">
                    <span className="testrun-form-name" title={item.type}>
                      {item.required && <b className="testrun-form-req">*</b>}
                      {item.name}
                    </span>
                    {item.type === 'number' ? (
                      <InputNumber
                        size="small"
                        style={{ width: '100%' }}
                        value={
                          formInputs[item.name] !== undefined &&
                          formInputs[item.name] !== ''
                            ? Number(formInputs[item.name])
                            : item.default
                              ? Number(item.default)
                              : undefined
                        }
                        onChange={(v) =>
                          setFormInputs((prev) => ({
                            ...prev,
                            [item.name]: v === null ? '' : String(v),
                          }))
                        }
                      />
                    ) : item.type === 'boolean' ? (
                      <Select
                        size="small"
                        style={{ width: '100%' }}
                        value={
                          (formInputs[item.name] ?? item.default) === 'true'
                        }
                        onChange={(v) =>
                          setFormInputs((prev) => ({
                            ...prev,
                            [item.name]: v ? 'true' : 'false',
                          }))
                        }
                        options={[
                          { value: true, label: 'true' },
                          { value: false, label: 'false' },
                        ]}
                      />
                    ) : (
                      <Input
                        size="small"
                        placeholder={item.default || '请输入'}
                        value={formInputs[item.name] ?? ''}
                        onChange={(e) =>
                          setFormInputs((prev) => ({
                            ...prev,
                            [item.name]: e.target.value,
                          }))
                        }
                      />
                    )}
                  </div>
                ))}
                <div
                  className="text-tertiary"
                  style={{ fontSize: 11, marginTop: 6 }}
                >
                  控件按开始节点声明的入参自动生成，default 预填
                </div>
              </div>
            ) : (
              <>
                <Input.TextArea
                  rows={3}
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder='{"x": "go"}'
                  style={{ fontFamily: 'monospace', fontSize: 12 }}
                />
                {formAvailable && (
                  <Button
                    size="small"
                    type="link"
                    style={{ float: 'right', padding: 0, height: 'auto' }}
                    onClick={() =>
                      setInputText(
                        inputTemplateOf(declaredStartInputs(graphOf())),
                      )
                    }
                  >
                    按声明生成
                  </Button>
                )}
              </>
            )}
            <div
              className="text-tertiary"
              style={{ fontSize: 11, marginTop: 6 }}
            >
              支持 开始 / 文本处理 / 条件分支 / 结束 / 大模型 / 知识库 / 插件；
              {'{{}}'} 变量按上游节点输出解析（最近上游优先，也可写
              {' {{nodeId.answer}} '} 指定节点）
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
              试运行的节点（{unsupported.map((n) => n.title).join('、')}
              ），后续批次补齐后放开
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
      </div>
      <div className="testrun-dock-right">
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
                // M4：llm 节点的 usage 与成本（cost 是 micro-USD，除以 1e6 得美元）
                const usageLabel =
                  (n.prompt_tokens ?? 0) + (n.completion_tokens ?? 0) > 0
                    ? `${n.prompt_tokens ?? 0}↑ ${n.completion_tokens ?? 0}↓ · $${((n.cost ?? 0) / 1e6).toFixed(6)}`
                    : null;
                const output = nodeOutputOf(n);
                const warnings = nodeWarningsOf(n);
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
                      <Button
                        size="small"
                        type="text"
                        icon={<AimOutlined />}
                        title="在画布中定位该节点"
                        className="testrun-node-locate"
                        onClick={() => locateNode(n.node_id)}
                      />
                      <span style={{ marginLeft: 'auto' }}>
                        <StatusTag dot tone={statusMeta.tone}>
                          {statusMeta.label}
                        </StatusTag>
                      </span>
                    </div>
                    {(duration || usageLabel) && (
                      <span className="testrun-node-duration">
                        {[duration, usageLabel].filter(Boolean).join(' · ')}
                      </span>
                    )}
                    {warnings.length > 0 && (
                      <div className="testrun-node-warnings">
                        {warnings.map((w) => (
                          <span key={w} className="testrun-node-warning">
                            {w}
                          </span>
                        ))}
                      </div>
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
                      <>
                        <Button
                          size="small"
                          type="text"
                          className="testrun-node-output-toggle"
                          onClick={() => toggleOutput(n.id)}
                        >
                          {expandedOutputs.has(n.id) ? (
                            <UpOutlined />
                          ) : (
                            <DownOutlined />
                          )}
                          输出
                        </Button>
                        {expandedOutputs.has(n.id) && (
                          <pre className="testrun-node-outputs">{output}</pre>
                        )}
                      </>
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
      </div>
    </div>
  );
}
