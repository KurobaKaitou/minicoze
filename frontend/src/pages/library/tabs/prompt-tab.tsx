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
  Typography,
} from 'antd';
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { EmptyState } from '@/components/EmptyState';
import { promptApi } from '@/service/prompt';
import { useSpaceStore } from '@/stores/space';
import { formatTime } from '@/utils/format';
import type { Prompt } from '@/service/types';

export function PromptTab() {
  const queryClient = useQueryClient();
  const { message } = App.useApp();
  const space = useSpaceStore((s) => s.currentSpace);
  // 空间没加载出来时不要兜底成 1 号：那会把提示词建/查到别人的空间里
  const spaceId = space ? String(space.space_id) : '';

  const [editing, setEditing] = useState<Prompt | 'new' | null>(null);
  const { data: prompts = [], isLoading } = useQuery({
    queryKey: ['prompts', spaceId],
    queryFn: () => promptApi.list(spaceId),
    enabled: !!spaceId,
  });

  const createMutation = useMutation({
    mutationFn: promptApi.create,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['prompts'] });
      setEditing(null);
      message.success('提示词已创建');
    },
    onError: (e) => message.error(e.message),
  });

  const updateMutation = useMutation({
    mutationFn: promptApi.update,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['prompts'] });
      setEditing(null);
      message.success('已保存');
    },
    onError: (e) => message.error(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => promptApi.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['prompts'] });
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
          共 {prompts.length} 条提示词
        </span>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={() => setEditing('new')}
        >
          创建提示词
        </Button>
      </div>

      {prompts.length === 0 ? (
        <EmptyState description="还没有提示词，沉淀常用 Prompt 供智能体引用">
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => setEditing('new')}
          >
            创建提示词
          </Button>
        </EmptyState>
      ) : (
        <div className="bot-grid">
          {prompts.map((p) => (
            <div key={p.prompt_id} className="bot-card">
              <div className="bot-card-top">
                <div
                  className="bot-card-emoji"
                  style={{
                    background: 'var(--mc-primary-bg)',
                  }}
                >
                  ✨
                </div>
                <div className="bot-card-head">
                  <div className="bot-card-name">
                    <span className="bot-card-name-text" title={p.name}>
                      {p.name}
                    </span>
                  </div>
                  <div className="bot-card-time">
                    更新于 {formatTime(p.updated_at)}
                  </div>
                </div>
              </div>
              <div className="bot-card-desc">{p.description || p.content}</div>
              <div className="bot-card-foot">
                <span>{p.content.length} 字</span>
                <div className="bot-card-actions">
                  <Button
                    type="text"
                    icon={<EditOutlined />}
                    onClick={() => setEditing(p)}
                  />
                  <Popconfirm
                    title="删除提示词"
                    okText="删除"
                    okButtonProps={{ danger: true }}
                    onConfirm={() => deleteMutation.mutate(p.prompt_id)}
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
        title={editing === 'new' ? '创建提示词' : '编辑提示词'}
        open={!!editing}
        onCancel={() => setEditing(null)}
        footer={null}
        destroyOnHidden
      >
        <Form
          layout="vertical"
          requiredMark={false}
          initialValues={
            editing && editing !== 'new'
              ? {
                  name: editing.name,
                  description: editing.description,
                  content: editing.content,
                }
              : undefined
          }
          onFinish={(values) => {
            if (editing === 'new') {
              createMutation.mutate({ space_id: spaceId, ...values });
            } else if (editing) {
              updateMutation.mutate({
                prompt_id: editing.prompt_id,
                ...values,
              });
            }
          }}
        >
          <Form.Item
            name="name"
            label="名称"
            rules={[{ required: true, message: '请输入名称' }]}
          >
            <Input placeholder="如：客服助手" />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input placeholder="一句话介绍（选填）" />
          </Form.Item>
          <Form.Item
            name="content"
            label="内容"
            rules={[{ required: true, message: '请输入提示词内容' }]}
          >
            <Input.TextArea
              rows={8}
              placeholder="你是……（支持 Markdown 与 {{变量}}）"
            />
          </Form.Item>
          <Button
            type="primary"
            htmlType="submit"
            block
            loading={createMutation.isPending || updateMutation.isPending}
          >
            保存
          </Button>
        </Form>
        <Typography.Paragraph
          type="secondary"
          style={{ fontSize: 12, marginTop: 10, marginBottom: 0 }}
        >
          提示词可在智能体编排页「人设与回复逻辑」中一键引用。
        </Typography.Paragraph>
      </Modal>
    </>
  );
}

export default PromptTab;
