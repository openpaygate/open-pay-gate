package solana

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"math/big"
	"net/http"
	"strings"
	"sync"
	"time"

	solanago "github.com/gagliardetto/solana-go"

	"github.com/openpaygate/openpaygate/internal/chain"
	"github.com/openpaygate/openpaygate/internal/domain"
	"github.com/openpaygate/openpaygate/internal/scanner"
)

const (
	solanaMaxTxCacheEntries = 5000
	solanaMaxPagesPerScan   = 10
	solanaSigPageLimit      = 50
	solanaATACacheTTL       = 60 * time.Second
)

type cachedATAs struct {
	accounts  []string
	fetchedAt time.Time
}

type cachedSolTx struct {
	slot   uint64
	events []domain.TransferEvent
}

// Scanner polls Solana JSON-RPC nodes for incoming SPL / Token-2022 stablecoin transfers.
type Scanner struct {
	meta         chain.ChainMeta
	tokens       []chain.TokenMeta
	tokensByMint map[solanago.PublicKey]chain.TokenMeta
	pool         *scanner.RPCPool
	client       *http.Client

	mu       sync.Mutex
	ataCache map[string]cachedATAs  // owner + ":" + mint -> token account pubkeys
	txCache  map[string]cachedSolTx // signature -> parsed transfer events
}

func NewScanner(rpcURLs []string) (*Scanner, error) {
	meta, ok := chain.GetChain("solana")
	if !ok {
		return nil, fmt.Errorf("unsupported chain: solana")
	}
	tokens := make([]chain.TokenMeta, 0, len(meta.Tokens))
	tokensByMint := make(map[solanago.PublicKey]chain.TokenMeta, len(meta.Tokens))
	for _, tm := range meta.Tokens {
		if !tm.IsEnabled {
			continue
		}
		mintPK, err := solanago.PublicKeyFromBase58(strings.TrimSpace(tm.ContractAddress))
		if err != nil {
			continue
		}
		tm.ContractAddress = mintPK.String()
		tokens = append(tokens, tm)
		tokensByMint[mintPK] = tm
	}
	return &Scanner{
		meta:         meta,
		tokens:       tokens,
		tokensByMint: tokensByMint,
		pool:         scanner.NewRPCPool(rpcURLs),
		client:       &http.Client{Timeout: 15 * time.Second},
		ataCache:     make(map[string]cachedATAs),
		txCache:      make(map[string]cachedSolTx),
	}, nil
}

func (s *Scanner) ChainID() string { return "solana" }

func (s *Scanner) GetLatestBlock(ctx context.Context) (uint64, error) {
	var slot uint64
	if err := s.rpcCall(ctx, "getSlot", []any{
		map[string]any{"commitment": "confirmed"},
	}, &slot); err != nil {
		return 0, err
	}
	return slot, nil
}

