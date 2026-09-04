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

function VarInner({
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
      {menu && (
        <div className="mc-var-menu">
          {filtered.length > 0 ? (
            filtered.map((v, i) => (
              <div
                key={`${v.nodeId}-${v.name}-${i}`}
                className="mc-var-item"
                onClick={() => pick(v.name)}
              >
                <b>{'{{' + v.name + '}}'}</b>
                <span>{v.nodeTitle}</span>
              </div>
            ))
          ) : (
            <div className="mc-var-item mc-var-empty">没有可引用的上游变量</div>
          )}
        </div>
      )}
    </div>
  );
}

export default VariableTextarea;
