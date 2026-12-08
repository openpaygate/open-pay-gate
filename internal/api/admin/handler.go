package admin

import (
	"encoding/csv"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/shopspring/decimal"
	"golang.org/x/crypto/bcrypt"

	"github.com/openpaygate/openpaygate/internal/chain"
	"github.com/openpaygate/openpaygate/internal/domain"
	"github.com/openpaygate/openpaygate/internal/order"
	"github.com/openpaygate/openpaygate/internal/security"
	"github.com/openpaygate/openpaygate/internal/settlement"
)

type Handler struct {
	store              domain.Store
	orders             *order.Service
	settlement         *settlement.Service
	masterKey          []byte
	appBaseURL         string
	cookieSecure       bool
	webhookAllowHTTP   bool
	onWebhook          func()
	healthProvider     func() any
	activeChainChecker func(chainID string) bool
	onChainReload      func(chainID string)
	rateProvider       domain.RateProvider
	onSettingsReload   func()
	usingExampleKey    bool
	setupMu            sync.Mutex
}

func NewHandler(store domain.Store, orders *order.Service, settle *settlement.Service, masterKey []byte, appBaseURL string, cookieSecure, webhookAllowHTTP bool) *Handler {
	return &Handler{
		store:            store,
		orders:           orders,
		settlement:       settle,
		masterKey:        masterKey,
		appBaseURL:       appBaseURL,
		cookieSecure:     cookieSecure,
		webhookAllowHTTP: webhookAllowHTTP,
	}
}

// SetWebhookNudge registers an optional callback to wake up the webhook dispatcher immediately on resend.
func (h *Handler) SetWebhookNudge(fn func()) {
	h.onWebhook = fn
}

// SetHealthProvider registers a callback returning live scanner health snapshots.
func (h *Handler) SetHealthProvider(fn func() any) {
	h.healthProvider = fn
}

// SetActiveChainChecker registers a predicate indicating whether a chain scanner is active.
func (h *Handler) SetActiveChainChecker(fn func(chainID string) bool) {
	h.activeChainChecker = fn
}

// SetChainReloadHandler registers a callback invoked whenever chain/token configs change in the database.
func (h *Handler) SetChainReloadHandler(fn func(chainID string)) {
	h.onChainReload = fn
}

// SetRateProvider registers the live rate provider for admin FX preview queries.
func (h *Handler) SetRateProvider(rp domain.RateProvider) {
	h.rateProvider = rp
}

// SetSettingsReloadHandler registers a callback invoked whenever global system_settings change.
func (h *Handler) SetSettingsReloadHandler(fn func()) {
	h.onSettingsReload = fn
}

// SetUsingExampleKey marks whether APP_MASTER_KEY is still the default example value.
func (h *Handler) SetUsingExampleKey(v bool) {
	h.usingExampleKey = v
}

