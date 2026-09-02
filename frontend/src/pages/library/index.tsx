import { useState } from 'react';
import { Segmented } from 'antd';
import { PageHeader } from '@/components/PageHeader';
import { WorkflowList } from './tabs/workflow-tab';
import { KnowledgeTab } from './tabs/knowledge-tab';
import { PluginTab } from './tabs/plugin-tab';
import { DatabaseTab } from './tabs/database-tab';
import { PromptTab } from './tabs/prompt-tab';

type LibraryTab = 'workflow' | 'knowledge' | 'plugin' | 'database' | 'prompt';

const TABS: { key: LibraryTab; label: string }[] = [
  { key: 'workflow', label: '工作流' },
  { key: 'knowledge', label: '知识库' },
  { key: 'plugin', label: '插件' },
  { key: 'database', label: '数据库' },
  { key: 'prompt', label: '提示词' },
];

export function LibraryPage() {
  const [tab, setTab] = useState<LibraryTab>('workflow');

  return (
    <div className="page">
      <PageHeader
        title="资源库"
        subtitle="工作流、知识库、插件等可复用资源的统一管理入口"
        extra={
          <Segmented
            value={tab}
            onChange={(v) => setTab(v as LibraryTab)}
            options={TABS.map((t) => ({ value: t.key, label: t.label }))}
          />
        }
      />
      {tab === 'workflow' && <WorkflowList />}
      {tab === 'knowledge' && <KnowledgeTab />}
      {tab === 'plugin' && <PluginTab />}
      {tab === 'database' && <DatabaseTab />}
      {tab === 'prompt' && <PromptTab />}
    </div>
  );
}

export default LibraryPage;
