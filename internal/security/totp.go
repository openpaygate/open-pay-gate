package security

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1"
	"encoding/base32"
	"encoding/binary"
	"fmt"
	"strings"
	"sync"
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
	return generateTOTPForStep(base32Secret, uint64(t.UTC().Unix()/30))
}

func generateTOTPForStep(base32Secret string, step uint64) (string, error) {
	norm := strings.TrimRight(strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(base32Secret), " ", "")), "=")
	key, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(norm)
	if err != nil {
		return "", fmt.Errorf("invalid base32 totp secret: %w", err)
	}
	var buf [8]byte
	binary.BigEndian.PutUint64(buf[:], step)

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
	_, ok := VerifyTOTPStep(base32Secret, code, now)
	return ok
}

// VerifyTOTPStep validates a 6-digit TOTP code and returns the matched 30s time step.
func VerifyTOTPStep(base32Secret, code string, now time.Time) (uint64, bool) {
	code = strings.TrimSpace(code)
	if len(code) != 6 {
		return 0, false
	}
	baseStep := now.UTC().Unix() / 30
	for _, delta := range []int64{-1, 0, 1} {
		step := baseStep + delta
		if step < 0 {
			continue
		}
		expected, err := generateTOTPForStep(base32Secret, uint64(step))
		if err == nil && hmac.Equal([]byte(expected), []byte(code)) {
			return uint64(step), true
		}
	}
	return 0, false
}

// TOTPReplayGuard prevents a valid TOTP code from being replayed within its 90s acceptance window.
type TOTPReplayGuard struct {
	mu       sync.Mutex
	lastStep map[string]uint64
}

func NewTOTPReplayGuard() *TOTPReplayGuard {
	return &TOTPReplayGuard{lastStep: make(map[string]uint64)}
}

// VerifyOnce verifies code and rejects any step <= the last accepted step for subjectID.
func (g *TOTPReplayGuard) VerifyOnce(subjectID, base32Secret, code string, now time.Time) bool {
	step, ok := VerifyTOTPStep(base32Secret, code, now)
	if !ok {
		return false
	}
	if g == nil {
		return true
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	if prev, exists := g.lastStep[subjectID]; exists && step <= prev {
		return false
	}
	g.lastStep[subjectID] = step
	return true
}