func (h *Handler) Routes() chi.Router {
	r := chi.NewRouter()

	r.Get("/status", h.status)
	r.Post("/setup", h.setupFirstAdmin)
	r.Post("/login", h.login)

	r.Group(func(r chi.Router) {
		r.Use(SessionMiddleware(h.store))
		r.Post("/logout", h.logout)
		r.Get("/me", h.me)
		r.Post("/security/password", h.changePassword)
		r.Post("/security/totp/setup", h.setupTOTP)
		r.Post("/security/totp/enable", h.enableTOTP)
		r.Post("/security/totp/disable", h.disableTOTP)

		r.Get("/health/scanners", h.scannerHealth)
		r.Get("/catalog/chains", h.listChainCatalog)
		r.Get("/chains", h.listChainConfigs)
		r.Post("/chains", h.createChainConfig)
		r.Patch("/chains/{chain_id}", h.updateChainConfig)
		r.Post("/chains/{chain_id}/test-rpc", h.testChainRPC)
		r.Post("/chains/{chain_id}/probe-token", h.probeTokenContract)
		r.Post("/chains/{chain_id}/tokens", h.createTokenConfig)
		r.Patch("/tokens/{token_id}", h.updateTokenConfig)
		r.Delete("/tokens/{token_id}", h.deleteTokenConfig)
		r.Get("/settings", h.getSystemSettings)
		r.Patch("/settings", h.updateSystemSettings)
		r.Post("/settings/rate-preview", h.previewExchangeRate)
		r.Post("/settings/test-telegram", h.testTelegramAlert)
		r.Get("/projects", h.listProjects)
		r.Post("/projects", h.createProject)
		r.Patch("/projects/{project_id}", h.updateProject)
		r.Post("/projects/{project_id}/rotate-secrets", h.rotateProjectSecrets)
		r.Get("/wallets", h.listWallets)
		r.Post("/projects/{project_id}/wallets", h.addWallet)
		r.Patch("/wallets/{wallet_id}", h.toggleWallet)
		r.Delete("/wallets/{wallet_id}", h.deleteWallet)

		r.Get("/orders", h.listOrders)
		r.Post("/orders/test", h.createTestOrder)
		r.Post("/orders/{order_id}/cancel", h.cancelOrder)
		r.Post("/orders/{order_id}/mark-paid", h.manualMarkPaid)
		r.Get("/orders/export.csv", h.exportOrdersCSV)
		r.Get("/transactions/unmatched", h.listUnmatchedTransactions)
		r.Post("/transactions/{tx_id}/bind", h.bindOrphanTransaction)
		r.Get("/webhooks", h.listWebhooks)
		r.Post("/webhooks/{webhook_id}/resend", h.resendWebhook)
	})

	return r
}

func (h *Handler) status(w http.ResponseWriter, r *http.Request) {
	cnt, err := h.store.CountAdminUsers(r.Context())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "db error")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"initialized": cnt > 0})
}

func (h *Handler) setupFirstAdmin(w http.ResponseWriter, r *http.Request) {
	h.setupMu.Lock()
	defer h.setupMu.Unlock()

	cnt, err := h.store.CountAdminUsers(r.Context())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "db error")
		return
	}
	if cnt > 0 {
		writeErr(w, http.StatusForbidden, "admin already initialized")
		return
	}

	var req struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || len(req.Username) < 3 || len(req.Password) < 10 {
		writeErr(w, http.StatusBadRequest, "username (>=3 chars) and strong password (>=10 chars) required")
		return
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(req.Password), bcrypt.DefaultCost)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "hash error")
		return
	}
	uid, _ := security.RandomHex(10)
	now := time.Now().UTC()
	if err := h.store.CreateAdminUser(r.Context(), &domain.AdminUser{
		ID:                 "adm_" + uid,
		Username:           strings.TrimSpace(req.Username),
		PasswordHash:       string(hash),
		MustChangePassword: false,
		CreatedAt:          now,
		UpdatedAt:          now,
	}); err != nil {
		writeErr(w, http.StatusConflict, "failed to create admin")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]string{"status": "initialized"})
}

