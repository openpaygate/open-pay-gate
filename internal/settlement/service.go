package settlement

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/shopspring/decimal"

	"github.com/openpaygate/openpaygate/internal/chain"
	"github.com/openpaygate/openpaygate/internal/domain"
	"github.com/openpaygate/openpaygate/internal/security"
)

type Service struct {
	store     domain.Store
	onWebhook func() // optional non-blocking nudge to webhook dispatcher
	onAlert   func(title, body string)
}

func NewService(store domain.Store, onWebhook func()) *Service {
	return &Service{store: store, onWebhook: onWebhook}
}

// SetAlertHandler registers an optional non-blocking alert callback (e.g. Telegram).
func (s *Service) SetAlertHandler(fn func(title, body string)) {
	s.onAlert = fn
}

func (s *Service) HandleTransferEvents(ctx context.Context, chainID string, latestBlock uint64, events []domain.TransferEvent) error {
	now := time.Now().UTC()
	for _, ev := range events {
		if err := s.processSingleEvent(ctx, chainID, latestBlock, ev, now); err != nil {
			slog.Error("failed processing transfer event", "chain", chainID, "tx_hash", ev.TxHash, "err", err)
			return err
		}
	}
	return nil
}

func (s *Service) processSingleEvent(ctx context.Context, chainID string, latestBlock uint64, ev domain.TransferEvent, now time.Time) error {
	toAddr, err := chain.NormalizeAddress(chainID, ev.ToAddress)
	if err != nil {
		slog.Warn("skipping transfer event with invalid to_address", "chain", chainID, "tx_hash", ev.TxHash, "to", ev.ToAddress, "err", err)
		return nil
	}
	fromAddr := ev.FromAddress
	if normFrom, err := chain.NormalizeAddress(chainID, ev.FromAddress); err == nil {
		fromAddr = normFrom
	}

	amt, err := chain.ParseRawAmount(ev.AmountRaw, ev.Decimals)
	if err != nil {
		slog.Warn("skipping transfer event with invalid amount", "chain", chainID, "tx_hash", ev.TxHash, "amount_raw", ev.AmountRaw, "err", err)
		return nil
	}
	if amt.LessThanOrEqual(decimal.Zero) {
		return nil
	}

	confs := calcConfirmations(ev.BlockNumber, latestBlock)
	txIDHex, err := security.RandomHex(10)
	if err != nil {
		return err
	}

	enqueuedWebhook := false
	var alertTitle, alertBody string
	err = s.store.RunInTx(ctx, func(ctx context.Context, tx domain.TxStore) error {
		o, err := tx.FindMatchingOrderForTransfer(ctx, chainID, ev.Asset, toAddr, amt, now)
		if errors.Is(err, domain.ErrNotFound) {
			// Record orphan/unmatched transfer if destination is a monitored merchant wallet.
			w, wErr := tx.FindWalletByAddress(ctx, chainID, ev.Asset, toAddr)
			if wErr != nil {
				return nil
			}
			exists, _ := tx.HasChainTransaction(ctx, chainID, ev.TxHash, ev.LogIndex)
			if !exists {
				alertTitle = "Unmatched / Orphan Transfer"
				alertBody = fmt.Sprintf("Chain: `%s` | Asset: `%s`\nAmount: `%s`\nTo: `%s`\nTx: `%s`", chainID, ev.Asset, amt.String(), toAddr, ev.TxHash)
			}
			return tx.UpsertChainTransaction(ctx, &domain.ChainTransaction{
				ID:            "tx_" + txIDHex,
				TenantID:      w.TenantID,
				ProjectID:     w.ProjectID,
				OrderID:       nil,
				MatchStatus:   domain.MatchStatusUnmatched,
				Chain:         chainID,
				Asset:         ev.Asset,
				TxHash:        ev.TxHash,
				LogIndex:      ev.LogIndex,
				BlockNumber:   ev.BlockNumber,
				BlockHash:     ev.BlockHash,
				FromAddress:   fromAddr,
				ToAddress:     toAddr,
				Amount:        amt,
				Confirmations: confs,
				IsReorged:     false,
				DetectedAt:    now,
			})
		}
		if err != nil {
			return err
		}

		orderID := o.ID
		if err := tx.UpsertChainTransaction(ctx, &domain.ChainTransaction{
			ID:            "tx_" + txIDHex,
			TenantID:      o.TenantID,
			ProjectID:     o.ProjectID,
			OrderID:       &orderID,
			MatchStatus:   domain.MatchStatusMatched,
			Chain:         chainID,
			Asset:         ev.Asset,
			TxHash:        ev.TxHash,
			LogIndex:      ev.LogIndex,
			BlockNumber:   ev.BlockNumber,
			BlockHash:     ev.BlockHash,
			FromAddress:   fromAddr,
			ToAddress:     toAddr,
			Amount:        amt,
			Confirmations: confs,
			IsReorged:     false,
			DetectedAt:    now,
		}); err != nil {
			return err
		}

		// Late payment inside grace period: alert merchant via order.late_paid without auto-fulfilling.
		if o.Status == domain.OrderStatusExpired {
			if err := s.enqueueOrderWebhook(ctx, tx, o, "order.late_paid", []string{ev.TxHash}, now); err != nil {
				return err
			}
			enqueuedWebhook = true
			alertTitle = "Late Payment (Grace Period)"
			alertBody = fmt.Sprintf("Order: `%s` (%s)\nAmount: `%s %s` on `%s`\nTx: `%s`", o.ID, o.MerchantOrderID, amt.String(), ev.Asset, chainID, ev.TxHash)
			return nil
		}

		eventType, err := s.recalculateOrderState(ctx, tx, o, now)
		if err != nil {
			return err
		}
		if eventType != "" {
			enqueuedWebhook = true
			if eventType == "order.paid" || eventType == "order.overpaid" {
				alertTitle = "Payment Confirmed"
				alertBody = fmt.Sprintf("Order: `%s` (%s)\nPaid: `%s %s` on `%s`\nTx: `%s`", o.ID, o.MerchantOrderID, o.PaidAmount.String(), ev.Asset, chainID, ev.TxHash)
			}
		}
		return nil
	})
	if err == nil {
		if enqueuedWebhook && s.onWebhook != nil {
			s.onWebhook()
		}
		if alertTitle != "" && s.onAlert != nil {
			s.onAlert(alertTitle, alertBody)
		}
	}
	return err
}

