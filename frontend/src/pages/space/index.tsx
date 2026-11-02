import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App,
  Button,
  Form,
  Input,
  Modal,
  Select,
  Spin,
  Table,
} from 'antd';
import type { TableProps } from 'antd';
import { PageHeader } from '@/components/PageHeader';
import { StatusTag } from '@/components/StatusTag';
import { TableCard } from '@/components/TableCard';
import { spaceApi } from '@/service/space';
import { useSpaceStore } from '@/stores/space';
import { formatTime } from '@/utils/format';
import type { SpaceMember, StatusTone } from '@/service/types';

const ROLE_META: Record<SpaceMember['role'], { label: string; tone: StatusTone }> =
  {
    owner: { label: '所有者', tone: 'purple' },
    admin: { label: '管理员', tone: 'blue' },
    member: { label: '成员', tone: 'neutral' },
  };

/** 空间设置:成员管理(学习版仅展示与邀请,权限校验由后端做) */
export function SpacePage() {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const space = useSpaceStore((s) => s.currentSpace);
  // 空间未加载时不要兜底成 1 号：会去查别人的成员列表
  const spaceId = space?.space_id ?? 0;

  const { data: members = [], isLoading } = useQuery({
    queryKey: ['space-members', spaceId],
    queryFn: () => spaceApi.members(spaceId),
    enabled: !!spaceId,
  });

  const [inviteVisible, setInviteVisible] = useState(false);
  const inviteMutation = useMutation({
    mutationFn: spaceApi.invite,
    onSuccess: (m) => {
      queryClient.invalidateQueries({ queryKey: ['space-members'] });
      setInviteVisible(false);
      message.success(`已邀请 ${m.name} 加入空间`);
    },
    onError: (e) => message.error(e.message),
  });

  const columns: TableProps<SpaceMember>['columns'] = [
    { title: '成员', dataIndex: 'name', render: (v) => <b>{v}</b> },
    {
      title: '角色',
      dataIndex: 'role',
      width: 120,
      render: (r: SpaceMember['role']) => (
        <StatusTag tone={ROLE_META[r]?.tone ?? 'neutral'}>
          {ROLE_META[r]?.label ?? r}
        </StatusTag>
      ),
    },
    {
      title: '加入时间',
      dataIndex: 'joined_at',
      width: 160,
      render: formatTime,
    },
  ];

  return (
    <div className="page">
      <PageHeader
        title={`${space?.name ?? '空间'} · 成员管理`}
        subtitle="空间内资源(智能体/工作流/知识库等)对全部成员可见"
        extra={
          <Button type="primary" onClick={() => setInviteVisible(true)}>
            邀请成员
          </Button>
        }
      />

      <TableCard>
        {isLoading ? (
          <div className="page-loading">
            <Spin />
          </div>
        ) : (
          <Table
            columns={columns}
            dataSource={members}
            rowKey="user_id"
            pagination={false}
          />
        )}
      </TableCard>

      <Modal
        title="邀请成员"
        open={inviteVisible}
        onCancel={() => setInviteVisible(false)}
        footer={null}
        destroyOnHidden
      >
        <Form
          layout="vertical"
          requiredMark={false}
          onFinish={(values) =>
            inviteMutation.mutate({
              space_id: spaceId,
              email: values.email,
              role: values.role ?? 'member',
            })
          }
        >
          <Form.Item
            name="email"
            label="邮箱"
            rules={[{ required: true, message: '请输入邮箱' }]}
          >
            <Input placeholder="被邀请人的注册邮箱" />
          </Form.Item>
          <Form.Item name="role" label="角色" initialValue="member">
            <Select
              options={[
                { value: 'member', label: '成员' },
                { value: 'admin', label: '管理员' },
              ]}
            />
          </Form.Item>
          <Button
            type="primary"
            htmlType="submit"
            block
            loading={inviteMutation.isPending}
          >
            发送邀请
          </Button>
        </Form>
      </Modal>
    </div>
  );
}

export default SpacePage;
