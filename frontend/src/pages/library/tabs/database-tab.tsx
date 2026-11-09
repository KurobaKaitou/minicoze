import { useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App,
  Button,
  Checkbox,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Spin,
  Tooltip,
} from 'antd';
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { EmptyState } from '@/components/EmptyState';
import { StatusTag } from '@/components/StatusTag';
import { databaseApi } from '@/service/database';
import { useSpaceStore } from '@/stores/space';
import { formatTime } from '@/utils/format';

export function DatabaseTab() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = App.useApp();
  const space = useSpaceStore((s) => s.currentSpace);
  // 空间没加载出来时不要兜底成 1 号：那会把数据表建/查到别人的空间里
  const spaceId = space ? String(space.space_id) : '';

  const [createVisible, setCreateVisible] = useState(false);
  const { data: tables = [], isLoading } = useQuery({
    queryKey: ['databases', spaceId],
    queryFn: () => databaseApi.list(spaceId),
    enabled: !!spaceId,
  });

  const createMutation = useMutation({
    mutationFn: databaseApi.create,
    onSuccess: (t) => {
      queryClient.invalidateQueries({ queryKey: ['databases'] });
      setCreateVisible(false);
      message.success('数据表已创建，去添加记录吧');
      navigate(`/database/${t.database_id}`);
    },
    onError: (e) => message.error(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => databaseApi.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['databases'] });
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
          共 {tables.length} 张数据表
        </span>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={() => setCreateVisible(true)}
        >
          创建数据表
        </Button>
      </div>

      {tables.length === 0 ? (
        <EmptyState description="还没有数据表，创建后智能体即可查询结构化数据">
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => setCreateVisible(true)}
          >
            创建数据表
          </Button>
        </EmptyState>
      ) : (
        <div className="bot-grid">
          {tables.map((t) => (
            <div
              key={t.database_id}
              className="bot-card"
              onClick={() => navigate(`/database/${t.database_id}`)}
            >
              <div className="bot-card-top">
                <div
                  className="bot-card-emoji"
                  style={{
                    background: 'var(--mc-success-bg)',
                  }}
                >
                  🗄️
                </div>
                <div className="bot-card-head">
                  <div className="bot-card-name">
                    <span className="bot-card-name-text" title={t.name}>
                      {t.name}
                    </span>
                    <StatusTag tone="neutral">{t.fields.length} 字段</StatusTag>
                  </div>
                  <div className="bot-card-time">
                    更新于 {formatTime(t.updated_at)}
                  </div>
                </div>
              </div>
              <div className="bot-card-desc">{t.description || '暂无描述'}</div>
              <div
                className="bot-card-foot"
                onClick={(e) => e.stopPropagation()}
              >
                <span>{t.rows.length} 行记录</span>
                <div className="bot-card-actions">
                  <Tooltip title="管理">
                    <Button
                      type="text"
                      icon={<EditOutlined />}
                      onClick={() => navigate(`/database/${t.database_id}`)}
                    />
                  </Tooltip>
                  <Popconfirm
                    title="删除数据表"
                    okText="删除"
                    okButtonProps={{ danger: true }}
                    onConfirm={() => deleteMutation.mutate(t.database_id)}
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
        title="创建数据表"
        open={createVisible}
        onCancel={() => setCreateVisible(false)}
        footer={null}
        destroyOnHidden
        width={640}
      >
        <Form
          layout="vertical"
          requiredMark={false}
          onFinish={(values) =>
            createMutation.mutate({
              space_id: spaceId,
              name: values.name,
              description: values.description ?? '',
              fields: values.fields,
            })
          }
          initialValues={{
            fields: [
              { name: '', type: 'string', description: '', required: true },
            ],
          }}
        >
          <Form.Item
            name="name"
            label="表名"
            rules={[{ required: true, message: '请输入表名' }]}
          >
            <Input placeholder="如：客户信息表" />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input placeholder="一句话介绍（选填）" />
          </Form.Item>
          <Form.Item label="字段定义" required>
            <Form.List name="fields">
              {(fields, { add, remove }) => (
                <div
                  style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
                >
                  {fields.map((field) => (
                    <div
                      key={field.key}
                      className="mc-kv-row"
                      style={{ alignItems: 'flex-end' }}
                    >
                      <Form.Item
                        name={[field.name, 'name']}
                        rules={[{ required: true, message: '必填' }]}
                        style={{ flex: 1, marginBottom: 0 }}
                      >
                        <Input size="small" placeholder="字段名" />
                      </Form.Item>
                      <Form.Item
                        name={[field.name, 'type']}
                        initialValue="string"
                        style={{ width: 120, marginBottom: 0 }}
                      >
                        <Select
                          size="small"
                          options={[
                            { value: 'string', label: 'string' },
                            { value: 'integer', label: 'integer' },
                            { value: 'number', label: 'number' },
                            { value: 'boolean', label: 'boolean' },
                            { value: 'time', label: 'time' },
                          ]}
                        />
                      </Form.Item>
                      <Form.Item
                        name={[field.name, 'description']}
                        style={{ flex: 1.4, marginBottom: 0 }}
                      >
                        <Input size="small" placeholder="描述" />
                      </Form.Item>
                      <Form.Item
                        name={[field.name, 'required']}
                        valuePropName="checked"
                        initialValue={false}
                        style={{ marginBottom: 0 }}
                      >
                        <Checkbox
                          style={{ fontSize: 12, whiteSpace: 'nowrap' }}
                        >
                          必填
                        </Checkbox>
                      </Form.Item>
                      <Button
                        size="small"
                        type="text"
                        danger
                        icon={<DeleteOutlined />}
                        disabled={fields.length <= 1}
                        onClick={() => remove(field.name)}
                      />
                    </div>
                  ))}
                  <Button
                    size="small"
                    type="dashed"
                    block
                    icon={<PlusOutlined />}
                    onClick={() => add()}
                  >
                    添加字段
                  </Button>
                </div>
              )}
            </Form.List>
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

/** 「必填」勾选框（带文字） */

export default DatabaseTab;
