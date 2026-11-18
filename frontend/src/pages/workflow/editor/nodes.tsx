/* eslint-disable react-hooks/rules-of-hooks -- FlowGram 的 formMeta.render 会被框架当作组件渲染（官方 demo 同款用法），在 render 内调用 hooks 是合法的 */
import {
  Field,
  FieldArray,
  type FormMeta,
  useClientContext,
  useNodeRender,
  useWatch,
} from '@flowgram.ai/free-layout-editor';
import { Button, Checkbox, Input, InputNumber, Select } from 'antd';
import {
  DeleteOutlined,
  PlusOutlined,
  QuestionCircleOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { McFormContent, McFormHeader, McFormItem } from './materials';
import { VariableTextarea } from './variable-textarea';
import { WorkflowNodeType } from './nodes/constants';
import { modelApi } from '@/service/model';
import { knowledgeApi } from '@/service/knowledge';
import { pluginApi } from '@/service/plugin';
import { useSpaceStore } from '@/stores/space';
import type { ConditionBranch, ConditionRule } from '@/service/workflow';
import type { WorkflowGraphJSON } from '@/service/types';

/** 比较操作符：值与文案对齐 executor 的 evalCondition（eq/ne/gt/gte/lt/lte/exists/empty） */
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

/** 左值/右值支持的路径：input.xxx（运行入参）、nodes.<节点ID>.yyy（上游节点输出） */
const CONDITION_PATH_HINT =
  '点分路径：input.xxx 引用运行入参，nodes.<节点ID>.yyy 引用上游节点输出';

/** 节点注册表（对 FlowGram WorkflowNodeRegistry 的宽松封装，便于学习版维护） */
export interface FlowNodeRegistry {
  type: string;
  meta?: Record<string, unknown>;
  formMeta?: FormMeta;
  canAdd?: () => boolean;
  [key: string]: unknown;
}

const titleValidate = {
  title: ({ value }: { value?: string }) => (value ? undefined : '标题必填'),
};

/** 节点内通用的小输入（Field 受控封装，降低样板） */
function TextField({
  name,
  placeholder,
}: {
  name: string;
  placeholder?: string;
}) {
  return (
    <Field name={name}>
      {({ field: { value, onChange } }) => (
        <Input
          size="small"
          placeholder={placeholder}
          value={(value as string) ?? ''}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

function NumberField({
  name,
  min,
  max,
  step,
}: {
  name: string;
  min?: number;
  max?: number;
  step?: number;
}) {
  return (
    <Field name={name}>
      {({ field: { value, onChange } }) => (
        <InputNumber
          size="small"
          min={min}
          max={max}
          step={step}
          value={(value as number) ?? undefined}
          onChange={(v) => onChange(v)}
          style={{ width: '100%' }}
        />
      )}
    </Field>
  );
}

/** OptionsField：字符串选项的下拉（值来自远程/静态列表） */
function OptionsField({
  name,
  options,
  placeholder,
}: {
  name: string;
  options: { value: string; label: string }[];
  placeholder?: string;
}) {
  return (
    <Field name={name}>
      {({ field: { value, onChange } }) => (
        <Select
          size="small"
          allowClear
          placeholder={placeholder}
          value={(value as string) || undefined}
          onChange={(v) => onChange(v ?? '')}
          options={options}
          style={{ width: '100%' }}
        />
      )}
    </Field>
  );
}

/** 开始节点的输入参数 KV 编辑 */
function InputsField() {
  return (
    <FieldArray name="inputs">
      {({ field: { value, onChange } }) => {
        const list =
          (value as {
            name?: string;
            type?: string;
            required?: boolean;
            default?: string;
          }[]) ?? [];
        return (
          <div className="mc-kv-list">
            {list.map((item, idx) => (
              <div key={idx} className="mc-kv-row">
                <Input
                  size="small"
                  placeholder="变量名"
                  value={item?.name ?? ''}
                  onChange={(e) => {
                    const next = [...list];
                    next[idx] = { ...next[idx], name: e.target.value };
                    onChange(next);
                  }}
                />
                <Select
                  size="small"
                  style={{ width: 84 }}
                  value={item?.type ?? 'string'}
                  onChange={(v) => {
                    const next = [...list];
                    next[idx] = { ...next[idx], type: v };
                    onChange(next);
                  }}
                  options={[
                    { value: 'string', label: 'string' },
                    { value: 'number', label: 'number' },
                    { value: 'boolean', label: 'bool' },
                  ]}
                />
                <Checkbox
                  checked={item?.required ?? false}
                  onChange={(e) => {
                    const next = [...list];
                    next[idx] = { ...next[idx], required: e.target.checked };
                    onChange(next);
                  }}
                >
                  必填
                </Checkbox>
                <Input
                  size="small"
                  style={{ width: 72, flexShrink: 0 }}
                  placeholder="默认值"
                  value={String(item?.default ?? '')}
                  onChange={(e) => {
                    const next = [...list];
                    next[idx] = { ...next[idx], default: e.target.value };
                    onChange(next);
                  }}
                />
                <Button
                  size="small"
                  type="text"
                  danger
                  icon={<DeleteOutlined />}
                  onClick={() => onChange(list.filter((_, i) => i !== idx))}
                />
              </div>
            ))}
            <Button
              size="small"
              block
              type="dashed"
              icon={<PlusOutlined />}
              onClick={() => onChange([...list, { name: '', required: false }])}
            >
              添加参数
            </Button>
          </div>
        );
      }}
    </FieldArray>
  );
}

/** 需要模型选项的节点表单里拉取已启用模型 */
function useModelOptions() {
  const { data: models = [] } = useQuery({
    queryKey: ['models'],
    queryFn: modelApi.list,
  });
  return models
    .filter((m) => m.status === 1)
    .map((m) => ({ value: m.model_id, label: m.display_name || m.name }));
}

/** 当前空间 ID（字符串；space_id 是雪花 ID，严禁 Number()） */
function useSpaceId(): string {
  const space = useSpaceStore((s) => s.currentSpace);
  return space?.space_id ? String(space.space_id) : '';
}

/**
 * 插件下拉：接真实后端。
 * 此前的 `/skill/resources` 是前端 mock 端点，VITE_ENABLE_MOCK=false 时永远返回空，
 * 真实联调下插件 / 知识库节点根本选不到东西。
 */
function usePluginOptions() {
  const spaceId = useSpaceId();
  const { data: plugins = [] } = useQuery({
    queryKey: ['plugins', spaceId],
    queryFn: () => pluginApi.list(spaceId),
    enabled: !!spaceId,
  });
  return plugins.map((p) => ({ value: String(p.plugin_id), label: p.name }));
}

/** 知识库下拉（同样接真实后端；多库检索用多选） */
function useKnowledgeOptions() {
  const spaceId = useSpaceId();
  const { data: knowledges = [] } = useQuery({
    queryKey: ['knowledges', spaceId],
    queryFn: () => knowledgeApi.list(spaceId),
    enabled: !!spaceId,
  });
  return knowledges.map((k) => ({
    value: String(k.knowledge_id),
    label: k.name,
  }));
}

/** 多选下拉（数组字段，值统一按 string 存，i64 雪花 ID 严禁 Number()） */
function MultipleOptionsField({
  name,
  options,
  placeholder,
}: {
  name: string;
  options: { value: string; label: string }[];
  placeholder?: string;
}) {
  return (
    <Field name={name}>
      {({ field: { value, onChange } }) => (
        <Select
          size="small"
          mode="multiple"
          allowClear
          placeholder={placeholder}
          value={Array.isArray(value) ? (value as string[]).map(String) : []}
          onChange={(next) => onChange((next as string[]) ?? [])}
          options={options}
          style={{ width: '100%' }}
        />
      )}
    </Field>
  );
}

/**
 * 插件工具下拉：用 useWatch 监听同节点的 plugin_id（不要嵌套 Field —— 内层 name
 * 会变成 `plugin_id.tool_name` 这样的子路径），选中后写 data.tool_name。
 * 不选也可以：后端按「插件只有一个工具」推断，多工具时必须选。
 */
function PluginToolField() {
  const pluginId = String(useWatch('plugin_id') ?? '');
  const { data: plugin } = useQuery({
    queryKey: ['plugin', pluginId],
    queryFn: () => pluginApi.detail(pluginId),
    enabled: !!pluginId,
  });
  const options = (plugin?.tools ?? []).map((tool) => ({
    value: tool.name,
    label: tool.name,
  }));
  return (
    <Field name="tool_name">
      {({ field: { value, onChange } }) => (
        <Select
          size="small"
          allowClear
          placeholder={pluginId ? '选择工具（单工具插件可留空）' : '先选插件'}
          value={(value as string) || undefined}
          onChange={(next) => onChange(next ?? '')}
          options={options}
          disabled={!pluginId}
          style={{ width: '100%' }}
        />
      )}
    </Field>
  );
}

/** 节点内当前选中值的只读展示辅助（结束节点引用上游变量名用） */
function NodeHint({ text }: { text: string }) {
  const nodeRender = useNodeRender();
  return (
    <div className="mc-node-hint">
      <QuestionCircleOutlined /> {text}
      <span className="mc-node-hint-id">{nodeRender.node.id}</span>
    </div>
  );
}

export const startNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.Start,
  meta: {
    isStart: true,
    deleteDisable: true,
    copyDisable: true,
    defaultPorts: [{ type: 'output' }],
  },
  formMeta: {
    render: () => (
      <>
        <McFormHeader />
        <McFormContent>
          <McFormItem label="输入参数">{<InputsField />}</McFormItem>
        </McFormContent>
      </>
    ),
    validate: titleValidate,
  },
  canAdd() {
    return false;
  },
};

export const endNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.End,
  meta: {
    deleteDisable: true,
    copyDisable: true,
    defaultPorts: [{ type: 'input' }],
  },
  formMeta: {
    render: () => (
      <>
        <McFormHeader />
        <McFormContent>
          <McFormItem label="输出变量">
            <TextField
              name="outputs"
              placeholder="如 answer（P2 接变量面板）"
            />
          </McFormItem>
          <NodeHint text="结束节点输出工作流最终结果" />
        </McFormContent>
      </>
    ),
    validate: titleValidate,
  },
  canAdd() {
    return false;
  },
};

export const llmNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.LLM,
  meta: {
    defaultPorts: [{ type: 'input' }, { type: 'output' }],
  },
  formMeta: {
    render: () => {
      const modelOptions = useModelOptions();
      return (
        <>
          <McFormHeader />
          <McFormContent>
            <McFormItem label="模型">
              <OptionsField
                name="model_id"
                options={modelOptions}
                placeholder="选择模型"
              />
            </McFormItem>
            <McFormItem label="系统提示词（可选，支持 {{ 引用）">
              <VariableTextarea
                name="system_prompt"
                rows={2}
                placeholder="角色设定，留空则不注入"
              />
            </McFormItem>
            <McFormItem label="提示词（输入 {{ 引用上游变量）">
              <VariableTextarea
                name="prompt"
                rows={4}
                placeholder="你是天气分析助手…根据 {{city}} 给出建议"
              />
            </McFormItem>
            <McFormItem label="温度（0~2）">
              <NumberField name="temperature" min={0} max={2} step={0.1} />
            </McFormItem>
            <McFormItem label="Top P（0~1）">
              <NumberField name="top_p" min={0} max={1} step={0.05} />
            </McFormItem>
            <McFormItem label="最大输出 tokens">
              <NumberField name="max_tokens" min={1} max={32768} step={64} />
            </McFormItem>
          </McFormContent>
        </>
      );
    },
    validate: titleValidate,
  },
};

export const pluginNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.Plugin,
  meta: {
    defaultPorts: [{ type: 'input' }, { type: 'output' }],
  },
  formMeta: {
    render: () => {
      const options = usePluginOptions();
      return (
        <>
          <McFormHeader />
          <McFormContent>
            <McFormItem label="插件">
              <OptionsField
                name="plugin_id"
                options={options}
                placeholder="选择插件"
              />
            </McFormItem>
            <McFormItem label="工具">
              <PluginToolField />
            </McFormItem>
            <McFormItem label="调用参数 JSON（输入 {{ 引用）">
              <VariableTextarea
                name="params"
                rows={3}
                mono
                placeholder='{"city": "{{city}}"}'
              />
            </McFormItem>
          </McFormContent>
        </>
      );
    },
    validate: titleValidate,
  },
};

/**
 * 条件分支的出边 → 分支编辑器：每条出边一行，未配置件的行即 else。
 * 数据模型 data.branches = [{target, group, conditions}]（target = 出边目标节点 id），
 * 保存时经 service.toCanvasDoc 转成 executor 的 config.branches。
 */
function BranchesField({ nodeId }: { nodeId: string }) {
  const ctx = useClientContext();
  return (
    <Field name="branches">
      {({ field: { value, onChange } }) => {
        const branches = (value as ConditionBranch[] | undefined) ?? [];
        const json = ctx.document.toJSON() as WorkflowGraphJSON;
        const outTargets = json.edges
          .filter((e) => e.sourceNodeID === nodeId)
          .map((e) => e.targetNodeID);
        const titleOf = (id: string) =>
          String(json.nodes.find((n) => n.id === id)?.data?.title ?? id);
        const setBranch = (target: string, next?: ConditionBranch) => {
          const rest = branches.filter((b) => b.target !== target);
          onChange(next ? [...rest, next] : rest);
        };
        return (
          <div className="mc-branch-list">
            {outTargets.length === 0 && (
              <div className="mc-branch-hint">
                先从节点右侧锚点拖出分支连线，再回来配置条件
              </div>
            )}
            {outTargets.map((target) => {
              const branch = branches.find((b) => b.target === target);
              // 未出现在 branches 里的出边 = else（后端契约：恰好剩一条）
              if (!branch) {
                return (
                  <div key={target} className="mc-branch">
                    <div className="mc-branch-head">
                      <span className="mc-branch-target">
                        → {titleOf(target)}
                      </span>
                      <span className="mc-branch-else-tag">else</span>
                    </div>
                    <div className="mc-branch-hint">未命中任何分支时走这条</div>
                  </div>
                );
              }
              const conditions = branch.conditions ?? [];
              const update = (patch: Partial<ConditionBranch>) =>
                setBranch(target, { ...branch, ...patch });
              const patchRule = (i: number, rule: ConditionRule) => {
                const next = [...conditions];
                next[i] = rule;
                update({ conditions: next });
              };
              return (
                <div key={target} className="mc-branch">
                  <div className="mc-branch-head">
                    <span className="mc-branch-target">
                      → {titleOf(target)}
                    </span>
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
                        placeholder="左值路径"
                        title={CONDITION_PATH_HINT}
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
                          value={rule.right ?? ''}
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
                          update({
                            conditions: conditions.filter((_, j) => j !== i),
                          })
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
      }}
    </Field>
  );
}

export const conditionNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.Condition,
  meta: {
    defaultPorts: [{ type: 'input' }, { type: 'output' }],
  },
  formMeta: {
    render: () => {
      const { node } = useNodeRender();
      return (
        <>
          <McFormHeader />
          <McFormContent>
            <McFormItem label="分支条件（未配置件的出边作为 else）">
              <BranchesField nodeId={String(node.id)} />
            </McFormItem>
          </McFormContent>
        </>
      );
    },
    validate: titleValidate,
  },
};

export const codeNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.Code,
  meta: {
    defaultPorts: [{ type: 'input' }, { type: 'output' }],
  },
  formMeta: {
    render: () => (
      <>
        <McFormHeader />
        <McFormContent>
          <McFormItem label="语言">
            <OptionsField
              name="language"
              options={[
                { value: 'javascript', label: 'JavaScript' },
                { value: 'python', label: 'Python' },
              ]}
            />
          </McFormItem>
          <McFormItem label="代码（入口 main(inputs)）">
            <Field name="code">
              {({ field: { value, onChange } }) => (
                <Input.TextArea
                  size="small"
                  rows={6}
                  className="mc-code-input"
                  value={(value as string) ?? ''}
                  onChange={(e) => onChange(e.target.value)}
                />
              )}
            </Field>
          </McFormItem>
        </McFormContent>
      </>
    ),
    validate: titleValidate,
  },
};

export const knowledgeNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.Knowledge,
  meta: {
    defaultPorts: [{ type: 'input' }, { type: 'output' }],
  },
  formMeta: {
    render: () => {
      const options = useKnowledgeOptions();
      return (
        <>
          <McFormHeader />
          <McFormContent>
            <McFormItem label="知识库（可多选）">
              <MultipleOptionsField
                name="knowledge_ids"
                options={options}
                placeholder="选择知识库"
              />
            </McFormItem>
            <McFormItem label="检索问题（输入 {{ 引用上游变量）">
              <VariableTextarea
                name="query"
                rows={3}
                placeholder="{{input.question}} 或 {{answer}}"
              />
            </McFormItem>
            <McFormItem label="召回数量 Top K">
              <NumberField name="top_k" min={1} max={20} step={1} />
            </McFormItem>
            <McFormItem label="精排阈值 min_rerank（低于它被丢弃，默认 0.3）">
              <NumberField name="min_rerank" min={0} max={1} step={0.05} />
            </McFormItem>
          </McFormContent>
        </>
      );
    },
    validate: titleValidate,
  },
};

export const databaseNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.Database,
  meta: {
    defaultPorts: [{ type: 'input' }, { type: 'output' }],
  },
  formMeta: {
    render: () => {
      // 数据库域后端尚未实现（阶段 13 的 NL2SQL 项），这里给空列表占位
      const options: { value: string; label: string }[] = [];
      return (
        <>
          <McFormHeader />
          <McFormContent>
            <McFormItem label="数据表">
              <OptionsField
                name="database_id"
                options={options}
                placeholder="选择数据表"
              />
            </McFormItem>
            <McFormItem label="操作">
              <OptionsField
                name="operation"
                options={[
                  { value: 'query', label: '查询' },
                  { value: 'insert', label: '插入' },
                  { value: 'update', label: '更新' },
                  { value: 'delete', label: '删除' },
                ]}
              />
            </McFormItem>
          </McFormContent>
        </>
      );
    },
    validate: titleValidate,
  },
};

export const intentNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.Intent,
  meta: {
    defaultPorts: [{ type: 'input' }, { type: 'output' }, { type: 'output' }],
  },
  formMeta: {
    render: () => (
      <>
        <McFormHeader />
        <McFormContent>
          <McFormItem label="意图列表（每行一个，命中后走对应分支）">
            <Field name="intents">
              {({ field: { value, onChange } }) => (
                <Input.TextArea
                  size="small"
                  rows={3}
                  value={(value as string) ?? ''}
                  onChange={(e) => onChange(e.target.value)}
                  placeholder={'查天气\n查订单\n闲聊'}
                />
              )}
            </Field>
          </McFormItem>
        </McFormContent>
      </>
    ),
    validate: titleValidate,
  },
};

export const textNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.Text,
  meta: {
    defaultPorts: [{ type: 'input' }, { type: 'output' }],
  },
  formMeta: {
    render: () => (
      <>
        <McFormHeader />
        <McFormContent>
          <McFormItem label="模板（输入 {{ 引用上游变量）">
            <VariableTextarea
              name="template"
              rows={3}
              placeholder="{{city}} 的天气是 {{weather}}"
            />
          </McFormItem>
        </McFormContent>
      </>
    ),
    validate: titleValidate,
  },
};

