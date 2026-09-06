import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { App, Button, Card, Form, Input } from 'antd';
import { PageHeader } from '@/components/PageHeader';
import { authApi } from '@/service/auth';
import { useAuthStore } from '@/stores/auth';

const EMOJIS = ['🙂', '😎', '🦊', '🐼', '🐯', '🐧', '🌟', '🚀', '🎯', '🌈'];

/** 个人设置:昵称/头像/密码修改 */
export function SettingsPage() {
  const { message } = App.useApp();
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const [profileForm] = Form.useForm();
  const [pwdForm] = Form.useForm();
  const [emoji, setEmoji] = useState<string>('🙂');

  // user 变化时同步到本地 UI 状态(渲染期重置模式)
  const [syncedUserId, setSyncedUserId] = useState<string | null>(null);
  if (user && user.user_id !== syncedUserId) {
    setSyncedUserId(user.user_id);
    profileForm.setFieldsValue({ name: user.name });
    // emoji 头像是前端本地扩展,持久化在 localStorage
    setEmoji(localStorage.getItem('minicoze_avatar_emoji') ?? '🙂');
  }

  const updateMutation = useMutation({
    mutationFn: authApi.update,
    onSuccess: (u) => {
      setUser(u);
      message.success('个人资料已更新');
    },
    onError: (e) => message.error(e.message),
  });

  const pwdMutation = useMutation({
    mutationFn: authApi.changePassword,
    onSuccess: () => {
      pwdForm.resetFields();
      message.success('密码已修改');
    },
    onError: (e) => message.error(e.message),
  });

  return (
    <div className="page" style={{ maxWidth: 720 }}>
      <PageHeader title="个人设置" subtitle="管理你的账号资料与登录密码" />

      <Card title="个人资料" style={{ marginBottom: 16 }}>
        <Form
          form={profileForm}
          layout="vertical"
          requiredMark={false}
          onFinish={(values) => {
            // emoji 头像为前端本地展示(后端 passport.User 无此字段)
            localStorage.setItem('minicoze_avatar_emoji', emoji);
            updateMutation.mutate({
              name: values.name,
              locale: user?.locale ?? 'zh-CN',
            });
          }}
        >
          <Form.Item label="头像">
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {EMOJIS.map((e) => (
                <button
                  key={e}
                  type="button"
                  onClick={() => setEmoji(e)}
                  style={{
                    width: 36,
                    height: 36,
                    fontSize: 20,
                    borderRadius: 4,
                    cursor: 'pointer',
                    border:
                      emoji === e
                        ? '2px solid var(--mc-primary)'
                        : '1px solid var(--mc-border)',
                    background: 'var(--mc-bg-container)',
                  }}
                >
                  {e}
                </button>
              ))}
            </div>
          </Form.Item>
          <Form.Item
            name="name"
            label="昵称"
            rules={[{ required: true, message: '昵称不能为空' }]}
          >
            <Input style={{ maxWidth: 320 }} />
          </Form.Item>
          <Button
            type="primary"
            htmlType="submit"
            loading={updateMutation.isPending}
          >
            保存资料
          </Button>
        </Form>
      </Card>

      <Card title="修改密码">
        <Form
          form={pwdForm}
          layout="vertical"
          requiredMark={false}
          onFinish={(values) => pwdMutation.mutate(values)}
        >
          <Form.Item
            name="old_password"
            label="原密码"
            rules={[{ required: true, message: '请输入原密码' }]}
          >
            <Input.Password style={{ maxWidth: 320 }} />
          </Form.Item>
          <Form.Item
            name="new_password"
            label="新密码"
            rules={[
              { required: true, message: '请输入新密码' },
              { min: 6, message: '至少 6 位' },
            ]}
          >
            <Input.Password style={{ maxWidth: 320 }} />
          </Form.Item>
          <Button
            type="primary"
            htmlType="submit"
            loading={pwdMutation.isPending}
          >
            修改密码
          </Button>
        </Form>
      </Card>
    </div>
  );
}

export default SettingsPage;
