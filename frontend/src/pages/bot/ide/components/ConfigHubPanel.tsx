import type { ReactNode } from 'react';
import { Segmented } from 'antd';
import {
  BulbOutlined,
  MessageOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { SkillTab } from './SkillTab';
import { ExperienceTab } from './ExperienceTab';
import { MemoryTab } from './MemoryTab';
import type { BotConfig } from '@/service/types';
import { sectionCount, type SectionKey } from './configSections';

interface Props {
  config: BotConfig;
  onChange: (patch: Partial<BotConfig>) => void;
}

const SECTIONS: { key: SectionKey; label: string; icon: ReactNode }[] = [
  { key: 'skills', label: '技能', icon: <ThunderboltOutlined /> },
  { key: 'experience', label: '对话体验', icon: <MessageOutlined /> },
  { key: 'memory', label: '记忆', icon: <BulbOutlined /> },
];

/**
 * 配置中枢的图标栏。
 *
 * 常驻 48px，点图标在人设区之上浮出面板。相比原来独占一列：
 * 折叠时不再改变其他区域的宽度，「收起配置」才真的收起了空间。
 */
export function ConfigRail({
  config,
  active,
  onSelect,
}: {
  config: BotConfig;
  active: SectionKey | null;
  onSelect: (key: SectionKey | null) => void;
}) {
  return (
    <nav className="config-rail" aria-label="配置中枢">
      {SECTIONS.map((s) => {
        const count = sectionCount(config, s.key);
        const isActive = active === s.key;
        return (
          <button
            key={s.key}
            type="button"
            className={`config-rail-item${isActive ? ' active' : ''}`}
            aria-pressed={isActive}
            title={s.label}
            onClick={() => onSelect(isActive ? null : s.key)}
          >
            {s.icon}
            {count > 0 && <span className="config-rail-count">{count}</span>}
            <span className="sr-only">{s.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

/**
 * 配置中枢面板（浮层内容）。
 *
 * 顶部保留 Segmented：三个分区内容差异大，平铺会让「记忆」这类
 * 低频设置挤占视线；Segmented 让一次只看一件事。
 */
export function ConfigHubPanel({
  config,
  onChange,
  section,
  onSectionChange,
}: Props & {
  section: SectionKey;
  onSectionChange: (key: SectionKey) => void;
}) {
  return (
    <div className="config-hub">
      <div className="config-hub-nav">
        <Segmented
          block
          size="small"
          value={section}
          onChange={(v) => onSectionChange(v as SectionKey)}
          options={SECTIONS.map((s) => ({ value: s.key, label: s.label }))}
        />
      </div>
      <div className="config-hub-body">
        {section === 'skills' && (
          <SkillTab config={config} onChange={onChange} />
        )}
        {section === 'experience' && (
          <ExperienceTab config={config} onChange={onChange} />
        )}
        {section === 'memory' && (
          <MemoryTab config={config} onChange={onChange} />
        )}
      </div>
    </div>
  );
}
