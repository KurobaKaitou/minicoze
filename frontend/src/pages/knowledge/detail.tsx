import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App,
  Button,
  Drawer,
  Empty,
  Flex,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Spin,
  Table,
  Tag,
  Typography,
} from 'antd';
import type { TableProps } from 'antd';
import {
  ArrowLeftOutlined,
  DeleteOutlined,
  SearchOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { PageHeader } from '@/components/PageHeader';
import { knowledgeApi } from '@/service/knowledge';
import { formatTime } from '@/utils/format';
import type { KnowledgeChunk, KnowledgeDoc, SearchHit } from '@/service/types';

const DOC_STATUS: Record<string, { label: string; color: string }> = {
  queued: { label: '排队中', color: 'default' },
  indexing: { label: '索引中', color: 'processing' },
  completed: { label: '已完成', color: 'success' },
  failed: { label: '失败', color: 'error' },
};

export function KnowledgeDetailPage() {
  const { knowledgeId } = useParams();
  const queryClient = useQueryClient();
  const { message } = App.useApp();

  const kbQuery = useQuery({
    queryKey: ['knowledge', knowledgeId],
    queryFn: () => knowledgeApi.detail(Number(knowledgeId)),
    enabled: !!knowledgeId,
    retry: false,
  });
  const docsQuery = useQuery({
    queryKey: ['knowledge-docs', knowledgeId],
    queryFn: () => knowledgeApi.docs(Number(knowledgeId)),
    enabled: !!knowledgeId,
  });

  const [uploadVisible, setUploadVisible] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  const uploadMutation = useMutation({
    mutationFn: knowledgeApi.uploadDoc,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['knowledge-docs'] });
      queryClient.invalidateQueries({ queryKey: ['knowledges'] });
      queryClient.invalidateQueries({ queryKey: ['knowledge'] });
      setUploadVisible(false);
      message.success('上传成功，已完成分段与索引（mock 模拟）');
    },
    onError: (e) => message.error(e.message),
  });

  const deleteDocMutation = useMutation({
    mutationFn: (docId: number) => knowledgeApi.removeDoc(docId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['knowledge-docs'] });
      queryClient.invalidateQueries({ queryKey: ['knowledges'] });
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

  const columns: TableProps<KnowledgeDoc>['columns'] = [
    { title: '文档', dataIndex: 'name', render: (v) => <b>{v}</b> },
    { title: '分段数', dataIndex: 'chunk_count', width: 90 },
    { title: '大小', dataIndex: 'size', width: 90 },
    {
      title: '状态',
      dataIndex: 'status',
      width: 110,
      render: (s: string) => (
        <Tag color={DOC_STATUS[s]?.color}>{DOC_STATUS[s]?.label ?? s}</Tag>
      ),
    },
    {
      title: '上传时间',
      dataIndex: 'created_at',
      width: 140,
      render: formatTime,
    },
    {
      title: '操作',
      width: 90,
      render: (_, r) => (
        <Popconfirm
          title="删除文档"
          description="分段将一并删除"
          okText="删除"
          okButtonProps={{ danger: true }}
          onConfirm={() => deleteDocMutation.mutate(r.doc_id)}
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
            <Link
              to="/library"
              className="wf-header-back"
              style={{ marginRight: 10 }}
            >
              <ArrowLeftOutlined />
            </Link>
            {kb.name}
          </>
        }
        extraTitle={
          <Tag style={{ marginLeft: 8 }}>
            {kb.type === 'text' ? '文本' : '表格'}
          </Tag>
        }
        subtitle={`${kb.description || '暂无描述'} · ${kb.doc_count} 文档 · ${kb.chunk_count} 分段`}
        extra={
          <>
            <Button
              icon={<SearchOutlined />}
              onClick={() => setSearchOpen(true)}
            >
              检索测试
            </Button>
            <Button
              type="primary"
              icon={<UploadOutlined />}
              onClick={() => setUploadVisible(true)}
            >
              上传文档
            </Button>
          </>
        }
      />

      <div className="table-card">
        <Table
          columns={columns}
          dataSource={docsQuery.data ?? []}
          rowKey="doc_id"
          pagination={false}
          expandable={{
            expandedRowRender: (doc) => <ChunkList docId={doc.doc_id} />,
          }}
          locale={{
            emptyText: <Empty description="还没有文档，点击右上角上传" />,
          }}
        />
      </div>

      <Modal
        title="上传文档（mock：粘贴文本内容）"
        open={uploadVisible}
        onCancel={() => setUploadVisible(false)}
        footer={null}
        destroyOnHidden
      >
        <Form
          layout="vertical"
          onFinish={(values) => uploadMutation.mutate(values)}
        >
          <Form.Item name="name" label="文档名">
            <Input placeholder="如：产品手册 v2.pdf" />
          </Form.Item>
          <Form.Item
            name="content"
            label="文本内容"
            rules={[{ required: true, message: '请输入文档内容' }]}
          >
            <Input.TextArea
              rows={8}
              placeholder="粘贴文档全文，系统将自动分段并索引（模拟 pgvector 流程）"
            />
          </Form.Item>
          <Button
            type="primary"
            htmlType="submit"
            block
            loading={uploadMutation.isPending}
          >
            上传并索引
          </Button>
        </Form>
      </Modal>

      <SearchDrawer
        knowledgeId={kb.knowledge_id}
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
      />
    </div>
  );
}

/** 分段列表（懒加载） */
function ChunkList({ docId }: { docId: number }) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { data: chunks = [], isLoading } = useQuery({
    queryKey: ['knowledge-chunks', docId],
    queryFn: () => knowledgeApi.chunks(docId),
  });

  const toggleMutation = useMutation({
    mutationFn: (p: { chunkId: number; enabled: boolean }) =>
      knowledgeApi.toggleChunk(p.chunkId, p.enabled),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['knowledge-chunks'] });
    },
    onError: (e) => message.error(e.message),
  });

  if (isLoading) return <Spin />;

  return (
    <div
      style={{
        padding: '4px 0',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      {chunks.map((c: KnowledgeChunk) => (
        <Flex key={c.chunk_id} align="flex-start" gap={12}>
          <Typography.Paragraph
            type="secondary"
            style={{ flex: 1, margin: 0, fontSize: 12 }}
            ellipsis={{ rows: 2, expandable: true, symbol: '展开' }}
          >
            {c.content}
          </Typography.Paragraph>
          <Tag style={{ flexShrink: 0 }}>#{c.chunk_id}</Tag>
          <Button
            size="small"
            type="text"
            onClick={() =>
              toggleMutation.mutate({
                chunkId: c.chunk_id,
                enabled: !c.enabled,
              })
            }
          >
            {c.enabled ? '禁用' : '启用'}
          </Button>
        </Flex>
      ))}
    </div>
  );
}

/** 检索测试（hit testing） */
function SearchDrawer({
  knowledgeId,
  open,
  onClose,
}: {
  knowledgeId: number;
  open: boolean;
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const [query, setQuery] = useState('');
  const [topK, setTopK] = useState(5);
  const [minScore, setMinScore] = useState(0);
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [loading, setLoading] = useState(false);

  const search = async () => {
    if (!query.trim()) {
      message.warning('请输入查询语句');
      return;
    }
    setLoading(true);
    try {
      const result = await knowledgeApi.search({
        knowledge_id: knowledgeId,
        query,
        top_k: topK,
        min_score: minScore / 100,
      });
      setHits(result);
    } catch (e) {
      message.error(e instanceof Error ? e.message : '检索失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Drawer
      title="检索测试"
      placement="right"
      width={480}
      open={open}
      onClose={onClose}
      destroyOnHidden
    >
      <Flex gap={8} style={{ marginBottom: 10 }}>
        <Input
          placeholder="输入查询语句，如：如何添加模型"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onPressEnter={search}
        />
        <Button type="primary" loading={loading} onClick={search}>
          检索
        </Button>
      </Flex>
      <Flex gap={16} style={{ marginBottom: 16 }}>
        <span style={{ fontSize: 12, color: 'var(--mc-text-tertiary)' }}>
          Top K：
          <InputNumber
            size="small"
            min={1}
            max={20}
            value={topK}
            onChange={(v) => setTopK(Number(v) || 5)}
            style={{ width: 64, marginLeft: 4 }}
          />
        </span>
        <span style={{ fontSize: 12, color: 'var(--mc-text-tertiary)' }}>
          最小相关度 %：
          <InputNumber
            size="small"
            min={0}
            max={100}
            value={minScore}
            onChange={(v) => setMinScore(Number(v) || 0)}
            style={{ width: 64, marginLeft: 4 }}
          />
        </span>
      </Flex>

      {hits === null ? (
        <Empty
          description="输入查询并检索，验证召回效果"
          image={Empty.PRESENTED_IMAGE_SIMPLE}
        />
      ) : hits.length === 0 ? (
        <Empty
          description="没有命中任何分段"
          image={Empty.PRESENTED_IMAGE_SIMPLE}
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {hits.map((hit) => (
            <div key={hit.chunk_id} className="hit-card">
              <Flex justify="space-between" style={{ marginBottom: 6 }}>
                <Tag>{hit.doc_name}</Tag>
                <Tag color="processing">
                  相关度 {(hit.score * 100).toFixed(0)}%
                </Tag>
              </Flex>
              <Typography.Paragraph style={{ margin: 0, fontSize: 13 }}>
                {hit.content}
              </Typography.Paragraph>
            </div>
          ))}
        </div>
      )}
    </Drawer>
  );
}

export default KnowledgeDetailPage;
