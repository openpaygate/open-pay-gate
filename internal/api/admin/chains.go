package admin

import (
	"bytes"
	"context"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math/big"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/openpaygate/openpaygate/internal/chain"
	"github.com/openpaygate/openpaygate/internal/domain"
	"github.com/openpaygate/openpaygate/internal/scanner/evm"
	"github.com/openpaygate/openpaygate/internal/scanner/solana"
	"github.com/openpaygate/openpaygate/internal/scanner/tron"
	"github.com/openpaygate/openpaygate/internal/security"
)

var validChainIDRe = regexp.MustCompile(`^[a-z][a-z0-9_-]{1,31}$`)

// SyncChainRegistry loads all chain_configs and token_configs from the database and
// atomically replaces the active in-memory chain registry.
func SyncChainRegistry(ctx context.Context, st domain.Store) error {
	chains, err := st.ListChainConfigs(ctx)
	if err != nil {
		return err
	}
	if len(chains) == 0 {
		return nil
	}
	tokens, err := st.ListTokenConfigs(ctx, "")
	if err != nil {
		return err
	}
	tokByChain := make(map[string]map[string]chain.TokenMeta, len(chains))
	for _, t := range tokens {
		m := tokByChain[t.ChainID]
		if m == nil {
			m = make(map[string]chain.TokenMeta)
			tokByChain[t.ChainID] = m
		}
		m[strings.ToUpper(strings.TrimSpace(t.Symbol))] = chain.TokenMeta{
			Symbol:          strings.ToUpper(strings.TrimSpace(t.Symbol)),
			Aliases:         t.Aliases,
			ContractAddress: t.ContractAddress,
			Decimals:        t.Decimals,
			IsEnabled:       t.IsEnabled,
		}
	}

	metas := make([]chain.ChainMeta, 0, len(chains))
	for _, c := range chains {
		tmap := tokByChain[c.ChainID]
		if tmap == nil {
			tmap = make(map[string]chain.TokenMeta)
		}
		metas = append(metas, chain.ChainMeta{
			ID:                    c.ChainID,
			Name:                  c.Name,
			Family:                chain.Family(c.Family),
			TokenStandard:         c.TokenStandard,
			EVMChainID:            c.EVMChainID,
			ExplorerTxBaseURL:     c.ExplorerTxBaseURL,
			ExplorerTokenBaseURL:  c.ExplorerTokenBaseURL,
			RequiredConfirmations: c.RequiredConfirmations,
			ReorgLookbackBlocks:   c.ReorgLookbackBlocks,
			MaxScanBlockRange:     c.MaxScanBlockRange,
			IsEnabled:             c.IsEnabled,
			Tokens:                tmap,
		})
	}
	chain.ReplaceRegistry(metas)
	return nil
}

