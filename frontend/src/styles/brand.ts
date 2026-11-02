/**
 * MiniCoze 品牌色单一事实来源。
 * antd token（app/App.tsx 的 GLOBAL_TOKENS）从这里引用；
 * global.css 的 --mc-primary 等无法读取 JS 常量，需人工保持同步。
 *
 * 设计语言 v2（中性灰底 + 靛蓝点缀）：品牌色保留 #5147e5，但只用于
 * 主按钮 / active 态 / 链接等「行动点」；大面积视觉由中性灰阶承担。
 */
export const BRAND = {
  /** 品牌主色（靛蓝，AI 产品感） */
  primary: '#5147e5',
  primaryHover: '#695df0',
  primaryActive: '#4038c7',
  primaryBg: '#eff0fd',
  /** 侧边栏 logo 渐变 */
  logoGradient: 'linear-gradient(135deg, #6a5acd 0%, #5147e5 100%)',
  // 语义状态色（成对：文字色 + 浅底色）。暗色套对应值在 global.css 的
  // html[data-theme='dark'] 里维护，antd 组件的 colorSuccess 等在 App.tsx 按 mode 注入。
  success: '#0f8a4d',
  successBg: '#e8f7ee',
  warning: '#b8770a',
  warningBg: '#fff6e6',
  error: '#d03050',
  errorBg: '#feecec',
} as const;