// ScanBlockRange inspects incoming SPL token transfers for watched merchant owner addresses
// within [fromBlock, toBlock] (Solana slots).
//
// For each watched owner address, it queries both the owner's existing SPL token accounts
// (via getTokenAccountsByOwner, cached briefly) and the owner pubkey itself (which catches
// first-time ATA creation + transfer transactions), then extracts exact net credit deltas
// from preTokenBalances / postTokenBalances.
func (s *Scanner) ScanBlockRange(ctx context.Context, fromBlock, toBlock uint64, watchAddresses []string) ([]domain.TransferEvent, error) {
	if len(watchAddresses) == 0 || len(s.tokens) == 0 {
		return nil, nil
	}

	watchSet := make(map[solanago.PublicKey]struct{}, len(watchAddresses))
	queryAddrSet := make(map[solanago.PublicKey]struct{}, len(watchAddresses)*(len(s.tokens)+1))
	queryAddrs := make([]string, 0, len(watchAddresses)*(len(s.tokens)+1))

	addQueryAddr := func(raw string) {
		pk, err := solanago.PublicKeyFromBase58(strings.TrimSpace(raw))
		if err != nil {
			return
		}
		if _, exists := queryAddrSet[pk]; !exists {
			queryAddrSet[pk] = struct{}{}
			queryAddrs = append(queryAddrs, pk.String())
		}
	}

	for _, rawOwner := range watchAddresses {
		ownerPK, err := solanago.PublicKeyFromBase58(strings.TrimSpace(rawOwner))
		if err != nil {
			continue
		}
		owner := ownerPK.String()
		watchSet[ownerPK] = struct{}{}
		// Always query the owner pubkey to catch ATA-creation + transfer in the same tx.
		addQueryAddr(owner)

		for _, tm := range s.tokens {
			accs, err := s.getTokenAccounts(ctx, owner, tm.ContractAddress)
			if err != nil {
				return nil, err
			}
			for _, acc := range accs {
				addQueryAddr(acc)
			}
		}
	}

	// Collect unique candidate signatures within [fromBlock, toBlock].
	seenSig := make(map[string]struct{})
	var candidateSigs []string
	for _, addr := range queryAddrs {
		sigs, err := s.collectSignaturesInRange(ctx, addr, fromBlock, toBlock)
		if err != nil {
			return nil, err
		}
		for _, sig := range sigs {
			if _, ok := seenSig[sig]; !ok {
				seenSig[sig] = struct{}{}
				candidateSigs = append(candidateSigs, sig)
			}
		}
	}

	var out []domain.TransferEvent
	for _, sig := range candidateSigs {
		cached, ok := s.getCachedTx(sig)
		if !ok {
			parsed, err := s.fetchAndParseTx(ctx, sig)
			if err != nil {
				return nil, err
			}
			cached = parsed
			s.cacheTx(sig, cached)
		}
		if cached.slot < fromBlock || cached.slot > toBlock {
			continue
		}
		for _, ev := range cached.events {
			toPK, err := solanago.PublicKeyFromBase58(ev.ToAddress)
			if err != nil {
				continue
			}
			if _, watched := watchSet[toPK]; watched {
				out = append(out, ev)
			}
		}
	}
	return out, nil
}

func (s *Scanner) GetTxStatus(ctx context.Context, txHash string) (uint64, string, bool, error) {
	var resp struct {
		Value []*struct {
			Slot               uint64 `json:"slot"`
			Err                any    `json:"err"`
			ConfirmationStatus string `json:"confirmationStatus"`
		} `json:"value"`
	}
	if err := s.rpcCall(ctx, "getSignatureStatuses", []any{
		[]string{txHash},
		map[string]any{"searchTransactionHistory": true},
	}, &resp); err != nil {
		return 0, "", false, err
	}
	if len(resp.Value) == 0 || resp.Value[0] == nil {
		return 0, "", true, nil
	}
	st := resp.Value[0]
	if st.Err != nil || st.Slot == 0 {
		return st.Slot, "", true, nil
	}
	return st.Slot, "", false, nil
}

func (s *Scanner) getTokenAccounts(ctx context.Context, owner, mint string) ([]string, error) {
	key := owner + ":" + mint
	now := time.Now()

	s.mu.Lock()
	if entry, ok := s.ataCache[key]; ok && now.Sub(entry.fetchedAt) < solanaATACacheTTL {
		accs := append([]string(nil), entry.accounts...)
		s.mu.Unlock()
		return accs, nil
	}
	s.mu.Unlock()

	var resp struct {
		Value []struct {
			Pubkey string `json:"pubkey"`
		} `json:"value"`
	}
	if err := s.rpcCall(ctx, "getTokenAccountsByOwner", []any{
		owner,
		map[string]any{"mint": mint},
		map[string]any{"encoding": "base64", "commitment": "confirmed"},
	}, &resp); err != nil {
		return nil, err
	}

	accs := make([]string, 0, len(resp.Value))
	for _, v := range resp.Value {
		if pk := strings.TrimSpace(v.Pubkey); pk != "" {
			accs = append(accs, pk)
		}
	}

	s.mu.Lock()
	if len(s.ataCache) >= solanaMaxTxCacheEntries {
		s.ataCache = make(map[string]cachedATAs, 128)
	}
	s.ataCache[key] = cachedATAs{accounts: accs, fetchedAt: now}
	s.mu.Unlock()

	return accs, nil
}