func (h *Handler) listChainConfigs(w http.ResponseWriter, r *http.Request) {
	chains, err := h.store.ListChainConfigs(r.Context())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "db error")
		return
	}
	tokens, err := h.store.ListTokenConfigs(r.Context(), "")
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "db error")
		return
	}

	type tokenItem struct {
		ID               string   `json:"id"`
		ChainID          string   `json:"chain_id"`
		Symbol           string   `json:"symbol"`
		Aliases          []string `json:"aliases"`
		ContractAddress  string   `json:"contract_address"`
		Decimals         uint8    `json:"decimals"`
		IsEnabled        bool     `json:"is_enabled"`
		SortOrder        int      `json:"sort_order"`
		ExplorerTokenURL string   `json:"explorer_token_url,omitempty"`
	}
	type chainItem struct {
		ChainID               string      `json:"chain_id"`
		Name                  string      `json:"name"`
		Family                string      `json:"family"`
		TokenStandard         string      `json:"token_standard"`
		EVMChainID            uint64      `json:"evm_chain_id,omitempty"`
		ExplorerTxBaseURL     string      `json:"explorer_tx_base_url"`
		ExplorerTokenBaseURL  string      `json:"explorer_token_base_url"`
		RPCURLs               []string    `json:"rpc_urls"`
		HasAPIKey             bool        `json:"has_api_key"`
		RequiredConfirmations int         `json:"required_confirmations"`
		ReorgLookbackBlocks   uint64      `json:"reorg_lookback_blocks"`
		MaxScanBlockRange     uint64      `json:"max_scan_block_range"`
		IsEnabled             bool        `json:"is_enabled"`
		ScannerActive         bool        `json:"scanner_active"`
		SortOrder             int         `json:"sort_order"`
		Tokens                []tokenItem `json:"tokens"`
	}

	chainBase := make(map[string]string, len(chains))
	for _, c := range chains {
		chainBase[c.ChainID] = c.ExplorerTokenBaseURL
	}
	toksByChain := make(map[string][]tokenItem, len(chains))
	for _, t := range tokens {
		contractAddr := t.ContractAddress
		if norm, normErr := chain.NormalizeAddress(t.ChainID, contractAddr); normErr == nil {
			contractAddr = norm
		}
		exp := ""
		if base := chainBase[t.ChainID]; base != "" && contractAddr != "" {
			exp = base + contractAddr
		}
		aliases := t.Aliases
		if aliases == nil {
			aliases = []string{}
		}
		toksByChain[t.ChainID] = append(toksByChain[t.ChainID], tokenItem{
			ID:               t.ID,
			ChainID:          t.ChainID,
			Symbol:           t.Symbol,
			Aliases:          aliases,
			ContractAddress:  contractAddr,
			Decimals:         t.Decimals,
			IsEnabled:        t.IsEnabled,
			SortOrder:        t.SortOrder,
			ExplorerTokenURL: exp,
		})
	}

	items := make([]chainItem, 0, len(chains))
	for _, c := range chains {
		active := false
		if h.activeChainChecker != nil {
			active = h.activeChainChecker(c.ChainID)
		}
		urls := c.RPCURLs
		if urls == nil {
			urls = []string{}
		}
		toks := toksByChain[c.ChainID]
		if toks == nil {
			toks = []tokenItem{}
		}
		items = append(items, chainItem{
			ChainID:               c.ChainID,
			Name:                  c.Name,
			Family:                c.Family,
			TokenStandard:         c.TokenStandard,
			EVMChainID:            c.EVMChainID,
			ExplorerTxBaseURL:     c.ExplorerTxBaseURL,
			ExplorerTokenBaseURL:  c.ExplorerTokenBaseURL,
			RPCURLs:               urls,
			HasAPIKey:             c.APIKeyEnc != "",
			RequiredConfirmations: c.RequiredConfirmations,
			ReorgLookbackBlocks:   c.ReorgLookbackBlocks,
			MaxScanBlockRange:     c.MaxScanBlockRange,
			IsEnabled:             c.IsEnabled,
			ScannerActive:         active,
			SortOrder:             c.SortOrder,
			Tokens:                toks,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (h *Handler) createChainConfig(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ChainID               string   `json:"chain_id"`
		Name                  string   `json:"name"`
		TokenStandard         string   `json:"token_standard"`
		EVMChainID            uint64   `json:"evm_chain_id"`
		ExplorerTxBaseURL     string   `json:"explorer_tx_base_url"`
		ExplorerTokenBaseURL  string   `json:"explorer_token_base_url"`
		RPCURLs               []string `json:"rpc_urls"`
		RequiredConfirmations int      `json:"required_confirmations"`
		ReorgLookbackBlocks   uint64   `json:"reorg_lookback_blocks"`
		MaxScanBlockRange     uint64   `json:"max_scan_block_range"`
		IsEnabled             bool     `json:"is_enabled"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid json")
		return
	}
	cid := strings.ToLower(strings.TrimSpace(req.ChainID))
	if !validChainIDRe.MatchString(cid) {
		writeErr(w, http.StatusBadRequest, "chain_id must be 2-32 lowercase alphanumeric/hyphen/underscore chars starting with a letter")
		return
	}
	if _, err := h.store.GetChainConfig(r.Context(), cid); err == nil {
		writeErr(w, http.StatusConflict, fmt.Sprintf("chain %s already exists", cid))
		return
	}
	name := strings.TrimSpace(req.Name)
	if name == "" {
		writeErr(w, http.StatusBadRequest, "name is required")
		return
	}
	if req.EVMChainID == 0 {
		writeErr(w, http.StatusBadRequest, "evm_chain_id must be a positive integer")
		return
	}
	cleanURLs, err := sanitizeRPCURLs(req.RPCURLs)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	if req.IsEnabled && len(cleanURLs) == 0 {
		writeErr(w, http.StatusBadRequest, "at least one RPC URL is required to enable the chain")
		return
	}
	std := strings.TrimSpace(req.TokenStandard)
	if std == "" {
		std = "ERC-20"
	}
	confs := req.RequiredConfirmations
	if confs <= 0 {
		confs = 20
	}
	lookback := req.ReorgLookbackBlocks
	if lookback == 0 {
		lookback = 25
	}
	maxRange := req.MaxScanBlockRange
	if maxRange == 0 {
		maxRange = 200
	}

	cfg := &domain.ChainConfig{
		ChainID:               cid,
		Name:                  name,
		Family:                string(chain.FamilyEVM),
		TokenStandard:         std,
		EVMChainID:            req.EVMChainID,
		ExplorerTxBaseURL:     strings.TrimSpace(req.ExplorerTxBaseURL),
		ExplorerTokenBaseURL:  strings.TrimSpace(req.ExplorerTokenBaseURL),
		RPCURLs:               cleanURLs,
		RequiredConfirmations: confs,
		ReorgLookbackBlocks:   lookback,
		MaxScanBlockRange:     maxRange,
		IsEnabled:             req.IsEnabled,
		SortOrder:             100,
		UpdatedAt:             time.Now().UTC(),
	}
	if err := h.store.UpsertChainConfig(r.Context(), cfg); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	if err := SyncChainRegistry(r.Context(), h.store); err != nil {
		writeErr(w, http.StatusInternalServerError, "failed to sync chain registry")
		return
	}
	if h.onChainReload != nil {
		h.onChainReload(cfg.ChainID)
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"chain_id":   cfg.ChainID,
		"name":       cfg.Name,
		"is_enabled": cfg.IsEnabled,
	})
}

func (h *Handler) probeTokenContract(w http.ResponseWriter, r *http.Request) {
	chainID := strings.ToLower(strings.TrimSpace(chi.URLParam(r, "chain_id")))
	cfg, err := h.store.GetChainConfig(r.Context(), chainID)
	if err != nil {
		writeErr(w, http.StatusNotFound, "chain config not found")
		return
	}
	if len(cfg.RPCURLs) == 0 {
		writeErr(w, http.StatusBadRequest, "configure at least one RPC URL for this chain before probing contracts")
		return
	}

	var req struct {
		ContractAddress string `json:"contract_address"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid json")
		return
	}
	normAddr, err := chain.NormalizeAddress(chainID, req.ContractAddress)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()

	var (
		sym      string
		decimals uint8
	)
	switch cfg.Family {
	case string(chain.FamilyTron):
		apiKey := ""
		if cfg.APIKeyEnc != "" {
			if plain, decErr := security.DecryptAESGCM(h.masterKey, cfg.APIKeyEnc); decErr == nil {
				apiKey = string(plain)
			}
		}
		sym, decimals, err = probeTronToken(ctx, cfg.RPCURLs[0], apiKey, normAddr)
	case string(chain.FamilySolana):
		sym, decimals, err = probeSolanaToken(ctx, cfg.RPCURLs[0], normAddr)
	default:
		sym, decimals, err = probeEVMToken(ctx, cfg.RPCURLs[0], normAddr)
	}
	if err != nil {
		writeErr(w, http.StatusBadGateway, fmt.Sprintf("probe failed: %v", err))
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"contract_address": normAddr,
		"symbol":           sym,
		"decimals":         decimals,
	})
}

func probeEVMToken(ctx context.Context, rpcURL, contractAddr string) (string, uint8, error) {
	// decimals() = 0x313ce567, symbol() = 0x95d89b41
	decHex, err := evmEthCall(ctx, rpcURL, contractAddr, "0x313ce567")
	if err != nil {
		return "", 0, fmt.Errorf("decimals(): %w", err)
	}
	decVal := new(big.Int)
	decVal.SetString(strings.TrimPrefix(decHex, "0x"), 16)
	if decVal.Sign() <= 0 || decVal.Uint64() > 18 {
		return "", 0, fmt.Errorf("unexpected decimals value: %s", decVal.String())
	}

	symHex, err := evmEthCall(ctx, rpcURL, contractAddr, "0x95d89b41")
	if err != nil {
		return "", 0, fmt.Errorf("symbol(): %w", err)
	}
	sym := decodeABIString(symHex)
	if sym == "" {
		return "", 0, fmt.Errorf("could not decode symbol() response")
	}
	return strings.ToUpper(sym), uint8(decVal.Uint64()), nil
}

func evmEthCall(ctx context.Context, rpcURL, to, data string) (string, error) {
	body, _ := json.Marshal(map[string]any{
		"jsonrpc": "2.0",
		"id":      1,
		"method":  "eth_call",
		"params":  []any{map[string]string{"to": to, "data": data}, "latest"},
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, rpcURL, bytes.NewReader(body))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := (&http.Client{Timeout: 6 * time.Second}).Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	var rpcResp struct {
		Result string `json:"result"`
		Error  *struct {
			Message string `json:"message"`
		} `json:"error"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&rpcResp); err != nil {
		return "", err
	}
	if rpcResp.Error != nil {
		return "", fmt.Errorf("rpc error: %s", rpcResp.Error.Message)
	}
	if rpcResp.Result == "" || rpcResp.Result == "0x" {
		return "", fmt.Errorf("empty result (not a valid ERC-20 contract?)")
	}
	return rpcResp.Result, nil
}

func probeTronToken(ctx context.Context, rpcURL, apiKey, contractAddr string) (string, uint8, error) {
	decHex, err := tronConstantCall(ctx, rpcURL, apiKey, contractAddr, "decimals()")
	if err != nil {
		return "", 0, fmt.Errorf("decimals(): %w", err)
	}
	decVal := new(big.Int)
	decVal.SetString(strings.TrimPrefix(decHex, "0x"), 16)
	if decVal.Sign() <= 0 || decVal.Uint64() > 18 {
		return "", 0, fmt.Errorf("unexpected decimals value: %s", decVal.String())
	}

	symHex, err := tronConstantCall(ctx, rpcURL, apiKey, contractAddr, "symbol()")
	if err != nil {
		return "", 0, fmt.Errorf("symbol(): %w", err)
	}
	sym := decodeABIString(symHex)
	if sym == "" {
		return "", 0, fmt.Errorf("could not decode symbol() response")
	}
	return strings.ToUpper(sym), uint8(decVal.Uint64()), nil
}

func tronConstantCall(ctx context.Context, rpcURL, apiKey, contractAddr, fnSig string) (string, error) {
	endpoint := strings.TrimRight(rpcURL, "/") + "/wallet/triggerconstantcontract"
	body, _ := json.Marshal(map[string]any{
		"owner_address":     contractAddr,
		"contract_address":  contractAddr,
		"function_selector": fnSig,
		"visible":           true,
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	if apiKey != "" {
		req.Header.Set("TRON-PRO-API-KEY", apiKey)
	}
	resp, err := (&http.Client{Timeout: 6 * time.Second}).Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	var trResp struct {
		ConstantResult []string `json:"constant_result"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&trResp); err != nil {
		return "", err
	}
	if len(trResp.ConstantResult) == 0 || trResp.ConstantResult[0] == "" {
		return "", fmt.Errorf("empty constant_result")
	}
	return trResp.ConstantResult[0], nil
}

func probeSolanaToken(ctx context.Context, rpcURL, mintAddr string) (string, uint8, error) {
	body, _ := json.Marshal(map[string]any{
		"jsonrpc": "2.0",
		"id":      1,
		"method":  "getAccountInfo",
		"params": []any{
			mintAddr,
			map[string]any{"encoding": "jsonParsed", "commitment": "confirmed"},
		},
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, rpcURL, bytes.NewReader(body))
	if err != nil {
		return "", 0, err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := (&http.Client{Timeout: 6 * time.Second}).Do(req)
	if err != nil {
		return "", 0, err
	}
	defer resp.Body.Close()

	var rpcResp struct {
		Result *struct {
			Value *struct {
				Data struct {
					Parsed struct {
						Type string `json:"type"`
						Info struct {
							Decimals   uint8 `json:"decimals"`
							Extensions []struct {
								Extension string `json:"extension"`
								State     struct {
									Symbol string `json:"symbol"`
								} `json:"state"`
							} `json:"extensions"`
						} `json:"info"`
					} `json:"parsed"`
				} `json:"data"`
			} `json:"value"`
		} `json:"result"`
		Error *struct {
			Message string `json:"message"`
		} `json:"error"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&rpcResp); err != nil {
		return "", 0, err
	}
	if rpcResp.Error != nil {
		return "", 0, fmt.Errorf("rpc error: %s", rpcResp.Error.Message)
	}
	if rpcResp.Result == nil || rpcResp.Result.Value == nil || rpcResp.Result.Value.Data.Parsed.Type != "mint" {
		return "", 0, fmt.Errorf("account is not a valid SPL token mint")
	}
	info := rpcResp.Result.Value.Data.Parsed.Info
	if info.Decimals == 0 || info.Decimals > 18 {
		return "", 0, fmt.Errorf("unexpected decimals value: %d", info.Decimals)
	}
	sym := ""
	for _, ext := range info.Extensions {
		if ext.Extension == "tokenMetadata" && strings.TrimSpace(ext.State.Symbol) != "" {
			sym = strings.ToUpper(strings.TrimSpace(ext.State.Symbol))
			break
		}
	}
	if sym == "" {
		wellKnown := map[string]string{
			"EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v": "USDC",
			"Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB": "USDT",
			"2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo": "PYUSD",
			"USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA":  "USDS",
			"9zNQRsGLjNKwCUU5Gq5LR8beUCPzQMVMqKAi3SSZh54u": "FDUSD",
			"HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr": "EURC",
		}
		sym = wellKnown[mintAddr]
	}
	return sym, info.Decimals, nil
}

// decodeABIString decodes either dynamic ABI string or fixed bytes32 symbol() output.
func decodeABIString(hexStr string) string {
	raw, err := hex.DecodeString(strings.TrimPrefix(strings.TrimSpace(hexStr), "0x"))
	if err != nil || len(raw) == 0 {
		return ""
	}
	// Standard dynamic ABI string: [32-byte offset][32-byte length][data...]
	if len(raw) >= 64 {
		offset := new(big.Int).SetBytes(raw[:32]).Uint64()
		if offset == 32 && uint64(len(raw)) >= 64 {
			strLen := new(big.Int).SetBytes(raw[32:64]).Uint64()
			if strLen > 0 && strLen <= 64 && uint64(len(raw)) >= 64+strLen {
				return strings.TrimSpace(string(raw[64 : 64+strLen]))
			}
		}
	}
	// Fallback bytes32 (e.g. MKR / older tokens): strip trailing null bytes
	trimmed := bytes.TrimRight(raw, "\x00")
	return strings.TrimSpace(string(trimmed))
}

func (h *Handler) updateChainConfig(w http.ResponseWriter, r *http.Request) {
	chainID := strings.ToLower(strings.TrimSpace(chi.URLParam(r, "chain_id")))
	cfg, err := h.store.GetChainConfig(r.Context(), chainID)
	if err != nil {
		writeErr(w, http.StatusNotFound, "chain config not found")
		return
	}

	var req struct {
		IsEnabled             *bool    `json:"is_enabled"`
		RPCURLs               []string `json:"rpc_urls"`
		RPCURLsSet            bool     `json:"rpc_urls_set"`
		APIKey                *string  `json:"api_key"` // nil = keep, "" = clear, non-empty = update
		RequiredConfirmations *int     `json:"required_confirmations"`
		ReorgLookbackBlocks   *uint64  `json:"reorg_lookback_blocks"`
		MaxScanBlockRange     *uint64  `json:"max_scan_block_range"`
		SortOrder             *int     `json:"sort_order"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid json")
		return
	}

	if req.RPCURLs != nil || req.RPCURLsSet {
		cleanURLs, err := sanitizeRPCURLs(req.RPCURLs)
		if err != nil {
			writeErr(w, http.StatusBadRequest, err.Error())
			return
		}
		cfg.RPCURLs = cleanURLs
	}
	if req.APIKey != nil {
		trimmed := strings.TrimSpace(*req.APIKey)
		if trimmed == "" {
			cfg.APIKeyEnc = ""
		} else {
			enc, err := security.EncryptAESGCM(h.masterKey, []byte(trimmed))
			if err != nil {
				writeErr(w, http.StatusInternalServerError, "encrypt error")
				return
			}
			cfg.APIKeyEnc = enc
		}
	}
	if req.RequiredConfirmations != nil {
		if *req.RequiredConfirmations < 1 || *req.RequiredConfirmations > 500 {
			writeErr(w, http.StatusBadRequest, "required_confirmations must be between 1 and 500")
			return
		}
		cfg.RequiredConfirmations = *req.RequiredConfirmations
	}
	if req.ReorgLookbackBlocks != nil {
		if *req.ReorgLookbackBlocks < 1 || *req.ReorgLookbackBlocks > 1000 {
			writeErr(w, http.StatusBadRequest, "reorg_lookback_blocks must be between 1 and 1000")
			return
		}
		cfg.ReorgLookbackBlocks = *req.ReorgLookbackBlocks
	}
	if req.MaxScanBlockRange != nil {
		if *req.MaxScanBlockRange < 1 || *req.MaxScanBlockRange > 5000 {
			writeErr(w, http.StatusBadRequest, "max_scan_block_range must be between 1 and 5000")
			return
		}
		cfg.MaxScanBlockRange = *req.MaxScanBlockRange
	}
	if req.SortOrder != nil {
		cfg.SortOrder = *req.SortOrder
	}
	if req.IsEnabled != nil {
		if *req.IsEnabled && len(cfg.RPCURLs) == 0 {
			writeErr(w, http.StatusBadRequest, "at least one RPC URL is required before enabling this chain")
			return
		}
		cfg.IsEnabled = *req.IsEnabled
	}
	cfg.UpdatedAt = time.Now().UTC()

	if err := h.store.UpsertChainConfig(r.Context(), cfg); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	if err := SyncChainRegistry(r.Context(), h.store); err != nil {
		writeErr(w, http.StatusInternalServerError, "failed to sync chain registry")
		return
	}
	if h.onChainReload != nil {
		h.onChainReload(cfg.ChainID)
	}
	active := false
	if h.activeChainChecker != nil {
		active = h.activeChainChecker(cfg.ChainID)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"chain_id":       cfg.ChainID,
		"is_enabled":     cfg.IsEnabled,
		"scanner_active": active,
		"rpc_urls":       cfg.RPCURLs,
	})
}

func (h *Handler) testChainRPC(w http.ResponseWriter, r *http.Request) {
	chainID := strings.ToLower(strings.TrimSpace(chi.URLParam(r, "chain_id")))
	cfg, err := h.store.GetChainConfig(r.Context(), chainID)
	if err != nil {
		writeErr(w, http.StatusNotFound, "chain config not found")
		return
	}
	var req struct {
		RPCURLs []string `json:"rpc_urls"`
		APIKey  *string  `json:"api_key"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)

	urls := cfg.RPCURLs
	if len(req.RPCURLs) > 0 {
		cleaned, err := sanitizeRPCURLs(req.RPCURLs)
		if err != nil {
			writeErr(w, http.StatusBadRequest, err.Error())
			return
		}
		urls = cleaned
	}
	if len(urls) == 0 {
		writeErr(w, http.StatusBadRequest, "no RPC URLs provided")
		return
	}

	apiKey := ""
	if req.APIKey != nil {
		apiKey = strings.TrimSpace(*req.APIKey)
	} else if cfg.APIKeyEnc != "" {
		if plain, decErr := security.DecryptAESGCM(h.masterKey, cfg.APIKeyEnc); decErr == nil {
			apiKey = string(plain)
		}
	}

	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()
	start := time.Now()

	var (
		latest uint64
		rpcErr error
	)
	switch cfg.Family {
	case string(chain.FamilyTron):
		sc, err := tron.NewScanner(urls, apiKey)
		if err != nil {
			rpcErr = err
		} else {
			latest, rpcErr = sc.GetLatestBlock(ctx)
		}
	case string(chain.FamilySolana):
		sc, err := solana.NewScanner(urls)
		if err != nil {
			rpcErr = err
		} else {
			latest, rpcErr = sc.GetLatestBlock(ctx)
		}
	default:
		sc, err := evm.NewScanner(cfg.ChainID, urls)
		if err != nil {
			rpcErr = err
		} else {
			latest, rpcErr = sc.GetLatestBlock(ctx)
		}
	}

	latencyMs := time.Since(start).Milliseconds()
	if rpcErr != nil {
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":         false,
			"latency_ms": latencyMs,
			"error":      rpcErr.Error(),
		})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":           true,
		"latest_block": latest,
		"latency_ms":   latencyMs,
	})
}

func (h *Handler) createTokenConfig(w http.ResponseWriter, r *http.Request) {
	chainID := strings.ToLower(strings.TrimSpace(chi.URLParam(r, "chain_id")))
	if _, err := h.store.GetChainConfig(r.Context(), chainID); err != nil {
		writeErr(w, http.StatusNotFound, "chain config not found")
		return
	}

	var req struct {
		Symbol          string   `json:"symbol"`
		Aliases         []string `json:"aliases"`
		ContractAddress string   `json:"contract_address"`
		Decimals        uint8    `json:"decimals"`
		IsEnabled       *bool    `json:"is_enabled"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid json")
		return
	}
	sym := strings.ToUpper(strings.TrimSpace(req.Symbol))
	if sym == "" || len(sym) > 16 {
		writeErr(w, http.StatusBadRequest, "valid token symbol is required (1-16 chars)")
		return
	}
	if req.Decimals == 0 || req.Decimals > 18 {
		writeErr(w, http.StatusBadRequest, "decimals must be between 1 and 18")
		return
	}
	normAddr, err := chain.NormalizeAddress(chainID, req.ContractAddress)
	if err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Sprintf("invalid contract address for %s: %v", chainID, err))
		return
	}

	enabled := true
	if req.IsEnabled != nil {
		enabled = *req.IsEnabled
	}
	cleanAliases := make([]string, 0, len(req.Aliases))
	for _, a := range req.Aliases {
		if s := strings.ToUpper(strings.TrimSpace(a)); s != "" && s != sym {
			cleanAliases = append(cleanAliases, s)
		}
	}

	tid, _ := security.RandomHex(8)
	now := time.Now().UTC()
	tok := &domain.TokenConfig{
		ID:              "tok_" + tid,
		ChainID:         chainID,
		Symbol:          sym,
		Aliases:         cleanAliases,
		ContractAddress: normAddr,
		Decimals:        req.Decimals,
		IsEnabled:       enabled,
		SortOrder:       50,
		CreatedAt:       now,
		UpdatedAt:       now,
	}
	if err := h.store.CreateTokenConfig(r.Context(), tok); err != nil {
		writeErr(w, http.StatusConflict, err.Error())
		return
	}
	if err := SyncChainRegistry(r.Context(), h.store); err != nil {
		writeErr(w, http.StatusInternalServerError, "failed to sync chain registry")
		return
	}
	if h.onChainReload != nil {
		h.onChainReload(chainID)
	}
	writeJSON(w, http.StatusCreated, tok)
}

func (h *Handler) updateTokenConfig(w http.ResponseWriter, r *http.Request) {
	tokenID := chi.URLParam(r, "token_id")
	tok, err := h.store.GetTokenConfigByID(r.Context(), tokenID)
	if err != nil {
		writeErr(w, http.StatusNotFound, "token config not found")
		return
	}

	var req struct {
		IsEnabled *bool    `json:"is_enabled"`
		Decimals  *uint8   `json:"decimals"`
		Aliases   []string `json:"aliases"`
		SortOrder *int     `json:"sort_order"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid json")
		return
	}
	if req.IsEnabled != nil {
		tok.IsEnabled = *req.IsEnabled
	}
	if req.Decimals != nil {
		if *req.Decimals == 0 || *req.Decimals > 18 {
			writeErr(w, http.StatusBadRequest, "decimals must be between 1 and 18")
			return
		}
		tok.Decimals = *req.Decimals
	}
	if req.Aliases != nil {
		cleanAliases := make([]string, 0, len(req.Aliases))
		for _, a := range req.Aliases {
			if s := strings.ToUpper(strings.TrimSpace(a)); s != "" && s != tok.Symbol {
				cleanAliases = append(cleanAliases, s)
			}
		}
		tok.Aliases = cleanAliases
	}
	if req.SortOrder != nil {
		tok.SortOrder = *req.SortOrder
	}
	tok.UpdatedAt = time.Now().UTC()

	if err := h.store.UpdateTokenConfig(r.Context(), tok); err != nil {
		writeErr(w, http.StatusConflict, err.Error())
		return
	}
	if err := SyncChainRegistry(r.Context(), h.store); err != nil {
		writeErr(w, http.StatusInternalServerError, "failed to sync chain registry")
		return
	}
	if h.onChainReload != nil {
		h.onChainReload(tok.ChainID)
	}
	writeJSON(w, http.StatusOK, tok)
}

func (h *Handler) deleteTokenConfig(w http.ResponseWriter, r *http.Request) {
	tokenID := chi.URLParam(r, "token_id")
	tok, err := h.store.GetTokenConfigByID(r.Context(), tokenID)
	if err != nil {
		writeErr(w, http.StatusNotFound, "token config not found")
		return
	}
	if err := h.store.DeleteTokenConfig(r.Context(), tokenID); err != nil {
		writeErr(w, http.StatusNotFound, "token config not found")
		return
	}
	if err := SyncChainRegistry(r.Context(), h.store); err != nil {
		writeErr(w, http.StatusInternalServerError, "failed to sync chain registry")
		return
	}
	if h.onChainReload != nil {
		h.onChainReload(tok.ChainID)
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}

func sanitizeRPCURLs(raw []string) ([]string, error) {
	out := make([]string, 0, len(raw))
	seen := make(map[string]struct{}, len(raw))
	for _, item := range raw {
		s := strings.TrimSpace(item)
		if s == "" {
			continue
		}
		u, err := url.Parse(s)
		if err != nil || u.Host == "" || (u.Scheme != "https" && u.Scheme != "http") {
			return nil, fmt.Errorf("invalid RPC URL: %s", s)
		}
		if _, dup := seen[s]; dup {
			continue
		}
		seen[s] = struct{}{}
		out = append(out, s)
	}
	return out, nil
}