export const variableAssignNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.VariableAssign,
  meta: {
    defaultPorts: [{ type: 'input' }, { type: 'output' }],
  },
  formMeta: {
    render: () => (
      <>
        <McFormHeader />
        <McFormContent>
          <McFormItem label="变量名">
            <TextField name="variable" placeholder="如 user_city" />
          </McFormItem>
          <McFormItem label="赋值（输入 {{ 引用上游变量）">
            <VariableTextarea name="value" rows={2} placeholder="{{city}}" />
          </McFormItem>
        </McFormContent>
      </>
    ),
    validate: titleValidate,
  },
};

export const variableAggNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.VariableAgg,
  meta: {
    defaultPorts: [{ type: 'input' }, { type: 'output' }],
  },
  formMeta: {
    render: () => (
      <>
        <McFormHeader />
        <McFormContent>
          <McFormItem label="聚合策略">
            <OptionsField
              name="strategy"
              options={[
                { value: 'first', label: '取第一个非空' },
                { value: 'concat', label: '拼接' },
              ]}
            />
          </McFormItem>
          <McFormItem label="来源变量（输入 {{ 引用，逗号分隔）">
            <VariableTextarea
              name="sources"
              rows={2}
              placeholder="{{answer}}, {{body}}"
            />
          </McFormItem>
        </McFormContent>
      </>
    ),
    validate: titleValidate,
  },
};

