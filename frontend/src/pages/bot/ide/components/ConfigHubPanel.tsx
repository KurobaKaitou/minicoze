import { useState } from 'react';
import { Segmented } from 'antd';
import { SkillTab } from './SkillTab';
import { ExperienceTab } from './ExperienceTab';
import { MemoryTab } from './MemoryTab';
import type { BotConfig } from '@/service/types';

interface Props {
  config: BotConfig;
  onChange: (patch: Partial<BotConfig>) => void;
}

type SectionKey = 'skills' | 'experience' | 'memory';

const SECTIONS: { key: SectionKey; label: string }[] = [
  { key: 'skills', label: '技能' },
  { key: 'experience', label: '对话体验' },
  { key: 'memory', label: '记忆' },
];

/**
 * 板块一「配置中枢」：技能挂载 + 对话体验 + 记忆。
 * 窄列用 Segmented 快速切换；人设与模型逻辑已独立到中间「人设与回复逻辑」面板。
 */
export function ConfigHubPanel({ config, onChange }: Props) {
  const [section, setSection] = useState<SectionKey>('skills');

  return (
    <div className="config-hub">
      <div className="config-hub-nav">
        <Segmented
          block
          size="small"
          value={section}
          onChange={(v) => setSection(v as SectionKey)}
          options={SECTIONS.map((s) => ({
            value: s.key,
            label: s.label,
          }))}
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
