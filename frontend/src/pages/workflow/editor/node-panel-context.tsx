import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button, Drawer, Form, Input, InputNumber, Select } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { NODE_KIND_META, type WorkflowNodeTypeValue } from './nodes/constants';
import {
  useKnowledgeOptions,
  useModelOptions,
  usePluginOptions,
} from './option-hooks';
import { pluginApi } from '@/service/plugin';
import { nodePanelBus } from './node-events';
import type { NodeFormProps } from '@flowgram.ai/free-layout-editor';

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
    | 'code';
  options?: { value: string; label: string }[];
  /** 远程选项来源（select/multiselect），与画布内联表单共用同一份 hooks */
  remote?: 'models' | 'plugins' | 'knowledges';
  placeholder?: string;
  /** 数字字段的 step */
  step?: number;
  /** 数字字段的下限（缺省 0） */
  min?: number;
  /** 数字字段的上限（缺省不设限） */
  max?: number;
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
  { value: 'DELETE', label: 'DELETE' },
];

/**
 * 各节点类型的详情字段。
 * 字段清单与画布内联表单（nodes.tsx）保持一致 —— 漂移过的教训：
 * 之前 Drawer 里还是 knowledge_id 单数 / llm 缺 system_prompt / condition 是
 * 早已废弃的 expression，全是对不上的旧契约。
 * start 的 inputs / condition 的 branches 依赖画布出边结构，只能在画布内编辑，这里留空。
 */
const DETAIL_SCHEMA: Record<string, DetailField[]> = {
  llm: [
    FIELD('model_id', '模型', 'select', { remote: 'models', placeholder: '选择模型' }),
    FIELD('system_prompt', '系统提示词（可选）', 'textarea', {
      placeholder: '角色设定，留空则不注入',
    }),
    FIELD('prompt', '提示词', 'textarea', {
      placeholder: '输入 {{ 引用上游变量',
    }),
    FIELD('temperature', '温度（0~2）', 'number', { step: 0.1, max: 2 }),
    FIELD('top_p', 'Top P（0~1）', 'number', { step: 0.05, max: 1 }),
    FIELD('max_tokens', '最大输出 tokens', 'number', { min: 1, max: 32768 }),
  ],
  plugin: [
    FIELD('plugin_id', '插件', 'select', { remote: 'plugins', placeholder: '选择插件' }),
    FIELD('tool_name', '工具（单工具插件可留空）', 'text', {
      placeholder: '先选插件',
    }),
    FIELD('params', '调用参数 JSON', 'code', {
      placeholder: '{"city": "{{city}}"}',
    }),
  ],
  knowledge: [
    FIELD('knowledge_ids', '知识库（可多选）', 'multiselect', {
      remote: 'knowledges',
      placeholder: '选择知识库',
    }),
    FIELD('query', '检索问题', 'textarea', {
      placeholder: '{{input.question}} 或 {{answer}}',
    }),
    FIELD('top_k', '召回数量 Top K', 'number', { min: 1, max: 20 }),
    FIELD('min_rerank', '精排阈值 min_rerank', 'number', { min: 0, max: 1, step: 0.05 }),
  ],
  condition: [],
  intent: [FIELD('intents', '意图列表（每行一个）', 'textarea')],
  code: [
    FIELD('language', '语言', 'select', {
      options: [
        { value: 'javascript', label: 'JavaScript' },
        // 与画布内联表单一致：python 执行后端未支持
        { value: 'python', label: 'Python（后端未支持）', disabled: true },
      ],
    }),
    FIELD('code', '代码（入口 main(inputs)）', 'code'),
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
    }),
  ],
  'variable-assign': [
    FIELD('variable', '变量名', 'text', { placeholder: '如 user_city' }),
    FIELD('value', '赋值', 'textarea', { placeholder: '{{city}}' }),
  ],
  'variable-agg': [
    FIELD('strategy', '聚合策略', 'select', {
      options: [
        { value: 'first', label: '取第一个非空' },
        { value: 'concat', label: '拼接' },
      ],
    }),
    FIELD('sources', '来源变量（逗号分隔）', 'textarea', {
      placeholder: '{{answer}}, {{body}}',
    }),
  ],
  http: [
    FIELD('method', '方法', 'select', { options: METHOD_OPTIONS }),
    FIELD('url', 'URL', 'text', {
      placeholder: 'https://api.example.com/{{city}}',
    }),
    FIELD('body', '请求体 JSON（POST/PUT）', 'code', {
      placeholder: '{"q": "{{city}}"}',
    }),
  ],
  message: [
    FIELD('content', '消息内容', 'textarea', {
      placeholder: '正在为您查询 {{city}} 的天气…',
    }),
  ],
  end: [FIELD('outputs', '输出变量名', 'text', { placeholder: '如 answer' })],
  start: [],
};

/** 仅画布内可配的节点，Drawer 里给出指引而不是空白 */
const CANVAS_ONLY_HINT: Record<string, string> = {
  condition: '分支条件按出边配置：先从节点拖出分支连线，再回到画布内联表单为每条出边配置条件，未配置的出边作为 else。',
  start: '输入参数请直接在画布上的开始节点里编辑。',
};

/** 插件工具级联下拉（随 plugin_id 联动，与画布内联表单同款行为） */
function PluginToolFormItem({
  form,
}: {
  form: ReturnType<typeof Form.useForm>[0];
}) {
  const pluginId = Form.useWatch('plugin_id', form);
  const { data: plugin } = useQuery({
    queryKey: ['plugin', String(pluginId ?? '')],
    queryFn: () => pluginApi.detail(String(pluginId)),
    enabled: !!pluginId,
  });
  const options = (plugin?.tools ?? []).map((tool) => ({
    value: tool.name,
    label: tool.name,
  }));
  return (
    <Form.Item name="tool_name" label="工具（单工具插件可留空）">
      <Select
        allowClear
        placeholder={pluginId ? '选择工具' : '先选插件'}
        options={options}
        disabled={!pluginId}
      />
    </Form.Item>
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

  const save = (values: Record<string, unknown>) => {
    if (!nodeForm) return;
    // 逐字段写回：setValueIn 会触发画布内联 Field 响应式更新与自动保存
    for (const [key, value] of Object.entries(values)) {
      if (value !== undefined) nodeForm.setValueIn(key, value);
    }
    setDetailNodeId(null);
  };

  return (
    <>
      {children}
      <Drawer
        title={
          <span>
            {meta?.icon ?? '⚙️'} {meta?.title ?? '节点'} · 配置
          </span>
        }
        placement="right"
        width={440}
        open={!!detailNodeId}
        onClose={() => setDetailNodeId(null)}
        mask={false}
        forceRender
      >
        <Form form={antdForm} layout="vertical" onFinish={save}>
          <Form.Item name="title" label="节点标题">
            <Input placeholder="节点标题" />
          </Form.Item>
          {fields.map((f) => (
            <Form.Item key={f.key} name={f.key} label={f.label}>
              {f.widget === 'textarea' && (
                <Input.TextArea rows={4} placeholder={f.placeholder} />
              )}
              {f.widget === 'code' && (
                <Input.TextArea
                  rows={4}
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
              {f.widget === 'text' && <Input placeholder={f.placeholder} />}
            </Form.Item>
          ))}
          {isPlugin && <PluginToolFormItem form={antdForm} />}
          {CANVAS_ONLY_HINT[nodeType] && (
            <div className="mc-drawer-hint">{CANVAS_ONLY_HINT[nodeType]}</div>
          )}
          <Button type="primary" htmlType="submit" block>
            保存到节点
          </Button>
        </Form>
      </Drawer>
    </>
  );
}
