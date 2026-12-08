package v1

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/shopspring/decimal"

	"github.com/openpaygate/openpaygate/internal/chain"
	"github.com/openpaygate/openpaygate/internal/domain"
	"github.com/openpaygate/openpaygate/internal/order"
	"github.com/openpaygate/openpaygate/internal/security"
)

type ctxKey string

const projectCtxKey ctxKey = "auth_project"

type Handler struct {
	store              domain.Store
	orders             *order.Service
	masterKey          []byte
	appBaseURL         string
	activeChainChecker func(chainID string) bool
}

func NewHandler(store domain.Store, orders *order.Service, masterKey []byte, appBaseURL string) *Handler {
	return &Handler{
		store:      store,
		orders:     orders,
		masterKey:  masterKey,
		appBaseURL: appBaseURL,
	}
}

// SetActiveChainChecker registers a predicate to hide chains whose scanners are not active on the checkout page.
func (h *Handler) SetActiveChainChecker(fn func(chainID string) bool) {
	h.activeChainChecker = fn
}

func (h *Handler) Routes() chi.Router {
	r := chi.NewRouter()

	// Standard HTTP endpoints use a 60s request timeout.
	r.Group(func(r chi.Router) {
		r.Use(middleware.Timeout(60 * time.Second))

		r.Get("/ping", func(w http.ResponseWriter, _ *http.Request) {
			writeJSON(w, http.StatusOK, map[string]string{"service": "openpaygate", "version": "0.1.0"})
		})

		// Merchant HMAC-authenticated endpoints
		r.Group(func(r chi.Router) {
			r.Use(h.hmacAuthMiddleware)
			r.Post("/orders", h.createOrder)
			r.Get("/orders/{order_id}", h.getOrder)
		})

		// Public checkout endpoints (non-streaming)
		r.Get("/checkout/{checkout_token}/state", h.getCheckoutState)
		r.Post("/checkout/{checkout_token}/select", h.selectCheckoutChannel)
	})

	// Long-lived SSE stream (intentionally excluded from the 60s timeout middleware)
	r.Get("/checkout/{checkout_token}/events", h.streamCheckoutEvents)

	return r
}

