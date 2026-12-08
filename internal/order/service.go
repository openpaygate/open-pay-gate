package order

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"sync/atomic"
	"time"

	"github.com/shopspring/decimal"

	"github.com/openpaygate/openpaygate/internal/chain"
	"github.com/openpaygate/openpaygate/internal/domain"
	"github.com/openpaygate/openpaygate/internal/security"
)

type CreateOrderInput struct {
	Project         *domain.Project
	MerchantOrderID string
	IdempotencyKey  string
	FiatCurrency    string
	FiatAmount      decimal.Decimal
	Chain           string // optional: empty means delayed selection on checkout
	Asset           string // optional
	RedirectURL     string
	NotifyURL       string
	MetadataJSON    string
}

type Service struct {
	store              domain.Store
	rates              domain.RateProvider
	locker             domain.Locker
	quota              domain.QuotaGuard
	webhookAllowHTTP   bool
	activeChainChecker func(chainID string) bool
	walletSeq          atomic.Uint64
}

func NewService(store domain.Store, rates domain.RateProvider, locker domain.Locker, quota domain.QuotaGuard, webhookAllowHTTP bool) *Service {
	return &Service{
		store:            store,
		rates:            rates,
		locker:           locker,
		quota:            quota,
		webhookAllowHTTP: webhookAllowHTTP,
	}
}

// SetActiveChainChecker registers a predicate that verifies a chain's scanner is active before allowing payment selection.
func (s *Service) SetActiveChainChecker(fn func(chainID string) bool) {
	s.activeChainChecker = fn
}

func (s *Service) CreateOrder(ctx context.Context, in CreateOrderInput) (*domain.Order, error) {
	if in.Project == nil || strings.TrimSpace(in.MerchantOrderID) == "" {
		return nil, fmt.Errorf("%w: project and merchant_order_id are required", domain.ErrInvalidInput)
	}
	if in.FiatAmount.LessThanOrEqual(decimal.Zero) {
		return nil, fmt.Errorf("%w: fiat_amount must be positive", domain.ErrInvalidInput)
	}
	if in.NotifyURL != "" {
		if err := security.ValidateWebhookURL(in.NotifyURL, s.webhookAllowHTTP); err != nil {
			return nil, fmt.Errorf("%w: %v", domain.ErrInvalidInput, err)
		}
	}
	if redir := strings.TrimSpace(in.RedirectURL); redir != "" {
		u, err := url.Parse(redir)
		if err != nil || u.Host == "" || (u.Scheme != "https" && u.Scheme != "http") {
			return nil, fmt.Errorf("%w: redirect_url must be a valid http(s) URL", domain.ErrInvalidInput)
		}
	}

	if err := s.quota.AllowCreateOrder(ctx, in.Project.TenantID); err != nil {
		return nil, err
	}

	// Idempotency check
	if in.IdempotencyKey != "" {
		if existing, err := s.store.GetOrderByIdempotencyKey(ctx, in.Project.ID, in.IdempotencyKey); err == nil {
			return existing, nil
		}
	}

	usdPerFiat, err := s.rates.GetUSDPerFiat(ctx, in.FiatCurrency)
	if err != nil {
		return nil, err
	}
	baseUSD := in.FiatAmount.Mul(usdPerFiat).Round(2)

	now := time.Now().UTC()
	ttl := time.Duration(in.Project.OrderTTLSeconds) * time.Second
	if ttl <= 0 {
		ttl = 30 * time.Minute
	}
	grace := time.Duration(in.Project.GracePeriodSeconds) * time.Second
	if grace <= 0 {
		grace = 30 * time.Minute
	}

	ordIDHex, err := security.RandomHex(10)
	if err != nil {
		return nil, err
	}
	tokenHex, err := security.RandomHex(16) // 128-bit CSPRNG
	if err != nil {
		return nil, err
	}

	o := &domain.Order{
		ID:              "ord_" + ordIDHex,
		TenantID:        in.Project.TenantID,
		ProjectID:       in.Project.ID,
		MerchantOrderID: strings.TrimSpace(in.MerchantOrderID),
		IdempotencyKey:  strings.TrimSpace(in.IdempotencyKey),
		CheckoutToken:   "chk_" + tokenHex,
		FiatCurrency:    strings.ToUpper(strings.TrimSpace(in.FiatCurrency)),
		FiatAmount:      in.FiatAmount,
		LockedRate:      usdPerFiat,
		PaidAmount:      decimal.Zero,
		RedirectURL:     strings.TrimSpace(in.RedirectURL),
		NotifyURL:       strings.TrimSpace(in.NotifyURL),
		MetadataJSON:    in.MetadataJSON,
		Status:          domain.OrderStatusCreated,
		Version:         1,
		ExpiresAt:       now.Add(ttl),
		GraceUntil:      now.Add(ttl + grace),
		CreatedAt:       now,
		UpdatedAt:       now,
	}

	if strings.TrimSpace(in.Chain) == "" || strings.TrimSpace(in.Asset) == "" {
		if err := s.store.CreateOrder(ctx, o); err != nil {
			return nil, err
		}
		return o, nil
	}

	if err := s.assignPaymentChannel(ctx, o, baseUSD, in.Chain, in.Asset, true); err != nil {
		return nil, err
	}
	return o, nil
}

