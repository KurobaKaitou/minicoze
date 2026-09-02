import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { App as AntApp, ConfigProvider, theme as antdTheme } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { AuthGuard } from './AuthGuard';
import { BasicLayout } from '@/layouts/BasicLayout';
import { LoginPage } from '@/pages/login';
import { BotListPage } from '@/pages/bot/list';
import { AgentIdePage } from '@/pages/bot/ide';
import { ModelPage } from '@/pages/model';
import { LibraryPage } from '@/pages/library';
import { useThemeStore } from '@/stores/theme';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 30_000,
    },
  },
});

/** 全局设计 token：统一色板与圆角，后续视觉优化在此调整 */
const GLOBAL_TOKENS = {
  borderRadius: 8,
  fontSize: 14,
};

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
              </Route>
              <Route path="*" element={<Navigate to="/bot" replace />} />
            </Routes>
          </BrowserRouter>
        </QueryClientProvider>
      </AntApp>
    </ConfigProvider>
  );
}
