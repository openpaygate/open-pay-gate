package security

import (
	"testing"
	"time"
)

func TestTOTPGenerateAndVerify(t *testing.T) {
	secret, err := GenerateTOTPSecret()
	if err != nil {
		t.Fatalf("generate secret: %v", err)
	}
	now := time.Unix(1796559120, 0).UTC()
	code, err := GenerateTOTPCode(secret, now)
	if err != nil {
		t.Fatalf("generate code: %v", err)
	}
	if !VerifyTOTP(secret, code, now) {
		t.Fatalf("expected current code %s to verify", code)
	}
	if !VerifyTOTP(secret, code, now.Add(30*time.Second)) {
		t.Fatalf("expected +30s skew to verify")
	}
	if VerifyTOTP(secret, code, now.Add(90*time.Second)) {
		t.Fatalf("expected +90s skew to fail")
	}
}
