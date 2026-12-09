package sqlite

import (
	"context"
	"database/sql"
	"errors"
	"fmt"

	"github.com/openpaygate/openpaygate/internal/domain"
)

const selectProjectSQL = `
SELECT id, tenant_id, name, api_key, api_secret_enc,
       webhook_url, webhook_secret_enc, easypay_enabled, easypay_secret_enc,
       underpaid_tolerance_bps, order_ttl_seconds, grace_period_seconds, created_at
FROM projects`

const selectWalletSQL = `
SELECT id, tenant_id, project_id, chain, asset, address, mode,
       next_derivation_index, is_enabled, created_at
FROM wallet_addresses`

func scanProject(rs rowScanner) (*domain.Project, error) {
	var (
		p                         domain.Project
		whURL, whSecret, epSecret sql.NullString
	)
	err := rs.Scan(
		&p.ID, &p.TenantID, &p.Name, &p.APIKey, &p.APISecretEnc,
		&whURL, &whSecret, &p.EasyPayEnabled, &epSecret,
		&p.UnderpaidTolBps, &p.OrderTTLSeconds, &p.GracePeriodSeconds, &p.CreatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, domain.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	p.WebhookURL, p.WebhookSecretEnc, p.EasyPaySecretEnc = whURL.String, whSecret.String, epSecret.String
	return &p, nil
}

func scanWallet(rs rowScanner) (*domain.WalletAddress, error) {
	var (
		w    domain.WalletAddress
		mode string
	)
	err := rs.Scan(
		&w.ID, &w.TenantID, &w.ProjectID, &w.Chain, &w.Asset, &w.Address, &mode,
		&w.NextDerivationIndex, &w.IsEnabled, &w.CreatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, domain.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	w.Mode = domain.AddressMode(mode)
	return &w, nil
}

func (q *repo) CreateProject(ctx context.Context, p *domain.Project) error {
	_, err := q.w.ExecContext(ctx, `
		INSERT INTO projects (
			id, tenant_id, name, api_key, api_secret_enc,
			webhook_url, webhook_secret_enc, easypay_enabled, easypay_secret_enc,
			underpaid_tolerance_bps, order_ttl_seconds, grace_period_seconds, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		p.ID, p.TenantID, p.Name, p.APIKey, p.APISecretEnc,
		nullString(p.WebhookURL), nullString(p.WebhookSecretEnc), p.EasyPayEnabled, nullString(p.EasyPaySecretEnc),
		p.UnderpaidTolBps, p.OrderTTLSeconds, p.GracePeriodSeconds, p.CreatedAt.UTC(),
	)
	if err != nil && isUniqueConstraint(err) {
		return fmt.Errorf("%w: %v", domain.ErrConflict, err)
	}
	return err
}

func (q *repo) UpdateProject(ctx context.Context, p *domain.Project) error {
	res, err := q.w.ExecContext(ctx, `
		UPDATE projects
		SET name = ?, api_secret_enc = ?, webhook_url = ?, webhook_secret_enc = ?,
		    easypay_enabled = ?, easypay_secret_enc = ?,
		    underpaid_tolerance_bps = ?, order_ttl_seconds = ?, grace_period_seconds = ?
		WHERE tenant_id = ? AND id = ?`,
		p.Name, p.APISecretEnc, nullString(p.WebhookURL), nullString(p.WebhookSecretEnc),
		p.EasyPayEnabled, nullString(p.EasyPaySecretEnc),
		p.UnderpaidTolBps, p.OrderTTLSeconds, p.GracePeriodSeconds,
		p.TenantID, p.ID,
	)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return domain.ErrNotFound
	}
	return nil
}

func (q *repo) GetProjectByID(ctx context.Context, tenantID, id string) (*domain.Project, error) {
	return scanProject(q.r.QueryRowContext(ctx, selectProjectSQL+` WHERE tenant_id = ? AND id = ?`, tenantID, id))
}

func (q *repo) GetProjectByAPIKey(ctx context.Context, apiKey string) (*domain.Project, error) {
	return scanProject(q.r.QueryRowContext(ctx, selectProjectSQL+` WHERE api_key = ?`, apiKey))
}

func (q *repo) ListProjects(ctx context.Context, tenantID string) ([]*domain.Project, error) {
	rows, err := q.r.QueryContext(ctx, selectProjectSQL+` WHERE tenant_id = ? ORDER BY created_at DESC`, tenantID)
	if err != nil {
		return nil, err
	}
	return collectRows(rows, scanProject)
}

func (q *repo) CreateWalletAddress(ctx context.Context, w *domain.WalletAddress) error {
	_, err := q.w.ExecContext(ctx, `
		INSERT INTO wallet_addresses (
			id, tenant_id, project_id, chain, asset, address, mode,
			next_derivation_index, is_enabled, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		w.ID, w.TenantID, w.ProjectID, w.Chain, w.Asset, canonicalAddr(w.Address), string(w.Mode),
		w.NextDerivationIndex, w.IsEnabled, w.CreatedAt.UTC(),
	)
	return err
}

func (q *repo) SetWalletEnabled(ctx context.Context, tenantID, walletID string, enabled bool) error {
	res, err := q.w.ExecContext(ctx, `UPDATE wallet_addresses SET is_enabled = ? WHERE tenant_id = ? AND id = ?`, enabled, tenantID, walletID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return domain.ErrNotFound
	}
	return nil
}

func (q *repo) DeleteWalletAddress(ctx context.Context, tenantID, walletID string) error {
	res, err := q.w.ExecContext(ctx, `DELETE FROM wallet_addresses WHERE tenant_id = ? AND id = ?`, tenantID, walletID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return domain.ErrNotFound
	}
	return nil
}

func (q *repo) ListWallets(ctx context.Context, tenantID string) ([]*domain.WalletAddress, error) {
	rows, err := q.r.QueryContext(ctx, selectWalletSQL+` WHERE tenant_id = ? ORDER BY created_at DESC`, tenantID)
	if err != nil {
		return nil, err
	}
	return collectRows(rows, scanWallet)
}

func (q *repo) ListEnabledWallets(ctx context.Context, projectID, ch, asset string) ([]*domain.WalletAddress, error) {
	rows, err := q.r.QueryContext(ctx, selectWalletSQL+` WHERE project_id = ? AND chain = ? AND asset = ? AND is_enabled = 1 ORDER BY created_at ASC`, projectID, ch, asset)
	if err != nil {
		return nil, err
	}
	return collectRows(rows, scanWallet)
}

func (q *repo) FindWalletByAddress(ctx context.Context, ch, asset, address string) (*domain.WalletAddress, error) {
	return scanWallet(q.r.QueryRowContext(ctx,
		selectWalletSQL+` WHERE chain = ? AND asset = ? AND address = ? AND is_enabled = 1 LIMIT 1`,
		ch, asset, canonicalAddr(address),
	))
}
