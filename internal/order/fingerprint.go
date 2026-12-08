package order

import (
	"crypto/rand"
	"math/big"

	"github.com/shopspring/decimal"

	"github.com/openpaygate/openpaygate/internal/domain"
)

var (
	fingerprintStep      = decimal.RequireFromString("0.0001") // 4 decimal places
	maxAbsoluteOffset    = decimal.RequireFromString("0.50")   // never add more than 0.50 USDT
	maxRelativeOffsetPct = decimal.RequireFromString("0.01")   // never add more than 1% of base amount
	minPoolOffset        = decimal.RequireFromString("0.0099")
)

// AllocateFingerprint selects a randomized unused 4-decimal amount above baseAmount
// while respecting collision sets and v1.1 max-offset bounds.
func AllocateFingerprint(baseAmount decimal.Decimal, activeAmounts []decimal.Decimal) (decimal.Decimal, error) {
	base := baseAmount.Round(2)
	if base.LessThanOrEqual(decimal.Zero) {
		return decimal.Zero, domain.ErrInvalidInput
	}

	used := make(map[string]struct{}, len(activeAmounts))
	for _, a := range activeAmounts {
		used[a.StringFixed(4)] = struct{}{}
	}

	// Compute max allowed offset: min(0.50, max(0.0099, base * 1%))
	maxOff := base.Mul(maxRelativeOffsetPct)
	if maxOff.LessThan(minPoolOffset) {
		maxOff = minPoolOffset
	}
	if maxOff.GreaterThan(maxAbsoluteOffset) {
		maxOff = maxAbsoluteOffset
	}

	maxSteps := int(maxOff.Div(fingerprintStep).IntPart())
	if maxSteps < 1 {
		maxSteps = 99
	}

	// Prefer the primary window [1..999] (0.0001..0.0999) when possible; expand up to maxSteps if saturated.
	primaryMax := 999
	if primaryMax > maxSteps {
		primaryMax = maxSteps
	}

	if candidate, ok := pickRandomUnused(base, 1, primaryMax, used); ok {
		return candidate, nil
	}
	if maxSteps > primaryMax {
		if candidate, ok := pickRandomUnused(base, primaryMax+1, maxSteps, used); ok {
			return candidate, nil
		}
	}
	return decimal.Zero, domain.ErrFingerprintExhausted
}

func pickRandomUnused(base decimal.Decimal, minStep, maxStep int, used map[string]struct{}) (decimal.Decimal, bool) {
	span := maxStep - minStep + 1
	if span <= 0 {
		return decimal.Zero, false
	}

	// Fast path: 32 random probes to avoid O(N) allocation when pool is sparse
	for i := 0; i < 32; i++ {
		offsetIdx := cryptoRandInt(span)
		step := minStep + offsetIdx
		cand := base.Add(fingerprintStep.Mul(decimal.NewFromInt(int64(step))))
		if _, exists := used[cand.StringFixed(4)]; !exists {
			return cand, true
		}
	}

	// Deterministic randomized sweep fallback when pool is dense
	start := cryptoRandInt(span)
	for i := 0; i < span; i++ {
		step := minStep + ((start + i) % span)
		cand := base.Add(fingerprintStep.Mul(decimal.NewFromInt(int64(step))))
		if _, exists := used[cand.StringFixed(4)]; !exists {
			return cand, true
		}
	}
	return decimal.Zero, false
}

func cryptoRandInt(n int) int {
	if n <= 1 {
		return 0
	}
	v, err := rand.Int(rand.Reader, big.NewInt(int64(n)))
	if err != nil {
		return 0
	}
	return int(v.Int64())
}
