package sqlite

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/pressly/goose/v3"
	"github.com/shopspring/decimal"
	_ "modernc.org/sqlite"

	"github.com/openpaygate/openpaygate/internal/domain"
	"github.com/openpaygate/openpaygate/internal/store/migrations"
)

type dbtx interface {
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

// Store implements domain.Store using pure-Go modernc.org/sqlite with separate read/write pools.
type Store struct {
	writeDB *sql.DB
	readDB  *sql.DB
	repo
}

type repo struct {
	w dbtx
	r dbtx
}

// Open initializes SQLite in WAL mode with a single-writer pool and concurrent-reader pool.
func Open(ctx context.Context, dsn string) (*Store, error) {
	if dsn != ":memory:" && !strings.HasPrefix(dsn, "file:") {
		if dir := filepath.Dir(dsn); dir != "" && dir != "." {
			if err := os.MkdirAll(dir, 0o755); err != nil {
				return nil, fmt.Errorf("create sqlite data dir: %w", err)
			}
		}
	}

	writeDB, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("open sqlite write pool: %w", err)
	}
	writeDB.SetMaxOpenConns(1)
	writeDB.SetMaxIdleConns(1)

	if err := applyPragmas(ctx, writeDB); err != nil {
		_ = writeDB.Close()
		return nil, err
	}

	readDB := writeDB
	if dsn != ":memory:" {
		readDB, err = sql.Open("sqlite", dsn)
		if err != nil {
			_ = writeDB.Close()
			return nil, fmt.Errorf("open sqlite read pool: %w", err)
		}
		readDB.SetMaxOpenConns(4)
		readDB.SetMaxIdleConns(4)
		if err := applyPragmas(ctx, readDB); err != nil {
			_ = readDB.Close()
			_ = writeDB.Close()
			return nil, err
		}
	}

	return &Store{
		writeDB: writeDB,
		readDB:  readDB,
		repo:    repo{w: writeDB, r: readDB},
	}, nil
}

func applyPragmas(ctx context.Context, db *sql.DB) error {
	pragmas := []string{
		"PRAGMA journal_mode=WAL;",
		"PRAGMA synchronous=NORMAL;",
		"PRAGMA busy_timeout=5000;",
		"PRAGMA foreign_keys=ON;",
	}
	for _, p := range pragmas {
		if _, err := db.ExecContext(ctx, p); err != nil {
			return fmt.Errorf("apply %s: %w", p, err)
		}
	}
	return nil
}

// Migrate applies embedded goose SQLite migrations.
func (s *Store) Migrate(ctx context.Context) error {
	goose.SetBaseFS(migrations.SQLiteFS)
	if err := goose.SetDialect("sqlite3"); err != nil {
		return err
	}
	return goose.UpContext(ctx, s.writeDB, "sqlite")
}

func (s *Store) Ping(ctx context.Context) error {
	return s.readDB.PingContext(ctx)
}

func (s *Store) Close() error {
	var err1, err2 error
	if s.readDB != nil && s.readDB != s.writeDB {
		err1 = s.readDB.Close()
	}
	if s.writeDB != nil {
		err2 = s.writeDB.Close()
	}
	return errors.Join(err1, err2)
}

// RunInTx executes fn inside a single SQLite write transaction (Transactional Outbox support).
func (s *Store) RunInTx(ctx context.Context, fn func(ctx context.Context, tx domain.TxStore) error) error {
	tx, err := s.writeDB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	if err := fn(ctx, &repo{w: tx, r: tx}); err != nil {
		return err
	}
	return tx.Commit()
}

