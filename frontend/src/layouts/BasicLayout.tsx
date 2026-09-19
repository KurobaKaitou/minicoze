import { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Avatar, Dropdown, Empty, Input, Popover, Select, Spin } from 'antd';
import type { MenuProps } from 'antd';
import {
  ApiOutlined,
  AppstoreOutlined,
  CommentOutlined,
  CodeOutlined,
  FolderOutlined,
  LogoutOutlined,
  MoonOutlined,
  RocketOutlined,
  SearchOutlined,
  ShopOutlined,
  SunOutlined,
} from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { searchApi } from '@/service/develop';
import { authApi } from '@/service/auth';
import { spaceApi } from '@/service/space';
import { useAuthStore } from '@/stores/auth';
import { useSpaceStore } from '@/stores/space';
import { useThemeStore } from '@/stores/theme';
import { t } from '@/i18n';
import type { SearchItem } from '@/service/develop';
import { SettingOutlined, UserOutlined } from '@ant-design/icons';

const NAV_ITEMS = [
  { to: '/chat', label: t('nav.chat'), icon: CommentOutlined },
  { to: '/bot', label: t('nav.workspace'), icon: AppstoreOutlined },
  { to: '/apps', label: t('nav.apps'), icon: RocketOutlined },
  { to: '/library', label: t('nav.library'), icon: FolderOutlined },
  { to: '/templates', label: t('nav.templates'), icon: ShopOutlined },
  { to: '/models', label: t('nav.models'), icon: ApiOutlined },
  { to: '/develop', label: t('nav.develop'), icon: CodeOutlined },
];

const TYPE_LABEL: Record<SearchItem['type'], string> = {
  bot: '智能体',
  workflow: '工作流',
  knowledge: '知识库',
  plugin: '插件',
  prompt: '提示词',
};

export function BasicLayout() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const { mode, toggle } = useThemeStore();
  const space = useSpaceStore((s) => s.currentSpace);
  const setCurrentSpace = useSpaceStore((s) => s.setCurrentSpace);

  // 空间列表(i18n 渲染时机也需要本组件响应语言变化,故在组件内再取一次导航文案)
  const { data: spaces = [] } = useQuery({
    queryKey: ['spaces'],
    queryFn: spaceApi.list,
  });
  useEffect(() => {
    if (spaces.length > 0 && !space) setCurrentSpace(spaces[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spaces]);

  const navText = [
    { to: '/chat', label: t('nav.chat') },
    { to: '/bot', label: t('nav.workspace') },
    { to: '/apps', label: t('nav.apps') },
    { to: '/library', label: t('nav.library') },
    { to: '/templates', label: t('nav.templates') },
    { to: '/models', label: t('nav.models') },
    { to: '/develop', label: t('nav.develop') },
  ];

  const [keyword, setKeyword] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>();

  const { data: results = [], isFetching } = useQuery({
    queryKey: ['global-search', keyword],
    queryFn: () => searchApi.global(keyword),
    enabled: searchOpen && keyword.trim().length > 0,
  });

  const handleLogout = async () => {
    try {
      await authApi.logout();
    } finally {
      setUser(null);
      navigate('/login', { replace: true });
    }
  };

  const userMenu: MenuProps['items'] = useMemo(
    () => [
      {
        key: 'settings',
        icon: <SettingOutlined />,
        label: '个人设置',
        onClick: () => navigate('/settings'),
      },
      {
        key: 'space',
        icon: <UserOutlined />,
        label: '空间成员',
        onClick: () => navigate('/space'),
      },
      {
        key: 'theme',
        icon: mode === 'light' ? <MoonOutlined /> : <SunOutlined />,
        label: mode === 'light' ? '切换暗色模式' : '切换亮色模式',
        onClick: toggle,
      },
      { type: 'divider' },
      {
        key: 'logout',
        icon: <LogoutOutlined />,
        label: '退出登录',
        onClick: handleLogout,
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mode],
  );

  const onSearchChange = (value: string) => {
    setKeyword(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(
      () => setSearchOpen(value.trim().length > 0),
      300,
    );
  };

  const go = (path: string) => {
    setSearchOpen(false);
    setKeyword('');
    navigate(path);
  };

  return (
    <div className="app-shell">
      <aside className="app-sider">
        <div className="sider-logo" onClick={() => navigate('/bot')}>
          <span className="sider-logo-icon">🤖</span>
          <span className="sider-logo-text">MiniCoze</span>
        </div>

        <div className="sider-space">
          <Select
            size="small"
            style={{ width: '100%' }}
            value={space?.space_id}
            onChange={(v) => {
              const next = spaces.find((sp) => sp.space_id === v);
              if (next) {
                setCurrentSpace(next);
                // 切空间后各资源列表都要刷新
                queryClient.invalidateQueries();
              }
            }}
            options={spaces.map((sp) => ({
              value: sp.space_id,
              label: `${sp.space_type === 'personal' ? '🏠' : '👥'} ${sp.name}`,
            }))}
          />
        </div>

        <div className="sider-search">
          <Popover
            open={
              searchOpen &&
              (results.length > 0 || isFetching || keyword.trim().length > 0)
            }
            placement="bottomLeft"
            content={
              <div className="search-popover">
                {isFetching ? (
                  <div className="search-loading">
                    <Spin size="small" />
                  </div>
                ) : results.length === 0 ? (
                  <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description="没有匹配结果"
                    style={{ margin: '12px 0' }}
                  />
                ) : (
                  results.map((r) => (
                    <div
                      key={`${r.type}-${r.id}`}
                      className="search-result-item"
                      onClick={() => go(r.path)}
                    >
                      <span className="search-result-type">
                        {TYPE_LABEL[r.type]}
                      </span>
                      <div className="search-result-body">
                        <div className="search-result-name">{r.name}</div>
                        <div className="search-result-desc">
                          {r.description}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            }
          >
            <Input
              prefix={<SearchOutlined />}
              placeholder="全局搜索"
              allowClear
              size="small"
              value={keyword}
              onChange={(e) => onSearchChange(e.target.value)}
            />
          </Popover>
        </div>

        <nav className="sider-nav">
          {NAV_ITEMS.map(({ to, icon: Icon }, i) => {
            const label = navText[i]?.label ?? '';
            return (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  `sider-nav-item${isActive ? ' active' : ''}`
                }
              >
                <Icon />
                <span>{label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="sider-footer">
          <Dropdown
            menu={{ items: userMenu }}
            trigger={['click']}
            placement="topRight"
          >
            <div className="sider-user">
              <Avatar
                size={26}
                shape="square"
                style={{ borderRadius: 4, backgroundColor: '#5147e5' }}
              >
                {(user?.name ?? '?').slice(0, 1).toUpperCase()}
              </Avatar>
              <span className="sider-user-name">{user?.name ?? '未登录'}</span>
            </div>
          </Dropdown>
        </div>
      </aside>

      <main className="app-main">
        <Outlet />
      </main>
    </div>
  );
}
