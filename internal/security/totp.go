package security

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1"
	"encoding/base32"
	"encoding/binary"
	"fmt"
	"strings"
	"time"
)

// GenerateTOTPSecret creates a 20-byte RFC 6238 Base32 secret (no padding).
func GenerateTOTPSecret() (string, error) {
	b := make([]byte, 20)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(b), nil
}

// GenerateTOTPCode computes a 6-digit RFC 6238 TOTP code for the given time step (30s).
func GenerateTOTPCode(base32Secret string, t time.Time) (string, error) {
	norm := strings.TrimRight(strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(base32Secret), " ", "")), "=")
	key, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(norm)
	if err != nil {
		return "", fmt.Errorf("invalid base32 totp secret: %w", err)
	}

	counter := uint64(t.UTC().Unix() / 30)
	var buf [8]byte
	binary.BigEndian.PutUint64(buf[:], counter)

	mac := hmac.New(sha1.New, key)
	mac.Write(buf[:])
	sum := mac.Sum(nil)

	offset := sum[len(sum)-1] & 0x0f
	codeInt := (int(sum[offset]&0x7f) << 24) |
		(int(sum[offset+1]&0xff) << 16) |
		(int(sum[offset+2]&0xff) << 8) |
		int(sum[offset+3]&0xff)

	return fmt.Sprintf("%06d", codeInt%1_000_000), nil
}

// VerifyTOTP validates a 6-digit TOTP code allowing ±1 time-step (30s) clock skew.
func VerifyTOTP(base32Secret, code string, now time.Time) bool {
	code = strings.TrimSpace(code)
	if len(code) != 6 {
		return false
	}
	for _, delta := range []time.Duration{-30 * time.Second, 0, 30 * time.Second} {
		expected, err := GenerateTOTPCode(base32Secret, now.Add(delta))
		if err == nil && hmac.Equal([]byte(expected), []byte(code)) {
			return true
		}
	}
	return false
}
