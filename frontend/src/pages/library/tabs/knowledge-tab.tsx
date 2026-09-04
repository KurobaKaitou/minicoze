import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App,
  Button,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Spin,
  Tag,
  Tooltip,
  InputNumber,
} from 'antd';
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { EmptyState } from '@/components/EmptyState';
import { knowledgeApi } from '@/service/knowledge';
import { useSpaceStore } from '@/stores/space';
import { formatTime } from '@/utils/format';

export function KnowledgeTab() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = App.useApp();
  const space = useSpaceStore((s) => s.currentSpace);
  const spaceId = space?.space_id ?? 1;

  const [createVisible, setCreateVisible] = useState(false);
  const { data: knowledges = [], isLoading } = useQuery({
    queryKey: ['knowledges', spaceId],
    queryFn: () => knowledgeApi.list(spaceId),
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
                    background: '#553c9a',
                  }}
                >
                  📚
                </div>
                <div className="bot-card-head">
                  <div className="bot-card-name">
                    <span className="bot-card-name-text">{kb.name}</span>
                    <Tag>{kb.type === 'text' ? '文本' : '表格'}</Tag>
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
                <span>
                  {kb.doc_count} 文档 · {kb.chunk_count} 分段
                </span>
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
              type: values.type ?? 'text',
              segment_config: {
                delimiter: values.delimiter ?? '',
                max_length: Number(values.max_length) || 60,
                overlap: Number(values.overlap) || 0,
              },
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
          <Form.Item name="type" label="类型" initialValue="text">
            <Select
              options={[
                { value: 'text', label: '文本（适合问答语料）' },
                { value: 'table', label: '表格（适合结构化数据）' },
              ]}
            />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea placeholder="一句话介绍用途（选填）" rows={2} />
          </Form.Item>
          <div className="form-grid-2">
            <Form.Item name="delimiter" label="分段分隔符（留空按长度）">
              <Input placeholder="如 问：" />
            </Form.Item>
            <Form.Item name="max_length" label="最大分段长度" initialValue={60}>
              <InputNumber min={20} max={500} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="overlap" label="分段重叠" initialValue={0}>
              <InputNumber min={0} max={100} style={{ width: '100%' }} />
            </Form.Item>
          </div>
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
