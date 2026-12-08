package settlement_test

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	"github.com/shopspring/decimal"

	"github.com/openpaygate/openpaygate/internal/domain"
	"github.com/openpaygate/openpaygate/internal/order"
	"github.com/openpaygate/openpaygate/internal/saas"
	"github.com/openpaygate/openpaygate/internal/scanner/mock"
	"github.com/openpaygate/openpaygate/internal/settlement"
	"github.com/openpaygate/openpaygate/internal/store/sqlite"
)

type staticRate struct{}

func (staticRate) GetUSDPerFiat(_ context.Context, _ string) (decimal.Decimal, error) {
	return decimal.NewFromInt(1), nil
}

func TestSettlement_EndToEnd_ReorgAndOrphanBind(t *testing.T) {
	ctx := context.Background()
	st, err := sqlite.Open(ctx, filepath.Join(t.TempDir(), "e2e.db"))
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	defer func() { _ = st.Close() }()
	if err := st.Migrate(ctx); err != nil {
		t.Fatalf("migrate: %v", err)
	}

	now := time.Now().UTC()
	proj := &domain.Project{
		ID:                 "proj_e2e",
		TenantID:           "default",
		Name:               "E2E Shop",
		APIKey:             "pk_e2e",
		APISecretEnc:       "enc",
		WebhookURL:         "https://merchant.example.com/hook",
		OrderTTLSeconds:    1800,
		GracePeriodSeconds: 1800,
		CreatedAt:          now,
	}
	if err := st.CreateProject(ctx, proj); err != nil {
		t.Fatalf("create project: %v", err)
	}

	walletAddr := "0x1111111111111111111111111111111111111111"
	if err := st.CreateWalletAddress(ctx, &domain.WalletAddress{
		ID:        "wal_1",
		TenantID:  "default",
		ProjectID: proj.ID,
		Chain:     "base",
		Asset:     "USDC",
		Address:   walletAddr,
		Mode:      domain.AddressModeFingerprint,
		IsEnabled: true,
		CreatedAt: now,
	}); err != nil {
		t.Fatalf("create wallet: %v", err)
	}

	ordSvc := order.NewService(st, staticRate{}, order.NewMemoryLocker(), saas.NewNoopQuotaGuard(), false)
	o, err := ordSvc.CreateOrder(ctx, order.CreateOrderInput{
		Project:         proj,
		MerchantOrderID: "E2E-001",
		IdempotencyKey:  "idem-e2e-1",
		FiatCurrency:    "USD",
		FiatAmount:      decimal.RequireFromString("10.00"),
		Chain:           "base",
		Asset:           "USDC",
	})
	if err != nil {
		t.Fatalf("create order: %v", err)
	}

	settleSvc := settlement.NewService(st, nil)
	sc := mock.NewScanner("base", 1000)

	// 1) Emit matching transfer at block 1001 -> order becomes detected (1 conf < 20)
	rawAmt := o.ExpectedAmount.Shift(6).IntPart()
	sc.AdvanceBlocks(1)
	sc.EmitTransfer(domain.TransferEvent{
		Chain:       "base",
		Asset:       "USDC",
		TxHash:      "0xtx_reorg_me",
		LogIndex:    0,
		BlockNumber: 1001,
		BlockHash:   "0xblk1001",
		FromAddress: "0x2222222222222222222222222222222222222222",
		ToAddress:   walletAddr,
		AmountRaw:   decimal.NewFromInt(rawAmt).String(),
		Decimals:    6,
	})
	evs, _ := sc.ScanBlockRange(ctx, 1001, 1001, []string{walletAddr})
	if err := settleSvc.HandleTransferEvents(ctx, "base", 1001, evs); err != nil {
		t.Fatalf("handle events: %v", err)
	}
	got, _ := st.GetOrderByID(ctx, "default", o.ID)
	if got.Status != domain.OrderStatusDetected {
		t.Fatalf("expected detected, got %s", got.Status)
	}

	// 2) Simulate Reorg -> order rolls back to pending!
	sc.SimulateReorg("0xtx_reorg_me")
	if err := settleSvc.AdvanceConfirmations(ctx, "base", 1005, sc); err != nil {
		t.Fatalf("advance confirmations: %v", err)
	}
	got, _ = st.GetOrderByID(ctx, "default", o.ID)
	if got.Status != domain.OrderStatusPending {
		t.Fatalf("expected rollback to pending after reorg, got %s", got.Status)
	}

	// 3) Emit valid transfer + advance 20 blocks -> order becomes paid + Outbox webhook queued!
	sc.AdvanceBlocks(5)
	sc.EmitTransfer(domain.TransferEvent{
		Chain:       "base",
		Asset:       "USDC",
		TxHash:      "0xtx_final",
		LogIndex:    0,
		BlockNumber: 1006,
		BlockHash:   "0xblk1006",
		FromAddress: "0x2222222222222222222222222222222222222222",
		ToAddress:   walletAddr,
		AmountRaw:   decimal.NewFromInt(rawAmt).String(),
		Decimals:    6,
	})
	evs2, _ := sc.ScanBlockRange(ctx, 1006, 1006, []string{walletAddr})
	if err := settleSvc.HandleTransferEvents(ctx, "base", 1006, evs2); err != nil {
		t.Fatalf("handle valid event: %v", err)
	}
	latest := sc.AdvanceBlocks(20)
	if err := settleSvc.AdvanceConfirmations(ctx, "base", latest, sc); err != nil {
		t.Fatalf("finalize confirmations: %v", err)
	}
	got, _ = st.GetOrderByID(ctx, "default", o.ID)
	if got.Status != domain.OrderStatusPaid {
		t.Fatalf("expected paid, got %s", got.Status)
	}

	// 4) Emit orphan transfer (wrong amount from exchange fee deduction) -> recorded as unmatched
	sc.EmitTransfer(domain.TransferEvent{
		Chain:       "base",
		Asset:       "USDC",
		TxHash:      "0xtx_orphan",
		LogIndex:    0,
		BlockNumber: latest,
		BlockHash:   "0xblk_orphan",
		FromAddress: "0x3333333333333333333333333333333333333333",
		ToAddress:   walletAddr,
		AmountRaw:   "9200000", // 9.20 USDC (mismatch)
		Decimals:    6,
	})
	evs3, _ := sc.ScanBlockRange(ctx, latest, latest, []string{walletAddr})
	if err := settleSvc.HandleTransferEvents(ctx, "base", latest, evs3); err != nil {
		t.Fatalf("handle orphan event: %v", err)
	}
	orphans, err := st.ListUnmatchedTransactions(ctx, "default", 10)
	if err != nil || len(orphans) != 1 {
		t.Fatalf("expected 1 orphan tx, got %d (err=%v)", len(orphans), err)
	}
}

