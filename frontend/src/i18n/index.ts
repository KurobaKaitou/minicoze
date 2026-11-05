/**
 * 轻量 i18n 骨架。
 * 学习版默认中文直出（antd 已配 zh_CN），此模块为后续英文版预留：
 * - 文案统一从 t(key) 取
 * - 切换 locale 后 antd ConfigProvider 换 locale 包即可
 * 当前仅内置少量公共文案演示用法，页面文案迁移按需进行。
 */
export type Locale = 'zh-CN' | 'en-US';

const messages: Record<Locale, Record<string, string>> = {
  'zh-CN': {
    'nav.workspace': '工作空间',
    'nav.apps': '应用',
    'nav.library': '资源库',
    'nav.templates': '模板商店',
    'nav.models': '模型服务',
    'nav.observability': '观测',
    'nav.eval': '评测',
    'nav.develop': '开发',
    'common.create': '创建',
    'common.delete': '删除',
    'common.publish': '发布',
    'common.save': '保存',
    'common.cancel': '取消',
    'common.search': '搜索',
    'common.loading': '加载中…',
  },
  'en-US': {
    'nav.workspace': 'Workspace',
    'nav.apps': 'Apps',
    'nav.library': 'Library',
    'nav.templates': 'Templates',
    'nav.models': 'Model Service',
    'nav.observability': 'Observability',
    'nav.eval': 'Eval',
    'nav.develop': 'Develop',
    'common.create': 'Create',
    'common.delete': 'Delete',
    'common.publish': 'Publish',
    'common.save': 'Save',
    'common.cancel': 'Cancel',
    'common.search': 'Search',
    'common.loading': 'Loading…',
  },
};

let currentLocale: Locale = 'zh-CN';

export function setLocale(locale: Locale) {
  currentLocale = locale;
}

export function getLocale(): Locale {
  return currentLocale;
}

/** 取文案；缺失时回退中文，再回退 key 本身 */
export function t(key: string): string {
  return messages[currentLocale][key] ?? messages['zh-CN'][key] ?? key;
}
