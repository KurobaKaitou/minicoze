import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Spin } from 'antd';
import { authApi } from '@/service/auth';
import { spaceApi } from '@/service/space';
import { useAuthStore } from '@/stores/auth';
import { useSpaceStore } from '@/stores/space';

/** 登录守卫：加载当前用户与默认空间；未登录跳转 /login */
export function AuthGuard({ children }: { children: ReactNode }) {
  const { user, setUser } = useAuthStore();
  const setCurrentSpace = useSpaceStore((s) => s.setCurrentSpace);
  const location = useLocation();
  const [loading, setLoading] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const me = await authApi.me();
        if (!cancelled) setUser(me);
        const spaces = await spaceApi.list();
        if (!cancelled && spaces.length > 0) setCurrentSpace(spaces[0]);
      } catch {
        // 401 已由 http 层处理跳转；此处静默
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (loading === null || loading) {
    return (
      <div className="page-loading">
        <Spin size="large" />
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return <>{children}</>;
}
