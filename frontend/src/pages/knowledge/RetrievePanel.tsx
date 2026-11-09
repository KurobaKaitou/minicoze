import {useMemo, useState} from 'react';
import {useMutation, useQuery} from '@tanstack/react-query';
import {Alert, App, Button, Checkbox, Input, Modal, Segmented, Select, Skeleton, Space} from 'antd';
import {CloseOutlined, CopyOutlined, SearchOutlined} from '@ant-design/icons';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {knowledgeApi} from '@/service/knowledge';
import type {DebugRetrieveData, DebugRetrieveHit, SliceInfo} from '@/service/types';

/**
 * 召回测试（知识库详情页的一个 Tab）。
 *
 * 排版照成熟产品的做法（读了 Dify `hit-testing/*` 与 RAGFlow `dataset/testing` 的源码）：
 *   - 左边「测试设置」独立成栏（RAGFlow）：查询、检索方式、返回条数、最近查询、开始测试、耗时
 *   - 右边「命中结果」是卡片列表（Dify）：`Chunk #N` 徽标 + 来源文档 + SCORE 比分条，
 *     正文按 markdown 渲染、两行截断，整卡可点
 *   - 点卡片 → 详情弹窗（Dify 的 ChunkDetailDialog 思路）；勾选 ≥2 → 并排对比弹窗
 *
 * M3 只有 dense 一路；M4 起 routes 多路时，左栏「检索方式」自动从静态说明变成可选。
 *
 * 取全文的办法：没有「按 slice_id 取切片」的接口，所以按 document_id
 * 拉一页（size=200）再按 id 找；找不到就退回命中里的片段并如实说明。
 */

const TOP_K_OPTIONS = [3, 5, 10];
const MAX_COMPARE = 3;
const SLICE_PAGE_SIZE = 200;
const HISTORY_MAX = 5;

/** 查询历史存本地：后端没有 records 接口，前端自己记住最近几条 */
const historyKey = (knowledgeId: number) => `kb-rr-history:${knowledgeId}`;

function readHistory(knowledgeId: number): string[] {
  try {
    const raw = localStorage.getItem(historyKey(knowledgeId));
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is string => typeof x === 'string').slice(0, HISTORY_MAX);
  } catch {
    return [];
  }
}

/** 检索方式（M4 起 routes 里出现 sparse / bm25，M6 起再多一路 rerank，标签复用这里） */
const ROUTE_LABEL: Record<string, string> = {
  dense: 'dense 向量',
  sparse: 'sparse 词权重',
  bm25: 'BM25 全文',
  rerank: 'rerank 精排',
};

/** 卡片上的短标签（长标签留给下拉框） */
const ROUTE_SHORT: Record<string, string> = {
  dense: '向量',
  sparse: '词权重',
  bm25: '全文',
  rerank: '精排',
};

const TIMING_LABEL: Record<string, string> = {
  embed: '向量化',
  search: '检索',
  // M5 起后端 timings 的 key 就是路线名：embed + dense + sparse + bm25 + rrf
  dense: 'dense',
  sparse: 'sparse',
  bm25: 'BM25',
  // 兼容更早的写法（M3/M4 用过 routeDense / routeBm25）
  routeDense: 'dense',
  routeSparse: 'sparse',
  routeBm25: 'BM25',
  rrf: '融合',
  rerank: '精排',
};

function formatTimings(timings: Record<string, number> | undefined): string {
  return (
    Object.entries(timings ?? {})
      .map(([k, v]) => `${TIMING_LABEL[k] ?? k} ${v}ms`)
      .join(' · ') || '-'
  );
}

function prettyPath(path: string | undefined): string {
  return path ? path.replace(/ > /g, ' › ') : '';
}

const hitKey = (hit: DebugRetrieveHit) => `${hit.document_id}-${hit.slice_id}`;

/** 比分条：填充宽度 = 分数（Dify 的 Score 组件就是这么做的） */
function ScoreBar({value}: {value: number}) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <span className="kb-rs-score" title={`score ${value.toFixed(4)}`}>
      <span className="kb-rs-score-fill" style={{width: `${pct}%`}}/>
      <span className="kb-rs-score-label">score</span>
      <span className="kb-rs-score-value">{value.toFixed(2)}</span>
    </span>
  );
}

