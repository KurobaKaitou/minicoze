import {useRef, useState} from 'react';
import {Link, useParams} from 'react-router-dom';
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import {
  Alert,
  App,
  Button,
  Drawer,
  Dropdown,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Pagination,
  Popconfirm,
  Segmented,
  Select,
  Space,
  Spin,
  Switch,
  Tabs,
  Upload,
} from 'antd';
import {
  AimOutlined,
  ArrowLeftOutlined,
  ArrowRightOutlined,
  CopyOutlined,
  DeleteOutlined,
  EditOutlined,
  FileSearchOutlined,
  InboxOutlined,
  MoreOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import {PageHeader} from '@/components/PageHeader';
import {Fact, FactBar} from '@/components/FactBar';
import {StatusTag} from '@/components/StatusTag';
import {docStatusMeta, isDocPending, knowledgeApi} from '@/service/knowledge';
import {formatTime} from '@/utils/format';
import type {
  ChunkStrategy,
  DocumentInfo,
  KnowledgeStatus,
  PreSliceInfo,
  SliceInfo,
} from '@/service/types';
import {RetrievePanel} from './RetrievePanel';
import './knowledge.css';

const PAGE_SIZE = 20;

const KB_STATUS_TEXT: Record<KnowledgeStatus, string> = {
  0: '初始化',
  1: '生效',
  2: '已失效',
};

export function KnowledgeDetailPage() {
  const {knowledgeId} = useParams();
  const kid = Number(knowledgeId);
  const queryClient = useQueryClient();
  const {message, modal} = App.useApp();

  const [page, setPage] = useState(1);
  const [addTab, setAddTab] = useState<'text' | 'file' | null>(null);
  const [renaming, setRenaming] = useState<DocumentInfo | null>(null);
  /** 左栏文档搜索：输入即时回显，防抖后才进查询键 */
  const [kwInput, setKwInput] = useState('');
  const [docKeyword, setDocKeyword] = useState('');
  const kwTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** 右栏正在展示的文档；null = 尚未选中（列表到位后自动选第一个） */
  const [selectedDocId, setSelectedDocId] = useState<number | null>(null);
  /** 召回测试抽屉（低频调试能力，不再占一级 Tab） */
  const [retrieveOpen, setRetrieveOpen] = useState(false);

  const kbQuery = useQuery({
    queryKey: ['knowledge', kid],
    queryFn: () => knowledgeApi.detail(kid),
    enabled: !!kid,
    retry: false,
  });

  const docsQuery = useQuery({
    queryKey: ['knowledge-docs', kid, page, docKeyword],
    queryFn: () =>
      knowledgeApi.docs(kid, {
        page,
        size: PAGE_SIZE,
        keyword: docKeyword || undefined,
      }),
    enabled: !!kid,
    /*
     * M2 起解析/切片是异步的：文档会在 处理中(0) → 生效(1) 之间自行推进，
     * 而后端目前没有进度接口。只在「本页有处理中的文档」时轮询 ——
     * 平时不打扰，处理中时不用人手点刷新。
     */
    refetchInterval: (query) => {
      const items = query.state.data?.items ?? [];
      return items.some((d) => isDocPending(d.status)) ? 3000 : false;
    },
  });

  /** 正在审阅的文档（null = 面板关闭） */
  const [reviewing, setReviewing] = useState<number | null>(null);

  const removeDocMutation = useMutation({
    mutationFn: (documentId: number) => knowledgeApi.removeDoc(documentId),
    onSuccess: (_, documentId) => {
      queryClient.invalidateQueries({queryKey: ['knowledge-docs']});
      queryClient.invalidateQueries({queryKey: ['knowledge', kid]});
      // 删掉的正好是右栏正在展示的：清掉选中，渲染期会自动选列表第一个
      setSelectedDocId((cur) => (cur === documentId ? null : cur));
      message.success('文档已删除');
    },
    onError: (e) => message.error(e.message),
  });

  const renameMutation = useMutation({
    mutationFn: (v: { documentId: number; name: string }) =>
      knowledgeApi.updateDoc({document_id: v.documentId, name: v.name}),
    onSuccess: () => {
      queryClient.invalidateQueries({queryKey: ['knowledge-docs']});
      setRenaming(null);
      message.success('已重命名');
    },
    onError: (e) => message.error(e.message),
  });

  /** 重新解析 / 重新切片：失败文档重试，也用于换了解析引擎后回填 */
  const retryMutation = useMutation({
    mutationFn: (documentIds: number[]) =>
      knowledgeApi.resegmentDocs(kid, documentIds),
    onSuccess: (r) => {
      queryClient.invalidateQueries({queryKey: ['knowledge-docs']});
      queryClient.invalidateQueries({queryKey: ['knowledge', kid]});
      message.success(`已重新入队 ${r?.document_ids?.length ?? 0} 个文档`);
    },
    onError: (e) => message.error(e.message),
  });

  /** ⋯ 菜单里的删除走确认弹窗（表格时代的 Popconfirm 已随列一起移除） */
  const confirmRemove = (row: DocumentInfo) => {
    modal.confirm({
      title: '删除文档',
      content: row.slice_count
        ? `该文档的 ${row.slice_count} 个切片会一并删除，确定？`
        : '该文档会被删除，确定？',
      okText: '删除',
      okButtonProps: {danger: true},
      cancelText: '取消',
      onOk: () => removeDocMutation.mutate(row.document_id),
    });
  };

  if (kbQuery.isLoading) {
    return (
      <div className="page-loading">
        <Spin size="large"/>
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
  const processing = docs.filter((d) => isDocPending(d.status)).length;
  const failed = docs.filter((d) => d.status === 9).length;
  const pendingReview = docs.filter((d) => d.status === 5).length;

  /*
   * 选中收敛（渲染期重置模式）：选中的文档不在当前列表里
   * （首次进入 / 搜索 / 翻页 / 删除后）就自动选第一个，保证右栏永远有上下文。
   */
  const selectedDoc = docs.find((d) => d.document_id === selectedDocId) ?? null;
  if (docs.length > 0 && !selectedDoc) {
    setSelectedDocId(docs[0].document_id);
  }

  return (
    <div className="page">
      <PageHeader
        title={
          <>
            <Link to="/library" className="page-back" title="返回资源库">
              <ArrowLeftOutlined/>
            </Link>
            {kb.name}
          </>
        }
        subtitle={kb.description || '暂无描述'}
        extra={
          <>
            <Button icon={<AimOutlined/>} onClick={() => setRetrieveOpen(true)}>
              召回测试
            </Button>
            <Button
              type="primary"
              icon={<UploadOutlined/>}
              onClick={() => setAddTab('text')}
            >
              添加文档
            </Button>
          </>
        }
      />

      <FactBar>
        <Fact label="文档" value={total}/>
        <Fact
          label="知识库状态"
          value={KB_STATUS_TEXT[kb.status] ?? kb.status}
        />
        <Fact label="更新于" value={formatTime(kb.updated_at)}/>
      </FactBar>

      {docsQuery.isError ? (
        <Alert
          type="error"
          showIcon
          style={{marginBottom: 16}}
          title="文档列表加载失败"
          description={(docsQuery.error as Error)?.message}
          action={
            <Button size="small" onClick={() => docsQuery.refetch()}>
              重试
            </Button>
          }
        />
      ) : null}

      {/*
       * 主从双栏：左栏文档列表，右栏是选中文档的分段。
       * 之前的形态是表格 + 行内展开看分段 —— 分段被表格宽度压住、
       * 展开几行后页面巨长，看/管分段这个最高频动作被藏在二级交互里。
       */}
      <div className="kb-split">
        <aside className="kb-docs">
          <div className="kb-docs-toolbar">
            <Input
              size="small"
              allowClear
              placeholder="搜索文档…"
              prefix={<SearchOutlined/>}
              value={kwInput}
              onChange={(e) => {
                setKwInput(e.target.value);
                if (kwTimer.current) clearTimeout(kwTimer.current);
                kwTimer.current = setTimeout(() => {
                  setDocKeyword(e.target.value.trim());
                  setPage(1);
                }, 300);
              }}
            />
            <Button
              size="small"
              icon={<UploadOutlined/>}
              onClick={() => setAddTab('file')}
            >
              上传
            </Button>
          </div>

          {/* 本页的异常汇总：解析中 / 失败 / 待审阅，全 0 时不出现。
              「待审阅」可点：直接定位到第一个待审阅文档并打开审阅面板，
              不用回列表里扫橙色标签。 */}
          {processing + failed + pendingReview > 0 ? (
            <div className="kb-docs-alert">
              {pendingReview > 0 ? (
                <button
                  type="button"
                  className="kb-docs-alert-link"
                  onClick={() => {
                    const first = docs.find((d) => d.status === 5);
                    if (first) {
                      setSelectedDocId(first.document_id);
                      setReviewing(first.document_id);
                    }
                  }}
                >
                  待审阅 {pendingReview}
                </button>
              ) : null}
              {processing > 0 ? <span>解析中 {processing}</span> : null}
              {failed > 0 ? (
                <>
                  <span className="text-danger">失败 {failed}</span>
                  <Button
                    type="link"
                    size="small"
                    onClick={() =>
                      retryMutation.mutate(
                        docs
                          .filter((d) => d.status === 9)
                          .map((d) => d.document_id),
                      )
                    }
                  >
                    全部重试
                  </Button>
                </>
              ) : null}
            </div>
          ) : null}

          <div className="kb-doc-list">
            {docsQuery.isLoading ? (
              <div className="kb-docs-loading">
                <Spin size="small"/>
              </div>
            ) : docs.length === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                  docKeyword ? '没有匹配的文档' : '还没有文档，粘贴文本或上传文件开始'
                }
                style={{margin: '24px 0'}}
              />
            ) : (
              docs.map((row) => {
                const meta = docStatusMeta(row.status);
                const active = row.document_id === selectedDocId;
                return (
                  <div
                    key={row.document_id}
                    className={active ? 'kb-doc-row active' : 'kb-doc-row'}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedDocId(row.document_id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedDocId(row.document_id);
                      }
                    }}
                  >
                    <span
                      className={`kb-dot tone-${meta.tone}`}
                      aria-hidden="true"
                    />
                    <div className="kb-doc-line-name" title={row.name}>
                      {row.name}
                    </div>
                    <div className="kb-doc-line-meta">
                      {row.status === 5 ? (
                        <span
                          className="kb-doc-review"
                          role="button"
                          tabIndex={0}
                          title="审阅预切片"
                          onClick={(e) => {
                            e.stopPropagation();
                            setReviewing(row.document_id);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              e.stopPropagation();
                              setReviewing(row.document_id);
                            }
                          }}
                        >
                          审阅
                        </span>
                      ) : null}
                      {isDocPending(row.status) ? (
                        <span>解析切片中…</span>
                      ) : row.status === 9 ? (
                        <span className="text-danger">解析失败</span>
                      ) : (
                        <span>
                          {row.slice_count ? `${row.slice_count} 段` : '-'}
                          {' · 更新于 '}
                          {formatTime(row.updated_at)}
                        </span>
                      )}
                    </div>
                    {row.status === 9 ? (
                      <button
                        type="button"
                        className="kb-doc-row-action"
                        onClick={(e) => {
                          e.stopPropagation();
                          retryMutation.mutate([row.document_id]);
                        }}
                      >
                        重试
                      </button>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>

          {total > PAGE_SIZE ? (
            <div className="kb-docs-pager">
              <Pagination
                simple
                size="small"
                current={page}
                pageSize={PAGE_SIZE}
                total={total}
                onChange={(p) => setPage(p)}
              />
            </div>
          ) : null}
        </aside>

        <div className="kb-split-divider"/>

        <section className="kb-detail">
          {selectedDoc ? (
            <>
              <div className="kb-doc-head">
                <span className="kb-doc-head-name" title={selectedDoc.name}>
                  {selectedDoc.name}
                </span>
                <StatusTag tone={docStatusMeta(selectedDoc.status).tone}>
                  {docStatusMeta(selectedDoc.status).label}
                </StatusTag>
                <span className="kb-doc-head-facts">
                  {selectedDoc.slice_count
                    ? `${selectedDoc.slice_count} 段`
                    : '切片待生成'}
                  {selectedDoc.char_count
                    ? ` · ${selectedDoc.char_count.toLocaleString()} 字`
                    : ''}
                  {selectedDoc.parse_engine
                    ? ` · ${selectedDoc.parse_engine}`
                    : ''}
                </span>
                {/* 待审阅是任务型状态：行动入口常驻文档头，不藏菜单 */}
                {selectedDoc.status === 5 ? (
                  <Button
                    size="small"
                    className="kb-doc-head-review-btn"
                    icon={<FileSearchOutlined/>}
                    onClick={() => setReviewing(selectedDoc.document_id)}
                  >
                    审阅预切片
                  </Button>
                ) : null}
                <Dropdown
                  trigger={['click']}
                  menu={{
                    items: [
                      {
                        key: 'rename',
                        icon: <EditOutlined/>,
                        label: '重命名',
                        onClick: () => setRenaming(selectedDoc),
                      },
                      {
                        key: 'resegment',
                        icon: <ReloadOutlined/>,
                        label: '重新切片',
                        onClick: () =>
                          retryMutation.mutate([selectedDoc.document_id]),
                      },
                      ...(selectedDoc.status === 5
                        ? [
                            {
                              key: 'review',
                              icon: <FileSearchOutlined/>,
                              label: '审阅预切片',
                              onClick: () =>
                                setReviewing(selectedDoc.document_id),
                            },
                          ]
                        : []),
                      {type: 'divider' as const},
                      {
                        key: 'delete',
                        icon: <DeleteOutlined/>,
                        label: '删除文档',
                        danger: true,
                        onClick: () => confirmRemove(selectedDoc),
                      },
                    ],
                  }}
                >
                  <Button
                    size="small"
                    icon={<MoreOutlined/>}
                    aria-label="文档操作"
                  />
                </Dropdown>
              </div>
              {/* key：切文档时重挂载，分段的分页与阅读位置不串 */}
              <DocChunks
                key={selectedDoc.document_id}
                documentId={selectedDoc.document_id}
              />
            </>
          ) : (
            <div className="placeholder-wrap">
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                  docsQuery.isLoading
                    ? '加载中…'
                    : '从左侧选择一个文档，查看和管理它的分段'
                }
              />
            </div>
          )}
        </section>
      </div>

      {/* 召回测试从一级 Tab 收进抽屉：调完关掉，文档/分段的管理上下文还在 */}
      <Drawer
        title="召回测试"
        width="72%"
        open={retrieveOpen}
        onClose={() => setRetrieveOpen(false)}
        destroyOnHidden
      >
        <RetrievePanel knowledgeId={kid}/>
      </Drawer>

      <ReviewPanel documentId={reviewing} onClose={() => setReviewing(null)} />
      <AddDocumentModal
        tab={addTab}
        knowledgeId={kid}
        onClose={() => setAddTab(null)}
        onDone={() => {
          setAddTab(null);
          setPage(1);
          queryClient.invalidateQueries({queryKey: ['knowledge-docs']});
        }}
      />

      <Modal
        title="重命名文档"
        open={!!renaming}
        onCancel={() => setRenaming(null)}
        footer={null}
        destroyOnHidden
      >
        <Form
          layout="vertical"
          requiredMark={false}
          initialValues={{name: renaming?.name}}
          onFinish={(v) =>
            renaming &&
            renameMutation.mutate({documentId: renaming.document_id, name: v.name})
          }
        >
          <Form.Item
            name="name"
            label="文档名"
            rules={[{required: true, message: '请输入文档名'}]}
          >
            <Input autoFocus/>
          </Form.Item>
          <Button
            type="primary"
            htmlType="submit"
            block
            loading={renameMutation.isPending}
          >
            保存
          </Button>
        </Form>
      </Modal>
    </div>
  );
}

/* ================================================================
 * 添加文档：粘贴文本 / 上传文件 + 切分策略
 * ================================================================ */

/**
 * 切分策略的表单状态。
 *
 * 默认值刻意与后端 `entity.DefaultChunkStrategy()` 对齐
 * （400 token / 重叠 15% / 按标题层级切到 3 级 / 标题写进切片），
 * 这样「什么都不改」和「不传策略」得到的结果一致。
 */
interface StrategyState {
  mode: 'level' | 'separator';
  maxTokens: number;
  /** 重叠比例，0~90（是百分比，不是 token 数） */
  overlap: number;
  maxLevel: number;
  saveTitle: boolean;
  removeExtraSpaces: boolean;
  removeUrlsEmails: boolean;
  separatorPreset: 'blank' | 'line' | 'custom';
  separatorText: string;
}

const DEFAULT_STRATEGY: StrategyState = {
  mode: 'level',
  maxTokens: 400,
  overlap: 15,
  maxLevel: 3,
  saveTitle: true,
  removeExtraSpaces: false,
  removeUrlsEmails: false,
  separatorPreset: 'blank',
  separatorText: '',
};

/**
 * 表单状态 → 后端 ChunkStrategy。
 *
 * chunk_type 的取值语义（见后端实体注释）：
 *   0 Default / 1 Custom（按 separator 切）/ 2 Level（按 Markdown 标题层级切）
 * 后端把 0 和 2 都当作「按标题层级」，这里显式传 2，不依赖 0 的隐式行为。
 */
function toChunkStrategy(s: StrategyState): ChunkStrategy {
  if (s.mode === 'separator') {
    const separator =
      s.separatorPreset === 'blank'
        ? '\n\n'
        : s.separatorPreset === 'line'
          ? '\n'
          : s.separatorText;
    return {
      chunk_type: 1,
      separator,
      max_tokens: s.maxTokens,
      overlap: s.overlap,
      remove_extra_spaces: s.removeExtraSpaces,
      remove_urls_emails: s.removeUrlsEmails,
    };
  }
  return {
    chunk_type: 2,
    max_tokens: s.maxTokens,
    overlap: s.overlap,
    max_level: s.maxLevel,
    save_title: s.saveTitle,
    remove_extra_spaces: s.removeExtraSpaces,
    remove_urls_emails: s.removeUrlsEmails,
  };
}

function AddDocumentModal({
                            tab,
                            knowledgeId,
                            onClose,
                            onDone,
                          }: {
  /** null = 关闭 */
  tab: 'text' | 'file' | null;
  knowledgeId: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const {message} = App.useApp();
  const [strategy, setStrategy] = useState<StrategyState>(DEFAULT_STRATEGY);

  // 模式一：粘贴文本 → source_type = 2（后端写入对象存储并建文档）
  const textMutation = useMutation({
    mutationFn: (v: { name: string; content: string }) =>
      knowledgeApi.createDoc({
        knowledge_id: knowledgeId,
        name: v.name,
        file_extension: 'txt',
        source_type: 2,
        source: {custom_content: v.content},
        chunk_strategy: toChunkStrategy(strategy),
      }),
    onSuccess: () => {
      message.success('已创建，正在解析切片');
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
        source: {uri: uploaded.uri},
        chunk_strategy: toChunkStrategy(strategy),
      });
    },
    onSuccess: () => {
      message.success('已上传，正在解析切片');
      onDone();
    },
    onError: (e) => message.error(e.message),
  });

  return (
    <Modal
      title="添加文档"
      open={tab !== null}
      onCancel={onClose}
      footer={null}
      destroyOnHidden
      width={620}
    >
      <Tabs
        defaultActiveKey={tab ?? 'text'}
        items={[
          {
            key: 'text',
            label: '粘贴文本',
            children: (
              <Form
                layout="vertical"
                requiredMark={false}
                onFinish={(v) =>
                  textMutation.mutate({name: v.name, content: v.content})
                }
              >
                <Form.Item
                  name="name"
                  label="文档名"
                  rules={[{required: true, message: '请输入文档名'}]}
                >
                  <Input placeholder="如：退款政策"/>
                </Form.Item>
                <Form.Item
                  name="content"
                  label="文本内容"
                  rules={[{required: true, message: '请输入文本内容'}]}
                >
                  <Input.TextArea
                    rows={8}
                    placeholder="粘贴文档全文。支持 Markdown：# 标题会被当作切分边界"
                  />
                </Form.Item>
                <Button
                  type="primary"
                  htmlType="submit"
                  block
                  loading={textMutation.isPending}
                >
                  创建并开始切片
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
                  fileMutation.mutate({file, name: v.name});
                }}
              >
                <Form.Item
                  name="file"
                  valuePropName="fileList"
                  getValueFromEvent={(e) => (Array.isArray(e) ? e : e?.fileList)}
                  rules={[{required: true, message: '请选择文件'}]}
                >
                  <Upload.Dragger beforeUpload={() => false} maxCount={1}>
                    <p className="ant-upload-drag-icon">
                      <InboxOutlined/>
                    </p>
                    <p className="ant-upload-text">点击或拖拽文件到此处</p>
                    <p className="ant-upload-hint">
                      .md / .txt / .csv / .json —— PDF 与 Office 文档在 M6（MinerU）
                    </p>
                  </Upload.Dragger>
                </Form.Item>
                <Form.Item name="name" label="文档名">
                  <Input placeholder="留空则用文件名"/>
                </Form.Item>
                <Button
                  type="primary"
                  htmlType="submit"
                  block
                  loading={fileMutation.isPending}
                >
                  上传并开始切片
                </Button>
              </Form>
            ),
          },
        ]}
      />

      <ChunkStrategyPanel value={strategy} onChange={setStrategy}/>
    </Modal>
  );
}

/** 切分策略：默认折叠在「高级设置」里，避免一屏参数劝退 */
function ChunkStrategyPanel({
                              value,
                              onChange,
                            }: {
  value: StrategyState;
  onChange: (v: StrategyState) => void;
}) {
  const set = <K extends keyof StrategyState>(key: K, v: StrategyState[K]) =>
    onChange({...value, [key]: v});

  return (
    <details className="kb-strategy">
      <summary className="kb-strategy-summary">切分策略（高级）</summary>
      <div className="kb-strategy-body">
        <p className="kb-strategy-hint">
          改这里会影响切出来的切片大小。标题层级是推荐的切法：先按 Markdown
          标题分段，超长的段再按 空行 → 换行 → 句号 → 逗号 逐级切。
        </p>

        <Form layout="vertical" requiredMark={false}>
          <Form.Item label="切分方式">
            <Segmented
              value={value.mode}
              onChange={(v) => set('mode', v as StrategyState['mode'])}
              options={[
                {value: 'level', label: '按标题层级'},
                {value: 'separator', label: '按分隔符'},
              ]}
            />
          </Form.Item>

          {value.mode === 'separator' ? (
            <>
              <Form.Item label="分隔符">
                <Select
                  value={value.separatorPreset}
                  onChange={(v) => set('separatorPreset', v)}
                  options={[
                    {value: 'blank', label: '空行（\\n\\n）'},
                    {value: 'line', label: '换行（\\n）'},
                    {value: 'custom', label: '自定义文本'},
                  ]}
                />
              </Form.Item>
              {value.separatorPreset === 'custom' ? (
                <Form.Item label="自定义分隔符">
                  <Input
                    value={value.separatorText}
                    onChange={(e) => set('separatorText', e.target.value)}
                    placeholder="如：### 或 第"
                  />
                </Form.Item>
              ) : null}
            </>
          ) : (
            <Form.Item label="按标题切到第几级">
              <Space size={8} align="center">
                <InputNumber
                  min={1}
                  max={6}
                  value={value.maxLevel}
                  onChange={(v) => set('maxLevel', v ?? 3)}
                  style={{width: 120}}
                />
                <span className="kb-strategy-inline-hint">
                  更深的标题留在正文里，不当作边界
                </span>
              </Space>
            </Form.Item>
          )}

          <div className="kb-strategy-grid">
            <Form.Item label="单块 token 上限">
              <InputNumber
                min={50}
                max={4000}
                step={50}
                value={value.maxTokens}
                onChange={(v) => set('maxTokens', v ?? 400)}
                style={{width: '100%'}}
              />
            </Form.Item>
            <Form.Item label="块间重叠比例（%）">
              <InputNumber
                min={0}
                max={90}
                value={value.overlap}
                onChange={(v) => set('overlap', v ?? 0)}
                style={{width: '100%'}}
              />
            </Form.Item>
          </div>

          {value.mode === 'level' ? (
            <Form.Item label="标题写进切片内容">
              <Space size={8} align="center">
                <Switch
                  checked={value.saveTitle}
                  onChange={(v) => set('saveTitle', v)}
                />
                <span className="kb-strategy-inline-hint">
                  关掉后切片里只有正文，标题仍会记在切片路径上
                </span>
              </Space>
            </Form.Item>
          ) : null}

          <Form.Item label="文本清洗">
            <Space direction="vertical" size={8} align="start">
              <Space size={8} align="center">
                <Switch
                  checked={value.removeExtraSpaces}
                  onChange={(v) => set('removeExtraSpaces', v)}
                />
                <span className="kb-strategy-inline-hint">
                  压缩多余空行与连续空格
                </span>
              </Space>
              <Space size={8} align="center">
                <Switch
                  checked={value.removeUrlsEmails}
                  onChange={(v) => set('removeUrlsEmails', v)}
                />
                <span className="kb-strategy-inline-hint">
                  删掉正文里的 URL 与邮箱
                </span>
              </Space>
            </Space>
          </Form.Item>
        </Form>
      </div>
    </details>
  );
}

/* ================================================================
 * 分段列表（文档行的展开区）+ 分段阅读弹窗
 *
 * 分工：列表只给两行预览负责「扫」，全文一律在弹窗里「读」。
 * 这是 Dify / RAGFlow 的同一套做法，也是长文档下唯一看得下去的方式。
 * ================================================================ */

const CHUNK_PAGE_SIZE = 10;

function DocChunks({documentId}: { documentId: number }) {
  /** 列表分页（弹窗关闭时生效） */
  const [page, setPage] = useState(1);
  /**
   * 弹窗里正在读的那条，用**全局序号**（0 起）表示：
   * 读到第 11 条时列表自然跟着翻到第 2 页，列表与阅读位置永远一致。
   */
  const [reading, setReading] = useState<number | null>(null);

  const qc = useQueryClient();
  const {message} = App.useApp();
  /** 正在编辑的目标：slice=null 表示新增 */
  const [editing, setEditing] = useState<{slice: SliceInfo | null} | null>(
    null,
  );

  const refreshChunks = () =>
    qc.invalidateQueries({queryKey: ['knowledge-chunks', documentId]});

  const saveMut = useMutation({
    mutationFn: (v: {content: string; headingPath: string}) =>
      editing?.slice
        ? knowledgeApi.updateSlice({
            slice_id: editing.slice.slice_id,
            content: v.content,
            heading_path: v.headingPath,
          })
        : knowledgeApi.createSlice({
            document_id: documentId,
            content: v.content,
            heading_path: v.headingPath,
          }),
    onSuccess: () => {
      setEditing(null);
      message.success('已保存，索引重建中（几秒后生效）');
      refreshChunks();
      // index_slice 是异步的：2.5s 后再刷一次，「处理中」会自动变成「生效」
      setTimeout(refreshChunks, 2500);
    },
    onError: (e: Error) => message.error(e.message),
  });

  const delMut = useMutation({
    mutationFn: (sliceId: number) => knowledgeApi.deleteSlice(sliceId),
    onSuccess: () => {
      message.success('已删除，索引清理中');
      refreshChunks();
    },
    onError: (e: Error) => message.error(e.message),
  });

  const fetchPage =
    reading === null ? page : Math.floor(reading / CHUNK_PAGE_SIZE) + 1;
  const {data, isLoading, isError, error} = useQuery({
    // pageSize 也进 key：换每页条数时旧缓存不会串到新分页上
    queryKey: ['knowledge-chunks', documentId, fetchPage, CHUNK_PAGE_SIZE],
    queryFn: () =>
      knowledgeApi.slices(documentId, {
        page: fetchPage,
        size: CHUNK_PAGE_SIZE,
      }),
  });

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  // reading 是「整表下标」，items 只有当前页；删掉切片或切文档后 total 会变小，
  // 不收敛的话会停在越界位置（行内详情读不到、按钮还高亮着）
  const readingValid = reading !== null && reading < total;
  const readingSlice = readingValid ? (items[reading % CHUNK_PAGE_SIZE] ?? null) : null;

  return (
    <div className="kb-chunks">
      <div className="kb-chunks-toolbar">
        <span className="kb-chunks-hint">共 {total} 条</span>
        <Button
          size="small"
          type="primary"
          icon={<PlusOutlined/>}
          onClick={() => setEditing({slice: null})}
        >
          新增切片
        </Button>
      </div>

      {isLoading ? <Spin size="small"/> : null}

      {isError ? (
        <span className="text-danger">
          分段加载失败：{(error as Error)?.message}
        </span>
      ) : null}

      {!isLoading && !isError && items.length === 0 ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="还没有分段。文档还在解析中，或文本里没有可索引的内容。"
        />
      ) : null}

      {items.map((s, i) => {
        const globalIndex = (fetchPage - 1) * CHUNK_PAGE_SIZE + i;
        return (
          <ChunkRow
            key={s.slice_id}
            slice={s}
            active={readingValid && reading === globalIndex}
            onOpen={() => setReading(globalIndex)}
            onEdit={() => setEditing({slice: s})}
            onDelete={() => {
              // 删的正好是正在看的那条或它前面的：把阅读位置清掉，避免下标悬空
              if (reading !== null && globalIndex <= reading) setReading(null);
              delMut.mutate(s.slice_id);
            }}
          />
        );
      })}

      {total > CHUNK_PAGE_SIZE ? (
        <div className="kb-chunks-pager">
          <Pagination
            size="small"
            current={fetchPage}
            pageSize={CHUNK_PAGE_SIZE}
            total={total}
            showSizeChanger={false}
            onChange={(p) => {
              setPage(p);
              setReading(null); // 手动翻页 = 回到「扫」的模式
            }}
          />
        </div>
      ) : null}

      {editing ? (
        <SliceEditModal
          slice={editing.slice}
          saving={saveMut.isPending}
          onCancel={() => setEditing(null)}
          onSubmit={(v) => saveMut.mutate(v)}
        />
      ) : null}

      <SliceReader
        open={reading !== null}
        slice={readingSlice}
        loading={isLoading}
        index={reading}
        total={total}
        onClose={() => setReading(null)}
        onPrev={() => setReading((v) => (v === null || v <= 0 ? v : v - 1))}
        onNext={() =>
          setReading((v) => (v === null || v >= total - 1 ? v : v + 1))
        }
      />
    </div>
  );
}

