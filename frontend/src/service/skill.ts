import { get } from './http';
import type { SkillResources } from './types';

export const skillApi = {
  /** 技能资源列表（插件/工作流/知识库/数据库），P0 mock，P1/P2 拆成各域真实接口 */
  resources: () => get<SkillResources>('/skill/resources'),
};
