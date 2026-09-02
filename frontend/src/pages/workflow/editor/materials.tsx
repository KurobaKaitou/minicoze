import { Field, useNodeRender } from '@flowgram.ai/free-layout-editor';
import { Input } from 'antd';
import { NODE_KIND_META, type WorkflowNodeTypeValue } from './nodes/constants';

/**
 * 节点表单的头部：图标 + 可编辑标题。
 * 必须在 formMeta.render 内使用（Field 依赖节点表单上下文）。
 */
export function McFormHeader() {
  const nodeRender = useNodeRender();
  const type = String(nodeRender.node.flowNodeType) as WorkflowNodeTypeValue;
  const meta = NODE_KIND_META[type];

  return (
    <div className="mc-form-header">
      <span className="mc-form-header-icon" style={{ background: meta?.color }}>
        {meta?.icon}
      </span>
      <Field name="title">
        {({ field: { value, onChange } }) => (
          <Input
            className="mc-form-title-input"
            variant="borderless"
            value={(value as string) ?? ''}
            onChange={(e) => onChange(e.target.value)}
            placeholder="节点标题"
          />
        )}
      </Field>
    </div>
  );
}

/** 节点表单内容容器 */
export function McFormContent({ children }: { children?: React.ReactNode }) {
  return <div className="mc-form-content">{children}</div>;
}

/** 带标签的表单项 */
export function McFormItem({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mc-form-item">
      <div className="mc-form-item-label">{label}</div>
      {children}
    </div>
  );
}
