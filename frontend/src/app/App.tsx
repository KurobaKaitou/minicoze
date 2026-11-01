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
const GLOBAL_TOKENS = {
  colorPrimary: BRAND.primary,
  colorInfo: BRAND.primary,
  colorLink: BRAND.primary,
  borderRadius: 4,
  fontSize: 14,
  // 注意:不要在此硬编码 colorBgLayout 等背景 token —— 它们不随暗色 algorithm
  // 切换,会导致 Segmented 等组件在暗色下出现亮底。布局底色走 --mc-bg-layout。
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
        token: GLOBAL_TOKENS,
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