func TestSettlement_HandleTransferEvents_PropagatesStoreError(t *testing.T) {
	ctx := context.Background()
	st, err := sqlite.Open(ctx, filepath.Join(t.TempDir(), "err.db"))
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	if err := st.Migrate(ctx); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	// Close DB to force store error on RunInTx
	_ = st.Close()

	settleSvc := settlement.NewService(st, nil)
	err = settleSvc.HandleTransferEvents(ctx, "base", 1001, []domain.TransferEvent{
		{
			Chain:       "base",
			Asset:       "USDC",
			TxHash:      "0xtx_db_fail",
			LogIndex:    0,
			BlockNumber: 1001,
			BlockHash:   "0xblk1001",
			FromAddress: "0x2222222222222222222222222222222222222222",
			ToAddress:   "0x1111111111111111111111111111111111111111",
			AmountRaw:   "10000000",
			Decimals:    6,
		},
	})
	if err == nil {
		t.Fatalf("expected store error to be propagated so scanner cursor does not advance, got nil")
	}
}

func TestSettlement_UnderpaidToleranceBps(t *testing.T) {
	ctx := context.Background()
	st, err := sqlite.Open(ctx, filepath.Join(t.TempDir(), "tol.db"))
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	defer func() { _ = st.Close() }()
	if err := st.Migrate(ctx); err != nil {
		t.Fatalf("migrate: %v", err)
	}

	now := time.Now().UTC()
	proj := &domain.Project{
		ID:                 "proj_tol",
		TenantID:           "default",
		Name:               "Tolerance Shop",
		APIKey:             "pk_tol",
		APISecretEnc:       "enc",
		UnderpaidTolBps:    100, // 1% tolerance
		OrderTTLSeconds:    1800,
		GracePeriodSeconds: 1800,
		CreatedAt:          now,
	}
	if err := st.CreateProject(ctx, proj); err != nil {
		t.Fatalf("create project: %v", err)
	}

	walletAddr := "0x1111111111111111111111111111111111111111"
	ord := &domain.Order{
		ID:                    "ord_tol_1",
		TenantID:              "default",
		ProjectID:             proj.ID,
		MerchantOrderID:       "TOL-001",
		CheckoutToken:         "chk_tol_1",
		FiatCurrency:          "USD",
		FiatAmount:            decimal.RequireFromString("100.00"),
		LockedRate:            decimal.NewFromInt(1),
		Chain:                 "base",
		Asset:                 "USDC",
		ReceiveAddress:        walletAddr,
		ExpectedAmount:        decimal.RequireFromString("100.0000"),
		PaidAmount:            decimal.Zero,
		RequiredConfirmations: 1,
		Status:                domain.OrderStatusDetected,
		Version:               1,
		ExpiresAt:             now.Add(30 * time.Minute),
		GraceUntil:            now.Add(60 * time.Minute),
		CreatedAt:             now,
		UpdatedAt:             now,
	}
	if err := st.CreateOrder(ctx, ord); err != nil {
		t.Fatalf("create order: %v", err)
	}

	// Record a tx with 99.50 USDC (0.5% underpaid, within 1% tolerance)
	if err := st.UpsertChainTransaction(ctx, &domain.ChainTransaction{
		ID:            "tx_tol_1",
		TenantID:      "default",
		ProjectID:     proj.ID,
		OrderID:       &ord.ID,
		MatchStatus:   domain.MatchStatusMatched,
		Chain:         "base",
		Asset:         "USDC",
		TxHash:        "0xtx_tol_1",
		LogIndex:      0,
		BlockNumber:   1001,
		BlockHash:     "0xblk_tol_1",
		FromAddress:   "0x2222222222222222222222222222222222222222",
		ToAddress:     walletAddr,
		Amount:        decimal.RequireFromString("99.50"),
		Confirmations: 0,
		DetectedAt:    now,
	}); err != nil {
		t.Fatalf("upsert tx: %v", err)
	}

	sc := mock.NewScanner("base", 1001)
	sc.EmitTransfer(domain.TransferEvent{
		Chain:       "base",
		Asset:       "USDC",
		TxHash:      "0xtx_tol_1",
		BlockNumber: 1001,
		BlockHash:   "0xblk_tol_1",
		ToAddress:   walletAddr,
		AmountRaw:   "99500000",
		Decimals:    6,
	})

	settleSvc := settlement.NewService(st, nil)
	if err := settleSvc.AdvanceConfirmations(ctx, "base", 1005, sc); err != nil {
		t.Fatalf("advance confirmations: %v", err)
	}

	got, err := st.GetOrderByID(ctx, "default", ord.ID)
	if err != nil {
		t.Fatalf("get order: %v", err)
	}
	if got.Status != domain.OrderStatusPaid {
		t.Fatalf("expected order to be paid within 1%% tolerance, got %s", got.Status)
	}
}
