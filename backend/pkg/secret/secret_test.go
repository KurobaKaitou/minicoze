package secret

import (
	"testing"
)

func TestAESGCMRoundTrip(t *testing.T) {
	enc, err := NewAesGCM("test-secret")
	if err != nil {
		t.Fatalf("new: %v", err)
	}
	key := "sk-abc123def456"
	encrypted, err := enc.Encrypt(key)
	if err != nil {
		t.Fatalf("encrypt: %v", err)
	}
	if encrypted == key {
		t.Fatalf("encrypt: ciphertext should differ from plaintext")
	}
	decrypted, err := enc.Decrypt(encrypted)
	if err != nil {
		t.Fatalf("decrypt: %v", err)
	}
	if decrypted != key {
		t.Fatalf("decrypt: got %q, want %q", decrypted, key)
	}
}

func TestEncryptEmpty(t *testing.T) {
	enc, err := NewAesGCM("test-secret")
	if err != nil {
		t.Fatalf("new: %v", err)
	}
	encrypted, err := enc.Encrypt("")
	if err != nil {
		t.Fatalf("encrypt: %v", err)
	}
	if encrypted != "" {
		t.Fatalf("encrypt: empty input should return empty output, got %q", encrypted)
	}
	decrypted, err := enc.Decrypt("")
	if err != nil {
		t.Fatalf("decrypt: %v", err)
	}
	if decrypted != "" {
		t.Fatalf("decrypt: empty input should return empty output, got %q", decrypted)
	}
}

func TestMaskAPIKey(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		{"", ""},                                 // 未配置密钥
		{"sk-abcdef1234567890", "sk-******7890"}, // 常规:保留前缀 + 末尾 4 位
		{"hf_ABCDEFGHIJK", "hf_******HIJK"},      // 下划线前缀
		{"sk-short", "sk-******"},                // 主体过短:整体掩码,不露末尾
		{"abcdefghijklmnop", "******mnop"},       // 无协议前缀
		{"abc", "******"},                        // 无前缀且过短
		{"sk-12345678", "sk-******"},             // 主体恰好等于阈值:整体掩码
	}
	for _, c := range cases {
		if got := MaskAPIKey(c.in); got != c.want {
			t.Errorf("MaskAPIKey(%q) = %q, want %q", c.in, got, c.want)
		}
	}
}
