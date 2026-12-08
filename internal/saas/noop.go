package saas

import "context"

// NoopQuotaGuard allows unlimited orders in self_hosted deployment mode.
type NoopQuotaGuard struct{}

func NewNoopQuotaGuard() *NoopQuotaGuard { return &NoopQuotaGuard{} }

func (NoopQuotaGuard) AllowCreateOrder(_ context.Context, _ string) error { return nil }