func (s *Scanner) collectSignaturesInRange(ctx context.Context, addr string, fromSlot, toSlot uint64) ([]string, error) {
	var (
		out    []string
		before string
	)
	for page := 0; page < solanaMaxPagesPerScan; page++ {
		opts := map[string]any{
			"limit":      solanaSigPageLimit,
			"commitment": "confirmed",
		}
		if before != "" {
			opts["before"] = before
		}
		var entries []struct {
			Signature string `json:"signature"`
			Slot      uint64 `json:"slot"`
			Err       any    `json:"err"`
		}
		if err := s.rpcCall(ctx, "getSignaturesForAddress", []any{addr, opts}, &entries); err != nil {
			return nil, err
		}
		if len(entries) == 0 {
			break
		}

		reachedBeforeRange := false
		for _, e := range entries {
			if e.Slot < fromSlot {
				reachedBeforeRange = true
				break
			}
			if e.Slot > toSlot || e.Err != nil || e.Signature == "" {
				continue
			}
			out = append(out, e.Signature)
		}
		if reachedBeforeRange || len(entries) < solanaSigPageLimit {
			break
		}
		before = entries[len(entries)-1].Signature
	}
	return out, nil
}

type solTokenBalance struct {
	AccountIndex  uint32 `json:"accountIndex"`
	Mint          string `json:"mint"`
	Owner         string `json:"owner"`
	UITokenAmount struct {
		Amount   string `json:"amount"`
		Decimals uint8  `json:"decimals"`
	} `json:"uiTokenAmount"`
}

func (s *Scanner) fetchAndParseTx(ctx context.Context, sig string) (cachedSolTx, error) {
	var tx *struct {
		Slot        uint64 `json:"slot"`
		BlockTime   *int64 `json:"blockTime"`
		Transaction struct {
			Message struct {
				AccountKeys []json.RawMessage `json:"accountKeys"`
			} `json:"message"`
		} `json:"transaction"`
		Meta *struct {
			Err               any               `json:"err"`
			PreTokenBalances  []solTokenBalance `json:"preTokenBalances"`
			PostTokenBalances []solTokenBalance `json:"postTokenBalances"`
		} `json:"meta"`
	}
	if err := s.rpcCall(ctx, "getTransaction", []any{
		sig,
		map[string]any{
			"encoding":                       "jsonParsed",
			"maxSupportedTransactionVersion": 0,
			"commitment":                     "confirmed",
		},
	}, &tx); err != nil {
		return cachedSolTx{}, err
	}
	if tx == nil || tx.Meta == nil || tx.Meta.Err != nil {
		return cachedSolTx{}, nil
	}

	var blockTime int64
	if tx.BlockTime != nil {
		blockTime = *tx.BlockTime
	}
	feePayer := extractFirstPubkey(tx.Transaction.Message.AccountKeys)

	type balKey struct {
		accountIndex uint32
		mint         string
	}
	preMap := make(map[balKey]solTokenBalance, len(tx.Meta.PreTokenBalances))
	for _, b := range tx.Meta.PreTokenBalances {
		preMap[balKey{accountIndex: b.AccountIndex, mint: b.Mint}] = b
	}

	// Track net debited owners per mint for best-effort FromAddress attribution.
	debitOwnerByMint := make(map[string]string)
	postSeen := make(map[balKey]struct{}, len(tx.Meta.PostTokenBalances))
	for _, post := range tx.Meta.PostTokenBalances {
		k := balKey{accountIndex: post.AccountIndex, mint: post.Mint}
		postSeen[k] = struct{}{}
		pre := preMap[k]
		delta := subRawAmounts(post.UITokenAmount.Amount, pre.UITokenAmount.Amount)
		if delta != nil && delta.Sign() < 0 {
			owner := post.Owner
			if owner == "" {
				owner = pre.Owner
			}
			if owner != "" && debitOwnerByMint[post.Mint] == "" {
				debitOwnerByMint[post.Mint] = owner
			}
		}
	}
	// Also check token accounts that were closed/emptied (present in pre but absent in post).
	for k, pre := range preMap {
		if _, ok := postSeen[k]; ok {
			continue
		}
		if preAmt := parseBigInt(pre.UITokenAmount.Amount); preAmt.Sign() > 0 && pre.Owner != "" && debitOwnerByMint[pre.Mint] == "" {
			debitOwnerByMint[pre.Mint] = pre.Owner
		}
	}

	var events []domain.TransferEvent
	for _, post := range tx.Meta.PostTokenBalances {
		mintPK, err := solanago.PublicKeyFromBase58(strings.TrimSpace(post.Mint))
		if err != nil {
			continue
		}
		tm, ok := s.tokensByMint[mintPK]
		if !ok {
			continue
		}
		k := balKey{accountIndex: post.AccountIndex, mint: post.Mint}
		pre := preMap[k]
		delta := subRawAmounts(post.UITokenAmount.Amount, pre.UITokenAmount.Amount)
		if delta == nil || delta.Sign() <= 0 {
			continue
		}
		toRaw := strings.TrimSpace(post.Owner)
		if toRaw == "" {
			toRaw = strings.TrimSpace(pre.Owner)
		}
		toPK, err := solanago.PublicKeyFromBase58(toRaw)
		if err != nil {
			continue
		}
		toOwner := toPK.String()
		fromOwner := debitOwnerByMint[post.Mint]
		if fromOwner == "" || fromOwner == toOwner {
			fromOwner = feePayer
		}
		if fromPK, err := solanago.PublicKeyFromBase58(strings.TrimSpace(fromOwner)); err == nil {
			fromOwner = fromPK.String()
		}

		events = append(events, domain.TransferEvent{
			Chain:       "solana",
			Asset:       tm.Symbol,
			TxHash:      sig,
			LogIndex:    post.AccountIndex,
			BlockNumber: tx.Slot,
			BlockHash:   "",
			FromAddress: fromOwner,
			ToAddress:   toOwner,
			AmountRaw:   delta.String(),
			Decimals:    tm.Decimals,
			Timestamp:   blockTime,
		})
	}

	return cachedSolTx{
		slot:   tx.Slot,
		events: events,
	}, nil
}