func (h *Handler) login(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Username string `json:"username"`
		Password string `json:"password"`
		TOTPCode string `json:"totp_code"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid json")
		return
	}
	u, err := h.store.GetAdminUserByUsername(r.Context(), strings.TrimSpace(req.Username))
	if err != nil || bcrypt.CompareHashAndPassword([]byte(u.PasswordHash), []byte(req.Password)) != nil {
		writeErr(w, http.StatusUnauthorized, "invalid credentials")
		return
	}
	if u.TOTPEnabled {
		if strings.TrimSpace(req.TOTPCode) == "" {
			writeJSON(w, http.StatusUnauthorized, map[string]any{
				"error":         "totp code required",
				"totp_required": true,
			})
			return
		}
		secretBytes, err := security.DecryptAESGCM(h.masterKey, u.TOTPSecretEnc)
		if err != nil || !security.VerifyTOTP(string(secretBytes), strings.TrimSpace(req.TOTPCode), time.Now().UTC()) {
			writeJSON(w, http.StatusUnauthorized, map[string]any{
				"error":         "invalid totp code",
				"totp_required": true,
			})
			return
		}
	}

	sessID, _ := security.RandomHex(24)
	csrf, _ := security.RandomHex(24)
	now := time.Now().UTC()
	exp := now.Add(24 * time.Hour)

	if err := h.store.CreateAdminSession(r.Context(), &domain.AdminSession{
		ID:        sessID,
		UserID:    u.ID,
		CSRFToken: csrf,
		ExpiresAt: exp,
		CreatedAt: now,
	}); err != nil {
		writeErr(w, http.StatusInternalServerError, "failed to create session")
		return
	}

	SetSessionCookie(w, sessID, exp, h.cookieSecure)
	writeJSON(w, http.StatusOK, map[string]any{
		"user_id":      u.ID,
		"username":     u.Username,
		"totp_enabled": u.TOTPEnabled,
		"csrf_token":   csrf,
	})
}

func (h *Handler) logout(w http.ResponseWriter, r *http.Request) {
	if sess, ok := SessionFromContext(r.Context()); ok {
		_ = h.store.DeleteAdminSession(r.Context(), sess.ID)
	}
	SetSessionCookie(w, "", time.Unix(0, 0), h.cookieSecure)
	writeJSON(w, http.StatusOK, map[string]string{"status": "logged_out"})
}

func (h *Handler) me(w http.ResponseWriter, r *http.Request) {
	sess, _ := SessionFromContext(r.Context())
	u, err := h.store.GetAdminUserByID(r.Context(), sess.UserID)
	if err != nil {
		writeJSON(w, http.StatusOK, map[string]any{
			"user_id":           sess.UserID,
			"csrf_token":        sess.CSRFToken,
			"using_example_key": h.usingExampleKey,
		})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"user_id":           sess.UserID,
		"username":          u.Username,
		"totp_enabled":      u.TOTPEnabled,
		"csrf_token":        sess.CSRFToken,
		"using_example_key": h.usingExampleKey,
	})
}

func (h *Handler) changePassword(w http.ResponseWriter, r *http.Request) {
	sess, _ := SessionFromContext(r.Context())
	var req struct {
		CurrentPassword string `json:"current_password"`
		NewPassword     string `json:"new_password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid json")
		return
	}
	if len(req.NewPassword) < 10 {
		writeErr(w, http.StatusBadRequest, "new password must be at least 10 characters")
		return
	}
	u, err := h.store.GetAdminUserByID(r.Context(), sess.UserID)
	if err != nil {
		writeErr(w, http.StatusNotFound, "admin user not found")
		return
	}
	if bcrypt.CompareHashAndPassword([]byte(u.PasswordHash), []byte(req.CurrentPassword)) != nil {
		writeErr(w, http.StatusUnauthorized, "current password is incorrect")
		return
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(req.NewPassword), bcrypt.DefaultCost)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "hash error")
		return
	}
	u.PasswordHash = string(hash)
	u.MustChangePassword = false
	u.UpdatedAt = time.Now().UTC()
	if err := h.store.UpdateAdminUser(r.Context(), u); err != nil {
		writeErr(w, http.StatusInternalServerError, "failed to update password")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "password_updated"})
}

func (h *Handler) setupTOTP(w http.ResponseWriter, r *http.Request) {
	sess, _ := SessionFromContext(r.Context())
	u, err := h.store.GetAdminUserByID(r.Context(), sess.UserID)
	if err != nil {
		writeErr(w, http.StatusNotFound, "admin user not found")
		return
	}
	secret, err := security.GenerateTOTPSecret()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "failed to generate totp secret")
		return
	}
	enc, err := security.EncryptAESGCM(h.masterKey, []byte(secret))
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "encrypt error")
		return
	}
	u.TOTPSecretEnc = enc
	u.TOTPEnabled = false
	u.UpdatedAt = time.Now().UTC()
	if err := h.store.UpdateAdminUser(r.Context(), u); err != nil {
		writeErr(w, http.StatusInternalServerError, "failed to save totp secret")
		return
	}
	otpauth := fmt.Sprintf("otpauth://totp/OpenPayGate:%s?secret=%s&issuer=OpenPayGate", url.PathEscape(u.Username), secret)
	writeJSON(w, http.StatusOK, map[string]string{
		"secret":      secret,
		"otpauth_uri": otpauth,
	})
}

