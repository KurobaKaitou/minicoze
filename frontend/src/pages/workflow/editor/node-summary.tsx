import { useClientContext, useWatch } from '@flowgram.ai/free-layout-editor';
import { Tag } from 'antd';
import type { WorkflowGraphJSON } from '@/service/types';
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
        <Chip>
          {String(language ?? 'javascript') === 'python'
            ? 'Python'
            : 'JavaScript'}
        </Chip>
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
          color={
            method === 'GET' ? 'green' : method === 'POST' ? 'blue' : 'orange'
          }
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

/** 开始：入参声明清单（name / required） */
export function StartSummary() {
  const inputs = useWatch('inputs');
  const list = (Array.isArray(inputs) ? inputs : []).filter(
    (item: { name?: string }) => item && String(item.name ?? '').trim(),
  );
  return (
    <SummaryRow label="入参">
      {list.length > 0 ? (
        <div className="mc-sum-chips">
          {list.map((item: { name: string; required?: boolean }, i) => (
            <Chip key={`${item.name}-${i}`}>
              {item.name}
              {item.required ? ' *' : ''}
            </Chip>
          ))}
        </div>
      ) : (
        <span className="mc-sum-empty">未声明入参</span>
      )}
    </SummaryRow>
  );
}

/** 条件分支：每条出边一行「目标 ← 条件摘要」，else 行单独标出 */
export function ConditionSummary() {
  const branches = useWatch('branches');
  const ctx = useClientContext();
  const opLabel = (op: string) =>
    CONDITION_OPS.find((o) => o.value === op)?.label ?? op;
  const titleOf = (targetId: string) => {
    try {
      const json = ctx.document.toJSON() as WorkflowGraphJSON;
      return String(
        json.nodes.find((n) => n.id === targetId)?.data?.title ?? targetId,
      );
    } catch {
      return targetId;
    }
  };
  const rulesText = (b: {
    group?: string;
    conditions: { left?: string; op?: string; right?: string }[];
  }) => {
    const parts = (b.conditions ?? []).map((c) => {
      const right =
        c.op === 'exists' || c.op === 'empty'
          ? ''
          : ` ${String(c.right ?? '')}`;
      return `${String(c.left ?? '')} ${opLabel(String(c.op ?? 'eq'))}${right}`;
    });
    return parts.length > 0
      ? parts.join(String(b.group ?? 'and') === 'or' ? ' 或 ' : ' 且 ')
      : '恒真';
  };
  const list = Array.isArray(branches) ? branches : [];
  return (
    <SummaryRow label="分支">
      {list.length > 0 ? (
        <div className="mc-sum-branches">
          {list.map((b) => (
            <div key={b.target} className="mc-sum-branch">
              <VarPreview text={rulesText(b)} rows={1} placeholder="恒真" />
              <span className="mc-sum-branch-target">
                → {titleOf(b.target)}
              </span>
            </div>
          ))}
          <div className="mc-sum-branch mc-sum-branch-else">
            <span className="mc-sum-empty">其余出边 → else</span>
          </div>
        </div>
      ) : (
        <span className="mc-sum-empty">拖出分支连线后在面板配置条件</span>
      )}
    </SummaryRow>
  );
}

/** 文本处理（echo）：模板预览 */
export function TextSummary() {
  const template = useWatch('template');
  return (
    <SummaryRow label="模板">
      <VarPreview text={template} rows={3} placeholder="模板未填写" />
    </SummaryRow>
  );
}

/** 结束：输出变量名 */
export function EndSummary() {
  const outputs = useWatch('outputs');
  return (
    <SummaryRow label="输出">
      {String(outputs ?? '').trim() ? (
        <Chip>{String(outputs)}</Chip>
      ) : (
        <span className="mc-sum-empty">未设置输出变量</span>
      )}
    </SummaryRow>
  );
}

/** 变量赋值：变量名 chips（下游用 节点id.名字 引用）+ 末条赋值预览 */
export function VariableAssignSummary() {
  const assignments = useWatch('assignments');
  const list = (Array.isArray(assignments) ? assignments : []).filter(
    (item: { name?: string }) => item && String(item.name ?? '').trim(),
  );
  const last = list.length > 0 ? list[list.length - 1] : undefined;
  return (
    <>
      <SummaryRow label="变量名">
        {list.length > 0 ? (
          <div className="mc-sum-chips">
            {list.map((item: { name: string }, i) => (
              <Chip key={`${item.name}-${i}`}>{item.name}</Chip>
            ))}
          </div>
        ) : (
          <span className="mc-sum-empty">未填写变量名</span>
        )}
      </SummaryRow>
      <SummaryRow label="赋值">
        <VarPreview text={last?.value} rows={2} placeholder="赋值未填写" />
      </SummaryRow>
    </>
  );
}

/** 变量聚合：输出名 chips + 每组候选数（按顺序取第一个非空） */
export function VariableAggSummary() {
  const groups = useWatch('groups');
  const list = (Array.isArray(groups) ? groups : []).filter(
    (group: { key?: string }) => group && String(group.key ?? '').trim(),
  );
  return (
    <SummaryRow label="输出名">
      {list.length > 0 ? (
        <div className="mc-sum-chips">
          {list.map((group: { key: string; values?: string[] }, i) => (
            <Chip key={`${group.key}-${i}`}>
              {group.key} · {group.values?.length ?? 0} 个候选
            </Chip>
          ))}
        </div>
      ) : (
        <span className="mc-sum-empty">未填写输出名</span>
      )}
    </SummaryRow>
  );
}

/** 消息：内容预览 */
export function MessageSummary() {
  const content = useWatch('content');
  return (
    <SummaryRow label="内容">
      <VarPreview text={content} rows={3} placeholder="消息内容未填写" />
    </SummaryRow>
  );
}

/** 非执行类型 badge（intent / database / message：后端执行器尚不支持） */
export function NotExecutableBadge() {
  return <span className="mc-exec-badge">暂不支持执行</span>;
}
