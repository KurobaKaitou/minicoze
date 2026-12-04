import {
  Field,
  type FormMeta,
  useNodeRender,
} from '@flowgram.ai/free-layout-editor';
import { Input } from 'antd';
import { QuestionCircleOutlined } from '@ant-design/icons';
import { McFormContent, McFormHeader } from './materials';
import { WorkflowNodeType } from './nodes/constants';
import {
  CodeSummary,
  ConditionSummary,
  DatabaseSummary,
  EndSummary,
  HttpSummary,
  IntentSummary,
  KnowledgeSummary,
  LlmSummary,
  MessageSummary,
  PluginSummary,
  StartSummary,
  TextSummary,
  VariableAggSummary,
  VariableAssignSummary,
} from './node-summary';

/** 节点注册表（对 FlowGram WorkflowNodeRegistry 的宽松封装，便于学习版维护） */
export interface FlowNodeRegistry {
  type: string;
  meta?: Record<string, unknown>;
  formMeta?: FormMeta;
  canAdd?: () => boolean;
  [key: string]: unknown;
}

const titleValidate = {
  title: ({ value }: { value?: string }) => (value ? undefined : '标题必填'),
};

/** 节点内当前选中值的只读展示辅助（结束节点引用上游变量名用） */
function NodeHint({ text }: { text: string }) {
  const nodeRender = useNodeRender();
  return (
    <div className="mc-node-hint">
      <QuestionCircleOutlined /> {text}
      <span className="mc-node-hint-id">{nodeRender.node.id}</span>
    </div>
  );
}

export const startNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.Start,
  meta: {
    isStart: true,
    deleteDisable: true,
    copyDisable: true,
    defaultPorts: [{ type: 'output' }],
  },
  formMeta: {
    render: () => (
      <>
        <McFormHeader />
        <McFormContent>
          <StartSummary />
        </McFormContent>
      </>
    ),
    validate: titleValidate,
  },
  canAdd() {
    return false;
  },
};

export const endNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.End,
  meta: {
    deleteDisable: true,
    copyDisable: true,
    defaultPorts: [{ type: 'input' }],
  },
  formMeta: {
    render: () => (
      <>
        <McFormHeader />
        <McFormContent>
          <EndSummary />
          <NodeHint text="结束节点输出工作流最终结果" />
        </McFormContent>
      </>
    ),
    validate: titleValidate,
  },
  canAdd() {
    return false;
  },
};

export const llmNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.LLM,
  meta: {
    defaultPorts: [{ type: 'input' }, { type: 'output' }],
  },
  formMeta: {
    // Dify 风格摘要卡：画布只读展示，编辑进右侧面板
    render: () => (
      <>
        <McFormHeader />
        <McFormContent>
          <LlmSummary />
        </McFormContent>
      </>
    ),
    validate: titleValidate,
  },
};

export const pluginNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.Plugin,
  meta: {
    defaultPorts: [{ type: 'input' }, { type: 'output' }],
  },
  formMeta: {
    render: () => (
      <>
        <McFormHeader />
        <McFormContent>
          <PluginSummary />
        </McFormContent>
      </>
    ),
    validate: titleValidate,
  },
};

export const conditionNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.Condition,
  meta: {
    defaultPorts: [{ type: 'input' }, { type: 'output' }],
  },
  formMeta: {
    render: () => (
      <>
        <McFormHeader />
        <McFormContent>
          <ConditionSummary />
        </McFormContent>
      </>
    ),
    validate: titleValidate,
  },
};

export const codeNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.Code,
  meta: {
    defaultPorts: [{ type: 'input' }, { type: 'output' }],
  },
  formMeta: {
    render: () => (
      <>
        <McFormHeader />
        <McFormContent>
          <CodeSummary />
        </McFormContent>
      </>
    ),
    validate: titleValidate,
  },
};

