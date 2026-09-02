/**
 * MiniCoze 品牌色单一事实来源。
 * antd token（app/App.tsx 的 GLOBAL_TOKENS）从这里引用；
 * global.css 的 --mc-primary 等无法读取 JS 常量，需人工保持同步。
 */
export const BRAND = {
  /** 品牌主色（靛蓝，AI 产品感） */
  primary: '#5147e5',
  primaryHover: '#695df0',
  primaryActive: '#4038c7',
  primaryBg: '#eeedfc',
  /** 侧边栏 logo 渐变 */
  logoGradient: 'linear-gradient(135deg, #6a5acd 0%, #5147e5 100%)',
} as const;
