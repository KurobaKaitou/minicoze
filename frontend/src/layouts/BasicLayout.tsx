import { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Avatar, Button, Dropdown, Empty, Input, Popover, Spin, Tooltip } from 'antd';
import type { InputRef, MenuProps } from 'antd';
import {
  ApiOutlined,
  AppstoreOutlined,
  CodeOutlined,
  FolderOutlined,
  ExperimentOutlined,
  LineChartOutlined,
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
  { to: '/bot', label: t('nav.workspace'), icon: AppstoreOutlined },
  { to: '/apps', label: t('nav.apps'), icon: RocketOutlined },
  { to: '/library', label: t('nav.library'), icon: FolderOutlined },
  { to: '/templates', label: t('nav.templates'), icon: ShopOutlined },
  { to: '/models', label: t('nav.models'), icon: ApiOutlined },
  { to: '/observability', label: t('nav.observability'), icon: LineChartOutlined },
  { to: '/eval', label: t('nav.eval'), icon: ExperimentOutlined },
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
    { to: '/bot', label: t('nav.workspace') },
    { to: '/apps', label: t('nav.apps') },
    { to: '/library', label: t('nav.library') },
    { to: '/templates', label: t('nav.templates') },
    { to: '/models', label: t('nav.models') },
    { to: '/observability', label: t('nav.observability') },
    { to: '/eval', label: t('nav.eval') },
    { to: '/develop', label: t('nav.develop') },
  ];

  const [keyword, setKeyword] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);

  /** 防抖后的查询词：气泡点开就能输入，输入值（keyword）与查询键分开 */
  const [query, setQuery] = useState('');
  const debounceRef = useRef<ReturnType<typeof setTimeout>>();

  const {
    data: results = [],
    isFetching,
    isError,
  } = useQuery({
    queryKey: ['global-search', query],
    queryFn: () => searchApi.global(query),
    enabled: query.trim().length > 0,
  });

  /** 搜索框：气泡展开后需要主动聚焦（autoFocus 会被挂载时机吃掉） */
  const searchInputRef = useRef<InputRef>(null);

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

  /** 输入即时回显，防抖后才作用到查询键上（避免每个按键都打一次接口） */
  const onSearchChange = (value: string) => {
    setKeyword(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => setQuery(value), 300);
  };

  const go = (path: string) => {
    setSearchOpen(false);
    setKeyword('');
    setQuery('');
    navigate(path);
  };

  return (
    <div className="app-shell">
      <aside className="app-sider">
        <div
          className="sider-logo"
          onClick={() => navigate('/bot')}
          title="MiniCoze · 回到工作空间"
        >
          <span className="sider-logo-icon">🤖</span>
        </div>

        {/* 空间切换：图标栏放不下 Select，收成一枚 emoji 按钮 + 下拉菜单 */}
        <div className="sider-space">
          <Dropdown
            trigger={['click']}
            placement="bottomLeft"
            menu={{
              // antd 菜单的 key 只能是 string，这里统一转字符串（选中态靠它比对）
              selectedKeys: space ? [String(space.space_id)] : [],
              items: spaces.map((sp) => ({
                key: String(sp.space_id),
                label: `${sp.space_type === 'personal' ? '🏠' : '👥'} ${sp.name}`,
                onClick: () => {
                  setCurrentSpace(sp);
                  // 切空间后各资源列表都要刷新
                  queryClient.invalidateQueries();
                },
              })),
            }}
          >
            <Button
              type="text"
              size="small"
              title={space ? `空间：${space.name}` : '选择空间'}
              aria-label="切换空间"
              icon={
                <span className="sider-space-icon">
                  {space?.space_type === 'personal' ? '🏠' : '👥'}
                </span>
              }
            />
          </Dropdown>
        </div>

        {/* 全局搜索：图标栏只留一个按钮，输入框移进气泡里 */}
        <div className="sider-search">
          <Popover
            open={searchOpen}
            onOpenChange={setSearchOpen}
            trigger="click"
            placement="rightTop"
            // 等展开动画结束再聚焦：挂载那一瞬间 input 还没进 DOM，autoFocus 不生效
            afterOpenChange={(open) => {
              if (open) searchInputRef.current?.focus();
            }}
            content={
              <div className="search-popover">
                <Input
                  ref={searchInputRef}
                  prefix={<SearchOutlined />}
                  placeholder="全局搜索"
                  allowClear
                  value={keyword}
                  onChange={(e) => onSearchChange(e.target.value)}
                />
                <div className="search-popover-body">
                  {isFetching ? (
                    <div className="search-loading">
                      <Spin size="small" />
                    </div>
                  ) : isError ? (
                    /* 后端还没有 /api/search 这个路由：说清楚，别糊成「没有匹配结果」 */
                    <Empty
                      image={Empty.PRESENTED_IMAGE_SIMPLE}
                      description="全局搜索接口还没实现"
                      style={{ margin: '12px 0' }}
                    />
                  ) : results.length === 0 ? (
                    <Empty
                      image={Empty.PRESENTED_IMAGE_SIMPLE}
                      description={
                        query.trim() ? '没有匹配结果' : '输入关键词开始搜索'
                      }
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
              </div>
            }
          >
            <Button
              type="text"
              size="small"
              title="全局搜索"
              aria-label="全局搜索"
              icon={<SearchOutlined />}
            />
          </Popover>
        </div>

        <nav className="sider-nav">
          {NAV_ITEMS.map(({ to, icon: Icon }, i) => {
            const label = navText[i]?.label ?? '';
            // 图标栏没有文字，语义全靠 Tooltip 补
            return (
              <Tooltip key={to} title={label} placement="right">
                <NavLink
                  to={to}
                  className={({ isActive }) =>
                    `sider-nav-item${isActive ? ' active' : ''}`
                  }
                >
                  <Icon />
                </NavLink>
              </Tooltip>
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
                style={{ borderRadius: 4, backgroundColor: 'var(--mc-primary)' }}
              >
                {(user?.name ?? '?').slice(0, 1).toUpperCase()}
              </Avatar>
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
