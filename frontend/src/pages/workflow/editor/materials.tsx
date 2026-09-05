import { useEffect, useRef, useState } from 'react';
import { Field, useNodeRender } from '@flowgram.ai/free-layout-editor';
import { Input } from 'antd';
import { NODE_KIND_META, type WorkflowNodeTypeValue } from './nodes/constants';

/**
 * 节点头部：类型图标 + 标题。
 * - 头部是节点唯一的拖拽手柄区（内容区已阻断 mousedown 冒泡）
 * - 标题默认纯文本展示，点击进入编辑（避免与拖拽冲突）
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
          <HeaderTitle
            value={(value as string) ?? ''}
            onChange={onChange}
            fallback={meta?.title ?? '节点'}
          />
        )}
      </Field>
    </div>
  );
}

/** 标题：文本态 / 编辑态切换 */
function HeaderTitle({
  value,
  onChange,
  fallback,
}: {
  value: string;
  onChange: (v: string) => void;
  fallback: string;
}) {
  const [editing, setEditing] = useState(false);
  const inputRef = useRef<{
    nativeElement: HTMLInputElement | null;
    focus: () => void;
    blur: () => void;
    setSelectionRange: (s: number, e: number) => void;
    select: () => void;
    input: HTMLInputElement | null;
  } | null>(null);

  useEffect(() => {
    if (editing) inputRef.current?.nativeElement?.select();
  }, [editing]);

  const commit = () => {
    onChange(value.trim() || fallback);
    setEditing(false);
  };

  if (editing) {
    return (
      <Input
        ref={inputRef}
        size="small"
        className="mc-form-title-input editing"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={commit}
        onPressEnter={commit}
        onKeyDown={(e) => {
          // 阻断节点拖拽/快捷键
          e.stopPropagation();
        }}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      />
    );
  }

  return (
    <span
      className="mc-form-title-text"
      title="双击重命名"
      onDoubleClick={(e) => {
        e.stopPropagation();
        setEditing(true);
      }}
    >
      {value || fallback}
    </span>
  );
}

/** 节点表单内容容器：阻断 mousedown 冒泡（此区域不触发拖拽，保证输入/选择） */
export function McFormContent({ children }: { children?: React.ReactNode }) {
  return (
    <div className="mc-form-content" onMouseDown={(e) => e.stopPropagation()}>
      {children}
    </div>
  );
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