/** 切片正文：markdown 渲染（切片本身就是 md 文本） */
function ChunkBody({text, className}: {text: string; className: string}) {
  return (
    <div className={className}>
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
    </div>
  );
}

/**
 * 重叠度面板（M5）：两两交集 + 单路独占 + 三路共命中。
 *
 * 为什么值得单独摆一块：`仅全文` 暴露的是「只有字面匹配才能捞到」的东西（专有名词 / 版本号 / 错误码），
 * `仅词权重` 是 BGE-M3 的 lexical 命中，`仅向量` 则是换个说法也能搜到的语义命中。
 * `ran` 是这次真跑了的路线（从 timings 推）—— 只跑两路时不会显示三路的格子。
 */
function OverlapPanel({overlap, ran}: {overlap: Record<string, number>; ran: string[]}) {
  const pairs = [
    {key: 'dense_sparse', a: 'dense', b: 'sparse'},
    {key: 'dense_bm25', a: 'dense', b: 'bm25'},
    {key: 'sparse_bm25', a: 'sparse', b: 'bm25'},
  ].filter((p) => ran.includes(p.a) && ran.includes(p.b));
  const singles = ran.filter((r) => r === 'dense' || r === 'sparse' || r === 'bm25');
  const allThree = ran.length === 3 ? (overlap.all_three ?? 0) : 0;
  const total =
    pairs.reduce((n, p) => n + (overlap[p.key] ?? 0), 0) +
    singles.reduce((n, r) => n + (overlap[`${r}_only`] ?? 0), 0) +
    allThree;
  if (!total) return null;
  return (
    <div className="kb-rs-ov">
      <span className="kb-rs-ov-title">重叠度</span>
      <span className="kb-rs-ov-nums">
        {pairs.map((p) => (
          <span
            key={p.key}
            className="kb-rs-ov-num"
            title={`${ROUTE_LABEL[p.a]} 与 ${ROUTE_LABEL[p.b]} 都命中的切片数`}
          >
            <i className="kb-rs-ov-dot kb-rs-ov-both"/>
            {ROUTE_SHORT[p.a]}∩{ROUTE_SHORT[p.b]} <b>{overlap[p.key] ?? 0}</b>
          </span>
        ))}
        {ran.length === 3 ? (
          <span className="kb-rs-ov-num" title="三条路都命中的切片数">
            <i className="kb-rs-ov-dot kb-rs-ov-both"/>三路 <b>{allThree}</b>
          </span>
        ) : null}
        {singles.map((r) => (
          <span
            key={r}
            className="kb-rs-ov-num"
            title={`只被「${ROUTE_LABEL[r]}」命中的切片数（其余路都没有）`}
          >
            <i className={`kb-rs-ov-dot ${r === 'dense' ? 'kb-rs-ov-dense' : 'kb-rs-ov-bm25'}`}/>
            仅{ROUTE_SHORT[r]} <b>{overlap[`${r}_only`] ?? 0}</b>
          </span>
        ))}
      </span>
    </div>
  );
}

interface Props {
  knowledgeId: number;
}

