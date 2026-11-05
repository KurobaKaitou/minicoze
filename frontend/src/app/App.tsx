import { lazy, Suspense } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { App as AntApp, ConfigProvider, Spin, theme as antdTheme } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { AuthGuard } from './AuthGuard';
import { BasicLayout } from '@/layouts/BasicLayout';
import { useThemeStore } from '@/stores/theme';
import { BRAND } from '@/styles/brand';

// 路由级代码分割：FlowGram 等重型依赖进场后不会拖累首屏
const LoginPage = lazy(() => import('@/pages/login'));
const BotListPage = lazy(() => import('@/pages/bot/list'));
const AgentIdePage = lazy(() => import('@/pages/bot/ide'));
const ModelPage = lazy(() => import('@/pages/model'));
const LibraryPage = lazy(() => import('@/pages/library'));
const WorkflowEditorPage = lazy(() => import('@/pages/workflow/editor'));
const KnowledgeDetailPage = lazy(() => import('@/pages/knowledge/detail'));
const PluginDetailPage = lazy(() => import('@/pages/library/plugin/detail'));
const DatabaseDetailPage = lazy(() => import('@/pages/database/detail'));
const DevelopPage = lazy(() => import('@/pages/develop'));
const SpacePage = lazy(() => import('@/pages/space'));
const SettingsPage = lazy(() => import('@/pages/settings'));
const AppsPage = lazy(() => import('@/pages/apps'));
const TemplatesPage = lazy(() => import('@/pages/templates'));
const ObservabilityPage = lazy(() => import('@/pages/observability'));
const EvalPage = lazy(() => import('@/pages/eval'));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 30_000,
    },
  },
});

/**
 * 全局设计 token。品牌色与 global.css 的 --mc-* token 保持一致
 * （两处需同步修改，品牌色收敛到 styles/brand.ts）。
 */
const BASE_TOKENS = {
  colorPrimary: BRAND.primary,
  colorInfo: BRAND.primary,
  colorLink: BRAND.primary,
  borderRadius: 4,
  fontSize: 14,
  // 注意:不要在此硬编码 colorBgLayout 等背景 token —— 它们不随暗色 algorithm
  // 切换,会导致 Segmented 等组件在暗色下出现亮底。布局底色走 --mc-bg-layout。
};

/**
 * 文字 / 边框 / 语义色。显式设置的 token 不会被暗色 algorithm 重算，
 * 所以这三组必须按 mode 给两套（与 global.css 的暗色 --mc-* 保持一致），
 * 只在 BASE_TOKENS 里写亮色值会把暗色模式的组件文字染成深灰。
 */
const LIGHT_STATE_TOKENS = {
  colorText: '#1f2329',
  colorTextSecondary: '#4e5561',
  colorTextTertiary: '#8f959e',
  colorBorder: '#d4d9e0',
  colorBorderSecondary: '#e5e7eb',
  colorSplit: '#f0f2f4',
  colorSuccess: BRAND.success,
  colorWarning: BRAND.warning,
  colorError: BRAND.error,
};

const DARK_STATE_TOKENS = {
  colorText: 'rgba(255, 255, 255, 0.88)',
  colorTextSecondary: 'rgba(255, 255, 255, 0.65)',
  colorTextTertiary: 'rgba(255, 255, 255, 0.45)',
  colorBorder: '#3d3d47',
  colorBorderSecondary: '#2c2c34',
  colorSplit: '#232329',
  colorSuccess: '#4cc38a',
  colorWarning: '#e0a23c',
  colorError: '#e5484d',
};

function RouteFallback() {
  return (
    <div className="page-loading">
      <Spin size="large" />
    </div>
  );
}

export default function App() {
  const mode = useThemeStore((s) => s.mode);

  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        token: {
          ...BASE_TOKENS,
          ...(mode === 'dark' ? DARK_STATE_TOKENS : LIGHT_STATE_TOKENS),
        },
        algorithm:
          mode === 'dark'
            ? antdTheme.darkAlgorithm
            : antdTheme.defaultAlgorithm,
      }}
    >
      <AntApp>
        <QueryClientProvider client={queryClient}>
          <BrowserRouter>
            <Suspense fallback={<RouteFallback />}>
              <Routes>
                <Route path="/login" element={<LoginPage />} />
                <Route
                  element={
                    <AuthGuard>
                      <BasicLayout />
                    </AuthGuard>
                  }
                >
                  <Route path="/" element={<Navigate to="/bot" replace />} />
                  <Route path="/bot" element={<BotListPage />} />
                  <Route path="/bot/:botId" element={<AgentIdePage />} />
                  <Route path="/models" element={<ModelPage />} />
                  <Route path="/library" element={<LibraryPage />} />
                  <Route
                    path="/workflow/:workflowId"
                    element={<WorkflowEditorPage />}
                  />
                  <Route
                    path="/knowledge/:knowledgeId"
                    element={<KnowledgeDetailPage />}
                  />
                  <Route
                    path="/plugin/:pluginId"
                    element={<PluginDetailPage />}
                  />
                  <Route
                    path="/database/:databaseId"
                    element={<DatabaseDetailPage />}
                  />
                  <Route path="/develop" element={<DevelopPage />} />
                  <Route path="/space" element={<SpacePage />} />
                  <Route path="/settings" element={<SettingsPage />} />
                  <Route path="/apps" element={<AppsPage />} />
                  <Route path="/templates" element={<TemplatesPage />} />
                  <Route path="/observability" element={<ObservabilityPage />} />
                  <Route path="/eval" element={<EvalPage />} />
                </Route>
                <Route path="*" element={<Navigate to="/bot" replace />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </QueryClientProvider>
      </AntApp>
    </ConfigProvider>
  );
}