func (h *Handler) enableTOTP(w http.ResponseWriter, r *http.Request) {
	sess, _ := SessionFromContext(r.Context())
	var req struct {
		Code string `json:"code"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Code) == "" {
		writeErr(w, http.StatusBadRequest, "6-digit totp code required")
		return
	}
	u, err := h.store.GetAdminUserByID(r.Context(), sess.UserID)
	if err != nil || u.TOTPSecretEnc == "" {
		writeErr(w, http.StatusBadRequest, "totp setup not initiated")
		return
	}
	secretBytes, err := security.DecryptAESGCM(h.masterKey, u.TOTPSecretEnc)
	if err != nil || !security.VerifyTOTP(string(secretBytes), strings.TrimSpace(req.Code), time.Now().UTC()) {
		writeErr(w, http.StatusBadRequest, "invalid totp code")
		return
	}
	u.TOTPEnabled = true
	u.UpdatedAt = time.Now().UTC()
	if err := h.store.UpdateAdminUser(r.Context(), u); err != nil {
		writeErr(w, http.StatusInternalServerError, "failed to enable totp")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"totp_enabled": true})
}

func (h *Handler) disableTOTP(w http.ResponseWriter, r *http.Request) {
	sess, _ := SessionFromContext(r.Context())
	var req struct {
		Password string `json:"password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid json")
		return
	}
	u, err := h.store.GetAdminUserByID(r.Context(), sess.UserID)
	if err != nil {
		writeErr(w, http.StatusNotFound, "admin user not found")
		return
	}
	if bcrypt.CompareHashAndPassword([]byte(u.PasswordHash), []byte(req.Password)) != nil {
		writeErr(w, http.StatusUnauthorized, "password is incorrect")
		return
	}
	u.TOTPEnabled = false
	u.TOTPSecretEnc = ""
	u.UpdatedAt = time.Now().UTC()
	if err := h.store.UpdateAdminUser(r.Context(), u); err != nil {
		writeErr(w, http.StatusInternalServerError, "failed to disable totp")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"totp_enabled": false})
}

func (h *Handler) listProjects(w http.ResponseWriter, r *http.Request) {
	list, err := h.store.ListProjects(r.Context(), "default")
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "db error")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": list})
}

