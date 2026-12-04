package auth

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"fmt"
)

const sessionTokenBytes = 32 // 256 bits of entropy

// generateRandomString returns a base64url-encoded cryptographically random string.
func generateRandomString(numBytes int) (string, error) {
	b := make([]byte, numBytes)
	if _, err := rand.Read(b); err != nil {
		return "", fmt.Errorf("generate random bytes: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

// generateSessionToken creates a random raw token (sent to the browser cookie)
// and its SHA-256 hex digest (stored in the database).
func generateSessionToken() (raw string, hash string, err error) {
	raw, err = generateRandomString(sessionTokenBytes)
	if err != nil {
		return "", "", fmt.Errorf("generate random session token: %w", err)
	}
	return raw, hashToken(raw), nil
}

// hashToken returns the SHA-256 hex digest of a raw session token.
// Storing only the hash means a database leak cannot be used to hijack active sessions.
func hashToken(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}
