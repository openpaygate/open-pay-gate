package webhook

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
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

const (
	webhookBatchSize   = 32
	webhookConcurrency = 16
)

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
		// Drain until empty so bursts > batchSize don't stall for pollInterval.
		for d.processBatch(ctx) >= webhookBatchSize && ctx.Err() == nil {
		}
		select {
		case <-ctx.Done():
			slog.Info("webhook dispatcher stopped cleanly")
			return
		case <-d.nudgeCh:
		case <-ticker.C:
		}
	}
}

func (d *Dispatcher) processBatch(ctx context.Context) int {
	due, err := d.store.ClaimDueWebhooks(ctx, time.Now().UTC(), 30*time.Second, webhookBatchSize)
	if err != nil {
		slog.Error("claim due webhooks failed", "err", err)
		return 0
	}
	if len(due) == 0 {
		return 0
	}

	sem := make(chan struct{}, webhookConcurrency)
	var wg sync.WaitGroup
	for _, item := range due {
		if ctx.Err() != nil {
			break
		}
		sem <- struct{}{}
		wg.Add(1)
		go func(it *domain.WebhookDelivery) {
			defer func() {
				<-sem
				wg.Done()
			}()
			d.deliverOne(ctx, it)
		}(item)
	}
	wg.Wait()
	return len(due)
}

func (d *Dispatcher) persistDelivery(ctx context.Context, item *domain.WebhookDelivery) {
	// Detach from worker cancel so a graceful SIGINT after HTTP 200 still commits delivery state.
	saveCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
	defer cancel()
	if err := d.store.UpdateWebhookDelivery(saveCtx, item); err != nil {
		slog.Error("update webhook delivery failed", "webhook_id", item.ID, "err", err)
	}
}

func (d *Dispatcher) deliverOne(ctx context.Context, item *domain.WebhookDelivery) {
	now := time.Now().UTC()
	item.AttemptCount++
	item.LockedUntil = nil

	if !d.skipURLValidation && !d.isDemoInternalTarget(item.TargetURL) {
		if err := security.ValidateWebhookURL(item.TargetURL, d.allowHTTP); err != nil {
			d.markFailure(ctx, item, 0, fmt.Sprintf("ssrf blocked: %v", err), now, true)
			return
		}
	}

	// Never silently downgrade to unsigned or wrong protocol on transient DB/decrypt errors.
	orderObj, err := d.store.GetOrderByID(ctx, item.TenantID, item.OrderID)
	if err != nil {
		d.markFailure(ctx, item, 0, fmt.Sprintf("load order failed: %v", err), now, errors.Is(err, domain.ErrNotFound))
		return
	}
	proj, err := d.store.GetProjectByID(ctx, orderObj.TenantID, orderObj.ProjectID)
	if err != nil {
		d.markFailure(ctx, item, 0, fmt.Sprintf("load project failed: %v", err), now, errors.Is(err, domain.ErrNotFound))
		return
	}

	if epMeta, ok := security.ParseEasyPayMeta(orderObj.MetadataJSON); ok {
		d.deliverEasyPay(ctx, item, orderObj, proj, epMeta, now)
		return
	}

	var secret []byte
	if proj.WebhookSecretEnc != "" {
		plain, err := security.DecryptAESGCM(d.masterKey, proj.WebhookSecretEnc)
		if err != nil {
			d.markFailure(ctx, item, 0, "failed to decrypt webhook secret", now, false)
			return
		}
		secret = plain
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, item.TargetURL, bytes.NewBufferString(item.Payload))
	if err != nil {
		d.markFailure(ctx, item, 0, err.Error(), now, true)
		return
	}
	ts := strconv.FormatInt(now.Unix(), 10)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Webhook-Id", item.ID)
	req.Header.Set("X-Webhook-Timestamp", ts)
	if len(secret) > 0 {
		req.Header.Set("X-Webhook-Signature", security.SignHMACSHA256(secret, []byte(ts+"."+item.Payload)))
	}

	status, _, err := d.executeRequest(req, item.TargetURL, false)
	if err != nil {
		d.markFailure(ctx, item, 0, err.Error(), now, false)
		return
	}
	item.LastHTTPStatus = &status
	if status >= 200 && status < 300 {
		d.markDelivered(ctx, item, "")
		return
	}
	d.markFailure(ctx, item, status, fmt.Sprintf("non-2xx status: %d", status), now, false)
}

