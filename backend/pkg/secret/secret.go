package secret

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"os"
)

func New() (Encryptor, error) {
	msk := os.Getenv("MODEL_SECRET_KEY")
	return newAesGCM(msk)
}

type Encryptor interface {
	Encrypt(plaintext string) (string, error)
	Decrypt(ciphertext string) (string, error)
}

type aesGCM struct {
	gcm cipher.AEAD
}

func newAesGCM(secret string) (Encryptor, error) {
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
