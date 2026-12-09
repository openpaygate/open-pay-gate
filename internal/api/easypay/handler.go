package easypay

import (
	"crypto/subtle"
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/shopspring/decimal"

	"github.com/openpaygate/openpaygate/internal/domain"
	"github.com/openpaygate/openpaygate/internal/order"
	"github.com/openpaygate/openpaygate/internal/security"
)

type Handler struct {
	store      domain.Store
	orders     *order.Service
	masterKey  []byte
	appBaseURL string
}

func NewHandler(store domain.Store, orders *order.Service, masterKey []byte, appBaseURL string) *Handler {
	return &Handler{
		store:      store,
		orders:     orders,
		masterKey:  masterKey,
		appBaseURL: appBaseURL,
	}
}

func (h *Handler) Routes() chi.Router {
	r := chi.NewRouter()
	r.HandleFunc("/submit.php", h.handleSubmit)
	r.HandleFunc("/mapi.php", h.handleMAPI)
	return r
}

func (h *Handler) handleSubmit(w http.ResponseWriter, r *http.Request) {
	o, errMsg, status := h.createFromEasyPay(r)
	if errMsg != "" {
		http.Error(w, errMsg, status)
		return
	}
	http.Redirect(w, r, h.appBaseURL+"/checkout/"+o.CheckoutToken, http.StatusFound)
}

func (h *Handler) handleMAPI(w http.ResponseWriter, r *http.Request) {
	o, errMsg, status := h.createFromEasyPay(r)
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	if errMsg != "" {
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(map[string]any{"code": -1, "msg": errMsg})
		return
	}
	_ = json.NewEncoder(w).Encode(map[string]any{
		"code":     1,
		"trade_no": o.ID,
		"payurl":   h.appBaseURL + "/checkout/" + o.CheckoutToken,
	})
}

func (h *Handler) createFromEasyPay(r *http.Request) (*domain.Order, string, int) {
	r.Body = http.MaxBytesReader(nil, r.Body, 64<<10)
	if err := r.ParseForm(); err != nil {
		return nil, "invalid form parameters", http.StatusBadRequest
	}
	params := r.Form

	if st := strings.ToUpper(strings.TrimSpace(params.Get("sign_type"))); st != "" && st != "MD5" {
		return nil, "unsupported sign_type", http.StatusBadRequest
	}

	pid := params.Get("pid")
	sign := strings.ToLower(params.Get("sign"))
	outTradeNo := params.Get("out_trade_no")
	moneyStr := params.Get("money")
	if pid == "" || sign == "" || outTradeNo == "" || moneyStr == "" {
		return nil, "missing required easypay parameters", http.StatusBadRequest
	}

	proj, err := h.store.GetProjectByAPIKey(r.Context(), pid)
	if err != nil || !proj.EasyPayEnabled || proj.EasyPaySecretEnc == "" {
		return nil, "easypay not enabled for this merchant", http.StatusForbidden
	}
	epSecret, err := security.DecryptAESGCM(h.masterKey, proj.EasyPaySecretEnc)
	if err != nil {
		return nil, "secret error", http.StatusInternalServerError
	}

	expectedSign := security.ComputeEasyPayMD5(params, string(epSecret))
	if subtle.ConstantTimeCompare([]byte(expectedSign), []byte(sign)) != 1 {
		return nil, "invalid md5 signature", http.StatusUnauthorized
	}

	amt, err := decimal.NewFromString(moneyStr)
	if err != nil || amt.LessThanOrEqual(decimal.Zero) {
		return nil, "invalid money amount", http.StatusBadRequest
	}

	fiatCurrency := params.Get("currency")
	if fiatCurrency == "" {
		fiatCurrency = "CNY"
	}

	// Optional chain/asset mapping from easypay `type` parameter
	epType := strings.TrimSpace(params.Get("type"))
	chainID, asset := mapEasyPayType(epType)

	metaBytes, _ := json.Marshal(security.EasyPayOrderMeta{
		Protocol: security.EasyPayProtocol,
		Type:     epType,
		Name:     strings.TrimSpace(params.Get("name")),
		Money:    strings.TrimSpace(moneyStr),
		Param:    strings.TrimSpace(params.Get("param")),
	})

	o, err := h.orders.CreateOrder(r.Context(), order.CreateOrderInput{
		Project:         proj,
		MerchantOrderID: outTradeNo,
		IdempotencyKey:  "ep:" + outTradeNo,
		FiatCurrency:    fiatCurrency,
		FiatAmount:      amt,
		Chain:           chainID,
		Asset:           asset,
		RedirectURL:     params.Get("return_url"),
		NotifyURL:       params.Get("notify_url"), // validated against SSRF inside order.Service
		MetadataJSON:    string(metaBytes),
	})
	if err != nil && chainID != "" && (errors.Is(err, domain.ErrNotFound) || errors.Is(err, domain.ErrFingerprintExhausted)) {
		// Only fall back to delayed network selection when the mapped channel has no wallet or pool is exhausted.
		o, err = h.orders.CreateOrder(r.Context(), order.CreateOrderInput{
			Project:         proj,
			MerchantOrderID: outTradeNo,
			IdempotencyKey:  "ep:" + outTradeNo,
			FiatCurrency:    fiatCurrency,
			FiatAmount:      amt,
			Chain:           "",
			Asset:           "",
			RedirectURL:     params.Get("return_url"),
			NotifyURL:       params.Get("notify_url"),
			MetadataJSON:    string(metaBytes),
		})
	}
	if err != nil {
		return nil, err.Error(), http.StatusBadRequest
	}
	return o, "", http.StatusOK
}

func mapEasyPayType(payType string) (string, string) {
	switch strings.ToLower(strings.TrimSpace(payType)) {
	case "usdt", "usdt_trc20", "trc20":
		return "tron", "USDT"
	case "usdt_bsc", "bep20":
		return "bsc", "USDT"
	case "usdc_base":
		return "base", "USDC"
	case "usdc_sol", "usdc_solana":
		return "solana", "USDC"
	case "usdt_sol", "usdt_solana":
		return "solana", "USDT"
	default:
		return "", "" // let user select chain on hosted checkout
	}
}
