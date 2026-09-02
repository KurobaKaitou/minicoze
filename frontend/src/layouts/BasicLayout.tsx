import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Avatar, Dropdown } from 'antd';
import type { MenuProps } from 'antd';
import {
  ApiOutlined,
  AppstoreOutlined,
  FolderOutlined,
  LogoutOutlined,
  MoonOutlined,
  SunOutlined,
} from '@ant-design/icons';
import { authApi } from '@/service/auth';
import { useAuthStore } from '@/stores/auth';
import { useThemeStore } from '@/stores/theme';

const NAV_ITEMS = [
  { to: '/bot', label: '工作空间', icon: AppstoreOutlined },
  { to: '/library', label: '资源库', icon: FolderOutlined },
  { to: '/models', label: '模型服务', icon: ApiOutlined },
];

export function BasicLayout() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const { mode, toggle } = useThemeStore();

  const handleLogout = async () => {
    try {
      await authApi.logout();
    } finally {
      setUser(null);
      navigate('/login', { replace: true });
    }
  };

  const userMenu: MenuProps['items'] = [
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
  ];

  return (
    <div className="app-shell">
      <aside className="app-sider">
        <div className="sider-logo" onClick={() => navigate('/bot')}>
          <span className="sider-logo-icon">🤖</span>
          <span className="sider-logo-text">MiniCoze</span>
        </div>

        <nav className="sider-nav">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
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
          ))}
        </nav>

        <div className="sider-footer">
          <Dropdown
            menu={{ items: userMenu }}
            trigger={['click']}
            placement="topRight"
          >
            <div className="sider-user">
              <Avatar size={26} style={{ backgroundColor: '#6a5acd' }}>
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
