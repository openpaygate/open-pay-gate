package admin

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/shopspring/decimal"

	"github.com/openpaygate/openpaygate/internal/api/httputil"
	"github.com/openpaygate/openpaygate/internal/domain"
	"github.com/openpaygate/openpaygate/internal/notify"
	"github.com/openpaygate/openpaygate/internal/security"
)

const (
	SettingRateMarkupBps       = "rate_markup_bps"
	SettingRateFixedOverrides  = "rate_fixed_overrides"
	SettingTelegramEnabled     = "telegram_enabled"
	SettingTelegramBotTokenEnc = "telegram_bot_token_enc"
	SettingTelegramChatID      = "telegram_chat_id"
)

// RuntimeSettings represents the parsed operational settings stored in system_settings.
type RuntimeSettings struct {
	RateMarkupBps      int
	RateFixedOverrides map[string]decimal.Decimal
	TelegramEnabled    bool
	TelegramBotToken   string
	TelegramChatID     string
	HasTelegramToken   bool
}

// LoadRuntimeSettings reads and decrypts operational settings from the store.
func LoadRuntimeSettings(ctx context.Context, st domain.Store, masterKey []byte) (*RuntimeSettings, error) {
	raw, err := st.GetSystemSettings(ctx)
	if err != nil {
		return nil, err
	}
	res := &RuntimeSettings{
		RateFixedOverrides: make(map[string]decimal.Decimal),
	}
	if v := strings.TrimSpace(raw[SettingRateMarkupBps]); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			res.RateMarkupBps = n
		}
	}
	if v := strings.TrimSpace(raw[SettingRateFixedOverrides]); v != "" {
		var m map[string]string
		if err := json.Unmarshal([]byte(v), &m); err == nil {
			for code, rateStr := range m {
				if d, dErr := decimal.NewFromString(strings.TrimSpace(rateStr)); dErr == nil && d.GreaterThan(decimal.Zero) {
					res.RateFixedOverrides[strings.ToUpper(strings.TrimSpace(code))] = d
				}
			}
		}
	}
	res.TelegramEnabled = strings.EqualFold(strings.TrimSpace(raw[SettingTelegramEnabled]), "true")
	res.TelegramChatID = strings.TrimSpace(raw[SettingTelegramChatID])
	if enc := strings.TrimSpace(raw[SettingTelegramBotTokenEnc]); enc != "" {
		res.HasTelegramToken = true
		if plain, decErr := security.DecryptAESGCM(masterKey, enc); decErr == nil {
			res.TelegramBotToken = strings.TrimSpace(string(plain))
		}
	}
	return res, nil
}

func (h *Handler) getSystemSettings(w http.ResponseWriter, r *http.Request) {
	rs, err := LoadRuntimeSettings(r.Context(), h.store, h.masterKey)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "db error")
		return
	}
	overrides := make(map[string]string, len(rs.RateFixedOverrides))
	for k, v := range rs.RateFixedOverrides {
		overrides[k] = v.String()
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"rate_markup_bps":      rs.RateMarkupBps,
		"rate_fixed_overrides": overrides,
		"telegram_enabled":     rs.TelegramEnabled,
		"telegram_chat_id":     rs.TelegramChatID,
		"has_telegram_token":   rs.HasTelegramToken,
	})
}

