package sqlite

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"github.com/openpaygate/openpaygate/internal/domain"
)

func (q *repo) ClaimDueWebhooks(ctx context.Context, now time.Time, lease time.Duration, limit int) ([]*domain.WebhookDelivery, error) {
	if limit <= 0 || limit > 100 {
		limit = 20
	}
	rows, err := q.r.QueryContext(ctx, `
		SELECT id, tenant_id, order_id, event_type, target_url, payload,
		       status, attempt_count, locked_until, next_retry_at,
		       last_http_status, last_error, created_at
		FROM webhook_deliveries
		WHERE (status = 'pending' AND next_retry_at <= ?)
		   OR (status = 'delivering' AND locked_until IS NOT NULL AND locked_until <= ?)
		ORDER BY next_retry_at ASC LIMIT ?`,
		now.UTC(), now.UTC(), limit,
	)
	if err != nil {
		return nil, err
	}
	var list []*domain.WebhookDelivery
	for rows.Next() {
		d, err := scanWebhookRows(rows)
		if err != nil {
			rows.Close()
			return nil, err
		}
		list = append(list, d)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	lockUntil := now.Add(lease).UTC()
	claimed := make([]*domain.WebhookDelivery, 0, len(list))
	for _, d := range list {
		res, err := q.w.ExecContext(ctx, `
			UPDATE webhook_deliveries
			SET status = 'delivering', locked_until = ?
			WHERE id = ? AND (status = 'pending' OR (status = 'delivering' AND locked_until <= ?))`,
			lockUntil, d.ID, now.UTC(),
		)
		if err != nil {
			return nil, err
		}
		if n, _ := res.RowsAffected(); n > 0 {
			d.Status = domain.WebhookStatusDelivering
			d.LockedUntil = &lockUntil
			claimed = append(claimed, d)
		}
	}
	return claimed, nil
}

func (q *repo) UpdateWebhookDelivery(ctx context.Context, d *domain.WebhookDelivery) error {
	_, err := q.w.ExecContext(ctx, `
		UPDATE webhook_deliveries
		SET status = ?, attempt_count = ?, locked_until = ?,
		    next_retry_at = ?, last_http_status = ?, last_error = ?
		WHERE id = ?`,
		string(d.Status), d.AttemptCount, d.LockedUntil,
		d.NextRetryAt.UTC(), d.LastHTTPStatus, nullString(d.LastError),
		d.ID,
	)
	return err
}

func (q *repo) GetWebhookDeliveryByID(ctx context.Context, id string) (*domain.WebhookDelivery, error) {
	rows, err := q.r.QueryContext(ctx, `
		SELECT id, tenant_id, order_id, event_type, target_url, payload,
		       status, attempt_count, locked_until, next_retry_at,
		       last_http_status, last_error, created_at
		FROM webhook_deliveries WHERE id = ?`, id,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	if !rows.Next() {
		return nil, domain.ErrNotFound
	}
	return scanWebhookRows(rows)
}

func (q *repo) ListWebhookDeliveries(ctx context.Context, tenantID string, limit int) ([]*domain.WebhookDelivery, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	rows, err := q.r.QueryContext(ctx, `
		SELECT id, tenant_id, order_id, event_type, target_url, payload,
		       status, attempt_count, locked_until, next_retry_at,
		       last_http_status, last_error, created_at
		FROM webhook_deliveries
		WHERE tenant_id = ?
		ORDER BY created_at DESC
		LIMIT ?`,
		tenantID, limit,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []*domain.WebhookDelivery
	for rows.Next() {
		d, err := scanWebhookRows(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

func scanWebhookRows(rows *sql.Rows) (*domain.WebhookDelivery, error) {
	var (
		d           domain.WebhookDelivery
		statusStr   string
		lockedUntil sql.NullTime
		httpStatus  sql.NullInt64
		lastErr     sql.NullString
	)
	if err := rows.Scan(
		&d.ID, &d.TenantID, &d.OrderID, &d.EventType, &d.TargetURL, &d.Payload,
		&statusStr, &d.AttemptCount, &lockedUntil, &d.NextRetryAt,
		&httpStatus, &lastErr, &d.CreatedAt,
	); err != nil {
		return nil, err
	}
	d.Status = domain.WebhookStatus(statusStr)
	if lockedUntil.Valid {
		t := lockedUntil.Time
		d.LockedUntil = &t
	}
	if httpStatus.Valid {
		v := int(httpStatus.Int64)
		d.LastHTTPStatus = &v
	}
	d.LastError = lastErr.String
	return &d, nil
}

func (q *repo) CreateAdminUser(ctx context.Context, u *domain.AdminUser) error {
	_, err := q.w.ExecContext(ctx, `
		INSERT INTO admin_users (
			id, username, password_hash, totp_secret_enc, totp_enabled,
			must_change_password, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		u.ID, u.Username, u.PasswordHash, nullString(u.TOTPSecretEnc), u.TOTPEnabled,
		u.MustChangePassword, u.CreatedAt.UTC(), u.UpdatedAt.UTC(),
	)
	return err
}

func (q *repo) GetAdminUserByID(ctx context.Context, id string) (*domain.AdminUser, error) {
	var u domain.AdminUser
	var totp sql.NullString
	err := q.r.QueryRowContext(ctx, `
		SELECT id, username, password_hash, totp_secret_enc, totp_enabled,
		       must_change_password, created_at, updated_at
		FROM admin_users WHERE id = ?`, id,
	).Scan(
		&u.ID, &u.Username, &u.PasswordHash, &totp, &u.TOTPEnabled,
		&u.MustChangePassword, &u.CreatedAt, &u.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, domain.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	u.TOTPSecretEnc = totp.String
	return &u, nil
}

func (q *repo) GetAdminUserByUsername(ctx context.Context, username string) (*domain.AdminUser, error) {
	var u domain.AdminUser
	var totp sql.NullString
	err := q.r.QueryRowContext(ctx, `
		SELECT id, username, password_hash, totp_secret_enc, totp_enabled,
		       must_change_password, created_at, updated_at
		FROM admin_users WHERE username = ?`, username,
	).Scan(
		&u.ID, &u.Username, &u.PasswordHash, &totp, &u.TOTPEnabled,
		&u.MustChangePassword, &u.CreatedAt, &u.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, domain.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	u.TOTPSecretEnc = totp.String
	return &u, nil
}

func (q *repo) UpdateAdminUser(ctx context.Context, u *domain.AdminUser) error {
	res, err := q.w.ExecContext(ctx, `
		UPDATE admin_users
		SET password_hash = ?, totp_secret_enc = ?, totp_enabled = ?,
		    must_change_password = ?, updated_at = ?
		WHERE id = ?`,
		u.PasswordHash, nullString(u.TOTPSecretEnc), u.TOTPEnabled,
		u.MustChangePassword, u.UpdatedAt.UTC(), u.ID,
	)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return domain.ErrNotFound
	}
	return nil
}

func (q *repo) DeleteAdminSessionsByUser(ctx context.Context, userID string) error {
	_, err := q.w.ExecContext(ctx, `DELETE FROM admin_sessions WHERE user_id = ?`, userID)
	return err
}

func (q *repo) DeleteExpiredAdminSessions(ctx context.Context, now time.Time) (int64, error) {
	res, err := q.w.ExecContext(ctx, `DELETE FROM admin_sessions WHERE expires_at <= ?`, now.UTC())
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

func (q *repo) CountAdminUsers(ctx context.Context) (int, error) {
	var n int
	err := q.r.QueryRowContext(ctx, `SELECT COUNT(1) FROM admin_users`).Scan(&n)
	return n, err
}