func (h *Handler) hmacAuthMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		apiKey := r.Header.Get("X-API-Key")
		tsStr := r.Header.Get("X-Timestamp")
		sig := r.Header.Get("X-Signature")
		if apiKey == "" || tsStr == "" || sig == "" {
			writeError(w, http.StatusUnauthorized, "missing auth headers")
			return
		}

		ts, err := strconv.ParseInt(tsStr, 10, 64)
		if err != nil || math.Abs(float64(time.Now().Unix()-ts)) > 300 {
			writeError(w, http.StatusUnauthorized, "timestamp expired or invalid")
			return
		}

		proj, err := h.store.GetProjectByAPIKey(r.Context(), apiKey)
		if err != nil {
			writeError(w, http.StatusUnauthorized, "invalid api key")
			return
		}
		secret, err := security.DecryptAESGCM(h.masterKey, proj.APISecretEnc)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "secret decryption error")
			return
		}

		bodyBytes, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
		if err != nil {
			writeError(w, http.StatusBadRequest, "failed to read body")
			return
		}
		r.Body = io.NopCloser(bytes.NewReader(bodyBytes))

		signingPayload := tsStr + "." + r.Method + "." + r.URL.Path + "." + string(bodyBytes)
		if !security.VerifyHMACSHA256(secret, []byte(signingPayload), sig) {
			writeError(w, http.StatusUnauthorized, "invalid signature")
			return
		}

		ctx := context.WithValue(r.Context(), projectCtxKey, proj)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func (h *Handler) createOrder(w http.ResponseWriter, r *http.Request) {
	proj := r.Context().Value(projectCtxKey).(*domain.Project)

	var req struct {
		MerchantOrderID string          `json:"merchant_order_id"`
		FiatCurrency    string          `json:"fiat_currency"`
		FiatAmount      string          `json:"fiat_amount"`
		Chain           string          `json:"chain"`
		Asset           string          `json:"asset"`
		RedirectURL     string          `json:"redirect_url"`
		NotifyURL       string          `json:"notify_url"`
		Metadata        json.RawMessage `json:"metadata"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	amt, err := decimal.NewFromString(req.FiatAmount)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid fiat_amount")
		return
	}

	o, err := h.orders.CreateOrder(r.Context(), order.CreateOrderInput{
		Project:         proj,
		MerchantOrderID: req.MerchantOrderID,
		IdempotencyKey:  r.Header.Get("Idempotency-Key"),
		FiatCurrency:    req.FiatCurrency,
		FiatAmount:      amt,
		Chain:           req.Chain,
		Asset:           req.Asset,
		RedirectURL:     req.RedirectURL,
		NotifyURL:       req.NotifyURL,
		MetadataJSON:    string(req.Metadata),
	})
	if err != nil {
		handleDomainError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, h.formatOrderResponse(o))
}

func (h *Handler) getOrder(w http.ResponseWriter, r *http.Request) {
	proj := r.Context().Value(projectCtxKey).(*domain.Project)
	orderID := chi.URLParam(r, "order_id")

	o, err := h.store.GetOrderByID(r.Context(), proj.TenantID, orderID)
	if err != nil || o.ProjectID != proj.ID {
		writeError(w, http.StatusNotFound, "order not found")
		return
	}
	writeJSON(w, http.StatusOK, h.formatOrderResponse(o))
}

func (h *Handler) getCheckoutState(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "checkout_token")
	state, err := h.buildCheckoutState(r.Context(), token)
	if err != nil {
		handleDomainError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, state)
}

func (h *Handler) streamCheckoutEvents(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "checkout_token")
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeError(w, http.StatusInternalServerError, "streaming unsupported")
		return
	}

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")

	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()

	for {
		state, err := h.buildCheckoutState(r.Context(), token)
		if err != nil {
			return
		}
		raw, _ := json.Marshal(state)
		_, _ = fmt.Fprintf(w, "data: %s\n\n", raw)
		flusher.Flush()

		st := state["status"].(string)
		if st == string(domain.OrderStatusPaid) || st == string(domain.OrderStatusOverpaid) || st == string(domain.OrderStatusExpired) || st == string(domain.OrderStatusCancelled) {
			return
		}

		select {
		case <-r.Context().Done():
			return
		case <-ticker.C:
		}
	}
}

func (h *Handler) selectCheckoutChannel(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "checkout_token")
	var req struct {
		Chain string `json:"chain"`
		Asset string `json:"asset"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	if _, err := h.orders.SelectPaymentMethod(r.Context(), token, req.Chain, req.Asset); err != nil {
		handleDomainError(w, err)
		return
	}
	state, err := h.buildCheckoutState(r.Context(), token)
	if err != nil {
		handleDomainError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, state)
}

func (h *Handler) buildCheckoutState(ctx context.Context, token string) (map[string]any, error) {
	o, err := h.store.GetOrderByCheckoutToken(ctx, token)
	if err != nil {
		return nil, err
	}
	txs, _ := h.store.ListTransactionsByOrder(ctx, o.ID)
	confs := 0
	latestTxHash := ""
	for _, ct := range txs {
		if !ct.IsReorged {
			confs = ct.Confirmations
			latestTxHash = ct.TxHash
		}
	}
	remaining := int64(time.Until(o.ExpiresAt).Seconds())
	if remaining < 0 {
		remaining = 0
	}

	projectName := ""
	redirectURL := o.RedirectURL
	if proj, pErr := h.store.GetProjectByID(ctx, o.TenantID, o.ProjectID); pErr == nil {
		projectName = proj.Name
		if redirectURL != "" && (o.Status == domain.OrderStatusPaid || o.Status == domain.OrderStatusOverpaid) {
			if epMeta, ok := security.ParseEasyPayMeta(o.MetadataJSON); ok && proj.EasyPayEnabled && proj.EasyPaySecretEnc != "" {
				if epSecret, decErr := security.DecryptAESGCM(h.masterKey, proj.EasyPaySecretEnc); decErr == nil {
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
					if signed, signErr := security.BuildEasyPaySignedURL(redirectURL, params, string(epSecret)); signErr == nil {
						redirectURL = signed
					}
				}
			}
		}
	}

	availableChannels := h.listAvailableChannels(ctx, o.TenantID, o.ProjectID)

	chainName := ""
	chainFamily := ""
	tokenStandard := ""
	contractAddr := ""
	decimals := uint8(6)
	evmChainID := uint64(0)
	explorerTxURL := ""
	explorerTokenURL := ""
	if o.Chain != "" && o.Asset != "" {
		if cm, tm, tErr := chain.GetToken(o.Chain, o.Asset); tErr == nil {
			chainName = cm.Name
			chainFamily = string(cm.Family)
			tokenStandard = cm.TokenStandard
			contractAddr = tm.ContractAddress
			decimals = tm.Decimals
			evmChainID = cm.EVMChainID
			explorerTokenURL = cm.ExplorerTokenURL(tm.ContractAddress)
			if latestTxHash != "" && cm.ExplorerTxBaseURL != "" {
				explorerTxURL = cm.ExplorerTxBaseURL + latestTxHash
			}
		}
	}

	return map[string]any{
		"order_id":               o.ID,
		"project_name":           projectName,
		"status":                 string(o.Status),
		"fiat_currency":          o.FiatCurrency,
		"fiat_amount":            o.FiatAmount.String(),
		"chain":                  o.Chain,
		"chain_name":             chainName,
		"chain_family":           chainFamily,
		"token_standard":         tokenStandard,
		"asset":                  o.Asset,
		"contract_address":       contractAddr,
		"decimals":               decimals,
		"evm_chain_id":           evmChainID,
		"explorer_token_url":     explorerTokenURL,
		"receive_address":        o.ReceiveAddress,
		"expected_amount":        o.ExpectedAmount.String(),
		"paid_amount":            o.PaidAmount.String(),
		"confirmations":          confs,
		"required_confirmations": o.RequiredConfirmations,
		"tx_hash":                latestTxHash,
		"explorer_tx_url":        explorerTxURL,
		"remaining_seconds":      remaining,
		"expires_at":             o.ExpiresAt,
		"redirect_url":           redirectURL,
		"available_channels":     availableChannels,
	}, nil
}

type checkoutChannel struct {
	Chain            string `json:"chain"`
	ChainName        string `json:"chain_name,omitempty"`
	TokenStandard    string `json:"token_standard,omitempty"`
	Asset            string `json:"asset"`
	ContractAddress  string `json:"contract_address,omitempty"`
	ExplorerTokenURL string `json:"explorer_token_url,omitempty"`
	Label            string `json:"label"`
}

func (h *Handler) listAvailableChannels(ctx context.Context, tenantID, projectID string) []checkoutChannel {
	wallets, err := h.store.ListWallets(ctx, tenantID)
	if err != nil {
		return []checkoutChannel{}
	}
	seen := make(map[string]struct{})
	out := make([]checkoutChannel, 0)
	for _, w := range wallets {
		if w.ProjectID != projectID || !w.IsEnabled {
			continue
		}
		if h.activeChainChecker != nil && !h.activeChainChecker(w.Chain) {
			continue
		}
		key := w.Chain + ":" + w.Asset
		if _, dup := seen[key]; dup {
			continue
		}
		seen[key] = struct{}{}
		cm, tm, tErr := chain.GetToken(w.Chain, w.Asset)
		if tErr != nil || !cm.IsEnabled || !tm.IsEnabled {
			continue
		}
		ch := checkoutChannel{
			Chain:            w.Chain,
			ChainName:        cm.Name,
			TokenStandard:    cm.TokenStandard,
			Asset:            tm.Symbol,
			ContractAddress:  tm.ContractAddress,
			ExplorerTokenURL: cm.ExplorerTokenURL(tm.ContractAddress),
			Label:            fmt.Sprintf("%s (%s)", strings.ToUpper(w.Chain), tm.Symbol),
		}
		if cm.Name != "" {
			ch.Label = fmt.Sprintf("%s (%s)", cm.Name, tm.Symbol)
		}
		out = append(out, ch)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Chain == out[j].Chain {
			return out[i].Asset < out[j].Asset
		}
		return out[i].Chain < out[j].Chain
	})
	return out
}

func (h *Handler) formatOrderResponse(o *domain.Order) map[string]any {
	return map[string]any{
		"order_id":        o.ID,
		"checkout_token":  o.CheckoutToken,
		"checkout_url":    h.appBaseURL + "/checkout/" + o.CheckoutToken,
		"status":          string(o.Status),
		"chain":           o.Chain,
		"asset":           o.Asset,
		"receive_address": o.ReceiveAddress,
		"expected_amount": o.ExpectedAmount.String(),
		"paid_amount":     o.PaidAmount.String(),
		"expires_at":      o.ExpiresAt,
	}
}

func handleDomainError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, domain.ErrNotFound):
		writeError(w, http.StatusNotFound, err.Error())
	case errors.Is(err, domain.ErrConflict):
		writeError(w, http.StatusConflict, err.Error())
	case errors.Is(err, domain.ErrInvalidInput), errors.Is(err, domain.ErrInvalidTransition), errors.Is(err, domain.ErrToleranceNotAllowed):
		writeError(w, http.StatusBadRequest, err.Error())
	case errors.Is(err, domain.ErrFingerprintExhausted):
		writeError(w, http.StatusServiceUnavailable, err.Error())
	default:
		writeError(w, http.StatusInternalServerError, "internal server error")
	}
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}