/** 新增 / 编辑切片：用 key 强制重建（打开即初始化，不写 useEffect） */
function SliceEditModal({
  slice,
  saving,
  onCancel,
  onSubmit,
}: {
  slice: SliceInfo | null;
  saving: boolean;
  onCancel: () => void;
  onSubmit: (v: {content: string; headingPath: string}) => void;
}) {
  const [content, setContent] = useState(slice?.content ?? '');
  const [headingPath, setHeadingPath] = useState(slice?.heading_path ?? '');
  const len = Array.from(content).length;
  const tooLong = len > 8000;
  return (
    <Modal
      open
      centered
      width={720}
      destroyOnHidden
      title={slice ? `编辑切片 #${slice.sequence}` : '新增切片'}
      okText="保存"
      cancelText="取消"
      confirmLoading={saving}
      okButtonProps={{disabled: !content.trim() || tooLong}}
      onCancel={onCancel}
      onOk={() => onSubmit({content: content.trim(), headingPath})}
    >
      <div className="kb-slice-edit">
        <label className="kb-slice-edit-label">标题路径（可选）</label>
        <Input
          value={headingPath}
          maxLength={200}
          placeholder="例如：产品手册 › 安装 › Windows"
          onChange={(e) => setHeadingPath(e.target.value)}
        />
        <label className="kb-slice-edit-label">切片正文</label>
        <Input.TextArea
          value={content}
          autoSize={{minRows: 8, maxRows: 16}}
          placeholder="这段文字会原样入库，并作为检索与引用的内容"
          onChange={(e) => setContent(e.target.value)}
        />
        <div className="kb-slice-edit-meta">
          {len} / 8000 字
          {tooLong ? <span className="text-danger"> · 超出上限</span> : null}
        </div>
      </div>
    </Modal>
  );
}

