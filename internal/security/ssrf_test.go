package security

import (
	"errors"
	"net/netip"
	"testing"
)

func TestIsBlockedIP(t *testing.T) {
	blocked := []string{
		"127.0.0.1",
		"10.0.0.1",
		"172.16.0.1",
		"192.168.1.1",
		"169.254.169.254",
		"100.64.0.1",
		"0.0.0.0",
		"::1",
		"fc00::1",
		"fe80::1",
		"::ffff:127.0.0.1",
	}
	for _, s := range blocked {
		ip := netip.MustParseAddr(s)
		if !IsBlockedIP(ip) {
			t.Errorf("expected IP %s to be blocked", s)
		}
	}

	allowed := []string{
		"1.1.1.1",
		"8.8.8.8",
		"2606:4700:4700::1111",
	}
	for _, s := range allowed {
		ip := netip.MustParseAddr(s)
		if IsBlockedIP(ip) {
			t.Errorf("expected public IP %s to be allowed", s)
		}
	}
}

func TestValidateWebhookURL(t *testing.T) {
	if err := ValidateWebhookURL("https://merchant.example.com/webhook", false); err != nil {
		t.Fatalf("expected valid https URL, got %v", err)
	}
	if err := ValidateWebhookURL("http://merchant.example.com/webhook", false); !errors.Is(err, ErrBlockedWebhookURL) {
		t.Fatalf("expected http to be blocked when allowHTTP=false, got %v", err)
	}
	if err := ValidateWebhookURL("https://127.0.0.1/hook", false); !errors.Is(err, ErrBlockedWebhookURL) {
		t.Fatalf("expected loopback IP to be blocked, got %v", err)
	}
}
