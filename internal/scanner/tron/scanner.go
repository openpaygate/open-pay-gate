package tron

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/openpaygate/openpaygate/internal/chain"
	"github.com/openpaygate/openpaygate/internal/domain"
	"github.com/openpaygate/openpaygate/internal/scanner"
)

const (
	tronInitialLookback   = 30 * time.Minute
	tronTimestampOverlap  = 2 * time.Minute
	tronMaxTxCacheEntries = 5000
	tronMaxPagesPerScan   = 20
)

type cachedTxBlock struct {
	blockNumber uint64
	blockHash   string
}

// Scanner polls TronGrid HTTP APIs for enabled TRC20 token transfers with optional TRON-PRO-API-KEY.
type Scanner struct {
	meta         chain.ChainMeta
	tokens       []chain.TokenMeta
	pool         *scanner.RPCPool
	apiKey       string
	client       *http.Client
	mu           sync.Mutex
	lastSeenTS   map[string]int64         // watch address + contract -> highest seen block_timestamp (ms)
	txBlockCache map[string]cachedTxBlock // tx_hash -> confirmed block info (prevents N+1 GetTxStatus calls)
}

func NewScanner(rpcURLs []string, apiKey string) (*Scanner, error) {
	meta, ok := chain.GetChain("tron")
	if !ok {
		return nil, fmt.Errorf("unsupported chain: tron")
	}
	tokens := make([]chain.TokenMeta, 0, len(meta.Tokens))
	for _, tm := range meta.Tokens {
		if !tm.IsEnabled {
			continue
		}
		normContract, err := chain.NormalizeAddress("tron", tm.ContractAddress)
		if err != nil {
			continue
		}
		tm.ContractAddress = normContract
		tokens = append(tokens, tm)
	}
	return &Scanner{
		meta:         meta,
		tokens:       tokens,
		pool:         scanner.NewRPCPool(rpcURLs),
		apiKey:       strings.TrimSpace(apiKey),
		client:       &http.Client{Timeout: 15 * time.Second},
		lastSeenTS:   make(map[string]int64),
		txBlockCache: make(map[string]cachedTxBlock),
	}, nil
}

func (s *Scanner) ChainID() string { return "tron" }

func (s *Scanner) GetLatestBlock(ctx context.Context) (uint64, error) {
	var resp struct {
		BlockHeader struct {
			RawData struct {
				Number uint64 `json:"number"`
			} `json:"raw_data"`
		} `json:"block_header"`
	}
	if err := s.postJSON(ctx, "/wallet/getnowblock", map[string]any{}, &resp); err != nil {
		return 0, err
	}
	return resp.BlockHeader.RawData.Number, nil
}

// ScanBlockRange queries TronGrid's TRC20 incoming transfer endpoint per watched merchant address
// using min_timestamp filtering and a bounded tx->block cache to avoid N+1 rate-limit exhaustion.
func (s *Scanner) ScanBlockRange(ctx context.Context, fromBlock, toBlock uint64, watchAddresses []string) ([]domain.TransferEvent, error) {
	if len(watchAddresses) == 0 || len(s.tokens) == 0 {
		return nil, nil
	}
	var out []domain.TransferEvent
	now := time.Now().UTC()

	for _, addr := range watchAddresses {
		for _, tm := range s.tokens {
			tsKey := addr + ":" + tm.ContractAddress
			minTS := s.getMinTimestamp(tsKey, now)

			var (
				maxTS       int64
				fingerprint string
			)
			for page := 0; page < tronMaxPagesPerScan; page++ {
				path := fmt.Sprintf(
					"/v1/accounts/%s/transactions/trc20?only_to=true&limit=50&contract_address=%s&min_timestamp=%d",
					addr, tm.ContractAddress, minTS,
				)
				if fingerprint != "" {
					path += "&fingerprint=" + url.QueryEscape(fingerprint)
				}
				var resp struct {
					Data []struct {
						TransactionID  string `json:"transaction_id"`
						BlockTimestamp int64  `json:"block_timestamp"`
						From           string `json:"from"`
						To             string `json:"to"`
						Value          string `json:"value"`
					} `json:"data"`
					Meta struct {
						Fingerprint string `json:"fingerprint"`
					} `json:"meta"`
				}
				if err := s.getJSON(ctx, path, &resp); err != nil {
					return nil, err
				}

				for _, item := range resp.Data {
					if item.BlockTimestamp > maxTS {
						maxTS = item.BlockTimestamp
					}

					info, cached := s.getCachedTxBlock(item.TransactionID)
					if !cached {
						var (
							reverted bool
							err      error
						)
						info.blockNumber, info.blockHash, reverted, err = s.GetTxStatus(ctx, item.TransactionID)
						if err != nil || reverted || info.blockNumber == 0 {
							continue
						}
						s.cacheTxBlock(item.TransactionID, info)
					}

					if info.blockNumber < fromBlock || info.blockNumber > toBlock {
						continue
					}
					out = append(out, domain.TransferEvent{
						Chain:       "tron",
						Asset:       tm.Symbol,
						TxHash:      item.TransactionID,
						LogIndex:    0,
						BlockNumber: info.blockNumber,
						BlockHash:   info.blockHash,
						FromAddress: item.From,
						ToAddress:   item.To,
						AmountRaw:   item.Value,
						Decimals:    tm.Decimals,
						Timestamp:   item.BlockTimestamp / 1000,
					})
				}

				if resp.Meta.Fingerprint == "" || len(resp.Data) == 0 {
					break
				}
				fingerprint = resp.Meta.Fingerprint
			}

			if maxTS > 0 {
				s.advanceLastSeenTS(tsKey, maxTS)
			}
		}
	}
	return out, nil
}