func (h *Handler) createProject(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name           string `json:"name"`
		WebhookURL     string `json:"webhook_url"`
		EasyPayEnabled bool   `json:"easypay_enabled"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		writeErr(w, http.StatusBadRequest, "project name is required")
		return
	}
	if req.WebhookURL != "" {
		if err := security.ValidateWebhookURL(req.WebhookURL, h.webhookAllowHTTP); err != nil {
			writeErr(w, http.StatusBadRequest, err.Error())
			return
		}
	}

	pidHex, _ := security.RandomHex(8)
	apiKeyHex, _ := security.RandomHex(12)
	apiSecret, _ := security.RandomHex(24)
	whSecret, _ := security.RandomHex(24)
	epSecret := ""
	epSecretEnc := ""

	apiSecretEnc, err := security.EncryptAESGCM(h.masterKey, []byte(apiSecret))
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "encrypt error")
		return
	}
	whSecretEnc, err := security.EncryptAESGCM(h.masterKey, []byte(whSecret))
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "encrypt error")
		return
	}
	if req.EasyPayEnabled {
		epSecret, _ = security.RandomHex(16)
		epSecretEnc, err = security.EncryptAESGCM(h.masterKey, []byte(epSecret))
		if err != nil {
			writeErr(w, http.StatusInternalServerError, "encrypt error")
			return
		}
	}

	p := &domain.Project{
		ID:                 "proj_" + pidHex,
		TenantID:           "default",
		Name:               strings.TrimSpace(req.Name),
		APIKey:             "pk_" + apiKeyHex,
		APISecretEnc:       apiSecretEnc,
		WebhookURL:         strings.TrimSpace(req.WebhookURL),
		WebhookSecretEnc:   whSecretEnc,
		EasyPayEnabled:     req.EasyPayEnabled,
		EasyPaySecretEnc:   epSecretEnc,
		UnderpaidTolBps:    0,
		OrderTTLSeconds:    1800,
		GracePeriodSeconds: 1800,
		CreatedAt:          time.Now().UTC(),
	}
	if err := h.store.CreateProject(r.Context(), p); err != nil {
		writeErr(w, http.StatusConflict, err.Error())
		return
	}

	// Plaintext secrets are returned ONCE at creation time.
	writeJSON(w, http.StatusCreated, map[string]any{
		"project_id":      p.ID,
		"name":            p.Name,
		"api_key":         p.APIKey,
		"api_secret":      apiSecret,
		"webhook_secret":  whSecret,
		"easypay_enabled": p.EasyPayEnabled,
		"easypay_secret":  epSecret,
	})
}

func (h *Handler) addWallet(w http.ResponseWriter, r *http.Request) {
	projectID := chi.URLParam(r, "project_id")
	var req struct {
		Chain   string `json:"chain"`
		Asset   string `json:"asset"`
		Address string `json:"address"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid json")
		return
	}
	cm, tm, err := chain.GetToken(req.Chain, req.Asset)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	normAddr, err := chain.NormalizeAddress(cm.ID, req.Address)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	wid, _ := security.RandomHex(8)
	wa := &domain.WalletAddress{
		ID:        "wal_" + wid,
		TenantID:  "default",
		ProjectID: projectID,
		Chain:     cm.ID,
		Asset:     tm.Symbol,
		Address:   normAddr,
		Mode:      domain.AddressModeFingerprint,
		IsEnabled: true,
		CreatedAt: time.Now().UTC(),
	}
	if err := h.store.CreateWalletAddress(r.Context(), wa); err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, wa)
}

