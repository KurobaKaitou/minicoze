import { useMemo, useState } from 'react';
import { Button, Checkbox, Empty, Input, Modal } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import type { SkillResource } from '@/service/types';

interface Props {
  title: string;
  list: SkillResource[];
  selected: Array<number | string>;
  onClose: () => void;
  onConfirm: (ids: Array<number | string>) => void;
}

/**
 * 技能选择弹窗：搜索 + 勾选，确定后批量更新挂载列表。
 * 由父组件在打开时才挂载，state 初始化直接来自 props。
 */
export function SkillPickerModal({
  title,
  list,
  selected,
  onClose,
  onConfirm,
}: Props) {
  const [keyword, setKeyword] = useState('');
  const [ids, setIds] = useState<Array<number | string>>(selected);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return list;
    return list.filter(
      (r) =>
        r.name.toLowerCase().includes(kw) ||
        r.description.toLowerCase().includes(kw),
    );
  }, [list, keyword]);

  const toggle = (id: number | string, checked: boolean) =>
    setIds((prev) => (checked ? [...prev, id] : prev.filter((x) => x !== id)));

  return (
    <Modal
      title={title}
      open
      onCancel={onClose}
      width={480}
      footer={
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <Button onClick={onClose}>取消</Button>
          <Button type="primary" onClick={() => onConfirm(ids)}>
            确定（{ids.length}）
          </Button>
        </div>
      }
    >
      {list.length === 0 ? (
        <Empty description="暂无可选资源，待 P1/P2 资源库上线后提供" />
      ) : (
        <>
          <Input
            prefix={<SearchOutlined />}
            placeholder="搜索"
            allowClear
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            style={{ marginBottom: 12 }}
          />
          <div style={{ maxHeight: 320, overflowY: 'auto' }}>
            {filtered.map((r) => (
              <label
                key={r.id}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 10,
                  padding: '10px 8px',
                  borderRadius: 8,
                  cursor: 'pointer',
                }}
              >
                <Checkbox
                  checked={ids.includes(r.id)}
                  onChange={(e) => toggle(r.id, e.target.checked)}
                />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>
                    {r.name}
                    {r.meta && (
                      <span
                        style={{
                          marginLeft: 8,
                          fontSize: 12,
                          color: 'var(--mc-text-tertiary)',
                        }}
                      >
                        {r.meta}
                      </span>
                    )}
                  </div>
                  <div
                    style={{
                      fontSize: 12,
                      color: 'var(--mc-text-tertiary)',
                    }}
                  >
                    {r.description}
                  </div>
                </div>
              </label>
            ))}
            {filtered.length === 0 && <Empty description="没有匹配的资源" />}
          </div>
        </>
      )}
    </Modal>
  );
}
