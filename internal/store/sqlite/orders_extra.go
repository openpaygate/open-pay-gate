package sqlite

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"

	ethcommon "github.com/ethereum/go-ethereum/common"
	"github.com/shopspring/decimal"

	"github.com/openpaygate/openpaygate/internal/domain"
)

func (q *repo) GetOrderByMerchantOrderID(ctx context.Context, projectID, merchantOrderID string) (*domain.Order, error) {
	return q.scanOrder(q.r.QueryRowContext(ctx, selectOrderSQL+` WHERE project_id = ? AND merchant_order_id = ?`, projectID, merchantOrderID))
}

func (q *repo) ListOrders(ctx context.Context, tenantID string, limit int) ([]*domain.Order, error) {
	items, _, err := q.ListOrdersFiltered(ctx, tenantID, domain.OrderFilter{Limit: limit})
	return items, err
}

func (q *repo) ListOrdersFiltered(ctx context.Context, tenantID string, filter domain.OrderFilter) ([]*domain.Order, int, error) {
	limit := filter.Limit
	if limit <= 0 || limit > 500 {
		limit = 50
	}
	offset := filter.Offset
	if offset < 0 {
		offset = 0
	}

	where := []string{"tenant_id = ?"}
	args := []any{tenantID}
	if st := strings.TrimSpace(filter.Status); st != "" && st != "all" {
		where = append(where, "status = ?")
		args = append(args, st)
	}
	if search := strings.TrimSpace(filter.Query); search != "" {
		like := "%" + search + "%"
		where = append(where, "(id LIKE ? OR merchant_order_id LIKE ? OR receive_address LIKE ?)")
		args = append(args, like, like, like)
	}
	whereClause := " WHERE " + strings.Join(where, " AND ")

	var total int
	if err := q.r.QueryRowContext(ctx, `SELECT COUNT(1) FROM orders`+whereClause, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	queryArgs := append(append([]any{}, args...), limit, offset)
	rows, err := q.r.QueryContext(ctx, selectOrderSQL+whereClause+` ORDER BY created_at DESC LIMIT ? OFFSET ?`, queryArgs...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	var out []*domain.Order
	for rows.Next() {
		o, err := scanOrderRows(rows)
		if err != nil {
			return nil, 0, err
		}
		out = append(out, o)
	}
	return out, total, rows.Err()
}

func isHexEVMAddress(addr string) bool {
	return ethcommon.IsHexAddress(addr)
}

func (q *repo) ListActiveExpectedAmounts(ctx context.Context, chain, asset, receiveAddress string) ([]decimal.Decimal, error) {
	addrCond := "receive_address = ?"
	if isHexEVMAddress(receiveAddress) {
		addrCond = "LOWER(receive_address) = LOWER(?)"
	}
	rows, err := q.r.QueryContext(ctx, `
		SELECT expected_amount
		FROM orders
		WHERE chain = ? AND asset = ? AND `+addrCond+`
		  AND status IN ('pending', 'detected', 'confirming')
		  AND expected_amount IS NOT NULL AND expected_amount != ''`,
		chain, asset, receiveAddress,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []decimal.Decimal
	for rows.Next() {
		var s string
		if err := rows.Scan(&s); err != nil {
			return nil, err
		}
		d, err := decimal.NewFromString(s)
		if err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

// FindMatchingOrderForTransfer finds an active or grace-period order matching (chain, asset, receive_address, amount).
func (q *repo) FindMatchingOrderForTransfer(ctx context.Context, chain, asset, receiveAddress string, amount decimal.Decimal, now time.Time) (*domain.Order, error) {
	addrCond := "receive_address = ?"
	if isHexEVMAddress(receiveAddress) {
		addrCond = "LOWER(receive_address) = LOWER(?)"
	}
	rows, err := q.r.QueryContext(ctx, selectOrderSQL+`
		WHERE chain = ? AND asset = ? AND `+addrCond+`
		  AND (status IN ('pending', 'detected', 'confirming', 'underpaid')
		       OR (status = 'expired' AND grace_until >= ?))
		ORDER BY created_at ASC`,
		chain, asset, receiveAddress, now.UTC(),
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	for rows.Next() {
		o, err := scanOrderRows(rows)
		if err != nil {
			return nil, err
		}
		if o.ExpectedAmount.Equal(amount) {
			return o, nil
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return nil, domain.ErrNotFound
}

func (q *repo) ExpireOverdueOrders(ctx context.Context, now time.Time) ([]*domain.Order, error) {
	rows, err := q.r.QueryContext(ctx, selectOrderSQL+`
		WHERE status IN ('created', 'pending') AND expires_at <= ?
		ORDER BY expires_at ASC LIMIT 200`, now.UTC(),
	)
	if err != nil {
		return nil, err
	}
	var overdue []*domain.Order
	for rows.Next() {
		o, err := scanOrderRows(rows)
		if err != nil {
			rows.Close()
			return nil, err
		}
		overdue = append(overdue, o)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	expired := make([]*domain.Order, 0, len(overdue))
	for _, o := range overdue {
		if err := o.Transition(domain.OrderStatusExpired, now); err != nil {
			continue
		}
		if err := q.UpdateOrderWithVersion(ctx, o); err != nil {
			if errors.Is(err, domain.ErrOptimisticLock) {
				continue
			}
			return nil, err
		}
		expired = append(expired, o)
	}
	return expired, nil
}

func (q *repo) HasChainTransaction(ctx context.Context, chain, txHash string, logIndex uint32) (bool, error) {
	var cnt int
	err := q.r.QueryRowContext(ctx, `
		SELECT COUNT(1) FROM chain_transactions
		WHERE chain = ? AND tx_hash = ? AND log_index = ?`,
		chain, txHash, logIndex,
	).Scan(&cnt)
	return cnt > 0, err
}

func (q *repo) ListTransactionsByOrder(ctx context.Context, orderID string) ([]*domain.ChainTransaction, error) {
	rows, err := q.r.QueryContext(ctx, selectTxSQL+` WHERE order_id = ? ORDER BY detected_at ASC`, orderID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanTxList(rows)
}

func (q *repo) ListUnconfirmedTransactions(ctx context.Context, chain string) ([]*domain.ChainTransaction, error) {
	rows, err := q.r.QueryContext(ctx, `
		SELECT t.id, t.tenant_id, t.project_id, t.order_id, t.match_status,
		       t.chain, t.asset, t.tx_hash, t.log_index, t.block_number, t.block_hash,
		       t.from_address, t.to_address, t.amount, t.confirmations, t.is_reorged, t.detected_at
		FROM chain_transactions t
		INNER JOIN orders o ON o.id = t.order_id
		WHERE t.chain = ? AND t.is_reorged = 0
		  AND o.status IN ('detected', 'confirming')
		ORDER BY t.block_number ASC`, chain,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanTxList(rows)
}

func (q *repo) ListUnmatchedTransactions(ctx context.Context, tenantID string, limit int) ([]*domain.ChainTransaction, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	rows, err := q.r.QueryContext(ctx, selectTxSQL+`
		WHERE tenant_id = ? AND match_status = 'unmatched'
		ORDER BY detected_at DESC LIMIT ?`, tenantID, limit,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanTxList(rows)
}

func (q *repo) GetChainTransactionByID(ctx context.Context, id string) (*domain.ChainTransaction, error) {
	rows, err := q.r.QueryContext(ctx, selectTxSQL+` WHERE id = ?`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list, err := scanTxList(rows)
	if err != nil {
		return nil, err
	}
	if len(list) == 0 {
		return nil, domain.ErrNotFound
	}
	return list[0], nil
}

const selectTxSQL = `
SELECT id, tenant_id, project_id, order_id, match_status,
       chain, asset, tx_hash, log_index, block_number, block_hash,
       from_address, to_address, amount, confirmations, is_reorged, detected_at
FROM chain_transactions`

func scanTxList(rows *sql.Rows) ([]*domain.ChainTransaction, error) {
	var out []*domain.ChainTransaction
	for rows.Next() {
		var (
			tx                  domain.ChainTransaction
			projID, orderID     sql.NullString
			matchStatus, amtStr string
		)
		if err := rows.Scan(
			&tx.ID, &tx.TenantID, &projID, &orderID, &matchStatus,
			&tx.Chain, &tx.Asset, &tx.TxHash, &tx.LogIndex, &tx.BlockNumber, &tx.BlockHash,
			&tx.FromAddress, &tx.ToAddress, &amtStr, &tx.Confirmations, &tx.IsReorged, &tx.DetectedAt,
		); err != nil {
			return nil, err
		}
		tx.ProjectID = projID.String
		if orderID.Valid {
			v := orderID.String
			tx.OrderID = &v
		}
		tx.MatchStatus = domain.MatchStatus(matchStatus)
		d, err := decimal.NewFromString(amtStr)
		if err != nil {
			return nil, err
		}
		tx.Amount = d
		out = append(out, &tx)
	}
	return out, rows.Err()
}

func scanOrderRows(rows *sql.Rows) (*domain.Order, error) {
	var (
		o                                                          domain.Order
		idemp, chain, asset, recvAddr, expAmt, redir, notify, meta sql.NullString
		fiatAmtStr, lockedRateStr, paidAmtStr, statusStr           string
		paidAt                                                     sql.NullTime
	)
	if err := rows.Scan(
		&o.ID, &o.TenantID, &o.ProjectID, &o.MerchantOrderID, &idemp,
		&o.CheckoutToken, &o.FiatCurrency, &fiatAmtStr, &lockedRateStr,
		&chain, &asset, &recvAddr, &expAmt, &paidAmtStr,
		&o.RequiredConfirmations, &redir, &notify, &meta,
		&statusStr, &o.Version, &o.ExpiresAt, &o.GraceUntil, &paidAt,
		&o.CreatedAt, &o.UpdatedAt,
	); err != nil {
		return nil, err
	}
	o.IdempotencyKey = idemp.String
	o.Chain = chain.String
	o.Asset = asset.String
	o.ReceiveAddress = recvAddr.String
	o.RedirectURL = redir.String
	o.NotifyURL = notify.String
	o.MetadataJSON = meta.String
	o.Status = domain.OrderStatus(statusStr)
	if paidAt.Valid {
		t := paidAt.Time
		o.PaidAt = &t
	}
	var err error
	if o.FiatAmount, err = decimal.NewFromString(fiatAmtStr); err != nil {
		return nil, err
	}
	if o.LockedRate, err = decimal.NewFromString(lockedRateStr); err != nil {
		return nil, err
	}
	if o.PaidAmount, err = decimal.NewFromString(paidAmtStr); err != nil {
		return nil, err
	}
	if expAmt.Valid && expAmt.String != "" {
		if o.ExpectedAmount, err = decimal.NewFromString(expAmt.String); err != nil {
			return nil, err
		}
	}
	return &o, nil
}
