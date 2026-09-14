import { useMemo, useState } from 'react';
import { Button, Empty, Input, Popconfirm, Tooltip } from 'antd';
import {
  DeleteOutlined,
  MessageOutlined,
  PlusOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { formatTime } from '@/utils/format';
import type { Conversation } from '@/service/types';

/** 会话侧栏：搜索 + 新建 + 列表（按更新时间倒序，当前会话高亮） */
export function ConversationList({
  conversations,
  currentId,
  onSelect,
  onCreate,
  onRemove,
}: {
  conversations: Conversation[];
  currentId?: string;
  onSelect: (conv: Conversation) => void;
  onCreate: () => void;
  onRemove: (conversationId: string) => void;
}) {
  const [keyword, setKeyword] = useState('');

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return conversations;
    return conversations.filter((c) => c.name.toLowerCase().includes(kw));
  }, [conversations, keyword]);

  return (
    <aside className="chat-sider">
      <div className="chat-sider-head">
        <span className="chat-sider-title">对话</span>
        <Tooltip title="新建会话">
          <Button
            type="text"
            size="small"
            icon={<PlusOutlined />}
            onClick={onCreate}
          />
        </Tooltip>
      </div>

      <div className="chat-sider-search">
        <Input
          size="small"
          allowClear
          prefix={<SearchOutlined />}
          placeholder="搜索会话"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
      </div>

      <div className="chat-conv-list">
        {filtered.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={keyword ? '没有匹配的会话' : '暂无会话'}
            style={{ marginTop: 40, fontSize: 12 }}
          />
        ) : (
          filtered.map((c) => (
            <div
              key={c.conversation_id}
              className={`chat-conv-item${
                currentId === c.conversation_id ? ' active' : ''
              }`}
              onClick={() => onSelect(c)}
            >
              <MessageOutlined className="chat-conv-icon" />
              <div className="chat-conv-item-main">
                <div className="chat-conv-item-title">{c.name}</div>
                <div className="chat-conv-item-time">
                  {formatTime(c.updated_at)}
                </div>
              </div>
              <Popconfirm
                title="删除会话"
                okText="删除"
                okButtonProps={{ danger: true }}
                onConfirm={(e) => {
                  e?.stopPropagation();
                  onRemove(c.conversation_id);
                }}
                onCancel={(e) => e?.stopPropagation()}
              >
                <Button
                  size="small"
                  type="text"
                  danger
                  className="chat-conv-delete"
                  icon={<DeleteOutlined />}
                  onClick={(e) => e.stopPropagation()}
                />
              </Popconfirm>
            </div>
          ))
        )}
      </div>
    </aside>
  );
}

export default ConversationList;