/** 一条分段的预览行：整行可点，也支持键盘（Tab 聚焦后 Enter / 空格打开） */
function ChunkRow({
                    slice,
                    active,
                    onOpen,
                    onEdit,
                    onDelete,
                  }: {
  slice: SliceInfo;
  active: boolean;
  onOpen: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      className={active ? 'kb-chunk kb-chunk-active' : 'kb-chunk'}
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      }}
    >
      {/* 操作默认隐藏，悬停时右上角浮现 —— 默认视野里只有内容 */}
      <span className="kb-chunk-actions">
        <Button
          size="small"
          type="text"
          icon={<EditOutlined/>}
          title="编辑这条切片"
          onClick={(e) => {
            e.stopPropagation();
            onEdit();
          }}
        />
        <Popconfirm
          title="删除这条切片？"
          description="删除后索引里也会移除，可能几秒后才彻底消失"
          okText="删除"
          cancelText="取消"
          onConfirm={() => onDelete()}
        >
          <Button
            size="small"
            type="text"
            danger
            icon={<DeleteOutlined/>}
            title="删除这条切片"
            onClick={(e) => e.stopPropagation()}
          />
        </Popconfirm>
      </span>
      <div className="kb-chunk-head">
        <span className="kb-chunk-seq">#{slice.sequence}</span>
        {slice.heading_path ? (
          <span className="kb-chunk-path" title={slice.heading_path}>
            {slice.heading_path.replace(/ > /g, ' › ')}
          </span>
        ) : (
          <span className="kb-chunk-path kb-chunk-path-empty">未命名分段</span>
        )}
        <span className="kb-chunk-meta">
          {slice.status !== 1
            ? `${slice.status === 0 ? '处理中' : '已停用'} · `
            : ''}
          {slice.hit > 0 ? `命中 ${slice.hit}` : ''}
        </span>
      </div>
      <p className="kb-chunk-text">{slice.content}</p>
    </div>
  );
}

