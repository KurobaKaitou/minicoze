/**
 * MSW mock 开关：
 * - VITE_ENABLE_MOCK=true  → 拦截 /api/*，走本地 mock（开发默认）
 * - VITE_ENABLE_MOCK=false → 直连真实后端（Vite proxy /api → 127.0.0.1:8080）
 */
export async function enableMocking(): Promise<void> {
  if (import.meta.env.VITE_ENABLE_MOCK !== 'true') return;
  const { worker } = await import('./browser');
  await worker.start({
    onUnhandledRequest: 'bypass',
    quiet: true,
  });
}
