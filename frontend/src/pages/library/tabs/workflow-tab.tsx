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
  Spin,
  Tooltip,
} from 'antd';
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { EmptyState } from '@/components/EmptyState';
import { StatusTag } from '@/components/StatusTag';
import { seedCanvasDoc, wfStatusOf, workflowApi } from '@/service/workflow';
import type { WorkflowMeta } from '@/service/workflow';
import { useSpaceStore } from '@/stores/space';
import { formatTime } from '@/utils/format';

export function WorkflowList() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = App.useApp();
  const space = useSpaceStore((s) => s.currentSpace);

  const [createVisible, setCreateVisible] = useState(false);
  // 空间还没加载出来时不要兜底成 1 号：那会把工作流建/查到别人的空间里。
  // space_id 是雪花 ID（i64 的字符串形态），必须 String() 归一，严禁 Number()
  const spaceId = space ? String(space.space_id) : '';

  // M1a 契约：list 是分页壳 { items, total }，不再携带画布
  const { data: listData, isLoading } = useQuery({
    queryKey: ['workflows', spaceId],
    queryFn: () => workflowApi.list(spaceId),
    enabled: !!spaceId,
  });
  const workflows = listData?.items ?? [];

  const createMutation = useMutation({
    // 后端 create 落的是空 {} 画布且 start/end 面板造不出来：创建后立刻种一份
    // start→end 的最小画布（首个 commit），否则编排页永远缺端点、试运行必被拦
    mutationFn: async (values: {
      space_id: string;
      name: string;
      description?: string;
    }) => {
      const wf = await workflowApi.create(values);
      await workflowApi.saveDraft({
        workflow_id: wf.id,
        schema_json: seedCanvasDoc(),
      });
      return wf;
    },
    onSuccess: (wf) => {
      queryClient.invalidateQueries({ queryKey: ['workflows'] });
      setCreateVisible(false);
      message.success('创建成功，开始编排你的工作流吧');
      navigate(`/workflow/${wf.id}`);
    },
    onError: (e) => message.error(e.message),
  });

  const publishMutation = useMutation({
    mutationFn: (id: string) => workflowApi.publish({ workflow_id: id }),
    onSuccess: ({ version }) => {
      queryClient.invalidateQueries({ queryKey: ['workflows'] });
      message.success(`已发布 ${version.version}，可在智能体技能中挂载`);
    },
    onError: (e) => message.error(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => workflowApi.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['workflows'] });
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
          共 {workflows.length} 个工作流
        </span>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          disabled={!spaceId}
          onClick={() => setCreateVisible(true)}
        >
          创建工作流
        </Button>
      </div>

      {workflows.length === 0 ? (
        <EmptyState description="还没有工作流，创建第一个开始流程编排">
          <Button
            type="primary"
            icon={<PlusOutlined />}
            disabled={!spaceId}
            onClick={() => setCreateVisible(true)}
          >
            创建工作流
          </Button>
        </EmptyState>
      ) : (
        <div className="bot-grid">
          {workflows.map((wf) => (
            <WorkflowCard
              key={wf.id}
              wf={wf}
              onOpen={() => navigate(`/workflow/${wf.id}`)}
              onPublish={() => publishMutation.mutate(wf.id)}
              onDelete={() => deleteMutation.mutate(wf.id)}
              publishing={publishMutation.isPending}
            />
          ))}
        </div>
      )}

      <Modal
        title="创建工作流"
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
            <Input placeholder="给工作流起个名字" />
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
    </>
  );
}

function WorkflowCard({
  wf,
  onOpen,
  onPublish,
  onDelete,
  publishing,
}: {
  wf: WorkflowMeta;
  onOpen: () => void;
  onPublish: () => void;
  onDelete: () => void;
  publishing: boolean;
}) {
  // M1a 列表不再返回画布：节点/连线计数没了，卡脚改显版本信息
  const status = wfStatusOf(wf);

  return (
    <div className="bot-card" onClick={onOpen}>
      <div className="bot-card-top">
        <div
          className="bot-card-emoji"
          style={{
            background: 'var(--mc-blue-bg)',
          }}
        >
          🧩
        </div>
        <div className="bot-card-head">
          <div className="bot-card-name">
            <span className="bot-card-name-text" title={wf.name}>
              {wf.name}
            </span>
            <StatusTag tone={status === 'published' ? 'success' : 'warning'}>
              {status === 'published' ? '已发布' : '草稿'}
            </StatusTag>
          </div>
          <div className="bot-card-time">
            更新于 {formatTime(wf.updated_at)}
          </div>
        </div>
      </div>

      <div className="bot-card-desc">
        {wf.description || '暂无描述，点击进入画布编排它'}
      </div>

      <div className="bot-card-foot" onClick={(e) => e.stopPropagation()}>
        <span>
          {status === 'published'
            ? `最新版本 ${wf.latest_version}`
            : '尚未发布'}
        </span>
        <div className="bot-card-actions">
          <Tooltip title="编辑">
            <Button type="text" icon={<EditOutlined />} onClick={onOpen} />
          </Tooltip>
          {status === 'draft' && (
            <Popconfirm title="发布工作流" okText="发布" onConfirm={onPublish}>
              <Button type="text" size="small" loading={publishing}>
                发布
              </Button>
            </Popconfirm>
          )}
          <Popconfirm
            title="删除工作流"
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

export default WorkflowList;
