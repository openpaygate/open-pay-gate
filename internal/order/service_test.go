package order_test

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	"github.com/shopspring/decimal"

	"github.com/openpaygate/openpaygate/internal/domain"
	"github.com/openpaygate/openpaygate/internal/order"
	"github.com/openpaygate/openpaygate/internal/saas"
	"github.com/openpaygate/openpaygate/internal/store/sqlite"
)

type staticRate struct{}

func (staticRate) GetUSDPerFiat(_ context.Context, _ string) (decimal.Decimal, error) {
	return decimal.NewFromInt(1), nil
}

func TestOrderService_MultiWalletRoundRobin(t *testing.T) {
	ctx := context.Background()
	st, err := sqlite.Open(ctx, filepath.Join(t.TempDir(), "rr.db"))
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	defer func() { _ = st.Close() }()
	if err := st.Migrate(ctx); err != nil {
		t.Fatalf("migrate: %v", err)
	}

	now := time.Now().UTC()
	proj := &domain.Project{
		ID:                 "proj_rr",
		TenantID:           "default",
		Name:               "RR Shop",
		APIKey:             "pk_rr",
		APISecretEnc:       "enc",
		OrderTTLSeconds:    1800,
		GracePeriodSeconds: 1800,
		CreatedAt:          now,
	}
	if err := st.CreateProject(ctx, proj); err != nil {
		t.Fatalf("create project: %v", err)
	}

	w1 := "0x1111111111111111111111111111111111111111"
	w2 := "0x2222222222222222222222222222222222222222"
	for i, addr := range []string{w1, w2} {
		if err := st.CreateWalletAddress(ctx, &domain.WalletAddress{
			ID:        "wal_" + string(rune('1'+i)),
			TenantID:  "default",
			ProjectID: proj.ID,
			Chain:     "base",
			Asset:     "USDC",
			Address:   addr,
			Mode:      domain.AddressModeFingerprint,
			IsEnabled: true,
			CreatedAt: now,
		}); err != nil {
			t.Fatalf("create wallet %d: %v", i, err)
		}
	}

	svc := order.NewService(st, staticRate{}, order.NewMemoryLocker(), saas.NewNoopQuotaGuard(), false)
	seen := map[string]int{}
	for i := 0; i < 4; i++ {
		o, err := svc.CreateOrder(ctx, order.CreateOrderInput{
			Project:         proj,
			MerchantOrderID: "RR-" + string(rune('A'+i)),
			FiatCurrency:    "USD",
			FiatAmount:      decimal.RequireFromString("10.00"),
			Chain:           "base",
			Asset:           "USDC",
		})
		if err != nil {
			t.Fatalf("create order %d: %v", i, err)
		}
		seen[o.ReceiveAddress]++
	}
	if seen[w1] != 2 || seen[w2] != 2 {
		t.Fatalf("expected balanced 2/2 distribution across wallets, got %v", seen)
	}
}