func (s *Service) AdvanceConfirmations(ctx context.Context, chainID string, latestBlock uint64, sc domain.ChainScanner) error {
	unconfirmed, err := s.store.ListUnconfirmedTransactions(ctx, chainID)
	if err != nil {
		return err
	}
	now := time.Now().UTC()
	for _, ct := range unconfirmed {
		if ct.OrderID == nil {
			continue
		}
		blkNum, blkHash, reverted, err := sc.GetTxStatus(ctx, ct.TxHash)
		if err != nil {
			slog.Warn("check tx status failed", "chain", chainID, "tx_hash", ct.TxHash, "err", err)
			continue
		}

		isReorged := reverted || blkNum == 0 || (blkHash != "" && ct.BlockHash != "" && blkHash != ct.BlockHash)
		if isReorged {
			ct.IsReorged = true
			ct.Confirmations = 0
		} else {
			ct.BlockNumber = blkNum
			if blkHash != "" {
				ct.BlockHash = blkHash
			}
			ct.Confirmations = calcConfirmations(blkNum, latestBlock)
		}

		enqueuedWebhook := false
		var alertTitle, alertBody string
		if isReorged {
			alertTitle = "Chain Reorg Detected"
			alertBody = fmt.Sprintf("Order: `%s`\nChain: `%s` | Asset: `%s`\nAmount: `%s`\nReorged Tx: `%s`", *ct.OrderID, chainID, ct.Asset, ct.Amount.String(), ct.TxHash)
		}
		err = s.store.RunInTx(ctx, func(ctx context.Context, tx domain.TxStore) error {
			if err := tx.UpsertChainTransaction(ctx, ct); err != nil {
				return err
			}
			o, err := tx.GetOrderByID(ctx, ct.TenantID, *ct.OrderID)
			if err != nil {
				return err
			}
			eventType, err := s.recalculateOrderState(ctx, tx, o, now)
			if err != nil {
				return err
			}
			if eventType != "" {
				enqueuedWebhook = true
				if eventType == "order.paid" || eventType == "order.overpaid" {
					alertTitle = "Payment Confirmed"
					alertBody = fmt.Sprintf("Order: `%s` (%s)\nPaid: `%s %s` on `%s`\nTx: `%s`", o.ID, o.MerchantOrderID, o.PaidAmount.String(), ct.Asset, chainID, ct.TxHash)
				}
			}
			return nil
		})
		if err != nil {
			slog.Error("advance confirmation tx failed", "order_id", *ct.OrderID, "err", err)
			continue
		}
		if enqueuedWebhook && s.onWebhook != nil {
			s.onWebhook()
		}
		if alertTitle != "" && s.onAlert != nil {
			s.onAlert(alertTitle, alertBody)
		}
	}
	return nil
}