func (q *repo) CreateOrder(ctx context.Context, o *domain.Order) error {
	_, err := q.w.ExecContext(ctx, `
		INSERT INTO orders (
			id, tenant_id, project_id, merchant_order_id, idempotency_key,
			checkout_token, fiat_currency, fiat_amount, locked_rate,
			chain, asset, receive_address, expected_amount, paid_amount,
			required_confirmations, redirect_url, notify_url, metadata_json,
			status, version, expires_at, grace_until, paid_at, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		o.ID, o.TenantID, o.ProjectID, o.MerchantOrderID, nullString(o.IdempotencyKey),
		o.CheckoutToken, o.FiatCurrency, o.FiatAmount.String(), o.LockedRate.String(),
		nullString(o.Chain), nullString(o.Asset), nullString(o.ReceiveAddress),
		nullDecimal(o.ExpectedAmount), o.PaidAmount.String(),
		o.RequiredConfirmations, nullString(o.RedirectURL), nullString(o.NotifyURL), nullString(o.MetadataJSON),
		string(o.Status), o.Version, o.ExpiresAt.UTC(), o.GraceUntil.UTC(), o.PaidAt,
		o.CreatedAt.UTC(), o.UpdatedAt.UTC(),
	)
	if err != nil {
		if isUniqueConstraint(err) {
			return fmt.Errorf("%w: %v", domain.ErrConflict, err)
		}
		return err
	}
	return nil
}

func (q *repo) GetOrderByID(ctx context.Context, tenantID, id string) (*domain.Order, error) {
	return q.scanOrder(q.r.QueryRowContext(ctx, selectOrderSQL+` WHERE tenant_id = ? AND id = ?`, tenantID, id))
}

func (q *repo) GetOrderByCheckoutToken(ctx context.Context, token string) (*domain.Order, error) {
	return q.scanOrder(q.r.QueryRowContext(ctx, selectOrderSQL+` WHERE checkout_token = ?`, token))
}

func (q *repo) GetOrderByIdempotencyKey(ctx context.Context, projectID, key string) (*domain.Order, error) {
	return q.scanOrder(q.r.QueryRowContext(ctx, selectOrderSQL+` WHERE project_id = ? AND idempotency_key = ?`, projectID, key))
}

func (q *repo) UpdateOrderWithVersion(ctx context.Context, o *domain.Order) error {
	res, err := q.w.ExecContext(ctx, `
		UPDATE orders
		SET chain = ?, asset = ?, receive_address = ?, expected_amount = ?,
		    paid_amount = ?, required_confirmations = ?, status = ?,
		    paid_at = ?, updated_at = ?, version = version + 1
		WHERE id = ? AND version = ?`,
		nullString(o.Chain), nullString(o.Asset), nullString(o.ReceiveAddress),
		nullDecimal(o.ExpectedAmount), o.PaidAmount.String(), o.RequiredConfirmations,
		string(o.Status), o.PaidAt, o.UpdatedAt.UTC(),
		o.ID, o.Version,
	)
	if err != nil {
		if isUniqueConstraint(err) {
			return fmt.Errorf("%w: %v", domain.ErrConflict, err)
		}
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return domain.ErrOptimisticLock
	}
	o.Version++
	return nil
}

func (q *repo) ListWatchAddresses(ctx context.Context, chain string, now time.Time) ([]string, error) {
	rows, err := q.r.QueryContext(ctx, `
		SELECT DISTINCT receive_address
		FROM orders
		WHERE chain = ?
		  AND receive_address IS NOT NULL AND receive_address != ''
		  AND (status IN ('pending', 'detected', 'confirming', 'underpaid')
		       OR (status = 'expired' AND grace_until >= ?))`,
		chain, now.UTC(),
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var addrs []string
	for rows.Next() {
		var addr string
		if err := rows.Scan(&addr); err != nil {
			return nil, err
		}
		addrs = append(addrs, addr)
	}
	return addrs, rows.Err()
}

func (q *repo) UpsertChainTransaction(ctx context.Context, tx *domain.ChainTransaction) error {
	_, err := q.w.ExecContext(ctx, `
		INSERT INTO chain_transactions (
			id, tenant_id, project_id, order_id, match_status,
			chain, asset, tx_hash, log_index, block_number, block_hash,
			from_address, to_address, amount, confirmations, is_reorged, detected_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(chain, tx_hash, log_index) DO UPDATE SET
			order_id = COALESCE(excluded.order_id, chain_transactions.order_id),
			match_status = excluded.match_status,
			confirmations = excluded.confirmations,
			is_reorged = excluded.is_reorged`,
		tx.ID, tx.TenantID, nullString(tx.ProjectID), tx.OrderID, string(tx.MatchStatus),
		tx.Chain, tx.Asset, tx.TxHash, tx.LogIndex, tx.BlockNumber, tx.BlockHash,
		tx.FromAddress, tx.ToAddress, tx.Amount.String(), tx.Confirmations, tx.IsReorged,
		tx.DetectedAt.UTC(),
	)
	return err
}

func (q *repo) EnqueueWebhook(ctx context.Context, d *domain.WebhookDelivery) error {
	_, err := q.w.ExecContext(ctx, `
		INSERT INTO webhook_deliveries (
			id, tenant_id, order_id, event_type, target_url, payload,
			status, attempt_count, next_retry_at, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		d.ID, d.TenantID, d.OrderID, d.EventType, d.TargetURL, d.Payload,
		string(d.Status), d.AttemptCount, d.NextRetryAt.UTC(), d.CreatedAt.UTC(),
	)
	return err
}

func (q *repo) GetScannerCursor(ctx context.Context, chain string) (uint64, bool, error) {
	var block uint64
	err := q.r.QueryRowContext(ctx, `SELECT last_scanned_block FROM scanner_cursors WHERE chain = ?`, chain).Scan(&block)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, false, nil
	}
	if err != nil {
		return 0, false, err
	}
	return block, true, nil
}

func (q *repo) UpsertScannerCursor(ctx context.Context, chain string, block uint64) error {
	_, err := q.w.ExecContext(ctx, `
		INSERT INTO scanner_cursors (chain, last_scanned_block, updated_at)
		VALUES (?, ?, CURRENT_TIMESTAMP)
		ON CONFLICT(chain) DO UPDATE SET
			last_scanned_block = excluded.last_scanned_block,
			updated_at = CURRENT_TIMESTAMP`,
		chain, block,
	)
	return err
}

func (q *repo) CreateAdminSession(ctx context.Context, sess *domain.AdminSession) error {
	_, err := q.w.ExecContext(ctx, `
		INSERT INTO admin_sessions (id, user_id, csrf_token, expires_at, created_at)
		VALUES (?, ?, ?, ?, ?)`,
		sess.ID, sess.UserID, sess.CSRFToken, sess.ExpiresAt.UTC(), sess.CreatedAt.UTC(),
	)
	return err
}

func (q *repo) GetAdminSession(ctx context.Context, sessionID string) (*domain.AdminSession, error) {
	var s domain.AdminSession
	err := q.r.QueryRowContext(ctx, `
		SELECT id, user_id, csrf_token, expires_at, created_at
		FROM admin_sessions WHERE id = ?`, sessionID,
	).Scan(&s.ID, &s.UserID, &s.CSRFToken, &s.ExpiresAt, &s.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, domain.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &s, nil
}

func (q *repo) DeleteAdminSession(ctx context.Context, sessionID string) error {
	_, err := q.w.ExecContext(ctx, `DELETE FROM admin_sessions WHERE id = ?`, sessionID)
	return err
}

const selectOrderSQL = `
SELECT id, tenant_id, project_id, merchant_order_id, idempotency_key,
       checkout_token, fiat_currency, fiat_amount, locked_rate,
       chain, asset, receive_address, expected_amount, paid_amount,
       required_confirmations, redirect_url, notify_url, metadata_json,
       status, version, expires_at, grace_until, paid_at, created_at, updated_at
FROM orders`

func (q *repo) scanOrder(row *sql.Row) (*domain.Order, error) {
	var (
		o                                                             domain.Order
		idemp, chain, asset, recvAddr, expAmt, redir, notify, meta    sql.NullString
		fiatAmtStr, lockedRateStr, paidAmtStr, statusStr              string
		paidAt                                                        sql.NullTime
	)
	err := row.Scan(
		&o.ID, &o.TenantID, &o.ProjectID, &o.MerchantOrderID, &idemp,
		&o.CheckoutToken, &o.FiatCurrency, &fiatAmtStr, &lockedRateStr,
		&chain, &asset, &recvAddr, &expAmt, &paidAmtStr,
		&o.RequiredConfirmations, &redir, &notify, &meta,
		&statusStr, &o.Version, &o.ExpiresAt, &o.GraceUntil, &paidAt,
		&o.CreatedAt, &o.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, domain.ErrNotFound
	}
	if err != nil {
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

func nullString(s string) sql.NullString {
	if s == "" {
		return sql.NullString{}
	}
	return sql.NullString{String: s, Valid: true}
}

func nullDecimal(d decimal.Decimal) sql.NullString {
	if d.IsZero() {
		return sql.NullString{}
	}
	return sql.NullString{String: d.String(), Valid: true}
}

func isUniqueConstraint(err error) bool {
	return strings.Contains(strings.ToLower(err.Error()), "unique constraint failed")
}