export function RetrievePanel({knowledgeId}: Props) {
  const {message} = App.useApp();
  const [query, setQuery] = useState('');
  const [topK, setTopK] = useState(3);
  const [result, setResult] = useState<DebugRetrieveData | null>(null);
  const [routeKey, setRouteKey] = useState('fused');
  const [picked, setPicked] = useState<DebugRetrieveHit[]>([]);
  const [detail, setDetail] = useState<DebugRetrieveHit | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const [history, setHistory] = useState<string[]>(() => readHistory(knowledgeId));
  /** 切片全文缓存（slice_id → 切片；null = 拉到了但没找到） */
  const [slices, setSlices] = useState<Record<number, SliceInfo | null>>({});

  /* 命中的是 document_id：拉一次文档列表把「文档 4」换成真名字，结果才好读 */
  const docsQuery = useQuery({
    queryKey: ['knowledge-doc-names', knowledgeId],
    queryFn: () => knowledgeApi.docs(knowledgeId, {page: 1, size: 200}),
    staleTime: 60_000,
  });
  const docNames = useMemo(() => {
    const m = new Map<number, string>();
    for (const d of docsQuery.data?.items ?? []) m.set(d.document_id, d.name);
    return m;
  }, [docsQuery.data]);
  const nameOf = (documentId: number) => docNames.get(documentId) ?? `文档 ${documentId}`;

  const loadSlice = async (hit: DebugRetrieveHit): Promise<void> => {
    if (hit.slice_id in slices) return;
    try {
      const data = await knowledgeApi.slices(hit.document_id, {page: 1, size: SLICE_PAGE_SIZE});
      const found = data.items.find((s) => s.slice_id === hit.slice_id) ?? null;
      setSlices((prev) => ({...prev, [hit.slice_id]: found}));
    } catch {
      setSlices((prev) => ({...prev, [hit.slice_id]: null}));
    }
  };

  const run = useMutation({
    mutationFn: (text: string) =>
      knowledgeApi.debugRetrieve({knowledge_id: knowledgeId, query: text, top_k: topK}),
    onSuccess: (data) => {
      setResult(data);
      setPicked([]);
      setCompareOpen(false);
      setRouteKey('fused');
    },
    onError: (e) => {
      setResult(null);
      message.error(e.message);
    },
  });

  const submit = (text?: string) => {
    // pending 期间拦掉一切再触发（Ctrl+Enter / 最近查询 / 按钮），
    // 否则两次请求乱序返回时旧结果会覆盖新结果
    if (run.isPending) return;
    const q = (text ?? query).trim();
    if (!q) {
      message.warning('先输入要检索的内容');
      return;
    }
    setQuery(q);
    const next = [q, ...history.filter((h) => h !== q)].slice(0, HISTORY_MAX);
    setHistory(next);
    try {
      localStorage.setItem(historyKey(knowledgeId), JSON.stringify(next));
    } catch {
      /* 隐私模式等场景写不进去，忽略即可 */
    }
    run.mutate(q);
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      message.success('已复制切片正文');
    } catch {
      message.error('浏览器拒绝了剪贴板访问');
    }
  };

  const openDetail = (hit: DebugRetrieveHit) => {
    setDetail(hit);
    void loadSlice(hit);
  };

  const isPicked = (hit: DebugRetrieveHit) => picked.some((p) => p.slice_id === hit.slice_id);

  const togglePick = (hit: DebugRetrieveHit) => {
    // 副作用（关对比面板 / 弹提示）必须放在 updater 外面：
    // React 可能重复调用 updater，在里头 setState 或弹 message 会重复执行
    if (picked.some((p) => p.slice_id === hit.slice_id)) {
      const next = picked.filter((p) => p.slice_id !== hit.slice_id);
      setPicked(next);
      if (next.length < 2) setCompareOpen(false);
      return;
    }
    if (picked.length >= MAX_COMPARE) {
      message.warning(`最多对比 ${MAX_COMPARE} 个切片`);
      return;
    }
    setPicked([...picked, hit]);
  };

  const openCompare = () => {
    setCompareOpen(true);
    picked.forEach((hit) => void loadSlice(hit));
  };

  /**
   * 正文优先用后端随命中一起返回的 content（省一次请求，也不会因分页取不到）；
   * 老响应没有 content 时才退回「按文档拉一页切片」的兜底。
   */
  const bodyOf = (hit: DebugRetrieveHit): string =>
    hit.content || slices[hit.slice_id]?.content || hit.content_preview || '';

  /** 正文还没到手 —— 只有「响应里没 content 且兜底请求未回」才会为真 */
  const waitingBody = (hit: DebugRetrieveHit): boolean =>
    !hit.content && slices[hit.slice_id] === undefined;

  const charsOf = (hit: DebugRetrieveHit): number | null => {
    const body = bodyOf(hit);
    return body ? body.length : null;
  };

  const routes = result ? Object.keys(result.routes ?? {}) : [];
  const fused = result?.fused ?? [];
  const multi = routes.length > 1;
  const list = multi && routeKey !== 'fused' ? (result?.routes[routeKey] ?? []) : fused;
  const pending = run.isPending;

  /** slice_id → 这一条在各路里的（归一化）分数：多路时用来一眼看出「谁捞到的」 */
  const routeScoresBySlice = useMemo(() => {
    const m = new Map<number, {route: string; score: number}[]>();
    for (const [route, hits] of Object.entries(result?.routes ?? {})) {
      // rerank 不是召回路，是精排分：不要混进「谁捞到的」来源标签里
      if (route === 'rerank') continue;
      for (const h of hits ?? []) {
        const list = m.get(h.slice_id) ?? [];
        list.push({route, score: h.score});
        m.set(h.slice_id, list);
      }
    }
    return m;
  }, [result]);

  /** 两路重叠度（后端 overlap）：双路都命中 / 仅向量 / 仅全文 */
  const overlap = result?.overlap ?? {};
  /** 有 BM25 这一路但 0 命中：多半是这些文档在接入 ES 之前入库（那时没有全文副本） */
  const bm25Empty = multi && (result?.routes.bm25?.length ?? 0) === 0;
  /** 有 rerank 这一路但 0 条：模型超时/没起来，面板已退回 RRF 排序 */
  const rerankEmpty =
    'rerank' in (result?.routes ?? {}) &&
    (result?.routes.rerank?.length ?? 0) === 0;

  /**
   * 这次真的跑了的路线：从 timings 推。
   * 不能只看 routes —— 后端会把没跑的路线也回一个空数组。
   */
  const ranRoutes = useMemo(() => {
    const t = result?.timings_ms ?? {};
    return ['dense', 'sparse', 'bm25'].filter((r) => r in t);
  }, [result]);

  return (
    <div className="kb-rs">
      <header className="kb-rs-head">
        <h2 className="kb-rs-title">召回测试</h2>
        <p className="kb-rs-sub">
          输入一句话，走完整链路：向量化 → 向量检索 ∥ 全文检索（BM25）→ RRF 融合 → rerank 精排 → 回库取正文，
          看看命中了哪些切片、各路各自捞到了什么、精排又把顺序调成了什么样。
        </p>
      </header>

      {/* ---------- 测试设置（上下结构：查询与参数在上，命中结果在下）---------- */}
      <section className="kb-rs-setup">
        <div className="kb-rs-field">
          <span className="kb-rs-label">查询</span>
          <Input.TextArea
            rows={3}
            allowClear
            placeholder="例如：端口被占用怎么办（Ctrl/⌘ + Enter 开始测试）"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onPressEnter={(e) => {
              if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                submit();
              }
            }}
          />
        </div>

        <div className="kb-rs-controls">
          <div className="kb-rs-field kb-rs-field-inline">
            <span className="kb-rs-label">检索方式</span>
            {multi ? (
              <Select
                size="small"
                value={routeKey}
                onChange={setRouteKey}
                options={[
                  {value: 'fused', label: `RRF 融合 · ${fused.length}`},
                  ...routes.map((r) => ({
                    value: r,
                    label: `${ROUTE_LABEL[r] ?? r} · ${result?.routes[r]?.length ?? 0}`,
                  })),
                ]}
              />
            ) : (
              <span className="kb-rs-static">dense 向量（BGE-M3 · COSINE）</span>
            )}
          </div>

          <div className="kb-rs-field kb-rs-field-inline">
            <span className="kb-rs-label">返回条数</span>
            <Segmented
              size="small"
              options={TOP_K_OPTIONS}
              value={topK}
              onChange={(v) => setTopK(Number(v))}
            />
          </div>

          <div className="kb-rs-actions">
            {result ? (
              <span className="kb-rs-timings">{formatTimings(result.timings_ms)}</span>
            ) : null}
            <Button
              type="primary"
              icon={<SearchOutlined/>}
              loading={pending}
              onClick={() => submit()}
            >
              开始测试
            </Button>
          </div>
        </div>

        {history.length ? (
          <div className="kb-rs-field kb-rs-field-inline">
            <span className="kb-rs-label">最近查询</span>
            <div className="kb-rs-history">
              {history.map((q) => (
                <button key={q} type="button" onClick={() => submit(q)} title={q}>
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      {/* ---------- 命中结果（全宽）---------- */}
      <section className="kb-rs-result">
          {pending ? (
            <div className="kb-rs-cards">
              {[0, 1, 2].map((i) => (
                <div className="kb-rs-card" key={i}>
                  <Skeleton active title={false} paragraph={{rows: 2}}/>
                </div>
              ))}
            </div>
          ) : !result ? (
            <div className="kb-rs-empty">
              <div className="kb-rs-empty-title">还没有测试结果</div>
              <p className="kb-rs-empty-desc">
                在上面输入一句话，点「开始测试」。命中结果会按相关度从高到低列在这里，
                SCORE 是相似度（0~1）。
              </p>
            </div>
          ) : list.length ? (
            <>
              <div className="kb-rs-result-head">
                <h3 className="kb-rs-result-title">命中 {list.length} 条</h3>
                {multi && routeKey !== 'fused' ? (
                  <span className="kb-rs-hint">
                    {ROUTE_LABEL[routeKey] ?? routeKey}
                    {routeKey === 'rerank' ? '（cross-encoder 分，0~1 越大越相关）' : ''}
                  </span>
                ) : null}
              </div>
              {ranRoutes.length > 1 ? (
                <OverlapPanel overlap={overlap} ran={ranRoutes}/>
              ) : null}
              {bm25Empty ? (
                <Alert
                  type="info"
                  showIcon
                  style={{marginBottom: 10}}
                  title="全文（BM25）这一路这次没有命中"
                  description="纯字面匹配不到时就会这样。若确认文档里有这些字，检查它是否在接入 ES 之前入库 —— 那些文档还没有全文副本，需要重新索引。"
                />
              ) : null}
              {rerankEmpty ? (
                <Alert
                  type="warning"
                  showIcon
                  style={{marginBottom: 10}}
                  title="精排（rerank）这一路这次没有结果"
                  description="多半是 rerank 模型超时或没起来（面板已退回 RRF 排序）。可以看一下 embedding 服务 /healthz 里 rerank 是否可用。"
                />
              ) : null}
              <div className="kb-rs-cards">
                {list.map((hit, i) => (
                  <article
                    key={hitKey(hit)}
                    className={`kb-rs-card${isPicked(hit) ? ' kb-rs-card-picked' : ''}`}
                    onClick={() => openDetail(hit)}
                  >
                    <div className="kb-rs-card-head">
                      <span className="kb-rs-chip">Chunk {hit.slice_id}</span>
                      <span className="kb-rs-doc" title={nameOf(hit.document_id)}>
                        {nameOf(hit.document_id)}
                      </span>
                      <span className="kb-rs-order">#{i + 1}</span>
                      <ScoreBar value={hit.score}/>
                      {multi ? (
                        <span className="kb-rs-routes">
                          {(routeScoresBySlice.get(hit.slice_id) ?? []).map((rs) => (
                            <span
                              key={rs.route}
                              className={`kb-rs-route${rs.route === 'dense' ? ' kb-rs-route-dense' : ''}`}
                              title={`${ROUTE_LABEL[rs.route] ?? rs.route}：${rs.score.toFixed(4)}`}
                            >
                              {ROUTE_SHORT[rs.route] ?? rs.route} {rs.score.toFixed(2)}
                            </span>
                          ))}
                        </span>
                      ) : null}
                      <Checkbox
                        className="kb-rs-pick"
                        checked={isPicked(hit)}
                        disabled={!isPicked(hit) && picked.length >= MAX_COMPARE}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => togglePick(hit)}
                        title={`加入对比（最多 ${MAX_COMPARE} 个）`}
                      />
                    </div>
                    <ChunkBody className="kb-rs-md kb-rs-card-text" text={hit.content_preview || '（这条没带正文片段）'}/>
                  </article>
                ))}
              </div>

              {picked.length ? (
                <div className="kb-rs-tray">
                  <span className="kb-rs-tray-info">
                    已选 {picked.length}/{MAX_COMPARE}
                  </span>
                  <div className="kb-rs-tray-list">
                    {picked.map((hit) => (
                      <button
                        key={hitKey(hit)}
                        type="button"
                        className="kb-rs-tray-chip"
                        onClick={() => togglePick(hit)}
                        title="移出对比"
                      >
                        Chunk {hit.slice_id}
                        <CloseOutlined/>
                      </button>
                    ))}
                  </div>
                  <div className="kb-rs-tray-actions">
                    <Button size="small" onClick={() => setPicked([])}>
                      清空
                    </Button>
                    <Button
                      size="small"
                      type="primary"
                      disabled={picked.length < 2}
                      onClick={openCompare}
                    >
                      并排对比
                    </Button>
                  </div>
                </div>
              ) : null}
            </>
          ) : (
            <div className="kb-rs-empty">
              <div className="kb-rs-empty-title">没有命中</div>
              <p className="kb-rs-empty-desc">
                换个说法试试；或者确认这篇文档已经「已生效」—— 解析切片是异步的，生效前检不到。
              </p>
            </div>
          )}
        </section>

      {/* ---------- 详情弹窗 ---------- */}
      <Modal
        open={!!detail}
        onCancel={() => setDetail(null)}
        destroyOnHidden
        centered
        width={760}
        title={detail ? `Chunk ${detail.slice_id}` : '切片'}
        footer={
          detail ? (
            <Space>
              <Button icon={<CopyOutlined/>} onClick={() => copy(bodyOf(detail))}>
                复制全文
              </Button>
              <Button
                type={isPicked(detail) ? 'default' : 'primary'}
                onClick={() => togglePick(detail)}
              >
                {isPicked(detail) ? '移出对比' : '加入对比'}
              </Button>
            </Space>
          ) : null
        }
      >
        {detail ? (
          <div className="kb-rs-detail">
            <div className="kb-rs-detail-meta">
              <span className="kb-rs-doc">{nameOf(detail.document_id)}</span>
              {charsOf(detail) !== null ? (
                <>
                  <span className="kb-rs-dot">·</span>
                  <span>{charsOf(detail)} 字符</span>
                </>
              ) : null}
              {slices[detail.slice_id]?.heading_path ? (
                <>
                  <span className="kb-rs-dot">·</span>
                  <span className="kb-rs-path">
                    {prettyPath(slices[detail.slice_id]?.heading_path)}
                  </span>
                </>
              ) : null}
              <span className="kb-rs-detail-score">
                <ScoreBar value={detail.score}/>
              </span>
            </div>
            {waitingBody(detail) ? (
              <Skeleton active paragraph={{rows: 8}}/>
            ) : (
              <>
                {!bodyOf(detail) ? (
                  <Alert
                    type="warning"
                    showIcon
                    style={{marginBottom: 12}}
                    title="没取到这条切片的全文，下面是检索结果里的片段"
                    description={`切片可能在这篇文档的前 ${SLICE_PAGE_SIZE} 条之外；展开「文档」Tab 里这篇文档的切片可以看全文。`}
                  />
                ) : null}
                <ChunkBody className="kb-rs-md kb-rs-detail-body" text={bodyOf(detail)}/>
              </>
            )}
          </div>
        ) : null}
      </Modal>

      {/* ---------- 并排对比弹窗 ---------- */}
      <Modal
        open={compareOpen}
        onCancel={() => setCompareOpen(false)}
        destroyOnHidden
        centered
        footer={null}
        width="min(1280px, 94vw)"
        title={`并排对比 · ${picked.length}/${MAX_COMPARE}`}
      >
        <div className="kb-rs-cmp">
          {picked.map((hit) => (
            <div className="kb-rs-cmp-col" key={hitKey(hit)}>
              <div className="kb-rs-cmp-head">
                <span className="kb-rs-chip">Chunk {hit.slice_id}</span>
                <span className="kb-rs-doc" title={nameOf(hit.document_id)}>
                  {nameOf(hit.document_id)}
                </span>
                <Button
                  size="small"
                  type="text"
                  icon={<CloseOutlined/>}
                  style={{marginLeft: 'auto'}}
                  onClick={() => togglePick(hit)}
                  title="移出对比"
                />
              </div>
              <div className="kb-rs-cmp-meta">
                <ScoreBar value={hit.score}/>
                {charsOf(hit) !== null ? <span>{charsOf(hit)} 字符</span> : null}
              </div>
              {waitingBody(hit) ? (
                <Skeleton active title={false} paragraph={{rows: 6}}/>
              ) : (
                <ChunkBody className="kb-rs-md kb-rs-cmp-body" text={bodyOf(hit)}/>
              )}
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
}
