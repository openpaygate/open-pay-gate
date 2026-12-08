package rate

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/shopspring/decimal"
)

type cachedRate struct {
	usdPerFiat decimal.Decimal
	fetchedAt  time.Time
}

// Provider fetches fiat -> USD exchange rates with multi-source fallback,
// optional fixed fiat-per-USD overrides, optional markup (bps), and 30m stale cache.
type Provider struct {
	client          *http.Client
	mu              sync.RWMutex
	cache           map[string]cachedRate
	freshTTL        time.Duration
	maxStale        time.Duration
	markupBps       int
	fixedFiatPerUSD map[string]decimal.Decimal
}

func NewProvider() *Provider {
	return NewProviderWithOptions(0, nil)
}

func NewProviderWithOptions(markupBps int, fixedFiatPerUSD map[string]decimal.Decimal) *Provider {
	overrides := make(map[string]decimal.Decimal, len(fixedFiatPerUSD))
	for k, v := range fixedFiatPerUSD {
		if v.GreaterThan(decimal.Zero) {
			overrides[strings.ToUpper(strings.TrimSpace(k))] = v
		}
	}
	return &Provider{
		client:          &http.Client{Timeout: 5 * time.Second},
		cache:           make(map[string]cachedRate),
		freshTTL:        60 * time.Second,
		maxStale:        30 * time.Minute,
		markupBps:       markupBps,
		fixedFiatPerUSD: overrides,
	}
}

// UpdateOptions atomically updates markup bps and fixed fiat-per-USD overrides at runtime.
func (p *Provider) UpdateOptions(markupBps int, fixedFiatPerUSD map[string]decimal.Decimal) {
	overrides := make(map[string]decimal.Decimal, len(fixedFiatPerUSD))
	for k, v := range fixedFiatPerUSD {
		if v.GreaterThan(decimal.Zero) {
			overrides[strings.ToUpper(strings.TrimSpace(k))] = v
		}
	}
	p.mu.Lock()
	p.markupBps = markupBps
	p.fixedFiatPerUSD = overrides
	p.mu.Unlock()
}

// GetUSDPerFiat returns how many USD equal 1 unit of fiatCurrency (e.g. USD=1.0, CNY≈0.138).
func (p *Provider) GetUSDPerFiat(ctx context.Context, fiatCurrency string) (decimal.Decimal, error) {
	code := strings.ToUpper(strings.TrimSpace(fiatCurrency))
	if code == "" || code == "USD" || code == "USDT" || code == "USDC" {
		return decimal.NewFromInt(1), nil
	}

	p.mu.RLock()
	fixed, hasFixed := p.fixedFiatPerUSD[code]
	cached, ok := p.cache[code]
	markupBps := p.markupBps
	p.mu.RUnlock()

	// Fixed override takes precedence (e.g. CNY=7.30 means 1 USD = 7.30 CNY => 1 CNY = 1/7.30 USD)
	if hasFixed && fixed.GreaterThan(decimal.Zero) {
		return decimal.NewFromInt(1).DivRound(fixed, 8), nil
	}

	now := time.Now()
	if ok && now.Sub(cached.fetchedAt) <= p.freshTTL {
		return applyMarkupBps(cached.usdPerFiat, markupBps), nil
	}

	rate, err := p.fetchMultiSource(ctx, code)
	if err == nil {
		p.mu.Lock()
		p.cache[code] = cachedRate{usdPerFiat: rate, fetchedAt: now}
		markupBps = p.markupBps
		p.mu.Unlock()
		return applyMarkupBps(rate, markupBps), nil
	}

	// Fallback to stale cache up to 30 minutes
	if ok && now.Sub(cached.fetchedAt) <= p.maxStale {
		return applyMarkupBps(cached.usdPerFiat, markupBps), nil
	}
	return decimal.Zero, fmt.Errorf("failed to fetch rate for %s: %w", code, err)
}

func applyMarkupBps(rate decimal.Decimal, markupBps int) decimal.Decimal {
	if markupBps == 0 {
		return rate
	}
	factor := decimal.NewFromInt(10000 + int64(markupBps)).Div(decimal.NewFromInt(10000))
	return rate.Mul(factor).Round(8)
}

func (p *Provider) fetchMultiSource(ctx context.Context, code string) (decimal.Decimal, error) {
	if r, err := p.fetchFrankfurter(ctx, code); err == nil {
		return r, nil
	}
	return p.fetchOpenERAPI(ctx, code)
}

func (p *Provider) fetchFrankfurter(ctx context.Context, code string) (decimal.Decimal, error) {
	url := fmt.Sprintf("https://api.frankfurter.app/latest?from=%s&to=USD", code)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return decimal.Zero, err
	}
	resp, err := p.client.Do(req)
	if err != nil {
		return decimal.Zero, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return decimal.Zero, fmt.Errorf("frankfurter status %d", resp.StatusCode)
	}
	var body struct {
		Rates map[string]json.Number `json:"rates"`
	}
	dec := json.NewDecoder(resp.Body)
	dec.UseNumber()
	if err := dec.Decode(&body); err != nil {
		return decimal.Zero, err
	}
	n, ok := body.Rates["USD"]
	if !ok {
		return decimal.Zero, fmt.Errorf("USD rate missing")
	}
	return decimal.NewFromString(n.String())
}

func (p *Provider) fetchOpenERAPI(ctx context.Context, code string) (decimal.Decimal, error) {
	url := fmt.Sprintf("https://open.er-api.com/v6/latest/%s", code)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return decimal.Zero, err
	}
	resp, err := p.client.Do(req)
	if err != nil {
		return decimal.Zero, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return decimal.Zero, fmt.Errorf("open.er-api status %d", resp.StatusCode)
	}
	var body struct {
		Rates map[string]json.Number `json:"rates"`
	}
	dec := json.NewDecoder(resp.Body)
	dec.UseNumber()
	if err := dec.Decode(&body); err != nil {
		return decimal.Zero, err
	}
	n, ok := body.Rates["USD"]
	if !ok {
		return decimal.Zero, fmt.Errorf("USD rate missing")
	}
	return decimal.NewFromString(n.String())
}