func (h *Handler) listWallets(w http.ResponseWriter, r *http.Request) {
	list, err := h.store.ListWallets(r.Context(), "default")
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "db error")
		return
	}
	for _, wa := range list {
		if norm, normErr := chain.NormalizeAddress(wa.Chain, wa.Address); normErr == nil {
			wa.Address = norm
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": list})
}

func (h *Handler) scannerHealth(w http.ResponseWriter, r *http.Request) {
	if h.healthProvider == nil {
		writeJSON(w, http.StatusOK, map[string]any{"items": []any{}})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": h.healthProvider()})
}

func (h *Handler) listChainCatalog(w http.ResponseWriter, r *http.Request) {
	type catalogToken struct {
		Symbol           string `json:"symbol"`
		ContractAddress  string `json:"contract_address"`
		Decimals         uint8  `json:"decimals"`
		IsEnabled        bool   `json:"is_enabled"`
		ExplorerTokenURL string `json:"explorer_token_url,omitempty"`
	}
	type catalogChain struct {
		ID                    string         `json:"id"`
		Name                  string         `json:"name"`
		Family                string         `json:"family"`
		TokenStandard         string         `json:"token_standard"`
		EVMChainID            uint64         `json:"evm_chain_id,omitempty"`
		RequiredConfirmations int            `json:"required_confirmations"`
		IsEnabled             bool           `json:"is_enabled"`
		ScannerActive         bool           `json:"scanner_active"`
		Tokens                []catalogToken `json:"tokens"`
	}

	chains := chain.ListChains()
	items := make([]catalogChain, 0, len(chains))
	for _, cm := range chains {
		symbols := make([]string, 0, len(cm.Tokens))
		for sym := range cm.Tokens {
			symbols = append(symbols, sym)
		}
		sort.Strings(symbols)
		tokens := make([]catalogToken, 0, len(symbols))
		for _, sym := range symbols {
			tm := cm.Tokens[sym]
			if !tm.IsEnabled {
				continue
			}
			tokens = append(tokens, catalogToken{
				Symbol:           tm.Symbol,
				ContractAddress:  tm.ContractAddress,
				Decimals:         tm.Decimals,
				IsEnabled:        tm.IsEnabled,
				ExplorerTokenURL: cm.ExplorerTokenURL(tm.ContractAddress),
			})
		}
		active := false
		if h.activeChainChecker != nil {
			active = h.activeChainChecker(cm.ID)
		}
		items = append(items, catalogChain{
			ID:                    cm.ID,
			Name:                  cm.Name,
			Family:                string(cm.Family),
			TokenStandard:         cm.TokenStandard,
			EVMChainID:            cm.EVMChainID,
			RequiredConfirmations: cm.RequiredConfirmations,
			IsEnabled:             cm.IsEnabled,
			ScannerActive:         active,
			Tokens:                tokens,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (h *Handler) updateProject(w http.ResponseWriter, r *http.Request) {
	projectID := chi.URLParam(r, "project_id")
	proj, err := h.store.GetProjectByID(r.Context(), "default", projectID)
	if err != nil {
		writeErr(w, http.StatusNotFound, "project not found")
		return
	}
	var req struct {
		Name               *string `json:"name"`
		WebhookURL         *string `json:"webhook_url"`
		EasyPayEnabled     *bool   `json:"easypay_enabled"`
		OrderTTLSeconds    *int    `json:"order_ttl_seconds"`
		GracePeriodSeconds *int    `json:"grace_period_seconds"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid json")
		return
	}
	if req.Name != nil && strings.TrimSpace(*req.Name) != "" {
		proj.Name = strings.TrimSpace(*req.Name)
	}
	if req.WebhookURL != nil {
		u := strings.TrimSpace(*req.WebhookURL)
		if u != "" {
			if err := security.ValidateWebhookURL(u, h.webhookAllowHTTP); err != nil {
				writeErr(w, http.StatusBadRequest, err.Error())
				return
			}
		}
		proj.WebhookURL = u
	}
	if req.OrderTTLSeconds != nil {
		if *req.OrderTTLSeconds < 60 || *req.OrderTTLSeconds > 86400 {
			writeErr(w, http.StatusBadRequest, "order_ttl_seconds must be between 60 and 86400")
			return
		}
		proj.OrderTTLSeconds = *req.OrderTTLSeconds
	}
	if req.GracePeriodSeconds != nil {
		if *req.GracePeriodSeconds < 0 || *req.GracePeriodSeconds > 86400 {
			writeErr(w, http.StatusBadRequest, "grace_period_seconds must be between 0 and 86400")
			return
		}
		proj.GracePeriodSeconds = *req.GracePeriodSeconds
	}
	newEasyPaySecret := ""
	if req.EasyPayEnabled != nil {
		proj.EasyPayEnabled = *req.EasyPayEnabled
		if proj.EasyPayEnabled && proj.EasyPaySecretEnc == "" {
			newEasyPaySecret, _ = security.RandomHex(16)
			enc, err := security.EncryptAESGCM(h.masterKey, []byte(newEasyPaySecret))
			if err != nil {
				writeErr(w, http.StatusInternalServerError, "encrypt error")
				return
			}
			proj.EasyPaySecretEnc = enc
		}
	}
	if err := h.store.UpdateProject(r.Context(), proj); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"project_id":           proj.ID,
		"name":                 proj.Name,
		"webhook_url":          proj.WebhookURL,
		"easypay_enabled":      proj.EasyPayEnabled,
		"easypay_secret":       newEasyPaySecret,
		"order_ttl_seconds":    proj.OrderTTLSeconds,
		"grace_period_seconds": proj.GracePeriodSeconds,
	})
}

func (h *Handler) rotateProjectSecrets(w http.ResponseWriter, r *http.Request) {
	projectID := chi.URLParam(r, "project_id")
	proj, err := h.store.GetProjectByID(r.Context(), "default", projectID)
	if err != nil {
		writeErr(w, http.StatusNotFound, "project not found")
		return
	}
	apiSecret, _ := security.RandomHex(24)
	whSecret, _ := security.RandomHex(24)
	apiSecretEnc, err := security.EncryptAESGCM(h.masterKey, []byte(apiSecret))
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "encrypt error")
		return
	}
	whSecretEnc, err := security.EncryptAESGCM(h.masterKey, []byte(whSecret))
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "encrypt error")
		return
	}
	proj.APISecretEnc = apiSecretEnc
	proj.WebhookSecretEnc = whSecretEnc

	epSecret := ""
	if proj.EasyPayEnabled {
		epSecret, _ = security.RandomHex(16)
		epSecretEnc, err := security.EncryptAESGCM(h.masterKey, []byte(epSecret))
		if err != nil {
			writeErr(w, http.StatusInternalServerError, "encrypt error")
			return
		}
		proj.EasyPaySecretEnc = epSecretEnc
	}
	if err := h.store.UpdateProject(r.Context(), proj); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"project_id":      proj.ID,
		"name":            proj.Name,
		"api_key":         proj.APIKey,
		"api_secret":      apiSecret,
		"webhook_secret":  whSecret,
		"easypay_enabled": proj.EasyPayEnabled,
		"easypay_secret":  epSecret,
	})
}

func (h *Handler) toggleWallet(w http.ResponseWriter, r *http.Request) {
	walletID := chi.URLParam(r, "wallet_id")
	var req struct {
		IsEnabled bool `json:"is_enabled"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid json")
		return
	}
	if err := h.store.SetWalletEnabled(r.Context(), "default", walletID, req.IsEnabled); err != nil {
		writeErr(w, http.StatusNotFound, "wallet not found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"wallet_id": walletID, "is_enabled": req.IsEnabled})
}

func (h *Handler) deleteWallet(w http.ResponseWriter, r *http.Request) {
	walletID := chi.URLParam(r, "wallet_id")
	if err := h.store.DeleteWalletAddress(r.Context(), "default", walletID); err != nil {
		writeErr(w, http.StatusNotFound, "wallet not found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}

func (h *Handler) createTestOrder(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ProjectID    string `json:"project_id"`
		FiatCurrency string `json:"fiat_currency"`
		FiatAmount   string `json:"fiat_amount"`
		Chain        string `json:"chain"`
		Asset        string `json:"asset"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid json")
		return
	}
	proj, err := h.store.GetProjectByID(r.Context(), "default", req.ProjectID)
	if err != nil {
		writeErr(w, http.StatusNotFound, "project not found")
		return
	}
	amt, err := decimal.NewFromString(strings.TrimSpace(req.FiatAmount))
	if err != nil || amt.LessThanOrEqual(decimal.Zero) {
		writeErr(w, http.StatusBadRequest, "valid positive amount required")
		return
	}
	if req.FiatCurrency == "" {
		req.FiatCurrency = "USD"
	}
	refHex, _ := security.RandomHex(4)
	o, err := h.orders.CreateOrder(r.Context(), order.CreateOrderInput{
		Project:         proj,
		MerchantOrderID: "TEST-" + strings.ToUpper(refHex),
		IdempotencyKey:  "admin-test-" + refHex,
		FiatCurrency:    req.FiatCurrency,
		FiatAmount:      amt,
		Chain:           req.Chain,
		Asset:           req.Asset,
	})
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"order_id":        o.ID,
		"checkout_token":  o.CheckoutToken,
		"checkout_url":    h.appBaseURL + "/checkout/" + o.CheckoutToken,
		"expected_amount": o.ExpectedAmount.String(),
		"status":          string(o.Status),
	})
}

func (h *Handler) listOrders(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	limit, _ := strconv.Atoi(q.Get("limit"))
	if limit <= 0 || limit > 200 {
		limit = 20
	}
	offset, _ := strconv.Atoi(q.Get("offset"))
	if offset < 0 {
		offset = 0
	}
	filter := domain.OrderFilter{
		Status: q.Get("status"),
		Query:  q.Get("q"),
		Limit:  limit,
		Offset: offset,
	}
	list, total, err := h.store.ListOrdersFiltered(r.Context(), "default", filter)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "db error")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"items":  list,
		"total":  total,
		"limit":  limit,
		"offset": offset,
	})
}

func (h *Handler) cancelOrder(w http.ResponseWriter, r *http.Request) {
	orderID := chi.URLParam(r, "order_id")
	if err := h.settlement.CancelOrder(r.Context(), "default", orderID); err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "cancelled"})
}

func (h *Handler) manualMarkPaid(w http.ResponseWriter, r *http.Request) {
	orderID := chi.URLParam(r, "order_id")
	if err := h.settlement.ManualMarkPaid(r.Context(), "default", orderID); err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "paid"})
}

func (h *Handler) listUnmatchedTransactions(w http.ResponseWriter, r *http.Request) {
	list, err := h.store.ListUnmatchedTransactions(r.Context(), "default", 50)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "db error")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": list})
}

func (h *Handler) bindOrphanTransaction(w http.ResponseWriter, r *http.Request) {
	txID := chi.URLParam(r, "tx_id")
	var req struct {
		OrderID string `json:"order_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.OrderID == "" {
		writeErr(w, http.StatusBadRequest, "order_id required")
		return
	}
	if err := h.settlement.ManualBindOrphanTx(r.Context(), "default", txID, req.OrderID); err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "bound_and_paid"})
}

func (h *Handler) exportOrdersCSV(w http.ResponseWriter, r *http.Request) {
	list, err := h.store.ListOrders(r.Context(), "default", 500)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "db error")
		return
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="openpaygate-orders.csv"`)

	cw := csv.NewWriter(w)
	_ = cw.Write([]string{"order_id", "merchant_order_id", "fiat_currency", "fiat_amount", "chain", "asset", "receive_address", "expected_amount", "paid_amount", "status", "created_at", "paid_at"})
	for _, o := range list {
		paidAt := ""
		if o.PaidAt != nil {
			paidAt = o.PaidAt.UTC().Format(time.RFC3339)
		}
		_ = cw.Write([]string{
			o.ID,
			o.MerchantOrderID,
			o.FiatCurrency,
			o.FiatAmount.String(),
			o.Chain,
			o.Asset,
			o.ReceiveAddress,
			o.ExpectedAmount.String(),
			o.PaidAmount.String(),
			string(o.Status),
			o.CreatedAt.UTC().Format(time.RFC3339),
			paidAt,
		})
	}
	cw.Flush()
}

func (h *Handler) listWebhooks(w http.ResponseWriter, r *http.Request) {
	list, err := h.store.ListWebhookDeliveries(r.Context(), "default", 100)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "db error")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": list})
}

func (h *Handler) resendWebhook(w http.ResponseWriter, r *http.Request) {
	whID := chi.URLParam(r, "webhook_id")
	d, err := h.store.GetWebhookDeliveryByID(r.Context(), whID)
	if err != nil {
		writeErr(w, http.StatusNotFound, "webhook delivery not found")
		return
	}
	d.Status = domain.WebhookStatusPending
	d.AttemptCount = 0
	d.LockedUntil = nil
	d.NextRetryAt = time.Now().UTC()
	d.LastError = ""
	if err := h.store.UpdateWebhookDelivery(r.Context(), d); err != nil {
		writeErr(w, http.StatusInternalServerError, "failed to re-enqueue webhook")
		return
	}
	if h.onWebhook != nil {
		h.onWebhook()
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "requeued"})
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeErr(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}
