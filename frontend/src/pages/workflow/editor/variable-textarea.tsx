import { useMemo, useRef, useState } from 'react';
import {
  Field,
  useClientContext,
  useNodeRender,
} from '@flowgram.ai/free-layout-editor';
import { Input } from 'antd';
import { collectUpstreamVars, type UpstreamVar } from './variables';

interface Props {
  /** 表单字段名 */
  name: string;
  rows?: number;
  placeholder?: string;
  /** 等宽字体（代码/URL 类） */
  mono?: boolean;
}

/**
 * 支持变量引用的文本域：
 * 输入 {{ 触发上游变量自动补全浮层，点选后补全为 {{变量名}}。
 * 上游变量沿连线反向收集（BFS），来自 collectUpstreamVars。
 */
export function VariableTextarea({ name, rows = 3, placeholder, mono }: Props) {
  const nodeRender = useNodeRender();
  const ctx = useClientContext();

  return (
    <Field name={name}>
      {({ field: { value, onChange } }) => (
        <VarInner
          value={(value as string) ?? ''}
          onChange={onChange}
          nodeId={String(nodeRender.node.id)}
          ctxDoc={ctx.document}
          rows={rows}
          placeholder={placeholder}
          mono={mono}
        />
      )}
    </Field>
  );
}

interface VarInnerProps {
  value: string;
  onChange: (v: string) => void;
  nodeId: string;
  ctxDoc: { toJSON: () => unknown };
  rows?: number;
  placeholder?: string;
  mono?: boolean;
}

/**
 * 纯受控变量文本域（画布内联 Field 与右侧配置面板共用）：
 * 面板用法 <Form.Item name=...><VarInner nodeId=... ctxDoc=... /></Form.Item>。
 */
export function VarInner({
  value,
  onChange,
  nodeId,
  ctxDoc,
  rows = 3,
  placeholder,
  mono,
}: VarInnerProps) {
  // antd v6 TextArea ref 为 TextAreaRef（nativeElement 取真实 DOM）
  const taRef = useRef<{
    nativeElement: HTMLTextAreaElement | null;
    focus: () => void;
    blur: () => void;
  } | null>(null);
  const [menu, setMenu] = useState<{ filter: string } | null>(null);

  // 打开浮层时实时收集上游变量（menuOpen 触发重算）
  const menuOpen = menu !== null;
  const vars: UpstreamVar[] = useMemo(() => {
    if (!menuOpen) return [];
    try {
      return collectUpstreamVars(
        ctxDoc.toJSON() as Parameters<typeof collectUpstreamVars>[0],
        nodeId,
      );
    } catch {
      return [];
    }
  }, [ctxDoc, nodeId, menuOpen]);

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const v = e.target.value;
    onChange(v);
    const cursor = e.target.selectionStart ?? v.length;
    const before = v.slice(0, cursor);
    const open = before.lastIndexOf('{{');
    if (open >= 0 && !before.slice(open).includes('}}')) {
      setMenu({ filter: before.slice(open + 2).toLowerCase() });
    } else {
      setMenu(null);
    }
  };

  const pick = (name: string) => {
    const ta = taRef.current?.nativeElement;
    const cursor = ta?.selectionStart ?? value.length;
    const before = value.slice(0, cursor);
    const open = before.lastIndexOf('{{');
    const next =
      open >= 0
        ? value.slice(0, open) + '{{' + name + '}}' + value.slice(cursor)
        : value + '{{' + name + '}}';
    onChange(next);
    setMenu(null);
    setTimeout(() => taRef.current?.focus(), 0);
  };

  const filtered = menu
    ? vars.filter(
        (v) =>
          v.name.toLowerCase().includes(menu.filter) ||
          v.nodeTitle.toLowerCase().includes(menu.filter),
      )
    : [];
  // 按上游节点分组（BFS 序近似按连线距离排序，近的组在前）
  const groups: { title: string; items: UpstreamVar[] }[] = [];
  for (const v of filtered) {
    const last = groups[groups.length - 1];
    if (last && last.title === v.nodeTitle) last.items.push(v);
    else groups.push({ title: v.nodeTitle, items: [v] });
  }

  return (
    <div className="mc-var-wrap">
      <Input.TextArea
        ref={taRef}
        size="small"
        rows={rows}
        placeholder={placeholder}
        value={value}
        onChange={handleChange}
        className={mono ? 'mc-code-input' : undefined}
      />
      {menu && <VarMenu groups={groups} onPick={pick} />}
    </div>
  );
}

/** 补全浮层：按上游节点分组 + 类型徽标（抽成子组件，避免在渲染闭包里碰 ref） */
function VarMenu({
  groups,
  onPick,
}: {
  groups: { title: string; items: UpstreamVar[] }[];
  onPick: (name: string) => void;
}) {
  if (groups.length === 0) {
    return <div className="mc-var-item mc-var-empty">没有可引用的上游变量</div>;
  }
  return (
    <div className="mc-var-menu">
      {groups.map((g) => (
        <div key={g.title}>
          <div className="mc-var-group-title">{g.title}</div>
          {g.items.map((v, i) => (
            <div
              key={`${v.nodeId}-${v.name}-${i}`}
              className="mc-var-item"
              onClick={() => onPick(v.name)}
            >
              <b>{'{{' + v.name + '}}'}</b>
              <span className="mc-var-item-meta">
                {v.type && <i className="mc-var-type">{v.type}</i>}
                <span>{v.nodeTitle}</span>
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export default VariableTextarea;
