import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App,
  Button,
  Form,
  Input,
  Modal,
  Popconfirm,
  Spin,
  Tag,
  Tooltip,
} from 'antd';
import {
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { botApi } from '@/service/bot';
import { useSpaceStore } from '@/stores/space';
import { formatTime } from '@/utils/format';
import type { Bot } from '@/service/types';

/** 按 bot_id 取一组固定的渐变，让头像有层次又不喧宾夺主 */
const AVATAR_GRADIENTS = [
  'linear-gradient(135deg, #6a8dff 0%, #5147e5 100%)',
  'linear-gradient(135deg, #4fd1c5 0%, #2b9d8f 100%)',
  'linear-gradient(135deg, #f6ad55 0%, #ed8936 100%)',
  'linear-gradient(135deg, #f687b3 0%, #d53f8c 100%)',
  'linear-gradient(135deg, #9f7aea 0%, #6b46c1 100%)',
];

function avatarGradient(botId: number) {
  return AVATAR_GRADIENTS[botId % AVATAR_GRADIENTS.length];
}

export function BotListPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = App.useApp();
  const space = useSpaceStore((s) => s.currentSpace);

  const [keyword, setKeyword] = useState('');
  const [createVisible, setCreateVisible] = useState(false);

  const spaceId = space?.space_id ?? 1;
  const { data: bots = [], isLoading } = useQuery({
    queryKey: ['bots', spaceId],
    queryFn: () => botApi.list(spaceId),
  });

  const createMutation = useMutation({
    mutationFn: botApi.create,
    onSuccess: (bot) => {
      queryClient.invalidateQueries({ queryKey: ['bots'] });
      setCreateVisible(false);
      message.success('创建成功，开始编排你的智能体吧');
      navigate(`/bot/${bot.bot_id}`);
    },
    onError: (e) => message.error(e.message),
  });

  const publishMutation = useMutation({
    mutationFn: (botId: number) => botApi.publish(botId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['bots'] });
      message.success('发布成功');
    },
    onError: (e) => message.error(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (botId: number) => botApi.remove(botId),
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
        subtitle="创建并编排智能体，配置人设、模型与技能后发布"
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
              key={bot.bot_id}
              bot={bot}
              onOpen={() => navigate(`/bot/${bot.bot_id}`)}
              onPublish={() => publishMutation.mutate(bot.bot_id)}
              onDelete={() => deleteMutation.mutate(bot.bot_id)}
              publishing={publishMutation.isPending}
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
  onPublish,
  onDelete,
  publishing,
}: {
  bot: Bot;
  onOpen: () => void;
  onPublish: () => void;
  onDelete: () => void;
  publishing: boolean;
}) {
  return (
    <div className="bot-card" onClick={onOpen}>
      <div className="bot-card-top">
        <div
          className="bot-card-emoji"
          style={{ background: avatarGradient(bot.bot_id) }}
        >
          {bot.emoji}
        </div>
        <div className="bot-card-head">
          <div className="bot-card-name">
            <span className="bot-card-name-text">{bot.name}</span>
            <Tag color={bot.status === 'published' ? 'success' : 'warning'}>
              {bot.status === 'published' ? '已发布' : '草稿'}
            </Tag>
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
          {bot.status === 'draft' && (
            <Popconfirm
              title="发布智能体"
              description="发布后可通过 API 调用"
              okText="发布"
              onConfirm={onPublish}
            >
              <Button type="text" size="small" loading={publishing}>
                发布
              </Button>
            </Popconfirm>
          )}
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
