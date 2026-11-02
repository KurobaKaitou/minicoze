import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App,
  Button,
  Checkbox,
  Empty,
  Flex,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Spin,
  Table,
} from 'antd';
import type { TableProps } from 'antd';
import {
  ArrowLeftOutlined,
  DeleteOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import { EmptyState } from '@/components/EmptyState';
import { Fact, FactBar } from '@/components/FactBar';
import { PageHeader } from '@/components/PageHeader';
import { StatusTag } from '@/components/StatusTag';
import { databaseApi } from '@/service/database';
import type { DatabaseTable } from '@/service/types';
import { formatTime } from '@/utils/format';
import './database.css';

export function DatabaseDetailPage() {
  const { databaseId } = useParams();
  const queryClient = useQueryClient();
  const { message } = App.useApp();

  const tableQuery = useQuery({
    queryKey: ['database', databaseId],
    queryFn: () => databaseApi.detail(Number(databaseId)),
    enabled: !!databaseId,
    retry: false,
  });

  const [fieldsModal, setFieldsModal] = useState(false);
  const [rowModal, setRowModal] = useState<'insert' | { index: number } | null>(
    null,
  );

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['database'] });
    queryClient.invalidateQueries({ queryKey: ['databases'] });
  };
  const mockMutation = useMutation({
    mutationFn: databaseApi.mockRows,
    onSuccess: () => {
      invalidate();
      message.success('已生成 3 行模拟数据');
    },
    onError: (e) => message.error(e.message),
  });

  if (tableQuery.isLoading) {
    return (
      <div className="page-loading">
        <Spin size="large" />
      </div>
    );
  }
  if (tableQuery.isError || !tableQuery.data) {
    return (
      <div className="placeholder-wrap">
        <Empty description="数据表不存在">
          <Link to="/library">
            <Button type="primary">返回资源库</Button>
          </Link>
        </Empty>
      </div>
    );
  }

  const table = tableQuery.data;

  // antd 的 render 第三参是「当前页内下标」（pageSize=20 时第 2 页又从 0 开始），
  // 后端 row_index 要的却是整表行号 —— 用对象身份回查 table.rows 才不会错位。
  const rowIndexOf = (row: Record<string, unknown>) => table.rows.indexOf(row);

  const columns: TableProps<Record<string, unknown>>['columns'] = [
    // 行号：行是按 row_index 寻址的，给它一个可见编号，编辑/删除时对得上
    {
      title: '',
      width: 52,
      render: (_, row) => (
        <span className="db-row-no">
          #{rowIndexOf(row as Record<string, unknown>) + 1}
        </span>
      ),
    },
    ...table.fields.map((f) => ({
      // 列头分两级：字段名是主体，类型是注解（所以字号与颜色都弱一档）
      title: (
        <span className="db-col-head">
          <span className="db-col-name" title={f.name}>
            {f.name}
          </span>
          <span className="db-col-type">
            {f.type}
            {f.required ? ' · 必填' : ''}
          </span>
        </span>
      ),
      dataIndex: f.name,
      render: (v: unknown) => (v === undefined || v === null ? '-' : String(v)),
    })),
    {
      title: '',
      width: 110,
      render: (_, row) => {
        const rowIndex = rowIndexOf(row as Record<string, unknown>);
        return (
          <div className="db-row-actions">
            <Button
              size="small"
              type="text"
              onClick={() => setRowModal({ index: rowIndex })}
            >
              编辑
            </Button>
            <Popconfirm
              title="删除该行"
              okText="删除"
              okButtonProps={{ danger: true }}
              onConfirm={() => {
                databaseApi
                  .deleteRow({
                    database_id: table.database_id,
                    row_index: rowIndex,
                  })
                  .then(() => {
                    invalidate();
                    message.success('已删除');
                  })
                  .catch((e: Error) => message.error(e.message));
              }}
            >
              <Button size="small" type="text" danger icon={<DeleteOutlined />} />
            </Popconfirm>
          </div>
        );
      },
    },
  ];

  return (
    <div className="page">
      <PageHeader
        title={
          <>
            <Link to="/library" className="page-back" title="返回资源库">
              <ArrowLeftOutlined />
            </Link>
            {table.name}
          </>
        }
        subtitle={table.description || '暂无描述'}
        extra={
          <>
            <Button onClick={() => setFieldsModal(true)}>管理字段</Button>
            <Button
              loading={mockMutation.isPending}
              onClick={() => mockMutation.mutate(Number(databaseId))}
            >
              生成模拟数据
            </Button>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => setRowModal('insert')}
            >
              添加记录
            </Button>
          </>
        }
      />

      {/* 目录级信息进数据条：字段 / 记录 / 创建 / 更新 */}
      <FactBar>
        <Fact label="字段" value={table.fields.length} />
        <Fact label="记录" value={table.rows.length} />
        <Fact label="创建于" value={formatTime(table.created_at)} />
        <Fact label="更新于" value={formatTime(table.updated_at)} />
      </FactBar>

      <div className="table-card">
        <Table
          columns={columns}
          dataSource={table.rows}
                rowKey={(row) => String(rowIndexOf(row as Record<string, unknown>))}
          pagination={{
            pageSize: 20,
            size: 'small',
            showSizeChanger: false,
            hideOnSinglePage: true,
          }}
          locale={{
            emptyText: (
              <EmptyState description="还没有记录。字段定义定好后，加第一行数据。">
                <div className="db-empty-actions">
                  <Button onClick={() => setFieldsModal(true)}>管理字段</Button>
                  <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    onClick={() => setRowModal('insert')}
                  >
                    添加记录
                  </Button>
                </div>
              </EmptyState>
            ),
          }}
        />
      </div>

      <FieldsModal
        open={fieldsModal}
        table={table}
        onClose={() => setFieldsModal(false)}
        onSaved={() => {
          setFieldsModal(false);
          invalidate();
          message.success('字段已更新');
        }}
      />

      <RowModal
        open={rowModal !== null}
        table={table}
        editingRow={
          rowModal === 'insert'
            ? null
            : rowModal && typeof rowModal === 'object'
              ? rowModal.index
              : null
        }
        onClose={() => setRowModal(null)}
        onSaved={(action) => {
          setRowModal(null);
          invalidate();
          message.success(action === 'insert' ? '记录已添加' : '记录已更新');
        }}
      />
    </div>
  );
}