export const knowledgeNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.Knowledge,
  meta: {
    defaultPorts: [{ type: 'input' }, { type: 'output' }],
  },
  formMeta: {
    render: () => (
      <>
        <McFormHeader />
        <McFormContent>
          <KnowledgeSummary />
        </McFormContent>
      </>
    ),
    validate: titleValidate,
  },
};

export const databaseNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.Database,
  meta: {
    defaultPorts: [{ type: 'input' }, { type: 'output' }],
  },
  formMeta: {
    render: () => (
      <>
        <McFormHeader />
        <McFormContent>
          <DatabaseSummary />
        </McFormContent>
      </>
    ),
    validate: titleValidate,
  },
};

export const intentNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.Intent,
  meta: {
    defaultPorts: [{ type: 'input' }, { type: 'output' }, { type: 'output' }],
  },
  formMeta: {
    render: () => (
      <>
        <McFormHeader />
        <McFormContent>
          <IntentSummary />
        </McFormContent>
      </>
    ),
    validate: titleValidate,
  },
};

export const textNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.Text,
  meta: {
    defaultPorts: [{ type: 'input' }, { type: 'output' }],
  },
  formMeta: {
    render: () => (
      <>
        <McFormHeader />
        <McFormContent>
          <TextSummary />
        </McFormContent>
      </>
    ),
    validate: titleValidate,
  },
};

export const variableAssignNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.VariableAssign,
  meta: {
    defaultPorts: [{ type: 'input' }, { type: 'output' }],
  },
  formMeta: {
    render: () => (
      <>
        <McFormHeader />
        <McFormContent>
          <VariableAssignSummary />
        </McFormContent>
      </>
    ),
    validate: titleValidate,
  },
};

export const variableAggNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.VariableAgg,
  meta: {
    defaultPorts: [{ type: 'input' }, { type: 'output' }],
  },
  formMeta: {
    render: () => (
      <>
        <McFormHeader />
        <McFormContent>
          <VariableAggSummary />
        </McFormContent>
      </>
    ),
    validate: titleValidate,
  },
};

export const httpNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.Http,
  meta: {
    defaultPorts: [{ type: 'input' }, { type: 'output' }],
  },
  formMeta: {
    render: () => (
      <>
        <McFormHeader />
        <McFormContent>
          <HttpSummary />
        </McFormContent>
      </>
    ),
    validate: titleValidate,
  },
};

export const messageNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.Message,
  meta: {
    defaultPorts: [{ type: 'input' }, { type: 'output' }],
  },
  formMeta: {
    render: () => (
      <>
        <McFormHeader />
        <McFormContent>
          <MessageSummary />
        </McFormContent>
      </>
    ),
    validate: titleValidate,
  },
};

export const noteNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.Note,
  meta: {
    // 无端口：便签不参与连线；executor 子树也不含它（见 service/workflow toCanvasDoc）
    defaultPorts: [],
    deleteDisable: false,
  },
  formMeta: {
    render: () => (
      <>
        <McFormHeader />
        <McFormContent>
          <Field name="content">
            {({ field: { value, onChange } }) => (
              <Input.TextArea
                size="small"
                rows={4}
                className="mc-note-input"
                value={(value as string) ?? ''}
                onChange={(e) => onChange(e.target.value)}
                placeholder="写点备注…"
              />
            )}
          </Field>
        </McFormContent>
      </>
    ),
    validate: titleValidate,
  },
};

export const nodeRegistries: FlowNodeRegistry[] = [
  startNodeRegistry,
  endNodeRegistry,
  llmNodeRegistry,
  pluginNodeRegistry,
  conditionNodeRegistry,
  codeNodeRegistry,
  knowledgeNodeRegistry,
  databaseNodeRegistry,
  intentNodeRegistry,
  textNodeRegistry,
  variableAssignNodeRegistry,
  variableAggNodeRegistry,
  httpNodeRegistry,
  messageNodeRegistry,
  noteNodeRegistry,
];

/** 未注册类型节点的兜底表单 */
export const defaultFormMeta: FormMeta = {
  render: () => (
    <>
      <McFormHeader />
      <McFormContent />
    </>
  ),
};
