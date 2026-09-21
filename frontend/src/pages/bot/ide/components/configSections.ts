import type { BotConfig } from '@/service/types';

/** 配置中枢的三个分区 */
export type SectionKey = 'skills' | 'experience' | 'memory';

/**
 * 每个分区当前的「已被配置」项数，用于图标栏角标。
 *
 * 这一栏的全部意义是「扫一眼就知道这个智能体挂了什么」，所以：
 * - 记的是**已配置的项数**，不是可选项总数（后者与这个智能体无关）
 * - 0 不显示角标（空的就是空的，不占视觉重量）
 */
export function sectionCount(config: BotConfig, key: SectionKey): number {
  switch (key) {
    case 'skills':
      return (
        config.plugin_ids.length +
        config.workflow_ids.length +
        config.knowledge_ids.length +
        config.database_ids.length
      );
    case 'experience':
      return (
        (config.opening_statement.trim() ? 1 : 0) +
        (config.suggested_questions.length > 0 ? 1 : 0)
      );
    case 'memory':
      return (
        (config.long_term_memory_enabled ? 1 : 0) +
        config.variables.length +
        config.shortcut_commands.length
      );
  }
}