/** 字段管理弹窗 */
function FieldsModal({
  open,
  table,
  onClose,
  onSaved,
}: {
  open: boolean;
  table: DatabaseTable;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm<{ fields: DatabaseTable['fields'] }>();

  const mutation = useMutation({
    mutationFn: databaseApi.updateFields,
    onSuccess: onSaved,
    onError: (e) => message.error(e.message),
  });

  return (
    <Modal
      title="管理字段"
      open={open}
      onCancel={onClose}
      footer={null}
      destroyOnHidden
      width={640}
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={{ fields: table.fields }}
        onFinish={(values) =>
          mutation.mutate({
            database_id: table.database_id,
            fields: values.fields,
          })
        }
      >
        <Form.List name="fields">
          {(fields, { add, remove }) => (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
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
                    style={{ marginBottom: 0 }}
                  >
                    <Checkbox style={{ fontSize: 12 }}>必填</Checkbox>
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
        <Button
          type="primary"
          htmlType="submit"
          block
          style={{ marginTop: 16 }}
          loading={mutation.isPending}
        >
          保存字段
        </Button>
      </Form>
    </Modal>
  );
}

/** 记录新增/编辑弹窗（按字段动态渲染） */
function RowModal({
  open,
  table,
  editingRow,
  onClose,
  onSaved,
}: {
  open: boolean;
  table: DatabaseTable;
  editingRow: number | null;
  onClose: () => void;
  onSaved: (action: 'insert' | 'update') => void;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const isEdit = editingRow !== null;
  const initialValues = isEdit ? (table.rows[editingRow] ?? {}) : {};

  const save = async (values: Record<string, unknown>) => {
    const row: Record<string, unknown> = {};
    for (const f of table.fields) {
      const raw = values[f.name];
      row[f.name] =
        f.type === 'integer' || f.type === 'number'
          ? raw === undefined || raw === null || raw === ''
            ? undefined
            : Number(raw)
          : f.type === 'boolean'
            ? Boolean(raw)
            : raw;
    }
    try {
      if (isEdit) {
        await databaseApi.updateRow({
          database_id: table.database_id,
          row_index: editingRow ?? 0,
          row,
        });
        onSaved('update');
      } else {
        await databaseApi.insertRow({ database_id: table.database_id, row });
        onSaved('insert');
      }
      form.resetFields();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '保存失败');
    }
  };

  return (
    <Modal
      title={isEdit ? '编辑记录' : '添加记录'}
      open={open}
      onCancel={() => {
        onClose();
        form.resetFields();
      }}
      footer={null}
      destroyOnHidden
    >
      <Form
        key={editingRow ?? 'insert'}
        form={form}
        layout="vertical"
        initialValues={initialValues}
        onFinish={save}
      >
        {table.fields.map((f) => (
          <Form.Item
            key={f.name}
            name={f.name}
            label={
              <Flex gap={6}>
                {f.name} <StatusTag tone="neutral">{f.type}</StatusTag>
                {f.description && (
                  <span className="text-tertiary" style={{ fontWeight: 400 }}>
                    {f.description}
                  </span>
                )}
              </Flex>
            }
            rules={
              f.required ? [{ required: true, message: `${f.name} 必填` }] : []
            }
            valuePropName={f.type === 'boolean' ? 'checked' : 'value'}
          >
            {f.type === 'boolean' ? (
              <Checkbox />
            ) : f.type === 'integer' || f.type === 'number' ? (
              <Input type="number" />
            ) : (
              <Input
                placeholder={f.type === 'time' ? '如 2026-09-03' : undefined}
              />
            )}
          </Form.Item>
        ))}
        <Button type="primary" htmlType="submit" block>
          {isEdit ? '保存' : '添加'}
        </Button>
      </Form>
    </Modal>
  );
}

export default DatabaseDetailPage;
