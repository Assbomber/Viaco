package auth

import "testing"

func TestGenerateAndHashSessionToken(t *testing.T) {
	raw1, hash1, err := generateSessionToken()
	if err != nil {
		t.Fatalf("generateSessionToken() error = %v", err)
	}
	raw2, hash2, err := generateSessionToken()
	if err != nil {
		t.Fatalf("generateSessionToken() second call error = %v", err)
	}

	if raw1 == "" || hash1 == "" {
		t.Fatalf("expected non-empty raw token and hash")
	}
	if raw1 == hash1 {
		t.Fatalf("expected stored hash to differ from raw token")
	}
	if hashToken(raw1) != hash1 {
		t.Fatalf("hashToken(raw1) mismatch: got %q, want %q", hashToken(raw1), hash1)
	}
	if raw1 == raw2 || hash1 == hash2 {
		t.Fatalf("expected unique tokens across calls")
	}
}
