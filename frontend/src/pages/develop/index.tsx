import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App,
  Button,
  Form,
  Input,
  Modal,
  Popconfirm,
  Spin,
  Table,
  Typography,
} from 'antd';
import type { TableProps } from 'antd';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { PageHeader } from '@/components/PageHeader';

import { developApi } from '@/service/develop';
import { formatTime } from '@/utils/format';
import type { PatToken } from '@/service/types';

/** 开发页：PAT 管理与 API 接入文档 */
export function DevelopPage() {
  const { message } = App.useApp();
  const queryClient = useQueryClient();

  const { data: tokens = [], isLoading } = useQuery({
    queryKey: ['pat-tokens'],
    queryFn: developApi.listTokens,
  });

  const [createVisible, setCreateVisible] = useState(false);
  const [createdToken, setCreatedToken] = useState<PatToken | null>(null);

  const createMutation = useMutation({
    mutationFn: developApi.createToken,
    onSuccess: (token) => {
      queryClient.invalidateQueries({ queryKey: ['pat-tokens'] });
      setCreateVisible(false);
      // 完整 token 仅此一次展示
      setCreatedToken(token);
    },
    onError: (e) => message.error(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => developApi.deleteToken(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pat-tokens'] });
      message.success('令牌已删除');
    },
    onError: (e) => message.error(e.message),
  });

  const columns: TableProps<PatToken>['columns'] = [
    { title: '名称', dataIndex: 'name', render: (v) => <b>{v}</b> },
    {
      title: '令牌',
      dataIndex: 'token',
      render: (v: string) => (
        <Typography.Text code copyable={false}>
          {v.slice(0, 8)}****{v.slice(-4)}
        </Typography.Text>
      ),
    },
    {
      title: '创建时间',
      dataIndex: 'created_at',
      width: 150,
      render: formatTime,
    },
    {
      title: '最近使用',
      dataIndex: 'last_used_at',
      width: 150,
      render: (v: number | null) =>
        v ? (
          formatTime(v)
        ) : (
          <Typography.Text type="secondary">未使用</Typography.Text>
        ),
    },
    {
      title: '操作',
      width: 90,
      render: (_, r) => (
        <Popconfirm
          title="删除令牌"
          description="使用该令牌的集成将立即失效"
          okText="删除"
          okButtonProps={{ danger: true }}
          onConfirm={() => deleteMutation.mutate(r.token_id)}
        >
          <Button type="text" danger size="small" icon={<DeleteOutlined />} />
        </Popconfirm>
      ),
    },
  ];

  return (
    <div className="page">
      <PageHeader
        title="开发"
        subtitle="通过个人访问令牌（PAT）调用 MiniCoze OpenAPI，将智能体集成到你的应用"
      />

      <PageHeader
        title={<span style={{ fontSize: 16 }}>个人访问令牌</span>}
        extra={
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => setCreateVisible(true)}
          >
            创建令牌
          </Button>
        }
      />
      <div className="table-card" style={{ marginBottom: 28 }}>
        {isLoading ? (
          <div className="page-loading">
            <Spin />
          </div>
        ) : (
          <Table
            columns={columns}
            dataSource={tokens}
            rowKey="token_id"
            pagination={false}
            locale={{ emptyText: '还没有令牌' }}
          />
        )}
      </div>

      <PageHeader
        title={<span style={{ fontSize: 16 }}>API 接入示例</span>}
        subtitle="对话接口为 SSE 流式，事件契约见前端 service/chat.ts（chat.created → message.delta×N → completed）"
      />
      <pre className="testrun-final" style={{ padding: 16, borderRadius: 12 }}>
        {`# 1. 发起对话（SSE 流式返回）
curl -N -X POST 'https://your-host/api/chat/stream' \\
  -H 'Authorization: Bearer <你的PAT>' \\
  -H 'Content-Type: application/json' \\
  -d '{"bot_id": 1, "chat_id": "chat_001", "content": "你好"}'

# 2. 事件序
# event: conversation.chat.created
# event: conversation.message.delta      ← 逐段到达
# event: conversation.message.completed
# event: conversation.chat.completed
# event: done`}
      </pre>

      <Modal
        title="创建令牌"
        open={createVisible}
        onCancel={() => setCreateVisible(false)}
        footer={null}
        destroyOnHidden
      >
        <Form layout="vertical" onFinish={(v) => createMutation.mutate(v)}>
          <Form.Item
            name="name"
            label="名称"
            rules={[{ required: true, message: '请输入名称' }]}
          >
            <Input placeholder="如：生产环境服务端" />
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

      <Modal
        title="令牌已创建"
        open={!!createdToken}
        onCancel={() => setCreatedToken(null)}
        footer={
          <Button type="primary" onClick={() => setCreatedToken(null)}>
            我已保存
          </Button>
        }
      >
        <Typography.Paragraph type="warning">
          完整令牌仅展示这一次，请立即复制保存：
        </Typography.Paragraph>
        <Typography.Text code copyable style={{ fontSize: 14 }}>
          {createdToken?.token}
        </Typography.Text>
      </Modal>
    </div>
  );
}

export default DevelopPage;
