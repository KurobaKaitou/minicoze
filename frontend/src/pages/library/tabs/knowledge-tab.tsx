import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Form, Input, Modal, Popconfirm, Spin, Tooltip } from 'antd';
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { EmptyState } from '@/components/EmptyState';
import { StatusTag } from '@/components/StatusTag';
import { FORMAT_TYPE_TEXT, knowledgeApi } from '@/service/knowledge';
import { useSpaceStore } from '@/stores/space';
import { formatTime } from '@/utils/format';

export function KnowledgeTab() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = App.useApp();
  const space = useSpaceStore((s) => s.currentSpace);
  // space_id 是雪花 ID：后端 JSON 边界是字符串，这里统一转成 string 再往下传
  const spaceId = space?.space_id ? String(space.space_id) : '';

  const [createVisible, setCreateVisible] = useState(false);
  const { data: knowledges = [], isLoading } = useQuery({
    queryKey: ['knowledges', spaceId],
    queryFn: () => knowledgeApi.list(spaceId),
    enabled: !!spaceId, // 没拿到当前空间时不发请求（否则会给后端发 space_id=""）
  });

  const createMutation = useMutation({
    mutationFn: knowledgeApi.create,
    onSuccess: (kb) => {
      queryClient.invalidateQueries({ queryKey: ['knowledges'] });
      setCreateVisible(false);
      message.success('知识库已创建，上传文档开始构建语料吧');
      navigate(`/knowledge/${kb.knowledge_id}`);
    },
    onError: (e) => message.error(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => knowledgeApi.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['knowledges'] });
      message.success('已删除');
    },
    onError: (e) => message.error(e.message),
  });

  if (isLoading) {
    return (
      <div className="page-loading">
        <Spin size="large" />
      </div>
    );
  }

  return (
    <>
      <div className="page-header" style={{ marginBottom: 16 }}>
        <span className="page-subtitle" style={{ marginTop: 0 }}>
          共 {knowledges.length} 个知识库
        </span>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={() => setCreateVisible(true)}
        >
          创建知识库
        </Button>
      </div>

      {knowledges.length === 0 ? (
        <EmptyState description="还没有知识库，创建后上传文档即可为智能体提供 RAG 能力">
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => setCreateVisible(true)}
          >
            创建知识库
          </Button>
        </EmptyState>
      ) : (
        <div className="bot-grid">
          {knowledges.map((kb) => (
            <div
              key={kb.knowledge_id}
              className="bot-card"
              onClick={() => navigate(`/knowledge/${kb.knowledge_id}`)}
            >
              <div className="bot-card-top">
                <div
                  className="bot-card-emoji"
                  style={{
                    background: 'var(--mc-purple-bg)',
                  }}
                >
                  📚
                </div>
                <div className="bot-card-head">
                  <div className="bot-card-name">
                    <span className="bot-card-name-text" title={kb.name}>
                      {kb.name}
                    </span>
                    <StatusTag tone="neutral">
                      {FORMAT_TYPE_TEXT[kb.format_type]}
                    </StatusTag>
                  </div>
                  <div className="bot-card-time">
                    更新于 {formatTime(kb.updated_at)}
                  </div>
                </div>
              </div>
              <div className="bot-card-desc">
                {kb.description || '暂无描述'}
              </div>
              <div
                className="bot-card-foot"
                onClick={(e) => e.stopPropagation()}
              >
                <span>创建于 {formatTime(kb.created_at)}</span>
                <div className="bot-card-actions">
                  <Tooltip title="管理">
                    <Button
                      type="text"
                      icon={<EditOutlined />}
                      onClick={() => navigate(`/knowledge/${kb.knowledge_id}`)}
                    />
                  </Tooltip>
                  <Popconfirm
                    title="删除知识库"
                    description="文档与分段将一并删除，确定？"
                    okText="删除"
                    okButtonProps={{ danger: true }}
                    onConfirm={() => deleteMutation.mutate(kb.knowledge_id)}
                  >
                    <Button type="text" danger icon={<DeleteOutlined />} />
                  </Popconfirm>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        title="创建知识库"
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
              format_type: 0, // M1 只支持文本型；表格/图片型在 M6
            })
          }
        >
          <Form.Item
            name="name"
            label="名称"
            rules={[{ required: true, message: '请输入名称' }]}
          >
            <Input placeholder="如：产品手册" />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea placeholder="一句话介绍用途（选填）" rows={2} />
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
    </>
  );
}

export default KnowledgeTab;