func (d *Dispatcher) deliverEasyPay(ctx context.Context, item *domain.WebhookDelivery, o *domain.Order, proj *domain.Project, epMeta *security.EasyPayOrderMeta, now time.Time) {
	if item.EventType != "order.paid" && item.EventType != "order.overpaid" {
		d.markDelivered(ctx, item, fmt.Sprintf("skipped: easypay protocol only delivers paid/overpaid (got %s)", item.EventType))
		return
	}
	if !proj.EasyPayEnabled || proj.EasyPaySecretEnc == "" {
		d.markFailure(ctx, item, 0, "easypay not enabled or missing secret", now, true)
		return
	}
	epSecret, err := security.DecryptAESGCM(d.masterKey, proj.EasyPaySecretEnc)
	if err != nil {
		d.markFailure(ctx, item, 0, "failed to decrypt easypay secret", now, false)
		return
	}

	epType, epName, epMoney := epMeta.Type, epMeta.Name, epMeta.Money
	if epType == "" {
		epType = "usdt"
	}
	if epName == "" {
		epName = "Order"
	}
	if epMoney == "" {
		epMoney = o.FiatAmount.StringFixed(2)
	}

	params := url.Values{
		"pid": {proj.APIKey}, "trade_no": {o.ID}, "out_trade_no": {o.MerchantOrderID},
		"type": {epType}, "name": {epName}, "money": {epMoney}, "trade_status": {"TRADE_SUCCESS"},
	}
	if epMeta.Param != "" {
		params.Set("param", epMeta.Param)
	}

	signedURL, err := security.BuildEasyPaySignedURL(item.TargetURL, params, string(epSecret))
	if err != nil {
		d.markFailure(ctx, item, 0, fmt.Sprintf("invalid easypay notify_url: %v", err), now, true)
		return
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, signedURL, nil)
	if err != nil {
		d.markFailure(ctx, item, 0, err.Error(), now, true)
		return
	}

	status, bodyBytes, err := d.executeRequest(req, item.TargetURL, true)
	if err != nil {
		d.markFailure(ctx, item, 0, err.Error(), now, false)
		return
	}
	bodyText := strings.ToLower(strings.TrimSpace(string(bodyBytes)))
	item.LastHTTPStatus = &status
	if status >= 200 && status < 300 && (bodyText == "success" || bodyText == "ok") {
		d.markDelivered(ctx, item, "")
		return
	}
	d.markFailure(ctx, item, status, fmt.Sprintf("easypay callback rejected: status=%d body=%q", status, bodyText), now, false)
}

func (d *Dispatcher) executeRequest(req *http.Request, targetURL string, readBody bool) (int, []byte, error) {
	if d.isDemoInternalTarget(targetURL) {
		status, body := d.demoInternalReceiver(req)
		return status, body, nil
	}
	resp, err := d.client.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer func() {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 16<<10))
		_ = resp.Body.Close()
	}()
	var body []byte
	if readBody {
		body, _ = io.ReadAll(io.LimitReader(resp.Body, 4096))
	}
	return resp.StatusCode, body, nil
}

func (d *Dispatcher) markDelivered(ctx context.Context, item *domain.WebhookDelivery, note string) {
	item.Status = domain.WebhookStatusDelivered
	item.LastError = note
	metrics.Default.IncCounter("openpaygate_webhook_deliveries_total", map[string]string{"status": "delivered"})
	d.persistDelivery(ctx, item)
}

func (d *Dispatcher) markFailure(ctx context.Context, item *domain.WebhookDelivery, httpStatus int, errMsg string, now time.Time, permanent bool) {
	if httpStatus > 0 {
		item.LastHTTPStatus = &httpStatus
	}
	item.LastError = errMsg
	if permanent || item.AttemptCount > len(retrySchedule) {
		item.Status = domain.WebhookStatusFailed
		metrics.Default.IncCounter("openpaygate_webhook_deliveries_total", map[string]string{"status": "failed"})
	} else {
		item.Status = domain.WebhookStatusPending
		item.NextRetryAt = now.Add(retrySchedule[item.AttemptCount-1])
		metrics.Default.IncCounter("openpaygate_webhook_deliveries_total", map[string]string{"status": "retry"})
	}
	d.persistDelivery(ctx, item)
}