/**
 * 分段阅读弹窗：居中、只读、可上下翻。
 * 长内容时它是唯一的读法 —— 列表里那两行永远只是索引。
 */
function SliceReader({
                       open,
                       slice,
                       loading,
                       index,
                       total,
                       onClose,
                       onPrev,
                       onNext,
                     }: {
  open: boolean;
  /** null = 正在加载目标分页 */
  slice: SliceInfo | null;
  loading: boolean;
  index: number | null;
  total: number;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
}) {
  const {message} = App.useApp();

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      message.success('已复制分段全文');
    } catch {
      message.error('浏览器拒绝了剪贴板访问');
    }
  };

  const pos = index === null ? 0 : index + 1;

  return (
    <Modal
      open={open}
      onCancel={onClose}
      centered
      width={800}
      destroyOnHidden
      styles={{body: {padding: 0}}}
      title={slice ? `分段 #${slice.sequence}` : '分段'}
      footer={
        <div className="kb-reader-foot">
          <Button
            icon={<CopyOutlined/>}
            disabled={!slice}
            onClick={() => slice && copy(slice.content)}
          >
            复制全文
          </Button>
          <div className="kb-reader-nav">
            <Button
              icon={<ArrowLeftOutlined/>}
              disabled={index === null || index <= 0}
              onClick={onPrev}
            >
              上一条
            </Button>
            <span className="kb-reader-pos">
              {pos} / {total}
            </span>
            <Button
              disabled={index === null || index >= total - 1}
              onClick={onNext}
            >
              下一条
              <ArrowRightOutlined/>
            </Button>
          </div>
        </div>
      }
    >
      {slice ? (
        <div className="kb-reader">
          {/* 路径与元信息固定在顶部：读长内容时不用滚到底才知道这是哪一段 */}
          <div className="kb-reader-head">
            {slice.heading_path ? (
              <div className="kb-reader-path">
                {slice.heading_path.replace(/ > /g, ' › ')}
              </div>
            ) : null}
            <div className="kb-reader-meta">
              <span>{slice.content.length} 字</span>
              <span>命中 {slice.hit} 次</span>
              <span>
                {slice.status === 1
                  ? '生效'
                  : slice.status === 0
                    ? '处理中'
                    : '已停用'}
              </span>
              <span>slice_id {slice.slice_id}</span>
            </div>
          </div>
          {/* 只滚正文这一段 */}
          <div className="kb-reader-scroll">
            <div className="kb-reader-body">{slice.content}</div>
          </div>
        </div>
      ) : loading ? (
        <div className="kb-reader-loading">
          <Spin/>
        </div>
      ) : (
        <span className="text-danger">分段加载失败，请关掉重试</span>
      )}
    </Modal>
  );
}


