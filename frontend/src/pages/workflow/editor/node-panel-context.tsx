import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button, Drawer, Form, Input, InputNumber, Select } from 'antd';
import { NODE_KIND_META, type WorkflowNodeTypeValue } from './nodes/constants';
import { nodePanelBus } from './node-events';
import type { NodeFormProps } from '@flowgram.ai/free-layout-editor';

/** 详情面板字段定义 */
export interface DetailField {
  key: string;
  label: string;
  widget: 'text' | 'textarea' | 'number' | 'select' | 'code';
  options?: { value: string; label: string }[];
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

/** 各节点类型的详情字段（比画布内联表单更完整） */
const DETAIL_SCHEMA: Record<string, DetailField[]> = {
  llm: [
    FIELD('model_id', '模型'),
    FIELD('prompt', '提示词', 'textarea', {
      placeholder: '输入 {{ 引用上游变量',
    }),
    FIELD('temperature', '温度', 'number', { step: 0.1 }),
  ],
  plugin: [
    FIELD('plugin_id', '插件 ID'),
    FIELD('params', '调用参数 JSON', 'code'),
  ],
  condition: [
    FIELD('expression', '条件表达式', 'code', {
      placeholder: 'lines.length >= 3',
    }),
  ],
  intent: [FIELD('intents', '意图列表（每行一个）', 'textarea')],
  code: [
    FIELD('language', '语言', 'select', {
      options: [
        { value: 'javascript', label: 'JavaScript' },
        { value: 'python', label: 'Python' },
      ],
    }),
    FIELD('code', '代码', 'code'),
  ],
  knowledge: [
    FIELD('knowledge_id', '知识库 ID'),
    // min/max 与画布内联表单（nodes.tsx）保持一致，别把 Top K 卡死在小值上
    FIELD('top_k', '召回数量 Top K', 'number', { min: 1, max: 20 }),
  ],
  database: [
    FIELD('database_id', '数据表 ID'),
    FIELD('operation', '操作', 'select', {
      options: [
        { value: 'query', label: '查询' },
        { value: 'insert', label: '插入' },
        { value: 'update', label: '更新' },
        { value: 'delete', label: '删除' },
      ],
    }),
  ],
  text: [FIELD('template', '模板', 'textarea')],
  'variable-assign': [
    FIELD('variable', '变量名'),
    FIELD('value', '赋值', 'textarea'),
  ],
  'variable-agg': [
    FIELD('strategy', '聚合策略', 'select', {
      options: [
        { value: 'first', label: '取第一个非空' },
        { value: 'concat', label: '拼接' },
      ],
    }),
    FIELD('sources', '来源变量', 'textarea'),
  ],
  http: [
    FIELD('method', '方法', 'select', {
      options: [
        { value: 'GET', label: 'GET' },
        { value: 'POST', label: 'POST' },
        { value: 'PUT', label: 'PUT' },
        { value: 'DELETE', label: 'DELETE' },
      ],
    }),
    FIELD('url', 'URL'),
    FIELD('body', '请求体 JSON', 'code'),
  ],
  message: [FIELD('content', '消息内容', 'textarea')],
  end: [FIELD('outputs', '输出变量名')],
};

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
    [nodeForm, detailNodeId],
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

  const fields = DETAIL_SCHEMA[nodeType] ?? [];
  const meta = NODE_KIND_META[nodeType as WorkflowNodeTypeValue];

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
            {meta?.icon ?? '⚙️'} {meta?.title ?? '节点'} · 详细配置
          </span>
        }
        placement="right"
        width={420}
        open={!!detailNodeId}
        onClose={() => setDetailNodeId(null)}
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
              {f.widget === 'select' && <Select options={f.options} />}
              {f.widget === 'text' && <Input placeholder={f.placeholder} />}
            </Form.Item>
          ))}
          <Button type="primary" htmlType="submit" block>
            保存到节点
          </Button>
        </Form>
      </Drawer>
    </>
  );
}
