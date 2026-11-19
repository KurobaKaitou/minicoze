/* eslint-disable react-hooks/rules-of-hooks -- 与 nodes.tsx 同理：formMeta.render 会被框架当作节点组件渲染，render 内用 hooks 合法 */
import { useWatch } from '@flowgram.ai/free-layout-editor';
import { Tag } from 'antd';
import {
  useKnowledgeOptions,
  useModelOptions,
  usePluginOptions,
} from './option-hooks';

/**
 * Dify 风格节点摘要卡：画布上只读展示关键配置，编辑统一进右侧面板。
 * 数据源 = useWatch（同一份 FlowGram 表单值），面板改动会实时反映到这里。
 */

/** 比较操作符（与 executor evalCondition 对齐；nodes.tsx 的 BranchesField 编辑器也用它） */
export const CONDITION_OPS = [
  { value: 'eq', label: '等于' },
  { value: 'ne', label: '不等于' },
  { value: 'gt', label: '大于' },
  { value: 'gte', label: '大于等于' },
  { value: 'lt', label: '小于' },
  { value: 'lte', label: '小于等于' },
  { value: 'exists', label: '存在' },
  { value: 'empty', label: '为空' },
];

/** 模板文本只读预览：{{变量}} 渲染成彩色 chips，行数截断 */
export function VarPreview({
  text,
  rows = 2,
  placeholder = '未填写',
  mono = false,
}: {
  text: unknown;
  rows?: number;
  placeholder?: string;
  mono?: boolean;
}) {
  const s = String(text ?? '').trim();
  if (!s) return <div className="mc-sum-empty">{placeholder}</div>;
  const parts = s.split(/(\{\{[^{}]*\}\})/g);
  return (
    <div
      className={`mc-sum-preview${mono ? ' mono' : ''}`}
      style={{ WebkitLineClamp: rows }}
    >
      {parts.map((p, i) =>
        /^\{\{[^{}]*\}\}$/.test(p) ? (
          <span key={i} className="mc-var-chip">
            {p}
          </span>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </div>
  );
}

/** 摘要行：灰色小标签 + 内容 */
export function SummaryRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mc-sum-row">
      <span className="mc-sum-label">{label}</span>
      <div className="mc-sum-value">{children}</div>
    </div>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return <span className="mc-sum-chip">{children}</span>;
}

/** 大模型：模型名 + 系统提示词（可选） + 提示词预览 */
export function LlmSummary() {
  const modelId = String(useWatch('model_id') ?? '');
  const systemPrompt = useWatch('system_prompt');
  const prompt = useWatch('prompt');
  const models = useModelOptions();
  const modelName = models.find((m) => m.value === modelId)?.label ?? modelId;
  return (
    <>
      <SummaryRow label="模型">
        {modelName ? (
          <Chip>{modelName}</Chip>
        ) : (
          <span className="mc-sum-empty">未选择模型</span>
        )}
      </SummaryRow>
      {String(systemPrompt ?? '').trim() && (
        <SummaryRow label="系统">
          <VarPreview text={systemPrompt} rows={1} />
        </SummaryRow>
      )}
      <SummaryRow label="提示词">
        <VarPreview text={prompt} rows={3} placeholder="提示词未填写" />
      </SummaryRow>
    </>
  );
}

/** 知识库：库 chips + 检索问题 + Top K / 精排阈值 */
export function KnowledgeSummary() {
  const ids = useWatch('knowledge_ids');
  const query = useWatch('query');
  const topK = useWatch('top_k');
  const minRerank = useWatch('min_rerank');
  const options = useKnowledgeOptions();
  const names = (Array.isArray(ids) ? ids : []).map((id) => {
    const key = String(id);
    return options.find((o) => o.value === key)?.label ?? key;
  });
  return (
    <>
      <SummaryRow label="知识库">
        {names.length > 0 ? (
          <div className="mc-sum-chips">
            {names.map((n) => (
              <Chip key={n}>{n}</Chip>
            ))}
          </div>
        ) : (
          <span className="mc-sum-empty">未选择知识库</span>
        )}
      </SummaryRow>
      <SummaryRow label="检索">
        <VarPreview text={query} rows={2} placeholder="检索问题未填写" />
      </SummaryRow>
      {(topK !== undefined || minRerank !== undefined) && (
        <SummaryRow label="参数">
          <div className="mc-sum-chips">
            {topK !== undefined && <Chip>Top K {String(topK)}</Chip>}
            {minRerank !== undefined && (
              <Chip>min_rerank {String(minRerank)}</Chip>
            )}
          </div>
        </SummaryRow>
      )}
    </>
  );
}

/** 插件：插件·工具 + 参数预览 */
export function PluginSummary() {
  const pluginId = String(useWatch('plugin_id') ?? '');
  const tool = String(useWatch('tool_name') ?? '').trim();
  const params = useWatch('params');
  const options = usePluginOptions();
  const name = options.find((o) => o.value === pluginId)?.label;
  return (
    <>
      <SummaryRow label="插件">
        {pluginId ? (
          <Chip>
            {name ?? pluginId}
            {tool ? ` · ${tool}` : ''}
          </Chip>
        ) : (
          <span className="mc-sum-empty">未选择插件</span>
        )}
      </SummaryRow>
      <SummaryRow label="参数">
        <VarPreview text={params} rows={2} placeholder="无调用参数" mono />
      </SummaryRow>
    </>
  );
}

/** 代码：语言标签 + 代码预览 */
export function CodeSummary() {
  const language = useWatch('language');
  const code = useWatch('code');
  return (
    <>
      <SummaryRow label="语言">
        <Chip>{String(language ?? 'javascript') === 'python' ? 'Python' : 'JavaScript'}</Chip>
      </SummaryRow>
      <SummaryRow label="代码">
        <VarPreview text={code} rows={4} placeholder="代码未填写" mono />
      </SummaryRow>
    </>
  );
}

/** HTTP：方法徽标 + URL + 请求体 */
export function HttpSummary() {
  const method = String(useWatch('method') ?? 'GET');
  const url = useWatch('url');
  const body = useWatch('body');
  return (
    <>
      <SummaryRow label="请求">
        <Tag
          className="mc-sum-method"
          color={method === 'GET' ? 'green' : method === 'POST' ? 'blue' : 'orange'}
        >
          {method}
        </Tag>
      </SummaryRow>
      <SummaryRow label="URL">
        <VarPreview text={url} rows={2} placeholder="URL 未填写" mono />
      </SummaryRow>
      {String(body ?? '').trim() && (
        <SummaryRow label="请求体">
          <VarPreview text={body} rows={2} mono />
        </SummaryRow>
      )}
    </>
  );
}

/** 意图识别：意图 chips（每行一个） */
export function IntentSummary() {
  const intents = useWatch('intents');
  const list = String(intents ?? '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  return (
    <SummaryRow label="意图">
      {list.length > 0 ? (
        <div className="mc-sum-chips">
          {list.map((s, i) => (
            <Chip key={`${s}-${i}`}>{s}</Chip>
          ))}
        </div>
      ) : (
        <span className="mc-sum-empty">意图列表未填写</span>
      )}
    </SummaryRow>
  );
}

/** 数据库：表 + 操作 */
export function DatabaseSummary() {
  const databaseId = useWatch('database_id');
  const operation = useWatch('operation');
  const opText =
    { query: '查询', insert: '插入', update: '更新', delete: '删除' }[
      String(operation ?? 'query')
    ] ?? '查询';
  return (
    <>
      <SummaryRow label="数据表">
        {String(databaseId ?? '').trim() ? (
          <Chip>{String(databaseId)}</Chip>
        ) : (
          <span className="mc-sum-empty">未选择数据表</span>
        )}
      </SummaryRow>
      <SummaryRow label="操作">
        <Chip>{opText}</Chip>
      </SummaryRow>
    </>
  );
}
