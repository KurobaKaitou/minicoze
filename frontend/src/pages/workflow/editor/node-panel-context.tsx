import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Button,
  Dropdown,
  Form,
  Input,
  InputNumber,
  Select,
  Switch,
  message,
} from 'antd';
import {
  AimOutlined,
  CloseOutlined,
  CopyOutlined,
  DeleteOutlined,
  MoreOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import {
  useClientContext,
  useService,
  type NodeFormProps,
} from '@flowgram.ai/free-layout-editor';
import { WorkflowOperationBaseService } from '@flowgram.ai/free-layout-core';
import {
  NODE_KIND_META,
  WorkflowNodeType,
  type WorkflowNodeTypeValue,
} from './nodes/constants';
import {
  useKnowledgeOptions,
  useModelOptions,
  usePluginOptions,
} from './option-hooks';
import { pluginApi } from '@/service/plugin';
import { nodePanelBus } from './node-events';
import { VarInner } from './variable-textarea';
import { editorBus, useEditorUiStore } from './editor-bus';
import {
  variableNameError,
  type ConditionBranch,
  type VariableAggGroup,
  type VariableAssignItem,
} from '@/service/workflow';
import type { WorkflowGraphJSON } from '@/service/types';

/** 详情面板字段定义 */
export interface DetailField {
  key: string;
  label: string;
  widget:
    | 'text'
    | 'textarea'
    | 'number'
    | 'select'
    | 'multiselect'
    | 'code'
    /** 对象 KV 编辑（http headers：值为模板字符串） */
    | 'kv'
    /** start 节点的入参声明表 */
    | 'inputs'
    /** condition 的出边分支编辑 */
    /** condition 的出边分支编辑 */
    | 'branches'
    /** 变量赋值的 name → 模板 列表 */
    | 'assignments'
    /** 变量聚合的 key → 候选模板列表 */
    | 'groups';
  options?: { value: string; label: string; disabled?: boolean }[];
  /** 远程选项来源（select/multiselect），与画布内联表单共用同一份 hooks */
  remote?: 'models' | 'plugins' | 'knowledges';
  placeholder?: string;
  /** 数字字段的 step */
  step?: number;
  /** 数字字段的下限（缺省 0） */
  min?: number;
  /** 数字字段的上限（缺省不设限） */
  max?: number;
  /** 模板字段：支持 {{上游变量}} 补全（对齐后端 ValidateTemplate 的变量引用） */
  var?: boolean;
  /** 必填（对齐后端 node_config 校验；范围约束由 number 的 min/max 承担） */
  required?: boolean;
  /** 字段下方的辅助说明 */
  extra?: string;
}

const FIELD = (
  key: string,
  label: string,
  widget: DetailField['widget'] = 'text',
  extra?: Partial<DetailField>,
): DetailField => ({ key, label, widget, ...extra });

const METHOD_OPTIONS = [
  { value: 'GET', label: 'GET' },
  { value: 'POST', label: 'POST' },
  { value: 'PUT', label: 'PUT' },
  { value: 'PATCH', label: 'PATCH' },
  { value: 'DELETE', label: 'DELETE' },
];

/**
 * 各节点类型的详情字段。约束范围对齐后端 node_config.go：
 * temperature 0~2 / top_p 0~1 / top_k 1~20 / min_rerank 0~1 /
 * code timeout 1~30000 / http timeout 1~60000；模板字段（var: true）
 * 引用上游变量，未解析时后端静默置空 + warnings，不是错误。
 */
const DETAIL_SCHEMA: Record<string, DetailField[]> = {
  llm: [
    FIELD('model_id', '模型', 'select', {
      remote: 'models',
      placeholder: '选择模型',
      required: true,
    }),
    FIELD('system_prompt', '系统提示词（可选）', 'textarea', {
      placeholder: '角色设定，留空则不注入',
      var: true,
    }),
    FIELD('prompt', '提示词', 'textarea', {
      placeholder: '输入 {{ 引用上游变量',
      var: true,
      required: true,
    }),
    FIELD('temperature', '温度（0~2）', 'number', { step: 0.1, max: 2 }),
    FIELD('top_p', 'Top P（0~1）', 'number', { step: 0.05, max: 1 }),
    FIELD('max_tokens', '最大输出 tokens', 'number', { min: 1, max: 32768 }),
  ],
  plugin: [
    FIELD('plugin_id', '插件', 'select', {
      remote: 'plugins',
      placeholder: '选择插件',
      required: true,
    }),
    // 工具下拉由 PluginToolFormItem 单独渲染（随 plugin_id 联动拉取工具列表）
    FIELD('params', '调用参数 JSON', 'code', {
      placeholder: '{"city": "{{city}}"}',
      var: true,
      extra: 'JSON 对象；值里可用 {{上游变量}}，运行期渲染',
    }),
  ],
  knowledge: [
    FIELD('knowledge_ids', '知识库（可多选）', 'multiselect', {
      remote: 'knowledges',
      placeholder: '选择知识库',
      required: true,
    }),
    FIELD('query', '检索问题', 'textarea', {
      placeholder: '{{input.question}} 或 {{answer}}',
      var: true,
      required: true,
    }),
    FIELD('top_k', '召回数量 Top K（1~20）', 'number', { min: 1, max: 20 }),
    FIELD('min_rerank', '精排阈值 min_rerank（0~1）', 'number', {
      min: 0,
      max: 1,
      step: 0.05,
    }),
  ],
  condition: [
    FIELD('branches', '分支条件（未配置件的出边作为 else）', 'branches'),
  ],
  intent: [FIELD('intents', '意图列表（每行一个）', 'textarea')],
  code: [
    FIELD('language', '语言', 'select', {
      options: [
        { value: 'javascript', label: 'JavaScript' },
        // 与画布内联表单一致：python 执行后端未支持
        { value: 'python', label: 'Python（后端未支持）', disabled: true },
      ],
    }),
    FIELD('code', '代码（入口 main(inputs)）', 'code', {
      required: true,
      placeholder:
        'export function main(inputs) {\n  return { result: inputs };\n}',
      extra:
        'goja 沙箱：无 require/fetch/process；inputs 含运行入参与全部上游节点输出；语法错误保存画布时即报',
    }),
    FIELD('timeout_ms', '超时（毫秒，1~30000）', 'number', {
      min: 1,
      max: 30000,
    }),
  ],
  database: [
    FIELD('database_id', '数据表', 'select', { placeholder: '选择数据表' }),
    FIELD('operation', '操作', 'select', {
      options: [
        { value: 'query', label: '查询' },
        { value: 'insert', label: '插入' },
        { value: 'update', label: '更新' },
        { value: 'delete', label: '删除' },
      ],
    }),
  ],
  text: [
    FIELD('template', '模板', 'textarea', {
      placeholder: '{{city}} 的天气是 {{weather}}',
      var: true,
      extra:
        'echo 透传：模板不做变量渲染，{{}} 原样输出（M3 大模型节点才解析）',
    }),
  ],
  'variable-assign': [
    FIELD('assignments', '赋值列表（变量名 → 模板）', 'assignments', {
      extra:
        '每个变量名下游用 {{节点id.名字}} 引用；名字只能用字母/数字/下划线',
    }),
  ],
  'variable-agg': [
    FIELD('groups', '聚合组（每组按顺序取第一个非空）', 'groups', {
      extra: '多分支汇合后用它兜底：把各分支的输出按优先级列在候选里',
    }),
  ],
  http: [
    FIELD('method', '方法', 'select', { options: METHOD_OPTIONS }),
    FIELD('url', 'URL', 'text', {
      placeholder: 'https://api.example.com/{{city}}',
      var: true,
      required: true,
    }),
    FIELD('headers', '请求头', 'kv', { extra: '键值对；值支持 {{上游变量}}' }),
    FIELD('body', '请求体 JSON（POST/PUT）', 'code', {
      placeholder: '{"q": "{{city}}"}',
      var: true,
    }),
    FIELD('timeout_ms', '超时（毫秒，1~60000）', 'number', {
      min: 1,
      max: 60000,
    }),
  ],
  message: [
    FIELD('content', '消息内容', 'textarea', {
      placeholder: '正在为您查询 {{city}} 的天气…',
      var: true,
    }),
  ],
  end: [FIELD('outputs', '输出变量名', 'text', { placeholder: '如 answer' })],
  start: [FIELD('inputs', '输入参数声明', 'inputs')],
};

/** 系统节点：不给复制/删除入口（删了加不回来，与画布工具条同规） */
const SYSTEM_TYPES = new Set<string>([
  WorkflowNodeType.Start,
  WorkflowNodeType.End,
]);

/** 插件工具级联下拉（随 plugin_id 联动拉取工具列表，替代旧的纯文本输入） */
function PluginToolFormItem({
  form,
}: {
  form: ReturnType<typeof Form.useForm>[0];
}) {
  const pluginId = Form.useWatch('plugin_id', form);
  const { data: plugin, isFetching } = useQuery({
    queryKey: ['plugin', String(pluginId ?? '')],
    queryFn: () => pluginApi.detail(String(pluginId)),
    enabled: !!pluginId,
  });
  const toolOptions = (plugin?.tools ?? []).map((tool) => ({
    value: tool.name,
    label: `${tool.name}${tool.params ? `（${tool.params}）` : ''}`,
  }));
  return (
    <>
      <Form.Item name="tool_name" label="工具（单工具插件可留空）">
        <Select
          allowClear
          showSearch
          placeholder={pluginId ? '选择工具' : '先选插件'}
          options={toolOptions}
          loading={isFetching}
          disabled={!pluginId}
        />
      </Form.Item>
      {plugin?.tools?.[0]?.params && (
        <div className="mc-panel-hint">工具参数：{plugin.tools[0].params}</div>
      )}
    </>
  );
}

/** 模板字段（var: true）：面板版变量补全，与画布内联同源（collectUpstreamVars） */
function PanelVarTextarea({
  value,
  onChange,
  nodeId,
  field,
}: {
  value?: string;
  onChange?: (v: string) => void;
  nodeId: string;
  field: DetailField;
}) {
  const ctx = useClientContext();
  return (
    <VarInner
      value={value ?? ''}
      onChange={(v) => onChange?.(v)}
      nodeId={nodeId}
      ctxDoc={ctx.document}
      rows={field.widget === 'code' ? 5 : 4}
      mono={field.widget === 'code'}
      placeholder={field.placeholder}
    />
  );
}

function VarField({ nodeId, field }: { nodeId: string; field: DetailField }) {
  return (
    <Form.Item
      name={field.key}
      label={field.label}
      required={field.required}
      extra={field.extra}
      rules={
        field.required
          ? [{ required: true, message: `${field.label}必填` }]
          : []
      }
    >
      <PanelVarTextarea nodeId={nodeId} field={field} />
    </Form.Item>
  );
}

function HeadersEditor({
  value,
  onChange,
}: {
  value?: Record<string, string>;
  onChange?: (v: Record<string, string>) => void;
}) {
  const rows = useMemo(() => {
    const entries = Object.entries(value ?? {});
    return entries.length > 0 ? entries : [];
  }, [value]);
  const emit = (next: [string, string][]) => {
    const obj: Record<string, string> = {};
    for (const [k, v] of next) {
      if (k.trim()) obj[k.trim()] = v;
    }
    onChange?.(obj);
  };
  return (
    <div className="mc-kv-list" style={{ width: '100%' }}>
      {rows.map(([k, v], i) => (
        <div key={i} className="mc-branch-rule">
          <Input
            size="small"
            placeholder="Header 名"
            value={k}
            style={{ flex: 1, minWidth: 90 }}
            onChange={(e) => {
              const next = [...rows];
              next[i] = [e.target.value, v];
              emit(next);
            }}
          />
          <Input
            size="small"
            placeholder="值（可用 {{变量}}）"
            value={v}
            style={{ flex: 1, minWidth: 90 }}
            onChange={(e) => {
              const next = [...rows];
              next[i] = [k, e.target.value];
              emit(next);
            }}
          />
          <Button
            size="small"
            type="text"
            danger
            icon={<DeleteOutlined />}
            onClick={() => emit(rows.filter((_, j) => j !== i))}
          />
        </div>
      ))}
      <Button
        size="small"
        type="dashed"
        style={{ width: '100%' }}
        onClick={() => emit([...rows, ['', '']])}
      >
        添加请求头
      </Button>
    </div>
  );
}

function StartInputsEditor({
  value,
  onChange,
}: {
  value?: {
    name?: string;
    type?: string;
    required?: boolean;
    default?: string;
  }[];
  onChange?: (v: NonNullable<StartInputsEditorProps['value']>) => void;
}) {
  const list = (
    (value ?? []) as NonNullable<StartInputsEditorProps['value']>
  ).filter(Boolean);
  const emit = (next: StartInputsEditorProps['value']) =>
    onChange?.(
      (next ?? []).filter(Boolean) as NonNullable<
        StartInputsEditorProps['value']
      >,
    );
  return (
    <div className="mc-branch-list" style={{ width: '100%' }}>
      {list.length === 0 && (
        <div className="mc-branch-hint">
          还没有声明入参；声明后可在下游用 {'{{input.名称}}'} 引用
        </div>
      )}
      {list.map((item, i) => (
        <div key={i} className="mc-branch">
          <div className="mc-branch-rule">
            <Input
              size="small"
              placeholder="参数名（必填）"
              value={item.name ?? ''}
              style={{ flex: 1, minWidth: 90 }}
              onChange={(e) => {
                const next = [...list];
                next[i] = { ...item, name: e.target.value };
                emit(next);
              }}
            />
            <Input
              size="small"
              placeholder="默认值"
              value={String(item.default ?? '')}
              style={{ width: 90 }}
              onChange={(e) => {
                const next = [...list];
                next[i] = { ...item, default: e.target.value };
                emit(next);
              }}
            />
            <Button
              size="small"
              type="text"
              danger
              icon={<DeleteOutlined />}
              onClick={() => emit(list.filter((_, j) => j !== i))}
            />
          </div>
          <div className="mc-branch-rule">
            <Select
              size="small"
              style={{ width: 100 }}
              value={item.type || 'string'}
              options={['string', 'number', 'boolean'].map((t) => ({
                value: t,
                label: t,
              }))}
              onChange={(v) => {
                const next = [...list];
                next[i] = { ...item, type: v };
                emit(next);
              }}
            />
            <span style={{ fontSize: 12, color: 'var(--mc-text-tertiary)' }}>
              必填
            </span>
            <Switch
              size="small"
              checked={Boolean(item.required)}
              onChange={(v) => {
                const next = [...list];
                next[i] = { ...item, required: v };
                emit(next);
              }}
            />
            <div style={{ flex: 1 }} />
          </div>
        </div>
      ))}
      <Button
        size="small"
        type="dashed"
        style={{ width: '100%' }}
        onClick={() =>
          emit([
            ...list,
            { name: '', type: 'string', required: false, default: '' },
          ])
        }
      >
        添加参数
      </Button>
    </div>
  );
}

interface StartInputsEditorProps {
  value?: {
    name?: string;
    type?: string;
    required?: boolean;
    default?: string;
  }[];
  onChange?: (
    v: {
      name?: string;
      type?: string;
      required?: boolean;
      default?: string;
    }[],
  ) => void;
}

const CONDITION_OPS = [
  { value: 'eq', label: '等于' },
  { value: 'ne', label: '不等于' },
  { value: 'gt', label: '大于' },
  { value: 'gte', label: '大于等于' },
  { value: 'lt', label: '小于' },
  { value: 'lte', label: '小于等于' },
  { value: 'exists', label: '存在' },
  { value: 'empty', label: '为空' },
];

function BranchesEditor({
  value,
  onChange,
  nodeId,
  ctxDoc,
}: {
  value?: ConditionBranch[];
  onChange?: (v: ConditionBranch[]) => void;
  nodeId: string;
  ctxDoc: { toJSON: () => unknown };
}) {
  const branches = (value ?? []).filter((b) => b && b.target);
  const json = ctxDoc.toJSON() as WorkflowGraphJSON;
  const outTargets = json.edges
    .filter((e) => e.sourceNodeID === nodeId)
    .map((e) => e.targetNodeID);
  const titleOf = (id: string) =>
    String(json.nodes.find((n) => n.id === id)?.data?.title ?? id);
  const setBranch = (target: string, next?: ConditionBranch) => {
    const rest = branches.filter((b) => b.target !== target);
    onChange?.(next ? [...rest, next] : rest);
  };
  return (
    <div className="mc-branch-list" style={{ width: '100%' }}>
      {outTargets.length === 0 && (
        <div className="mc-branch-hint">
          先从节点右侧锚点拖出分支连线，再回来配置条件
        </div>
      )}
      {outTargets.map((target) => {
        const branch = branches.find((b) => b.target === target);
        if (!branch) {
          return (
            <div key={target} className="mc-branch">
              <div className="mc-branch-head">
                <span className="mc-branch-target">→ {titleOf(target)}</span>
                <span className="mc-branch-else-tag">else</span>
              </div>
              <div className="mc-branch-hint">未命中任何分支时走这条</div>
            </div>
          );
        }
        const conditions = branch.conditions ?? [];
        const update = (patch: Partial<ConditionBranch>) =>
          setBranch(target, { ...branch, ...patch });
        const patchRule = (
          i: number,
          rule: ConditionBranch['conditions'][number],
        ) => {
          const next = [...conditions];
          next[i] = rule;
          update({ conditions: next });
        };
        return (
          <div key={target} className="mc-branch">
            <div className="mc-branch-head">
              <span className="mc-branch-target">→ {titleOf(target)}</span>
              <Select
                size="small"
                style={{ width: 64 }}
                value={branch.group ?? 'and'}
                onChange={(v) => update({ group: v as 'and' | 'or' })}
                options={[
                  { value: 'and', label: '且' },
                  { value: 'or', label: '或' },
                ]}
              />
              <Button
                size="small"
                type="text"
                icon={<DeleteOutlined />}
                title="删除此分支（该出边变为 else）"
                onClick={() => setBranch(target)}
              />
            </div>
            {conditions.map((rule, i) => (
              <div key={i} className="mc-branch-rule">
                <Input
                  size="small"
                  placeholder="左值路径，如 input.score"
                  value={rule.left ?? ''}
                  style={{ flex: 1, minWidth: 90 }}
                  onChange={(e) =>
                    patchRule(i, { ...rule, left: e.target.value })
                  }
                />
                <Select
                  size="small"
                  style={{ width: 90 }}
                  value={
                    CONDITION_OPS.some((o) => o.value === rule.op)
                      ? rule.op
                      : 'eq'
                  }
                  options={CONDITION_OPS}
                  onChange={(v) => patchRule(i, { ...rule, op: v })}
                />
                {rule.op !== 'exists' && rule.op !== 'empty' && (
                  <Input
                    size="small"
                    placeholder="右值"
                    value={String(rule.right ?? '')}
                    style={{ flex: 1, minWidth: 70 }}
                    onChange={(e) =>
                      patchRule(i, { ...rule, right: e.target.value })
                    }
                  />
                )}
                <Button
                  size="small"
                  type="text"
                  danger
                  icon={<DeleteOutlined />}
                  onClick={() =>
                    update({ conditions: conditions.filter((_, j) => j !== i) })
                  }
                />
              </div>
            ))}
            <Button
              size="small"
              type="dashed"
              icon={<PlusOutlined />}
              style={{ width: '100%' }}
              onClick={() =>
                update({
                  conditions: [
                    ...conditions,
                    { left: '', op: 'eq', right: '' },
                  ],
                })
              }
            >
              添加条件
            </Button>
          </div>
        );
      })}
    </div>
  );
}

/** 变量赋值：变量名 → 模板（对齐后端 node_variable.go 的 assignments） */
function AssignmentsEditor({
  value,
  onChange,
  nodeId,
  ctxDoc,
}: {
  value?: VariableAssignItem[];
  onChange?: (v: VariableAssignItem[]) => void;
  nodeId: string;
  ctxDoc: { toJSON: () => unknown };
}) {
  const list = (value ?? []).filter(Boolean) as VariableAssignItem[];
  const issueOf = (item: VariableAssignItem, index: number) => {
    const name = String(item.name ?? '').trim();
    if (!name) return null;
    const invalid = variableNameError(name);
    if (invalid) return invalid;
    const dup = list.some(
      (other, i) => i !== index && String(other.name ?? '').trim() === name,
    );
    return dup ? '变量名重复' : null;
  };
  const patch = (index: number, next: Partial<VariableAssignItem>) => {
    const copy = [...list];
    copy[index] = { ...copy[index], ...next };
    onChange?.(copy);
  };
  return (
    <div className="mc-branch-list" style={{ width: '100%' }}>
      {list.length === 0 && (
        <div className="mc-branch-hint">
          还没有赋值项；变量名声明后，下游用 {'{{节点id.变量名}}'} 引用
        </div>
      )}
      {list.map((item, index) => {
        const issue = issueOf(item, index);
        return (
          <div key={index} className="mc-branch">
            <div className="mc-branch-rule">
              <Input
                size="small"
                placeholder="变量名"
                value={String(item.name ?? '')}
                status={issue ? 'error' : undefined}
                style={{ width: 108 }}
                onChange={(e) => patch(index, { name: e.target.value })}
              />
              <span style={{ flex: 1 }} />
              <Button
                size="small"
                type="text"
                danger
                icon={<DeleteOutlined />}
                title="删除此赋值"
                onClick={() => onChange?.(list.filter((_, i) => i !== index))}
              />
            </div>
            <VarInner
              value={String(item.value ?? '')}
              onChange={(v) => patch(index, { value: v })}
              nodeId={nodeId}
              ctxDoc={ctxDoc}
              rows={2}
              placeholder="值（可用 {{上游变量}}）"
            />
            {issue && <div className="mc-branch-error">{issue}</div>}
          </div>
        );
      })}
      <Button
        size="small"
        type="dashed"
        icon={<PlusOutlined />}
        style={{ width: '100%' }}
        onClick={() => onChange?.([...list, { name: '', value: '' }])}
      >
        添加赋值
      </Button>
    </div>
  );
}

/** 变量聚合：每组按顺序取第一个非空（对齐后端 node_variable.go 的 groups） */
function AggGroupsEditor({
  value,
  onChange,
  nodeId,
  ctxDoc,
}: {
  value?: VariableAggGroup[];
  onChange?: (v: VariableAggGroup[]) => void;
  nodeId: string;
  ctxDoc: { toJSON: () => unknown };
}) {
  const groups = (value ?? []).filter(Boolean) as VariableAggGroup[];
  const issueOf = (group: VariableAggGroup, index: number) => {
    const key = String(group.key ?? '').trim();
    if (!key) return null;
    const invalid = variableNameError(key);
    if (invalid) return invalid;
    const dup = groups.some(
      (other, i) => i !== index && String(other.key ?? '').trim() === key,
    );
    return dup ? '变量名重复' : null;
  };
  const patch = (index: number, next: Partial<VariableAggGroup>) => {
    const copy = [...groups];
    copy[index] = { ...copy[index], ...next };
    onChange?.(copy);
  };
  const patchValue = (index: number, vi: number, text: string) => {
    const values = [...(groups[index].values ?? [])];
    values[vi] = text;
    patch(index, { values });
  };
  return (
    <div className="mc-branch-list" style={{ width: '100%' }}>
      {groups.length === 0 && (
        <div className="mc-branch-hint">
          还没有聚合组；每组按顺序取第一个非空候选（多分支汇合后兜底）
        </div>
      )}
      {groups.map((group, index) => {
        const issue = issueOf(group, index);
        const values = group.values ?? [];
        return (
          <div key={index} className="mc-branch">
            <div className="mc-branch-rule">
              <Input
                size="small"
                placeholder="变量名"
                value={String(group.key ?? '')}
                status={issue ? 'error' : undefined}
                style={{ width: 108 }}
                onChange={(e) => patch(index, { key: e.target.value })}
              />
              <span style={{ flex: 1 }} />
              <Button
                size="small"
                type="text"
                danger
                icon={<DeleteOutlined />}
                title="删除此聚合组"
                onClick={() => onChange?.(groups.filter((_, i) => i !== index))}
              />
            </div>
            {values.map((candidate, vi) => (
              <div key={vi} className="mc-branch-rule">
                <div className="mc-var-row">
                  <VarInner
                    value={String(candidate ?? '')}
                    onChange={(v) => patchValue(index, vi, v)}
                    nodeId={nodeId}
                    ctxDoc={ctxDoc}
                    rows={2}
                    placeholder="候选（可用 {{上游变量}}），按顺序取第一个非空"
                  />
                </div>
                <Button
                  size="small"
                  type="text"
                  danger
                  icon={<DeleteOutlined />}
                  onClick={() =>
                    patch(index, {
                      values: values.filter((_, i) => i !== vi),
                    })
                  }
                />
              </div>
            ))}
            {values.length === 0 && (
              <div className="mc-branch-error">至少需要一个候选值</div>
            )}
            <Button
              size="small"
              type="dashed"
              icon={<PlusOutlined />}
              style={{ width: '100%' }}
              onClick={() => patch(index, { values: [...values, ''] })}
            >
              添加候选
            </Button>
            {issue && <div className="mc-branch-error">{issue}</div>}
          </div>
        );
      })}
      <Button
        size="small"
        type="dashed"
        icon={<PlusOutlined />}
        style={{ width: '100%' }}
        onClick={() => onChange?.([...groups, { key: '', values: [''] }])}
      >
        添加聚合组
      </Button>
    </div>
  );
}

/** 详情面板 Provider：双击节点/点击工具条「详情」时打开右侧 Drawer */
export function NodePanelProvider({ children }: { children: ReactNode }) {
  const [detailNodeId, setDetailNodeId] = useState<string | null>(null);
  const [nodeForm, setNodeForm] = useState<
    NodeFormProps<Record<string, unknown>> | undefined
  >();
  const [nodeType, setNodeType] = useState<string>('');
  const [antdForm] = Form.useForm();
  const ctx = useClientContext();
  const operationService = useService<WorkflowOperationBaseService>(
    WorkflowOperationBaseService,
  );
  const setNodePanelOpen = useEditorUiStore((s) => s.setNodePanelOpen);
  const testRunOpen = useEditorUiStore((s) => s.testRunOpen);

  // 画布节点（独立 React root）通过模块总线打开详情并带来表单句柄
  useEffect(() => {
    nodePanelBus.openDetail = (id, form, type) => {
      setDetailNodeId(id);
      setNodeForm(form);
      setNodeType(type);
    };
    return () => {
      nodePanelBus.openDetail = null;
    };
  }, []);

  // 表单值来自画布节点的 form 句柄（NodeFormProps.values 为深拷贝）
  const formValues = useMemo(
    () => (nodeForm ? { ...nodeForm.values } : null),
    [nodeForm],
  );

  // 面板开合状态上报（minimap 让位的 class 依据，预览面板同理）
  useEffect(() => {
    setNodePanelOpen(!!detailNodeId);
  }, [detailNodeId, setNodePanelOpen]);

  // 打开时把节点表单值灌进 Drawer 的 antd Form
  useEffect(() => {
    if (formValues && detailNodeId) {
      antdForm.setFieldsValue(formValues);
    } else if (!detailNodeId) {
      antdForm.resetFields();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailNodeId, formValues]);

  const modelOptions = useModelOptions();
  const pluginOptions = usePluginOptions();
  const knowledgeOptions = useKnowledgeOptions();
  const optionsOf = (f: DetailField) =>
    f.remote === 'models'
      ? modelOptions
      : f.remote === 'plugins'
        ? pluginOptions
        : f.remote === 'knowledges'
          ? knowledgeOptions
          : (f.options ?? []);

  const fields = DETAIL_SCHEMA[nodeType] ?? [];
  const meta = NODE_KIND_META[nodeType as WorkflowNodeTypeValue];
  const isPlugin = nodeType === 'plugin';
  const isSystem = SYSTEM_TYPES.has(nodeType);

  const save = (values: Record<string, unknown>) => {
    if (!nodeForm) return;
    // 逐字段写回：setValueIn 会触发画布内联 Field 响应式更新与自动保存
    for (const [key, value] of Object.entries(values)) {
      if (value !== undefined) nodeForm.setValueIn(key, value);
    }
    setDetailNodeId(null);
  };

  const copyNode = () => {
    const json = ctx.document.toJSON() as WorkflowGraphJSON;
    const source = json.nodes.find((n) => n.id === detailNodeId);
    if (!source) return;
    ctx.document.createWorkflowNodeByType(
      source.type,
      { x: source.position.x + 40, y: source.position.y + 40 },
      { data: { ...source.data, title: `${source.data?.title ?? ''} 副本` } },
    );
    setDetailNodeId(null);
  };

  const deleteNode = () => {
    const node = ctx.document
      .getAllNodes()
      .find((n) => String(n.id) === detailNodeId);
    // 守卫同右键菜单：deleteDisable（开始/结束）不能被裸 removeNode 绕过
    if (node && ctx.document.canRemove(node)) operationService.deleteNode(node);
    setDetailNodeId(null);
  };

  const locateNode = () => {
    if (!detailNodeId) return;
    const ok = editorBus.locateNode(detailNodeId);
    if (!ok) message.warning('无法定位该节点');
  };

  return (
    <>
      {children}
      {/* 与预览面板同款的自定义 fixed 面板：top 52 / z-index 100 平级 / 无动画开销，
          替换 antd Drawer（portal + 动画 + z 1000 导致层级不平、打开抖动卡顿） */}
      {detailNodeId && (
        <div
          className={`node-config-panel${testRunOpen ? ' shifted' : ''}`}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="node-config-panel-head">
            <span
              style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}
            >
              {meta?.icon ?? '⚙️'} {meta?.title ?? '节点'} · 配置
              {meta?.executable === false && (
                <span className="mc-exec-badge">暂不支持执行</span>
              )}
            </span>
            <div
              style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}
            >
              <Dropdown
                trigger={['click']}
                menu={{
                  items: [
                    {
                      key: 'locate',
                      icon: <AimOutlined />,
                      label: '在画布中定位',
                      onClick: locateNode,
                    },
                    ...(isSystem
                      ? []
                      : [
                          {
                            key: 'copy',
                            icon: <CopyOutlined />,
                            label: '复制节点',
                            onClick: copyNode,
                          },
                          {
                            key: 'delete',
                            icon: <DeleteOutlined />,
                            label: '删除节点',
                            danger: true,
                            onClick: deleteNode,
                          },
                        ]),
                  ],
                }}
              >
                <Button size="small" type="text" icon={<MoreOutlined />} />
              </Dropdown>
              <Button
                size="small"
                type="text"
                icon={<CloseOutlined />}
                onClick={() => setDetailNodeId(null)}
              />
            </div>
          </div>
          <div className="node-config-panel-body">
            <Form form={antdForm} layout="vertical" onFinish={save}>
              <Form.Item name="title" label="节点标题">
                <Input placeholder="节点标题" />
              </Form.Item>
              {fields.map((f) => {
                if (f.var)
                  return (
                    <VarField
                      key={f.key}
                      nodeId={detailNodeId ?? ''}
                      field={f}
                    />
                  );
                return (
                  <Form.Item
                    key={f.key}
                    name={f.key}
                    label={f.label}
                    required={f.required}
                    extra={f.extra}
                    rules={
                      f.required
                        ? [{ required: true, message: `${f.label}必填` }]
                        : []
                    }
                  >
                    {f.widget === 'textarea' && (
                      <Input.TextArea rows={4} placeholder={f.placeholder} />
                    )}
                    {f.widget === 'code' && (
                      <Input.TextArea
                        rows={5}
                        className="mc-code-input"
                        placeholder={f.placeholder}
                      />
                    )}
                    {f.widget === 'number' && (
                      <InputNumber
                        min={f.min ?? 0}
                        max={f.max}
                        step={f.step ?? 1}
                        style={{ width: '100%' }}
                      />
                    )}
                    {f.widget === 'select' && (
                      <Select
                        options={optionsOf(f)}
                        placeholder={f.placeholder}
                        allowClear
                      />
                    )}
                    {f.widget === 'multiselect' && (
                      <Select
                        mode="multiple"
                        options={optionsOf(f)}
                        placeholder={f.placeholder}
                        allowClear
                      />
                    )}
                    {f.widget === 'text' && (
                      <Input placeholder={f.placeholder} />
                    )}
                    {f.widget === 'kv' && <HeadersEditor />}
                    {f.widget === 'inputs' && <StartInputsEditor />}
                    {f.widget === 'branches' && (
                      <BranchesEditor
                        nodeId={detailNodeId ?? ''}
                        ctxDoc={ctx.document}
                      />
                    )}
                    {f.widget === 'assignments' && (
                      <AssignmentsEditor
                        nodeId={detailNodeId ?? ''}
                        ctxDoc={ctx.document}
                      />
                    )}
                    {f.widget === 'groups' && (
                      <AggGroupsEditor
                        nodeId={detailNodeId ?? ''}
                        ctxDoc={ctx.document}
                      />
                    )}
                  </Form.Item>
                );
              })}
              {isPlugin && <PluginToolFormItem form={antdForm} />}
              <Button type="primary" htmlType="submit" block>
                保存到节点
              </Button>
            </Form>
          </div>
        </div>
      )}
    </>
  );
}
