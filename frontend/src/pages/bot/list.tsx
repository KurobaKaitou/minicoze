import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Form, Input, Modal, Popconfirm, Spin, Tooltip } from 'antd';
import {
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { StatusTag } from '@/components/StatusTag';
import { botApi } from '@/service/bot';
import { useSpaceStore } from '@/stores/space';
import { formatTime } from '@/utils/format';
import type { Bot } from '@/service/types';

/**
 * 按 agent_id 取一组固定的浅底色（类别色家族，与 --mc-*-bg token 同源），
 * 彩色由 emoji 自带，浅底只做区分 —— 比实色底轻盈，层次不喧宾夺主。
 */
const AVATAR_COLORS = [
  '#eff0fd',
  '#e6f6f4',
  '#fff6e6',
  '#f1edfd',
  '#feecec',
];

/**
 * agent_id 是雪花 ID 字符串，转 Number 会丢精度，这里做字符串稳定哈希取色
 * （同 ID 恒定同色，分布够均匀即可，不追求密码学强度）。
 */
function avatarColor(agentId: string) {
  let hash = 0;
  for (let i = 0; i < agentId.length; i += 1) {
    hash = (hash * 31 + agentId.charCodeAt(i)) % 1000000007;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

export function BotListPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = App.useApp();
  const space = useSpaceStore((s) => s.currentSpace);

  const [keyword, setKeyword] = useState('');
  const [createVisible, setCreateVisible] = useState(false);

  // 后端 space_id 是字符串化的 i64（IDL: js_conv=str），请求体也必须传字符串
  const spaceId = space ? String(space.space_id) : '';
  const { data: bots = [], isLoading } = useQuery({
    queryKey: ['bots', spaceId],
    queryFn: () => botApi.list(spaceId),
    enabled: !!spaceId,
  });

  const createMutation = useMutation({
    mutationFn: botApi.create,
    onSuccess: (bot) => {
      queryClient.invalidateQueries({ queryKey: ['bots'] });
      setCreateVisible(false);
      message.success('创建成功，开始编排你的智能体吧');
      navigate(`/bot/${bot.agent_id}`);
    },
    onError: (e) => message.error(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (agentId: string) => botApi.remove(agentId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['bots'] });
      message.success('已删除');
    },
    onError: (e) => message.error(e.message),
  });

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return bots;
    return bots.filter(
      (b) =>
        b.name.toLowerCase().includes(kw) ||
        b.description.toLowerCase().includes(kw),
    );
  }, [bots, keyword]);

  return (
    <div className="page">
      <PageHeader
        title={`${space?.name ?? '工作空间'} · 智能体`}
        extraTitle={bots.length}
        subtitle="创建并编排智能体，配置人设、模型与技能"
        extra={[
          <Input
            key="search"
            prefix={<SearchOutlined />}
            placeholder="搜索智能体"
            allowClear
            style={{ width: 220 }}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
          />,
          <Button
            key="create"
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => setCreateVisible(true)}
          >
            创建智能体
          </Button>,
        ]}
      />

      {isLoading ? (
        <div className="page-loading">
          <Spin size="large" />
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          description={
            keyword
              ? '没有匹配的智能体，换个关键词试试'
              : '还没有智能体，创建第一个开始你的 AI 应用之旅'
          }
        >
          {!keyword && (
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => setCreateVisible(true)}
            >
              创建智能体
            </Button>
          )}
        </EmptyState>
      ) : (
        <div className="bot-grid">
          {filtered.map((bot) => (
            <BotCard
              key={bot.agent_id}
              bot={bot}
              onOpen={() => navigate(`/bot/${bot.agent_id}`)}
              onDelete={() => deleteMutation.mutate(bot.agent_id)}
            />
          ))}
        </div>
      )}

      <Modal
        title="创建智能体"
        open={createVisible}
        onCancel={() => setCreateVisible(false)}
        footer={null}
        destroyOnHidden
      >
        <Form
          layout="vertical"
          requiredMark={false}
          onFinish={(values) =>
            createMutation.mutate({
              space_id: spaceId,
              name: values.name,
              description: values.description ?? '',
            })
          }
        >
          <Form.Item
            name="name"
            label="名称"
            rules={[{ required: true, message: '请输入名称' }]}
          >
            <Input placeholder="给智能体起个名字" />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea placeholder="一句话介绍它的用途（选填）" rows={3} />
          </Form.Item>
          <Button
            type="primary"
            htmlType="submit"
            block
            loading={createMutation.isPending}
          >
            创建
          </Button>
        </Form>
      </Modal>
    </div>
  );
}

function BotCard({
  bot,
  onOpen,
  onDelete,
}: {
  bot: Bot;
  onOpen: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="bot-card" onClick={onOpen}>
      <div className="bot-card-top">
        <div
          className="bot-card-emoji"
          style={{ background: avatarColor(bot.agent_id) }}
        >
          {bot.emoji}
        </div>
        <div className="bot-card-head">
          <div className="bot-card-name">
            <span className="bot-card-name-text" title={bot.name}>
              {bot.name}
            </span>
            {/*
              发布状态不在草稿接口里，需要单独查历史；
              列表页不逐条打请求，统一显示「草稿」标签，详情页再展示真实版本。
            */}
            <StatusTag tone="warning">草稿</StatusTag>
          </div>
          <div className="bot-card-time">
            更新于 {formatTime(bot.updated_at)}
          </div>
        </div>
      </div>

      <div className="bot-card-desc">
        {bot.description || '暂无描述，点击进入编排页完善它'}
      </div>

      <div className="bot-card-foot" onClick={(e) => e.stopPropagation()}>
        <span>创建于 {formatTime(bot.created_at)}</span>
        <div className="bot-card-actions">
          <Tooltip title="编辑">
            <Button type="text" icon={<EditOutlined />} onClick={onOpen} />
          </Tooltip>
          <Popconfirm
            title="删除智能体"
            description="删除后不可恢复，确定删除？"
            okText="删除"
            okButtonProps={{ danger: true }}
            onConfirm={onDelete}
          >
            <Button type="text" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </div>
      </div>
    </div>
  );
}

export default BotListPage;
