import { useQuery } from '@tanstack/react-query';
import { modelApi } from '@/service/model';
import { knowledgeApi } from '@/service/knowledge';
import { pluginApi } from '@/service/plugin';
import { useSpaceStore } from '@/stores/space';

/**
 * 画布内联表单与详情 Drawer 共用的下拉选项 hooks。
 * 唯一出处在这里：两处表单字段漂移就是这么来的，别再各写一份。
 */

/** 需要模型选项的节点表单里拉取已启用模型 */
export function useModelOptions() {
  const { data: models = [] } = useQuery({
    queryKey: ['models'],
    queryFn: modelApi.list,
  });
  return models
    .filter((m) => m.status === 1)
    .map((m) => ({ value: m.model_id, label: m.display_name || m.name }));
}

/** 当前空间 ID（字符串；space_id 是雪花 ID，严禁 Number()） */
export function useSpaceId(): string {
  const space = useSpaceStore((s) => s.currentSpace);
  return space?.space_id ? String(space.space_id) : '';
}

/**
 * 插件下拉：接真实后端。
 * 此前的 `/skill/resources` 是前端 mock 端点，VITE_ENABLE_MOCK=false 时永远返回空，
 * 真实联调下插件 / 知识库节点根本选不到东西。
 */
export function usePluginOptions() {
  const spaceId = useSpaceId();
  const { data: plugins = [] } = useQuery({
    queryKey: ['plugins', spaceId],
    queryFn: () => pluginApi.list(spaceId),
    enabled: !!spaceId,
  });
  return plugins.map((p) => ({ value: String(p.plugin_id), label: p.name }));
}

/** 知识库下拉（同样接真实后端；多库检索用多选） */
export function useKnowledgeOptions() {
  const spaceId = useSpaceId();
  const { data: knowledges = [] } = useQuery({
    queryKey: ['knowledges', spaceId],
    queryFn: () => knowledgeApi.list(spaceId),
    enabled: !!spaceId,
  });
  return knowledges.map((k) => ({
    value: String(k.knowledge_id),
    label: k.name,
  }));
}