export const httpNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.Http,
  meta: {
    defaultPorts: [{ type: 'input' }, { type: 'output' }],
  },
  formMeta: {
    render: () => (
      <>
        <McFormHeader />
        <McFormContent>
          <McFormItem label="方法">
            <OptionsField
              name="method"
              options={[
                { value: 'GET', label: 'GET' },
                { value: 'POST', label: 'POST' },
                { value: 'PUT', label: 'PUT' },
                { value: 'DELETE', label: 'DELETE' },
              ]}
            />
          </McFormItem>
          <McFormItem label="URL（输入 {{ 引用上游变量）">
            <VariableTextarea
              name="url"
              rows={2}
              mono
              placeholder="https://api.example.com/{{city}}"
            />
          </McFormItem>
          <McFormItem label="请求体 JSON（POST/PUT，输入 {{ 引用）">
            <VariableTextarea
              name="body"
              rows={3}
              mono
              placeholder='{"q": "{{city}}"}'
            />
          </McFormItem>
        </McFormContent>
      </>
    ),
    validate: titleValidate,
  },
};

export const messageNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.Message,
  meta: {
    defaultPorts: [{ type: 'input' }, { type: 'output' }],
  },
  formMeta: {
    render: () => (
      <>
        <McFormHeader />
        <McFormContent>
          <McFormItem label="消息内容（输入 {{ 引用上游变量，发送给用户）">
            <VariableTextarea
              name="content"
              rows={3}
              placeholder="正在为您查询 {{city}} 的天气…"
            />
          </McFormItem>
        </McFormContent>
      </>
    ),
    validate: titleValidate,
  },
};

export const nodeRegistries: FlowNodeRegistry[] = [
  startNodeRegistry,
  endNodeRegistry,
  llmNodeRegistry,
  pluginNodeRegistry,
  conditionNodeRegistry,
  codeNodeRegistry,
  knowledgeNodeRegistry,
  databaseNodeRegistry,
  intentNodeRegistry,
  textNodeRegistry,
  variableAssignNodeRegistry,
  variableAggNodeRegistry,
  httpNodeRegistry,
  messageNodeRegistry,
];

/** 未注册类型节点的兜底表单 */
export const defaultFormMeta: FormMeta = {
  render: () => (
    <>
      <McFormHeader />
      <McFormContent />
    </>
  ),
};