/** 预切片审阅：解析+切分已完成、还没入库的那一版；确认后才会建索引 */
function ReviewPanel({
  documentId,
  onClose,
}: {
  documentId: number | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const {message} = App.useApp();
  const [editing, setEditing] = useState<{index: number} | null>(null);

  const {data, isLoading} = useQuery({
    queryKey: ['doc-review', documentId],
    queryFn: () => knowledgeApi.getDocumentReview(documentId as number),
    enabled: documentId != null,
  });

  // 本地草稿：只存「用户改过的版本」，没改过就直接用服务端数据
  //（不在 effect 里同步 state —— 那是 cascading render）
  const [local, setLocal] = useState<{
    docId: number | null;
    items: PreSliceInfo[];
  } | null>(null);
  const items =
    local && local.docId === documentId ? local.items : (data?.slices ?? []);
  const setItems = (updater: (prev: PreSliceInfo[]) => PreSliceInfo[]) =>
    setLocal({docId: documentId, items: updater(items)});

  const confirmMut = useMutation({
    mutationFn: () =>
      knowledgeApi.confirmDocumentReview(documentId as number, items),
    // 返回值是后端实际入库条数（空正文会被跳过），比自己数更准
    onSuccess: (r) => {
      message.success(`已入库 ${r?.slice_count ?? items.length} 条切片，索引重建完成`);
      qc.invalidateQueries({queryKey: ['knowledge-docs']});
      qc.invalidateQueries({queryKey: ['knowledge-chunks', documentId]});
      setLocal(null);
      onClose();
    },
    onError: (e: Error) => message.error(e.message),
  });

  const patch = (index: number, next: PreSliceInfo) =>
    setItems((prev) => prev.map((it, i) => (i === index ? next : it)));
  const remove = (index: number) =>
    setItems((prev) => prev.filter((_, i) => i !== index));
  const add = () =>
    setItems((prev) => [
      ...prev,
      {seq: prev.length + 1, heading_path: '', content: ''},
    ]);

  return (
    <Modal
      open={documentId != null}
      onCancel={onClose}
      width={880}
      centered
      destroyOnHidden
      title="审阅预切片"
      okText="确认并索引"
      cancelText="取消"
      confirmLoading={confirmMut.isPending}
      okButtonProps={{disabled: items.length === 0}}
      onOk={() => confirmMut.mutate()}
    >
      <div className="kb-review">
        <div className="kb-review-head">
          <span className="kb-review-hint">
            {isLoading
              ? '加载中…'
              : `共 ${items.length} 条${data?.engine ? ` · 引擎 ${data.engine}` : ''}${
                  data?.markdown_chars ? ` · ${data.markdown_chars} 字` : ''
                }`}
          </span>
          <Button size="small" icon={<PlusOutlined/>} onClick={add}>
            新增
          </Button>
        </div>
        <div className="kb-review-list">
          {items.map((it, i) => (
            <div key={`${it.seq}-${i}`} className="kb-review-item">
              <span className="kb-review-seq">#{it.seq}</span>
              <div className="kb-review-body">
                {it.heading_path ? (
                  <div className="kb-chunk-path">{it.heading_path}</div>
                ) : null}
                <p className="kb-review-text">{it.content || '（空）'}</p>
              </div>
              <Space size={0}>
                <Button
                  type="text"
                  size="small"
                  icon={<EditOutlined/>}
                  title="编辑这条"
                  onClick={() => setEditing({index: i})}
                />
                <Button
                  type="text"
                  size="small"
                  danger
                  icon={<DeleteOutlined/>}
                  title="删除这条"
                  onClick={() => remove(i)}
                />
              </Space>
            </div>
          ))}
          {!isLoading && items.length === 0 ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="没有预切片，可能还在解析"
            />
          ) : null}
        </div>
      </div>

      {editing ? (
        <PreSliceEditModal
          key={`${editing.index}-${items[editing.index]?.seq ?? 0}`}
          item={items[editing.index]}
          onCancel={() => setEditing(null)}
          onSave={(next) => {
            patch(editing.index, next);
            setEditing(null);
          }}
        />
      ) : null}
    </Modal>
  );
}

/** 单条预切片的编辑弹窗 */
function PreSliceEditModal({
  item,
  onCancel,
  onSave,
}: {
  item: PreSliceInfo;
  onCancel: () => void;
  onSave: (next: PreSliceInfo) => void;
}) {
  const [heading, setHeading] = useState(item.heading_path ?? '');
  const [content, setContent] = useState(item.content ?? '');
  return (
    <Modal
      open
      centered
      width={720}
      destroyOnHidden
      title={`编辑 #${item.seq}`}
      okText="保存"
      cancelText="取消"
      okButtonProps={{disabled: !content.trim()}}
      onCancel={onCancel}
      onOk={() =>
        onSave({...item, heading_path: heading.trim(), content: content.trim()})
      }
    >
      <div className="kb-slice-edit">
        <label className="kb-slice-edit-label">标题路径</label>
        <Input
          value={heading}
          maxLength={200}
          onChange={(e) => setHeading(e.target.value)}
        />
        <label className="kb-slice-edit-label">正文</label>
        <Input.TextArea
          value={content}
          autoSize={{minRows: 8, maxRows: 16}}
          onChange={(e) => setContent(e.target.value)}
        />
      </div>
    </Modal>
  );
}
export default KnowledgeDetailPage;
