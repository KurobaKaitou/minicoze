package secret

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"os"
	"strings"
)

func New() (Encryptor, error) {
	msk := os.Getenv("MINICOZE_SECRET_KEY")
	if msk == "" {
		return nil, fmt.Errorf("MINICOZE_SECRET_KEY environment variable not set")
	}
	return NewAesGCM(msk)
}

type Encryptor interface {
	Encrypt(plaintext string) (string, error)
	Decrypt(ciphertext string) (string, error)
}

type aesGCM struct {
	gcm cipher.AEAD
}

func NewAesGCM(secret string) (Encryptor, error) {
	if secret == "" {
		return nil, fmt.Errorf("new aes-gcm: secret is empty")
	}
	key := sha256.Sum256([]byte(secret))
	block, err := aes.NewCipher(key[:])
	if err != nil {
		return nil, fmt.Errorf("new aes cipher: %w", err)
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, fmt.Errorf("new gcm: %w", err)
	}
	return &aesGCM{gcm: gcm}, nil
}

func (a *aesGCM) Encrypt(plaintext string) (string, error) {
	if plaintext == "" {
		return "", nil
	}
	nonce := make([]byte, a.gcm.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return "", fmt.Errorf("read nonce: %w", err)
	}
	sealed := a.gcm.Seal(nonce, nonce, []byte(plaintext), nil)
	return base64.StdEncoding.EncodeToString(sealed), nil
}

func (a *aesGCM) Decrypt(ciphertext string) (string, error) {
	if ciphertext == "" {
		return "", nil
	}
	sealed, err := base64.StdEncoding.DecodeString(ciphertext)
	if err != nil {
		return "", fmt.Errorf("decode base64: %w", err)
	}
	if len(sealed) < a.gcm.NonceSize() {
		return "", fmt.Errorf("decrypt ciphertext: nonce too short")
	}
	plaintext, err := a.gcm.Open(nil, sealed[:a.gcm.NonceSize()], sealed[a.gcm.NonceSize():], nil)
	if err != nil {
		return "", fmt.Errorf("open gcm: %w", err)
	}
	return string(plaintext), nil
}

const (
	maskRevealTail = 4 // 末尾保留的可见字符数
	maskMinBody    = 8 // 主体不超过该长度时整体掩码,不保留末尾
	maskStars      = 6 // 掩码固定长度,避免泄露真实长度
)

// MaskAPIKey 返回用于展示的脱敏 API Key:保留协议前缀(如 sk-)与末尾 maskRevealTail 位,
// 中间以固定数量的 '*' 代替;主体过短时整体掩码,避免泄露长度信息。
// 空串原样返回,表示未配置密钥。
func MaskAPIKey(key string) string {
	if key == "" {
		return ""
	}
	prefix, body := splitSchemePrefix(key)
	if len(body) <= maskMinBody {
		return prefix + strings.Repeat("*", maskStars)
	}
	return prefix + strings.Repeat("*", maskStars) + body[len(body)-maskRevealTail:]
}

// splitSchemePrefix 拆出形如 "sk-"、"hf_" 的协议前缀(2~4 个字母后跟一个 '-' 或 '_'),
// 不匹配时前缀为空、主体为原串。
func splitSchemePrefix(key string) (prefix, body string) {
	for i := 0; i < len(key); i++ {
		c := key[i]
		switch {
		case c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z':
		case (c == '-' || c == '_') && i >= 2 && i <= 4:
			return key[:i+1], key[i+1:]
		default:
			return "", key
		}
	}
	return "", key
}