// SelectPaymentMethod assigns or switches (chain, asset) for an order in created/pending state.
func (s *Service) SelectPaymentMethod(ctx context.Context, checkoutToken, chainID, asset string) (*domain.Order, error) {
	o, err := s.store.GetOrderByCheckoutToken(ctx, checkoutToken)
	if err != nil {
		return nil, err
	}
	if o.Status != domain.OrderStatusCreated && o.Status != domain.OrderStatusPending {
		return nil, fmt.Errorf("%w: cannot select payment method in status %s", domain.ErrInvalidTransition, o.Status)
	}
	if time.Now().UTC().After(o.ExpiresAt) {
		return nil, fmt.Errorf("%w: order expired", domain.ErrInvalidTransition)
	}

	baseUSD := o.FiatAmount.Mul(o.LockedRate).Round(2)
	if err := s.assignPaymentChannel(ctx, o, baseUSD, chainID, asset, false); err != nil {
		return nil, err
	}
	return o, nil
}

func (s *Service) assignPaymentChannel(ctx context.Context, o *domain.Order, baseUSD decimal.Decimal, chainID, asset string, isCreate bool) error {
	cm, tm, err := chain.GetToken(chainID, asset)
	if err != nil {
		return fmt.Errorf("%w: %v", domain.ErrInvalidInput, err)
	}
	if !cm.IsEnabled || !tm.IsEnabled {
		return fmt.Errorf("%w: %s %s is currently disabled", domain.ErrInvalidInput, cm.ID, tm.Symbol)
	}
	if s.activeChainChecker != nil && !s.activeChainChecker(cm.ID) {
		return fmt.Errorf("%w: chain %s scanner is not enabled on this server", domain.ErrInvalidInput, cm.ID)
	}

	wallets, err := s.store.ListEnabledWallets(ctx, o.ProjectID, cm.ID, tm.Symbol)
	if err != nil {
		return err
	}
	if len(wallets) == 0 {
		return fmt.Errorf("%w: no enabled wallet configured for %s %s", domain.ErrNotFound, cm.ID, tm.Symbol)
	}

	// Round-robin across enabled wallets so multiple wallets distribute load and expand the fingerprint pool.
	// If the chosen wallet's fingerprint pool is exhausted, automatically fail over to the remaining wallets.
	startIdx := int((s.walletSeq.Add(1) - 1) % uint64(len(wallets)))
	for offset := 0; offset < len(wallets); offset++ {
		w := wallets[(startIdx+offset)%len(wallets)]
		err := s.tryAssignWallet(ctx, o, baseUSD, cm, tm, w, isCreate)
		if err == nil {
			return nil
		}
		if errors.Is(err, domain.ErrFingerprintExhausted) {
			continue
		}
		return err
	}
	return domain.ErrFingerprintExhausted
}

func (s *Service) tryAssignWallet(
	ctx context.Context,
	o *domain.Order,
	baseUSD decimal.Decimal,
	cm chain.ChainMeta,
	tm chain.TokenMeta,
	w *domain.WalletAddress,
	isCreate bool,
) error {
	lockKey := fmt.Sprintf("fp:%s:%s:%s", cm.ID, tm.Symbol, w.Address)
	release, err := s.locker.Acquire(ctx, lockKey, 10*time.Second)
	if err != nil {
		return err
	}
	defer release()

	receiveAddr := w.Address
	if norm, normErr := chain.NormalizeAddress(cm.ID, w.Address); normErr == nil {
		receiveAddr = norm
	}

	// Retry up to 5 times if DB partial unique index catches a rare collision
	for attempt := 0; attempt < 5; attempt++ {
		activeAmounts, err := s.store.ListActiveExpectedAmounts(ctx, cm.ID, tm.Symbol, receiveAddr)
		if err != nil {
			return err
		}
		expected, err := AllocateFingerprint(baseUSD, activeAmounts)
		if err != nil {
			return err
		}

		o.Chain = cm.ID
		o.Asset = tm.Symbol
		o.ReceiveAddress = receiveAddr
		o.ExpectedAmount = expected
		o.RequiredConfirmations = cm.RequiredConfirmations

		if err := o.Transition(domain.OrderStatusPending, time.Now().UTC()); err != nil {
			return err
		}

		if isCreate {
			err = s.store.CreateOrder(ctx, o)
		} else {
			err = s.store.UpdateOrderWithVersion(ctx, o)
		}
		if err == nil {
			return nil
		}
		if !errors.Is(err, domain.ErrConflict) {
			return err
		}
	}
	return domain.ErrFingerprintExhausted
}