// ManualBindOrphanTx binds an unmatched transaction to an order and marks the order paid.
func (s *Service) ManualBindOrphanTx(ctx context.Context, tenantID, txID, orderID string) error {
	now := time.Now().UTC()
	enqueued := false
	err := s.store.RunInTx(ctx, func(ctx context.Context, tx domain.TxStore) error {
		ct, err := tx.GetChainTransactionByID(ctx, txID)
		if err != nil {
			return err
		}
		if ct.TenantID != tenantID || ct.MatchStatus != domain.MatchStatusUnmatched {
			return domain.ErrConflict
		}
		o, err := tx.GetOrderByID(ctx, tenantID, orderID)
		if err != nil {
			return err
		}
		if o.IsTerminal() {
			return domain.ErrInvalidTransition
		}

		ct.OrderID = &o.ID
		ct.MatchStatus = domain.MatchStatusManualBound
		if err := tx.UpsertChainTransaction(ctx, ct); err != nil {
			return err
		}

		o.PaidAmount = o.PaidAmount.Add(ct.Amount)
		if o.Status == domain.OrderStatusPending {
			if err := o.Transition(domain.OrderStatusDetected, now); err != nil {
				return err
			}
		}
		if err := o.Transition(domain.OrderStatusPaid, now); err != nil {
			return err
		}
		if err := tx.UpdateOrderWithVersion(ctx, o); err != nil {
			return err
		}
		if err := s.enqueueOrderWebhook(ctx, tx, o, "order.paid", []string{ct.TxHash}, now); err != nil {
			return err
		}
		enqueued = true
		return nil
	})
	if err == nil && enqueued && s.onWebhook != nil {
		s.onWebhook()
	}
	return err
}

// CancelOrder manually cancels an unpaid (created or pending) order and enqueues an order.cancelled webhook.
func (s *Service) CancelOrder(ctx context.Context, tenantID, orderID string) error {
	now := time.Now().UTC()
	enqueued := false
	err := s.store.RunInTx(ctx, func(ctx context.Context, tx domain.TxStore) error {
		o, err := tx.GetOrderByID(ctx, tenantID, orderID)
		if err != nil {
			return err
		}
		if err := o.Transition(domain.OrderStatusCancelled, now); err != nil {
			return err
		}
		if err := tx.UpdateOrderWithVersion(ctx, o); err != nil {
			return err
		}
		if err := s.enqueueOrderWebhook(ctx, tx, o, "order.cancelled", nil, now); err != nil {
			return err
		}
		enqueued = true
		return nil
	})
	if err == nil && enqueued && s.onWebhook != nil {
		s.onWebhook()
	}
	return err
}

