/* eslint-disable react-hooks/rules-of-hooks -- FlowGram 的 formMeta.render 会被框架当作组件渲染（官方 demo 同款用法），在 render 内调用 hooks 是合法的 */
import {
  Field,
  FieldArray,
  type FormMeta,
  useNodeRender,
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
import { skillApi } from '@/service/skill';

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
          (value as { name?: string; type?: string; required?: boolean }[]) ??
          [];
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
    .filter((m) => m.enabled)
    .map((m) => ({ value: m.model_id, label: m.name }));
}

function useSkillOptions(kind: 'plugin' | 'knowledge' | 'database') {
  const { data: resources } = useQuery({
    queryKey: ['skills'],
    queryFn: skillApi.resources,
  });
  return (resources?.[kind] ?? []).map((r) => ({
    value: String(r.id),
    label: r.name,
  }));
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
    size: { width: 340, height: 140 },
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
    size: { width: 340, height: 120 },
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
    size: { width: 360, height: 220 },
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
            <McFormItem label="提示词（输入 {{ 引用上游变量）">
              <VariableTextarea
                name="prompt"
                rows={4}
                placeholder="你是天气分析助手…根据 {{city}} 给出建议"
              />
            </McFormItem>
            <McFormItem label="温度">
              <NumberField name="temperature" min={0} max={1} step={0.1} />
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
    size: { width: 340, height: 160 },
  },
  formMeta: {
    render: () => {
      const options = useSkillOptions('plugin');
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

export const conditionNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.Condition,
  meta: {
    defaultPorts: [{ type: 'input' }, { type: 'output' }],
    size: { width: 340, height: 150 },
  },
  formMeta: {
    render: () => (
      <>
        <McFormHeader />
        <McFormContent>
          <McFormItem label="条件表达式（满足则走 if 分支）">
            <TextField name="expression" placeholder="如 lines.length >= 3" />
          </McFormItem>
        </McFormContent>
      </>
    ),
    validate: titleValidate,
  },
};

export const codeNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.Code,
  meta: {
    defaultPorts: [{ type: 'input' }, { type: 'output' }],
    size: { width: 380, height: 220 },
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
    size: { width: 340, height: 150 },
  },
  formMeta: {
    render: () => {
      const options = useSkillOptions('knowledge');
      return (
        <>
          <McFormHeader />
          <McFormContent>
            <McFormItem label="知识库">
              <OptionsField
                name="knowledge_id"
                options={options}
                placeholder="选择知识库"
              />
            </McFormItem>
            <McFormItem label="召回数量 Top K">
              <NumberField name="top_k" min={1} max={20} step={1} />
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
    size: { width: 340, height: 150 },
  },
  formMeta: {
    render: () => {
      const options = useSkillOptions('database');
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
    size: { width: 340, height: 160 },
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
    size: { width: 340, height: 170 },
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
    size: { width: 340, height: 150 },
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
    size: { width: 340, height: 150 },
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
    size: { width: 380, height: 200 },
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
    size: { width: 340, height: 150 },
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