func parseBigInt(s string) *big.Int {
	n := new(big.Int)
	s = strings.TrimSpace(s)
	if s == "" {
		return n
	}
	n.SetString(s, 10)
	return n
}

func subRawAmounts(postRaw, preRaw string) *big.Int {
	post := parseBigInt(postRaw)
	pre := parseBigInt(preRaw)
	return new(big.Int).Sub(post, pre)
}

func extractFirstPubkey(keys []json.RawMessage) string {
	if len(keys) == 0 {
		return ""
	}
	var s string
	if err := json.Unmarshal(keys[0], &s); err == nil && s != "" {
		return s
	}
	var obj struct {
		Pubkey string `json:"pubkey"`
	}
	if err := json.Unmarshal(keys[0], &obj); err == nil {
		return strings.TrimSpace(obj.Pubkey)
	}
	return ""
}

func (s *Scanner) getCachedTx(sig string) (cachedSolTx, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	v, ok := s.txCache[sig]
	return v, ok
}

func (s *Scanner) cacheTx(sig string, v cachedSolTx) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.txCache) >= solanaMaxTxCacheEntries {
		s.txCache = make(map[string]cachedSolTx, 256)
	}
	s.txCache[sig] = v
}

func (s *Scanner) rpcCall(ctx context.Context, method string, params []any, out any) error {
	endpoint, err := s.pool.Pick()
	if err != nil {
		return err
	}
	payload, err := json.Marshal(map[string]any{
		"jsonrpc": "2.0",
		"id":      1,
		"method":  method,
		"params":  params,
	})
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := s.client.Do(req)
	if err != nil {
		s.pool.ReportFailure(endpoint)
		return err
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		s.pool.ReportFailure(endpoint)
		return fmt.Errorf("solana RPC %s status %d", method, resp.StatusCode)
	}
	var rpcResp struct {
		Result json.RawMessage `json:"result"`
		Error  *struct {
			Code    int    `json:"code"`
			Message string `json:"message"`
		} `json:"error"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&rpcResp); err != nil {
		s.pool.ReportFailure(endpoint)
		return err
	}
	if rpcResp.Error != nil {
		s.pool.ReportFailure(endpoint)
		return fmt.Errorf("solana RPC %s error %d: %s", method, rpcResp.Error.Code, rpcResp.Error.Message)
	}
	s.pool.ReportSuccess(endpoint)
	if out == nil || len(rpcResp.Result) == 0 || string(rpcResp.Result) == "null" {
		return nil
	}
	return json.Unmarshal(rpcResp.Result, out)
}
