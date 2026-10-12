import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App,
  Button,
  Empty,
  Flex,
  Form,
  Input,
  Modal,
  Popconfirm,
  Spin,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
  Upload,
} from 'antd';
import type { TableProps } from 'antd';
import {
  ArrowLeftOutlined,
  DeleteOutlined,
  InboxOutlined,
  SearchOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { PageHeader } from '@/components/PageHeader';
import { DOC_STATUS_TEXT, knowledgeApi } from '@/service/knowledge';
import { formatTime } from '@/utils/format';
import type { DocumentInfo } from '@/service/types';

const PAGE_SIZE = 20;

/** 字节数 → 人类可读（后端 size 是 number，不再是 mock 时代那种 "1.2MB" 字符串） */
function formatBytes(n: number): string {
  if (!n) return '-';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function KnowledgeDetailPage() {
  const { knowledgeId } = useParams();
  const kid = Number(knowledgeId);
  const queryClient = useQueryClient();
  const { message } = App.useApp();

  const [page, setPage] = useState(1);
  const [uploadVisible, setUploadVisible] = useState(false);

  const kbQuery = useQuery({
    queryKey: ['knowledge', kid],
    queryFn: () => knowledgeApi.detail(kid),
    enabled: !!kid,
    retry: false,
  });

  const docsQuery = useQuery({
    queryKey: ['knowledge-docs', kid, page],
    queryFn: () => knowledgeApi.docs(kid, { page, size: PAGE_SIZE }),
    enabled: !!kid,
  });

  const removeDocMutation = useMutation({
    mutationFn: (documentId: number) => knowledgeApi.removeDoc(documentId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['knowledge-docs'] });
      message.success('文档已删除');
    },
    onError: (e) => message.error(e.message),
  });

  if (kbQuery.isLoading) {
    return (
      <div className="page-loading">
        <Spin size="large" />
      </div>
    );
  }
  if (kbQuery.isError || !kbQuery.data) {
    return (
      <div className="placeholder-wrap">
        <Empty description="知识库不存在">
          <Link to="/library">
            <Button type="primary">返回资源库</Button>
          </Link>
        </Empty>
      </div>
    );
  }

  const kb = kbQuery.data;
  const docs = docsQuery.data?.items ?? [];
  const total = docsQuery.data?.total ?? 0;

  const columns: TableProps<DocumentInfo>['columns'] = [
    { title: '文档', dataIndex: 'name', render: (v: string) => <b>{v}</b> },
    { title: '切片数', dataIndex: 'slice_count', width: 90 },
    { title: '大小', dataIndex: 'size', width: 100, render: formatBytes },
    {
      title: '状态',
      dataIndex: 'status',
      width: 110,
      render: (s: DocumentInfo['status'], row) => (
        <Tooltip title={s === 9 ? row.fail_reason : undefined}>
          <Tag color={DOC_STATUS_TEXT[s]?.color}>{DOC_STATUS_TEXT[s]?.label ?? s}</Tag>
        </Tooltip>
      ),
    },
    {
      title: '上传时间',
      dataIndex: 'created_at',
      width: 160,
      render: formatTime,
    },
    {
      title: '操作',
      width: 90,
      render: (_, row) => (
        <Popconfirm
          title="删除文档"
          description="切片将一并删除"
          okText="删除"
          okButtonProps={{ danger: true }}
          onConfirm={() => removeDocMutation.mutate(row.document_id)}
        >
          <Button type="text" danger size="small" icon={<DeleteOutlined />} />
        </Popconfirm>
      ),
    },
  ];

  return (
    <div className="page">
      <PageHeader
        title={
          <>
            <Link to="/library" className="wf-header-back" style={{ marginRight: 10 }}>
              <ArrowLeftOutlined />
            </Link>
            {kb.name}
          </>
        }
        subtitle={`${kb.description || '暂无描述'} · 共 ${total} 个文档`}
        extra={
          <>
            {/* 检索接口在 M3（Milvus + ES 接入后）才开放，这里先如实置灰 */}
            <Tooltip title="M3 接入检索后开放">
              <Button icon={<SearchOutlined />} disabled>
                检索测试
              </Button>
            </Tooltip>
            <Button
              type="primary"
              icon={<UploadOutlined />}
              onClick={() => setUploadVisible(true)}
            >
              添加文档
            </Button>
          </>
        }
      />

      <div className="table-card">
        <Table
          columns={columns}
          dataSource={docs}
          rowKey="document_id"
          loading={docsQuery.isLoading}
          expandable={{
            expandedRowRender: (doc) => <SliceList documentId={doc.document_id} />,
          }}
          pagination={{
            current: page,
            pageSize: PAGE_SIZE,
            total,
            showSizeChanger: false,
            onChange: setPage,
          }}
          locale={{
            emptyText: <Empty description="还没有文档，点击右上角添加" />,
          }}
        />
      </div>

      <AddDocumentModal
        open={uploadVisible}
        knowledgeId={kid}
        onClose={() => setUploadVisible(false)}
        onDone={() => {
          setUploadVisible(false);
          setPage(1);
          queryClient.invalidateQueries({ queryKey: ['knowledge-docs'] });
        }}
      />
    </div>
  );
}

