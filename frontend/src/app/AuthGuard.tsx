import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Button, Empty, Spin } from 'antd';
import { ApiError } from '@/service/http';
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
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const me = await authApi.me();
        if (!cancelled) setUser(me);
        const spaces = await spaceApi.list();
        if (!cancelled && spaces.length > 0) setCurrentSpace(spaces[0]);
      } catch (e) {
        if (cancelled) return;
        // 401 由 http 层跳登录；其它错误（网络/5xx）不能当「未登录」，
        // 否则后端抖一下就把已经登录的人踢回登录页
        if (e instanceof ApiError) {
          if (e.code !== 40100) setLoadError(e.message);
        } else {
          setLoadError(e instanceof Error ? e.message : '会话校验失败');
        }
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
  if (loadError) {
    return (
      <div className="placeholder-wrap">
        <Empty description={loadError}>
          <Button type="primary" onClick={() => window.location.reload()}>
            重试
          </Button>
        </Empty>
      </div>
    );
  }
  if (!user) {
    return (
      <Navigate
        to={`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`}
        replace
      />
    );
  }
  return <>{children}</>;
}
