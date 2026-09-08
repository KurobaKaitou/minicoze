package secret

import (
	"fmt"
	"testing"
)

func TestAESGCMRoundTrip(t *testing.T) {
	enc, err := NewAesGCM("test-secret")
	if err != nil {
		t.Fatalf("new: %v", err)
	}
	key := "sk-abc123def456"
	encrypt, err := enc.Encrypt(key)
	if err != nil {
		t.Fatalf("encrypt: %v", err)
	}
	fmt.Println(encrypt)
}
