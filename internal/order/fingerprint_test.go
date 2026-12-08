package order

import (
	"testing"

	"github.com/shopspring/decimal"
)

func TestAllocateFingerprint(t *testing.T) {
	base := decimal.RequireFromString("19.90")
	var used []decimal.Decimal

	seen := make(map[string]struct{})
	for i := 0; i < 200; i++ {
		amt, err := AllocateFingerprint(base, used)
		if err != nil {
			t.Fatalf("allocation %d failed: %v", i, err)
		}
		key := amt.StringFixed(4)
		if _, dup := seen[key]; dup {
			t.Fatalf("duplicate fingerprint allocated: %s", key)
		}
		if !amt.GreaterThan(base) {
			t.Fatalf("expected fingerprint > base, got %s", key)
		}
		seen[key] = struct{}{}
		used = append(used, amt)
	}
}