/** 添加文档：两种模式（粘贴文本 / 上传文件），对应后端的两条 source 路径 */
function AddDocumentModal({
  open,
  knowledgeId,
  onClose,
  onDone,
}: {
  open: boolean;
  knowledgeId: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const { message } = App.useApp();

  // 模式一：粘贴文本 → 后端写入对象存储并建文档（source_type = 2 自定义文本）
  const textMutation = useMutation({
    mutationFn: (v: { name: string; content: string }) =>
      knowledgeApi.createDoc({
        knowledge_id: knowledgeId,
        name: v.name,
        file_extension: 'txt',
        source_type: 2,
        source: { custom_content: v.content },
      }),
    onSuccess: () => {
      message.success('已创建，索引流程将在 M2 接入后自动推进');
      onDone();
    },
    onError: (e) => message.error(e.message),
  });

  // 模式二：上传文件 → 两段式（先 uploadFile 拿 uri，再 createDoc）
  const fileMutation = useMutation({
    mutationFn: async (v: { file: File; name?: string }) => {
      const uploaded = await knowledgeApi.uploadFile(knowledgeId, v.file);
      return knowledgeApi.createDoc({
        knowledge_id: knowledgeId,
        name: v.name?.trim() || v.file.name,
        file_extension: uploaded.file_extension,
        source_type: 0,
        source: { uri: uploaded.uri },
      });
    },
    onSuccess: () => {
      message.success('上传成功，索引流程将在 M2 接入后自动推进');
      onDone();
    },
    onError: (e) => message.error(e.message),
  });

  return (
    <Modal title="添加文档" open={open} onCancel={onClose} footer={null} destroyOnHidden>
      <Tabs
        items={[
          {
            key: 'text',
            label: '粘贴文本',
            children: (
              <Form
                layout="vertical"
                requiredMark={false}
                onFinish={(v) => textMutation.mutate({ name: v.name, content: v.content })}
              >
                <Form.Item
                  name="name"
                  label="文档名"
                  rules={[{ required: true, message: '请输入文档名' }]}
                >
                  <Input placeholder="如：产品手册" />
                </Form.Item>
                <Form.Item
                  name="content"
                  label="文本内容"
                  rules={[{ required: true, message: '请输入文本内容' }]}
                >
                  <Input.TextArea rows={9} placeholder="粘贴文档全文" />
                </Form.Item>
                <Button
                  type="primary"
                  htmlType="submit"
                  block
                  loading={textMutation.isPending}
                >
                  创建
                </Button>
              </Form>
            ),
          },
          {
            key: 'file',
            label: '上传文件',
            children: (
              <Form
                layout="vertical"
                requiredMark={false}
                onFinish={(v) => {
                  const file = v.file?.[0]?.originFileObj as File | undefined;
                  if (!file) {
                    message.warning('请先选择文件');
                    return;
                  }
                  fileMutation.mutate({ file, name: v.name });
                }}
              >
                <Form.Item
                  name="file"
                  valuePropName="fileList"
                  getValueFromEvent={(e) => (Array.isArray(e) ? e : e?.fileList)}
                  rules={[{ required: true, message: '请选择文件' }]}
                >
                  <Upload.Dragger beforeUpload={() => false} maxCount={1}>
                    <p className="ant-upload-drag-icon">
                      <InboxOutlined />
                    </p>
                    <p className="ant-upload-text">点击或拖拽文件到此处</p>
                    <p className="ant-upload-hint">支持 .md / .txt / .csv / .json（PDF 在 M6）</p>
                  </Upload.Dragger>
                </Form.Item>
                <Form.Item name="name" label="文档名（留空则用文件名）">
                  <Input placeholder="选填" />
                </Form.Item>
                <Button
                  type="primary"
                  htmlType="submit"
                  block
                  loading={fileMutation.isPending}
                >
                  上传
                </Button>
              </Form>
            ),
          },
        ]}
      />
    </Modal>
  );
}

/**
 * 切片列表（只读）。
 * M1 表是空的（切片由 M2 的异步解析流程生成），所以这里最主要的状态是空态；
 * 切片启停（status 改 2）在 M5 补齐接口后再加按钮。
 */
function SliceList({ documentId }: { documentId: number }) {
  const { data, isLoading } = useQuery({
    queryKey: ['knowledge-slices', documentId],
    queryFn: () => knowledgeApi.slices(documentId, { page: 1, size: 50 }),
  });

  if (isLoading) return <Spin />;

  const items = data?.items ?? [];
  if (items.length === 0) {
    return (
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description="暂无切片（M2 接入解析与切片后生成）"
      />
    );
  }

  return (
    <div style={{ padding: '4px 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
      {items.map((s) => (
        <Flex key={s.slice_id} align="flex-start" gap={12}>
          <Typography.Paragraph
            type="secondary"
            style={{ flex: 1, margin: 0, fontSize: 12 }}
            ellipsis={{ rows: 2, expandable: true, symbol: '展开' }}
          >
            {s.content}
          </Typography.Paragraph>
          {s.heading_path ? <Tag style={{ flexShrink: 0 }}>{s.heading_path}</Tag> : null}
          <Tag style={{ flexShrink: 0 }}>#{s.slice_id}</Tag>
        </Flex>
      ))}
    </div>
  );
}

export default KnowledgeDetailPage;