func (s *Scanner) getMinTimestamp(addr string, now time.Time) int64 {
	s.mu.Lock()
	defer s.mu.Unlock()
	if last, ok := s.lastSeenTS[addr]; ok && last > 0 {
		minTS := last - tronTimestampOverlap.Milliseconds()
		if minTS > 0 {
			return minTS
		}
	}
	return now.Add(-tronInitialLookback).UnixMilli()
}

func (s *Scanner) advanceLastSeenTS(addr string, ts int64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if ts > s.lastSeenTS[addr] {
		s.lastSeenTS[addr] = ts
	}
}

func (s *Scanner) getCachedTxBlock(txHash string) (cachedTxBlock, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	info, ok := s.txBlockCache[txHash]
	return info, ok
}

func (s *Scanner) cacheTxBlock(txHash string, info cachedTxBlock) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.txBlockCache) >= tronMaxTxCacheEntries {
		// Evict cache cleanly to keep memory bounded on 1C1G VPS deployments.
		s.txBlockCache = make(map[string]cachedTxBlock, 256)
	}
	s.txBlockCache[txHash] = info
}

func (s *Scanner) GetTxStatus(ctx context.Context, txHash string) (uint64, string, bool, error) {
	var resp struct {
		ID          string `json:"id"`
		BlockNumber uint64 `json:"blockNumber"`
		Receipt     struct {
			Result string `json:"result"`
		} `json:"receipt"`
	}
	if err := s.postJSON(ctx, "/wallet/gettransactioninfobyid", map[string]any{"value": txHash}, &resp); err != nil {
		return 0, "", false, err
	}
	if resp.ID == "" || resp.BlockNumber == 0 {
		return 0, "", true, nil
	}
	reverted := resp.Receipt.Result != "" && strings.ToUpper(resp.Receipt.Result) != "SUCCESS"
	blkHash := ""
	if !reverted {
		blkHash = s.lookupBlockHash(ctx, resp.BlockNumber)
	}
	return resp.BlockNumber, blkHash, reverted, nil
}

// lookupBlockHash fetches the canonical Tron blockID for reorg verification.
// Failures degrade gracefully to empty string so confirmation checks are never blocked.
func (s *Scanner) lookupBlockHash(ctx context.Context, blockNum uint64) string {
	var resp struct {
		BlockID string `json:"blockID"`
	}
	if err := s.postJSON(ctx, "/wallet/getblockbynum", map[string]any{"num": blockNum}, &resp); err != nil {
		return ""
	}
	return strings.ToLower(strings.TrimSpace(resp.BlockID))
}

func (s *Scanner) getJSON(ctx context.Context, path string, out any) error {
	endpoint, err := s.pool.Pick()
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(endpoint, "/")+path, nil)
	if err != nil {
		return err
	}
	if s.apiKey != "" {
		req.Header.Set("TRON-PRO-API-KEY", s.apiKey)
	}
	resp, err := s.client.Do(req)
	if err != nil {
		s.pool.ReportFailure(endpoint)
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		s.pool.ReportFailure(endpoint)
		return fmt.Errorf("tron GET %s status %d", path, resp.StatusCode)
	}
	s.pool.ReportSuccess(endpoint)
	return json.NewDecoder(resp.Body).Decode(out)
}

func (s *Scanner) postJSON(ctx context.Context, path string, body any, out any) error {
	endpoint, err := s.pool.Pick()
	if err != nil {
		return err
	}
	raw, err := json.Marshal(body)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimRight(endpoint, "/")+path, bytes.NewReader(raw))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	if s.apiKey != "" {
		req.Header.Set("TRON-PRO-API-KEY", s.apiKey)
	}
	resp, err := s.client.Do(req)
	if err != nil {
		s.pool.ReportFailure(endpoint)
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		s.pool.ReportFailure(endpoint)
		return fmt.Errorf("tron POST %s status %d", path, resp.StatusCode)
	}
	s.pool.ReportSuccess(endpoint)
	return json.NewDecoder(resp.Body).Decode(out)
}