// ManualMarkPaid manually marks a non-terminal order (e.g. underpaid, expired, or pending) as paid
// and enqueues an order.paid webhook atomically.
func (s *Service) ManualMarkPaid(ctx context.Context, tenantID, orderID string) error {
	now := time.Now().UTC()
	enqueued := false
	err := s.store.RunInTx(ctx, func(ctx context.Context, tx domain.TxStore) error {
		o, err := tx.GetOrderByID(ctx, tenantID, orderID)
		if err != nil {
			return err
		}
		if o.IsTerminal() {
			return domain.ErrInvalidTransition
		}
		if o.Status == domain.OrderStatusCreated {
			if err := o.Transition(domain.OrderStatusPending, now); err != nil {
				return err
			}
		}
		if o.Status == domain.OrderStatusPending {
			if err := o.Transition(domain.OrderStatusDetected, now); err != nil {
				return err
			}
		}
		if o.PaidAmount.IsZero() && o.ExpectedAmount.GreaterThan(decimal.Zero) {
			o.PaidAmount = o.ExpectedAmount
		}
		if err := o.Transition(domain.OrderStatusPaid, now); err != nil {
			return err
		}
		if err := tx.UpdateOrderWithVersion(ctx, o); err != nil {
			return err
		}
		txs, _ := tx.ListTransactionsByOrder(ctx, o.ID)
		var hashes []string
		for _, ct := range txs {
			if !ct.IsReorged {
				hashes = append(hashes, ct.TxHash)
			}
		}
		if err := s.enqueueOrderWebhook(ctx, tx, o, "order.paid", hashes, now); err != nil {
			return err
		}
		enqueued = true
		return nil
	})
	if err == nil && enqueued && s.onWebhook != nil {
		s.onWebhook()
	}
	return err
}

func (s *Service) ExpireOrders(ctx context.Context) error {
	now := time.Now().UTC()
	enqueued := false
	err := s.store.RunInTx(ctx, func(ctx context.Context, tx domain.TxStore) error {
		expired, err := tx.ExpireOverdueOrders(ctx, now)
		if err != nil {
			return err
		}
		for _, o := range expired {
			if err := s.enqueueOrderWebhook(ctx, tx, o, "order.expired", nil, now); err != nil {
				return err
			}
			enqueued = true
		}
		return nil
	})
	if err == nil && enqueued && s.onWebhook != nil {
		s.onWebhook()
	}
	return err
}

