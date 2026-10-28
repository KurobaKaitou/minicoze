import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { App, Button, Form, Input, Tabs } from 'antd';
import {
  authApi,
  type LoginPayload,
  type RegisterPayload,
} from '@/service/auth';
import { useAuthStore } from '@/stores/auth';
import type { User } from '@/service/types';

const emailPattern = /^[\w.+-]+@[\w-]+(\.[\w-]+)+$/;

const emailRules = [
  { required: true, message: '请输入邮箱' },
  {
    validator: (_: unknown, value: string) =>
      emailPattern.test(value ?? '')
        ? Promise.resolve()
        : Promise.reject(new Error('邮箱格式不正确')),
  },
];

export function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const setUser = useAuthStore((s) => s.setUser);
  const { message } = App.useApp();
  const [loading, setLoading] = useState(false);

  const finish = (user: User) => {
    setUser(user);
    const redirect = searchParams.get('redirect') ?? '';
    // 只接受站内绝对路径。//evil.com 和 /\evil.com 都以 '/' 开头，
    // 但浏览器会当成协议相对 URL 直接跳到外站（开方重定向）。
    const safe =
      redirect.startsWith('/') && !redirect.startsWith('//') && !redirect.startsWith('/\\')
        ? redirect
        : '/';
    navigate(safe, {replace: true});
  };

  const handleLogin = async (values: LoginPayload) => {
    setLoading(true);
    try {
      finish(await authApi.login(values));
    } catch (e) {
      message.error(e instanceof Error ? e.message : '登录失败');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (values: RegisterPayload) => {
    setLoading(true);
    try {
      finish(await authApi.register(values));
      message.success('注册成功');
    } catch (e) {
      message.error(e instanceof Error ? e.message : '注册失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-wrap">
      <div className="login-card">
        <div className="login-brand">
          <div className="logo">🤖</div>
          <h1>MiniCoze</h1>
          <p>手写学习版 AI 智能体开发平台</p>
        </div>

        <Tabs
          centered
          items={[
            {
              key: 'login',
              label: '登录',
              children: (
                <Form
                  layout="vertical"
                  onFinish={handleLogin}
                  requiredMark={false}
                >
                  <Form.Item name="email" label="邮箱" rules={emailRules}>
                    <Input placeholder="请输入邮箱" autoComplete="email" />
                  </Form.Item>
                  <Form.Item
                    name="password"
                    label="密码"
                    rules={[{ required: true, message: '请输入密码' }]}
                  >
                    <Input.Password placeholder="请输入密码" />
                  </Form.Item>
                  <Button
                    type="primary"
                    htmlType="submit"
                    block
                    loading={loading}
                    style={{ marginTop: 8 }}
                  >
                    登录
                  </Button>
                </Form>
              ),
            },
            {
              key: 'register',
              label: '注册',
              children: (
                <Form
                  layout="vertical"
                  onFinish={handleRegister}
                  requiredMark={false}
                >
                  <Form.Item
                    name="name"
                    label="昵称"
                    rules={[{ required: true, message: '请输入昵称' }]}
                  >
                    <Input placeholder="给自己起个名字" />
                  </Form.Item>
                  <Form.Item name="email" label="邮箱" rules={emailRules}>
                    <Input placeholder="请输入邮箱" autoComplete="email" />
                  </Form.Item>
                  <Form.Item
                    name="password"
                    label="密码"
                    rules={[
                      { required: true, message: '请输入密码' },
                      { min: 6, message: '密码至少 6 位' },
                    ]}
                  >
                    <Input.Password placeholder="至少 6 位" />
                  </Form.Item>
                  <Button
                    type="primary"
                    htmlType="submit"
                    block
                    loading={loading}
                    style={{ marginTop: 8 }}
                  >
                    注册并登录
                  </Button>
                </Form>
              ),
            },
          ]}
        />

        <div className="login-tip">
          Mock 环境下任意邮箱+密码均可登录 · 后端就绪后自动切换
        </div>
      </div>
    </div>
  );
}

export default LoginPage;
