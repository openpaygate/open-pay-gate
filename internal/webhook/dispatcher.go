package webhook

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/openpaygate/openpaygate/internal/domain"
	"github.com/openpaygate/openpaygate/internal/metrics"
	"github.com/openpaygate/openpaygate/internal/security"
)

var retrySchedule = []time.Duration{
	10 * time.Second,
	30 * time.Second,
	2 * time.Minute,
	10 * time.Minute,
	30 * time.Minute,
	1 * time.Hour,
}

type Dispatcher struct {
	store             domain.Store
	masterKey         []byte
	client            *http.Client
	allowHTTP         bool
	skipURLValidation bool // test-only hook for httptest.NewServer loopback targets
	pollInterval      time.Duration
	nudgeCh           chan struct{}

	demoInternalURL      string
	demoInternalReceiver func(req *http.Request) (int, []byte)
}

// SetDemoInternalReceiver routes webhook deliveries targeting exactURL (or exactURL?...)
// directly to an in-process receiver in DEMO_MODE without weakening SSRF protection for any other host.
func (d *Dispatcher) SetDemoInternalReceiver(exactURL string, fn func(req *http.Request) (int, []byte)) {
	d.demoInternalURL = strings.TrimSpace(exactURL)
	d.demoInternalReceiver = fn
}

func (d *Dispatcher) isDemoInternalTarget(rawURL string) bool {
	if d.demoInternalURL == "" || d.demoInternalReceiver == nil {
		return false
	}
	return rawURL == d.demoInternalURL || strings.HasPrefix(rawURL, d.demoInternalURL+"?")
}

func NewDispatcher(store domain.Store, masterKey []byte, allowHTTP bool) *Dispatcher {
	return &Dispatcher{
		store:        store,
		masterKey:    masterKey,
		client:       security.NewSafeWebhookClient(5 * time.Second),
		allowHTTP:    allowHTTP,
		pollInterval: 3 * time.Second,
		nudgeCh:      make(chan struct{}, 1),
	}
}

// Nudge wakes up the dispatcher immediately after an Outbox transaction commits.
func (d *Dispatcher) Nudge() {
	select {
	case d.nudgeCh <- struct{}{}:
	default:
	}
}

func (d *Dispatcher) Run(ctx context.Context) {
	ticker := time.NewTicker(d.pollInterval)
	defer ticker.Stop()

	for {
		d.processBatch(ctx)
		select {
		case <-ctx.Done():
			slog.Info("webhook dispatcher stopped cleanly")
			return
		case <-d.nudgeCh:
		case <-ticker.C:
		}
	}
}

func (d *Dispatcher) processBatch(ctx context.Context) {
	due, err := d.store.ClaimDueWebhooks(ctx, time.Now().UTC(), 30*time.Second, 20)
	if err != nil {
		slog.Error("claim due webhooks failed", "err", err)
		return
	}
	for _, item := range due {
		if ctx.Err() != nil {
			return
		}
		d.deliverOne(ctx, item)
	}
}

func (d *Dispatcher) deliverOne(ctx context.Context, item *domain.WebhookDelivery) {
	now := time.Now().UTC()
	item.AttemptCount++
	item.LockedUntil = nil

	if !d.skipURLValidation && !d.isDemoInternalTarget(item.TargetURL) {
		if err := security.ValidateWebhookURL(item.TargetURL, d.allowHTTP); err != nil {
			d.markFailure(ctx, item, 0, fmt.Sprintf("ssrf blocked: %v", err), now)
			return
		}
	}

	// Resolve order & project to determine delivery protocol (standard HMAC POST vs EasyPay MD5 GET).
	var (
		orderObj *domain.Order
		proj     *domain.Project
		secret   []byte
	)
	if o, err := d.store.GetOrderByID(ctx, item.TenantID, item.OrderID); err == nil {
		orderObj = o
		if p, err := d.store.GetProjectByID(ctx, o.TenantID, o.ProjectID); err == nil {
			proj = p
			if p.WebhookSecretEnc != "" {
				if plain, err := security.DecryptAESGCM(d.masterKey, p.WebhookSecretEnc); err == nil {
					secret = plain
				}
			}
		}
	}

	if orderObj != nil && proj != nil {
		if epMeta, ok := security.ParseEasyPayMeta(orderObj.MetadataJSON); ok {
			d.deliverEasyPay(ctx, item, orderObj, proj, epMeta, now)
			return
		}
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, item.TargetURL, bytes.NewBufferString(item.Payload))
	if err != nil {
		d.markFailure(ctx, item, 0, err.Error(), now)
		return
	}
	ts := strconv.FormatInt(now.Unix(), 10)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Webhook-Id", item.ID)
	req.Header.Set("X-Webhook-Timestamp", ts)
	if len(secret) > 0 {
		sig := security.SignHMACSHA256(secret, []byte(ts+"."+item.Payload))
		req.Header.Set("X-Webhook-Signature", sig)
	}

	var status int
	if d.isDemoInternalTarget(item.TargetURL) {
		status, _ = d.demoInternalReceiver(req)
	} else {
		resp, err := d.client.Do(req)
		if err != nil {
			d.markFailure(ctx, item, 0, err.Error(), now)
			return
		}
		defer resp.Body.Close()
		status = resp.StatusCode
	}
	item.LastHTTPStatus = &status
	if status >= 200 && status < 300 {
		item.Status = domain.WebhookStatusDelivered
		item.LastError = ""
		metrics.Default.IncCounter("openpaygate_webhook_deliveries_total", map[string]string{"status": "delivered"})
		if err := d.store.UpdateWebhookDelivery(ctx, item); err != nil {
			slog.Error("update delivered webhook failed", "webhook_id", item.ID, "err", err)
		}
		return
	}

	d.markFailure(ctx, item, status, fmt.Sprintf("non-2xx status: %d", status), now)
}