func (s *Service) recalculateOrderState(ctx context.Context, tx domain.TxStore, o *domain.Order, now time.Time) (string, error) {
	if o.IsTerminal() {
		return "", nil
	}

	txs, err := tx.ListTransactionsByOrder(ctx, o.ID)
	if err != nil {
		return "", err
	}

	validTotal := decimal.Zero
	minValidConfs := -1
	var validHashes []string
	for _, ct := range txs {
		if ct.IsReorged {
			continue
		}
		validTotal = validTotal.Add(ct.Amount)
		validHashes = append(validHashes, ct.TxHash)
		if minValidConfs == -1 || ct.Confirmations < minValidConfs {
			minValidConfs = ct.Confirmations
		}
	}

	prevStatus := o.Status
	o.PaidAmount = validTotal

	var targetStatus domain.OrderStatus
	switch {
	case len(validHashes) == 0:
		// All transactions reorged away -> roll back to pending
		targetStatus = domain.OrderStatusPending
	case minValidConfs < o.RequiredConfirmations:
		if prevStatus == domain.OrderStatusPending {
			targetStatus = domain.OrderStatusDetected
		} else {
			targetStatus = domain.OrderStatusConfirming
		}
	default:
		// Required confirmations met
		switch {
		case validTotal.Equal(o.ExpectedAmount):
			targetStatus = domain.OrderStatusPaid
		case validTotal.GreaterThan(o.ExpectedAmount):
			targetStatus = domain.OrderStatusOverpaid
		default:
			targetStatus = domain.OrderStatusUnderpaid
			if proj, pErr := tx.GetProjectByID(ctx, o.TenantID, o.ProjectID); pErr == nil && proj.UnderpaidTolBps > 0 {
				bps := proj.UnderpaidTolBps
				if bps > 10000 {
					bps = 10000
				}
				minAcceptable := o.ExpectedAmount.Mul(decimal.NewFromInt(10000 - int64(bps))).Div(decimal.NewFromInt(10000))
				if validTotal.GreaterThanOrEqual(minAcceptable) {
					targetStatus = domain.OrderStatusPaid
				}
			}
		}
	}

	if targetStatus != prevStatus {
		// When jumping directly from pending to paid (e.g. fast confirmations), step through detected cleanly.
		if prevStatus == domain.OrderStatusPending && (targetStatus == domain.OrderStatusPaid || targetStatus == domain.OrderStatusOverpaid || targetStatus == domain.OrderStatusUnderpaid) {
			if err := o.Transition(domain.OrderStatusDetected, now); err != nil {
				return "", err
			}
		}
		if err := o.Transition(targetStatus, now); err != nil {
			return "", err
		}
	} else {
		o.UpdatedAt = now
	}

	if err := tx.UpdateOrderWithVersion(ctx, o); err != nil {
		return "", err
	}

	eventType := ""
	if targetStatus != prevStatus {
		switch targetStatus {
		case domain.OrderStatusDetected:
			eventType = "order.detected"
		case domain.OrderStatusPaid:
			eventType = "order.paid"
		case domain.OrderStatusOverpaid:
			eventType = "order.overpaid"
		case domain.OrderStatusUnderpaid:
			eventType = "order.underpaid"
		}
	}
	if eventType != "" {
		if err := s.enqueueOrderWebhook(ctx, tx, o, eventType, validHashes, now); err != nil {
			return "", err
		}
	}
	return eventType, nil
}

func (s *Service) enqueueOrderWebhook(ctx context.Context, tx domain.TxStore, o *domain.Order, eventType string, txHashes []string, now time.Time) error {
	// EasyPay merchants only understand final payment completion (TRADE_SUCCESS).
	if _, isEasyPay := security.ParseEasyPayMeta(o.MetadataJSON); isEasyPay {
		if eventType != "order.paid" && eventType != "order.overpaid" {
			return nil
		}
	}

	proj, err := tx.GetProjectByID(ctx, o.TenantID, o.ProjectID)
	if err != nil {
		return err
	}
	targetURL := o.NotifyURL
	if targetURL == "" {
		targetURL = proj.WebhookURL
	}
	if targetURL == "" {
		return nil
	}

	latestTxHash := ""
	if len(txHashes) > 0 {
		latestTxHash = txHashes[len(txHashes)-1]
	}

	payloadMap := map[string]any{
		"event":     eventType,
		"timestamp": now.Unix(),
		"data": map[string]any{
			"order_id":          o.ID,
			"merchant_order_id": o.MerchantOrderID,
			"status":            string(o.Status),
			"chain":             o.Chain,
			"asset":             o.Asset,
			"expected_amount":   o.ExpectedAmount.String(),
			"paid_amount":       o.PaidAmount.String(),
			"tx_hash":           latestTxHash,
			"tx_hashes":         txHashes,
			"paid_at":           o.PaidAt,
		},
	}
	raw, err := json.Marshal(payloadMap)
	if err != nil {
		return err
	}
	whIDHex, err := security.RandomHex(10)
	if err != nil {
		return err
	}
	return tx.EnqueueWebhook(ctx, &domain.WebhookDelivery{
		ID:          "wh_" + whIDHex,
		TenantID:    o.TenantID,
		OrderID:     o.ID,
		EventType:   eventType,
		TargetURL:   targetURL,
		Payload:     string(raw),
		Status:      domain.WebhookStatusPending,
		NextRetryAt: now,
		CreatedAt:   now,
	})
}

func calcConfirmations(txBlock, latestBlock uint64) int {
	if txBlock == 0 || latestBlock < txBlock {
		return 0
	}
	return int(latestBlock-txBlock) + 1
}