func (h *Handler) updateSystemSettings(w http.ResponseWriter, r *http.Request) {
	var req struct {
		RateMarkupBps      *int              `json:"rate_markup_bps"`
		RateFixedOverrides map[string]string `json:"rate_fixed_overrides"`
		OverridesSet       bool              `json:"overrides_set"`
		TelegramEnabled    *bool             `json:"telegram_enabled"`
		TelegramBotToken   *string           `json:"telegram_bot_token"` // nil = keep, "" = clear, non-empty = update
		TelegramChatID     *string           `json:"telegram_chat_id"`
	}
	if err := httputil.DecodeJSON(w, r, &req, 32<<10); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid json")
		return
	}

	updates := make(map[string]string)
	if req.RateMarkupBps != nil {
		if *req.RateMarkupBps < -5000 || *req.RateMarkupBps > 5000 {
			writeErr(w, http.StatusBadRequest, "rate_markup_bps must be between -5000 and 5000")
			return
		}
		updates[SettingRateMarkupBps] = strconv.Itoa(*req.RateMarkupBps)
	}
	if req.RateFixedOverrides != nil || req.OverridesSet {
		clean := make(map[string]string, len(req.RateFixedOverrides))
		for k, v := range req.RateFixedOverrides {
			code := strings.ToUpper(strings.TrimSpace(k))
			if code == "" || len(code) > 8 {
				writeErr(w, http.StatusBadRequest, fmt.Sprintf("invalid currency code: %q", k))
				return
			}
			d, err := decimal.NewFromString(strings.TrimSpace(v))
			if err != nil || d.LessThanOrEqual(decimal.Zero) {
				writeErr(w, http.StatusBadRequest, fmt.Sprintf("invalid positive rate for %s: %q", code, v))
				return
			}
			clean[code] = d.String()
		}
		b, _ := json.Marshal(clean)
		updates[SettingRateFixedOverrides] = string(b)
	}
	if req.TelegramEnabled != nil {
		if *req.TelegramEnabled {
			updates[SettingTelegramEnabled] = "true"
		} else {
			updates[SettingTelegramEnabled] = "false"
		}
	}
	if req.TelegramChatID != nil {
		updates[SettingTelegramChatID] = strings.TrimSpace(*req.TelegramChatID)
	}
	if req.TelegramBotToken != nil {
		tok := strings.TrimSpace(*req.TelegramBotToken)
		if tok == "" {
			updates[SettingTelegramBotTokenEnc] = ""
		} else {
			enc, err := security.EncryptAESGCM(h.masterKey, []byte(tok))
			if err != nil {
				writeErr(w, http.StatusInternalServerError, "encrypt error")
				return
			}
			updates[SettingTelegramBotTokenEnc] = enc
		}
	}

	if len(updates) > 0 {
		if err := h.store.SetSystemSettings(r.Context(), updates); err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
	}
	if h.onSettingsReload != nil {
		h.onSettingsReload()
	}
	h.getSystemSettings(w, r)
}

func (h *Handler) previewExchangeRate(w http.ResponseWriter, r *http.Request) {
	if h.rateProvider == nil {
		writeErr(w, http.StatusServiceUnavailable, "rate provider unavailable")
		return
	}
	var req struct {
		FiatCurrency string `json:"fiat_currency"`
		FiatAmount   string `json:"fiat_amount"`
	}
	if err := httputil.DecodeJSON(w, r, &req, 32<<10); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid json")
		return
	}
	code := strings.ToUpper(strings.TrimSpace(req.FiatCurrency))
	if code == "" {
		code = "CNY"
	}
	amt := decimal.NewFromInt(100)
	if strings.TrimSpace(req.FiatAmount) != "" {
		parsed, err := decimal.NewFromString(strings.TrimSpace(req.FiatAmount))
		if err != nil || parsed.LessThanOrEqual(decimal.Zero) {
			writeErr(w, http.StatusBadRequest, "fiat_amount must be a positive number")
			return
		}
		amt = parsed
	}

	ctx, cancel := context.WithTimeout(r.Context(), 6*time.Second)
	defer cancel()
	usdPerFiat, err := h.rateProvider.GetUSDPerFiat(ctx, code)
	if err != nil {
		writeErr(w, http.StatusBadGateway, err.Error())
		return
	}
	fiatPerUSD := decimal.Zero
	if usdPerFiat.GreaterThan(decimal.Zero) {
		fiatPerUSD = decimal.NewFromInt(1).DivRound(usdPerFiat, 4)
	}
	estUSD := amt.Mul(usdPerFiat).Round(2)

	writeJSON(w, http.StatusOK, map[string]any{
		"fiat_currency": code,
		"fiat_amount":   amt.String(),
		"usd_per_fiat":  usdPerFiat.String(),
		"fiat_per_usd":  fiatPerUSD.String(),
		"estimated_usd": estUSD.StringFixed(2),
	})
}

func (h *Handler) testTelegramAlert(w http.ResponseWriter, r *http.Request) {
	var req struct {
		TelegramBotToken *string `json:"telegram_bot_token"`
		TelegramChatID   *string `json:"telegram_chat_id"`
	}
	_ = httputil.DecodeJSON(w, r, &req, 16<<10)

	rs, err := LoadRuntimeSettings(r.Context(), h.store, h.masterKey)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "db error")
		return
	}
	botToken := rs.TelegramBotToken
	if req.TelegramBotToken != nil && strings.TrimSpace(*req.TelegramBotToken) != "" {
		botToken = strings.TrimSpace(*req.TelegramBotToken)
	}
	chatID := rs.TelegramChatID
	if req.TelegramChatID != nil && strings.TrimSpace(*req.TelegramChatID) != "" {
		chatID = strings.TrimSpace(*req.TelegramChatID)
	}
	if botToken == "" || chatID == "" {
		writeErr(w, http.StatusBadRequest, "both telegram_bot_token and telegram_chat_id are required")
		return
	}

	tg := notify.NewTelegramNotifier(botToken, chatID)
	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()
	if err := tg.Send(ctx, "OpenPayGate Test Alert", "Telegram instant alerts are configured and working properly."); err != nil {
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":    false,
			"error": err.Error(),
		})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
