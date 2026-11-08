import { useState } from 'react';
import { Button, Form, Input, Modal } from 'antd';
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { EmptyState } from '@/components/EmptyState';
import type { EvalDataset } from '@/service/eval';
import { formatTime } from '@/utils/format';

export interface DatasetFormValues {
  name: string;
  description?: string;
}

interface Props {
  datasets: EvalDataset[];
  activeId: string;
  /** 还没选智能体时给引导空态 */
  hasAgent: boolean;
  loading: boolean;
  saving: boolean;
  onSelect: (id: string) => void;
  onCreate: (values: DatasetFormValues) => void;
  onUpdate: (dataset: EvalDataset, values: DatasetFormValues) => void;
  onDelete: (dataset: EvalDataset) => void;
}

/**
 * 左列数据集卡片：选中态 + 行内编辑/删除 + 底部新建入口。
 * 弹窗与删除确认收在这里，index 只传读写回调。
 */
export function DatasetList({
  datasets,
  activeId,
  hasAgent,
  loading,
  saving,
  onSelect,
  onCreate,
  onUpdate,
  onDelete,
}: Props) {
  const [modal, setModal] = useState<{
    open: boolean;
    editing: EvalDataset | null;
  }>({
    open: false,
    editing: null,
  });
  const [form] = Form.useForm<DatasetFormValues>();

  const openCreate = () => {
    setModal({ open: true, editing: null });
    form.setFieldsValue({ name: '', description: '' });
  };

  const openEdit = (dataset: EvalDataset) => {
    setModal({ open: true, editing: dataset });
    form.setFieldsValue({
      name: dataset.name,
      description: dataset.description,
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {!hasAgent ? (
        <EmptyState description="先选择空间与智能体" padding={40} />
      ) : loading ? (
        <EmptyState description="加载中…" padding={40} />
      ) : datasets.length === 0 ? (
        <EmptyState description="还没有数据集" padding={40}>
          <Button
            size="small"
            type="primary"
            icon={<PlusOutlined />}
            onClick={openCreate}
          >
            新建数据集
          </Button>
        </EmptyState>
      ) : (
        <>
          {datasets.map((dataset) => {
            const active = dataset.id === activeId;
            return (
              <div
                key={dataset.id}
                className={`dataset-card${active ? ' active' : ''}`}
                onClick={() => onSelect(dataset.id)}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span className="dataset-card-name" title={dataset.name}>
                    {dataset.name}
                  </span>
                  <Button
                    type="text"
                    size="small"
                    icon={<EditOutlined style={{ fontSize: 12 }} />}
                    onClick={(e) => {
                      e.stopPropagation();
                      openEdit(dataset);
                    }}
                  />
                  <Button
                    type="text"
                    size="small"
                    danger
                    icon={<DeleteOutlined style={{ fontSize: 12 }} />}
                    onClick={(e) => {
                      e.stopPropagation();
                      Modal.confirm({
                        title: `删除数据集「${dataset.name}」？`,
                        content: '会连同其下用例一起软删。',
                        okText: '删除',
                        okButtonProps: { danger: true },
                        cancelText: '取消',
                        onOk: () => onDelete(dataset),
                      });
                    }}
                  />
                </div>
                <div className="dataset-card-meta">
                  {(dataset.case_count ?? 0) > 0
                    ? `${dataset.case_count} 个用例`
                    : '还没有用例'}
                  {' · '}
                  {formatTime(dataset.updated_at)}
                </div>
              </div>
            );
          })}
          <Button
            size="small"
            type="dashed"
            icon={<PlusOutlined />}
            onClick={openCreate}
            style={{ marginTop: 4 }}
          >
            新建数据集
          </Button>
        </>
      )}

      <Modal
        title={modal.editing ? '编辑数据集' : '新建数据集'}
        open={modal.open}
        onCancel={() => setModal({ open: false, editing: null })}
        footer={null}
        width={480}
        destroyOnHidden
      >
        <Form
          form={form}
          layout="vertical"
          initialValues={{ name: '', description: '' }}
          onFinish={(values) => {
            if (modal.editing) onUpdate(modal.editing, values);
            else onCreate(values);
          }}
        >
          <Form.Item
            name="name"
            label="数据集名称"
            rules={[{ required: true, message: '请填写数据集名称' }]}
          >
            <Input placeholder="如 退货问答回归集" maxLength={64} />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea rows={3} placeholder="这组用例覆盖什么场景" />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={saving}>
            {modal.editing ? '保存' : '创建'}
          </Button>
        </Form>
      </Modal>
    </div>
  );
}