func (d *Dispatcher) deliverEasyPay(ctx context.Context, item *domain.WebhookDelivery, o *domain.Order, proj *domain.Project, epMeta *security.EasyPayOrderMeta, now time.Time) {
	// EasyPay protocol only has TRADE_SUCCESS; never notify merchant on expired/underpaid/late_paid events!
	if item.EventType != "order.paid" && item.EventType != "order.overpaid" {
		item.Status = domain.WebhookStatusDelivered
		item.LastError = fmt.Sprintf("skipped: easypay protocol only delivers paid/overpaid (got %s)", item.EventType)
		if err := d.store.UpdateWebhookDelivery(ctx, item); err != nil {
			slog.Error("update skipped easypay webhook failed", "webhook_id", item.ID, "err", err)
		}
		return
	}
	if !proj.EasyPayEnabled || proj.EasyPaySecretEnc == "" {
		d.markFailure(ctx, item, 0, "easypay not enabled or missing secret", now)
		return
	}
	epSecret, err := security.DecryptAESGCM(d.masterKey, proj.EasyPaySecretEnc)
	if err != nil {
		d.markFailure(ctx, item, 0, "failed to decrypt easypay secret", now)
		return
	}

	epType := epMeta.Type
	if epType == "" {
		epType = "usdt"
	}
	epName := epMeta.Name
	if epName == "" {
		epName = "Order"
	}
	epMoney := epMeta.Money
	if epMoney == "" {
		epMoney = o.FiatAmount.StringFixed(2)
	}

	params := url.Values{
		"pid":          {proj.APIKey},
		"trade_no":     {o.ID},
		"out_trade_no": {o.MerchantOrderID},
		"type":         {epType},
		"name":         {epName},
		"money":        {epMoney},
		"trade_status": {"TRADE_SUCCESS"},
	}
	if epMeta.Param != "" {
		params.Set("param", epMeta.Param)
	}

	signedURL, err := security.BuildEasyPaySignedURL(item.TargetURL, params, string(epSecret))
	if err != nil {
		d.markFailure(ctx, item, 0, fmt.Sprintf("invalid easypay notify_url: %v", err), now)
		return
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, signedURL, nil)
	if err != nil {
		d.markFailure(ctx, item, 0, err.Error(), now)
		return
	}
	var (
		status    int
		bodyBytes []byte
	)
	if d.isDemoInternalTarget(item.TargetURL) {
		status, bodyBytes = d.demoInternalReceiver(req)
	} else {
		resp, err := d.client.Do(req)
		if err != nil {
			d.markFailure(ctx, item, 0, err.Error(), now)
			return
		}
		defer resp.Body.Close()
		bodyBytes, _ = io.ReadAll(io.LimitReader(resp.Body, 4096))
		status = resp.StatusCode
	}
	bodyText := strings.ToLower(strings.TrimSpace(string(bodyBytes)))
	item.LastHTTPStatus = &status

	if status >= 200 && status < 300 && strings.Contains(bodyText, "success") {
		item.Status = domain.WebhookStatusDelivered
		item.LastError = ""
		metrics.Default.IncCounter("openpaygate_webhook_deliveries_total", map[string]string{"status": "delivered"})
		if err := d.store.UpdateWebhookDelivery(ctx, item); err != nil {
			slog.Error("update delivered easypay webhook failed", "webhook_id", item.ID, "err", err)
		}
		return
	}

	d.markFailure(ctx, item, status, fmt.Sprintf("easypay callback rejected: status=%d body=%q", status, bodyText), now)
}

func (d *Dispatcher) markFailure(ctx context.Context, item *domain.WebhookDelivery, httpStatus int, errMsg string, now time.Time) {
	if httpStatus > 0 {
		item.LastHTTPStatus = &httpStatus
	}
	item.LastError = errMsg
	if item.AttemptCount > len(retrySchedule) {
		item.Status = domain.WebhookStatusFailed
		metrics.Default.IncCounter("openpaygate_webhook_deliveries_total", map[string]string{"status": "failed"})
	} else {
		item.Status = domain.WebhookStatusPending
		item.NextRetryAt = now.Add(retrySchedule[item.AttemptCount-1])
		metrics.Default.IncCounter("openpaygate_webhook_deliveries_total", map[string]string{"status": "retry"})
	}
	if err := d.store.UpdateWebhookDelivery(ctx, item); err != nil {
		slog.Error("update failed webhook status failed", "webhook_id", item.ID, "err", err)
	}
}
