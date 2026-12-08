package evm

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"math/big"
	"net/http"
	"strings"
	"time"

	ethcommon "github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/common/hexutil"

	"github.com/openpaygate/openpaygate/internal/chain"
	"github.com/openpaygate/openpaygate/internal/domain"
	"github.com/openpaygate/openpaygate/internal/scanner"
)

// keccak256("Transfer(address,address,uint256)")
const erc20TransferTopic0 = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"

type Scanner struct {
	chainID   string
	meta      chain.ChainMeta
	pool      *scanner.RPCPool
	client    *http.Client
	contracts map[ethcommon.Address]chain.TokenMeta // canonical 20-byte contract addr -> token meta
}

func NewScanner(chainID string, rpcURLs []string) (*Scanner, error) {
	meta, ok := chain.GetChain(chainID)
	if !ok || meta.Family != chain.FamilyEVM {
		return nil, fmt.Errorf("invalid EVM chain: %s", chainID)
	}
	contracts := make(map[ethcommon.Address]chain.TokenMeta, len(meta.Tokens))
	for _, tm := range meta.Tokens {
		if !tm.IsEnabled || !ethcommon.IsHexAddress(strings.TrimSpace(tm.ContractAddress)) {
			continue
		}
		addr := ethcommon.HexToAddress(tm.ContractAddress)
		tm.ContractAddress = addr.Hex()
		contracts[addr] = tm
	}
	return &Scanner{
		chainID:   meta.ID,
		meta:      meta,
		pool:      scanner.NewRPCPool(rpcURLs),
		client:    &http.Client{Timeout: 15 * time.Second},
		contracts: contracts,
	}, nil
}

func (s *Scanner) ChainID() string { return s.chainID }

func (s *Scanner) GetLatestBlock(ctx context.Context) (uint64, error) {
	var hexNum string
	if err := s.rpcCall(ctx, "eth_blockNumber", []any{}, &hexNum); err != nil {
		return 0, err
	}
	return parseHexUint64(hexNum)
}

func (s *Scanner) ScanBlockRange(ctx context.Context, fromBlock, toBlock uint64, watchAddresses []string) ([]domain.TransferEvent, error) {
	if len(watchAddresses) == 0 || len(s.contracts) == 0 {
		return nil, nil
	}

	contractAddrs := make([]string, 0, len(s.contracts))
	for addr := range s.contracts {
		contractAddrs = append(contractAddrs, addr.Hex())
	}

	var allEvents []domain.TransferEvent
	const maxAddrBatch = 100
	for i := 0; i < len(watchAddresses); i += maxAddrBatch {
		end := i + maxAddrBatch
		if end > len(watchAddresses) {
			end = len(watchAddresses)
		}
		paddedTo := make([]string, 0, end-i)
		for _, a := range watchAddresses[i:end] {
			paddedTo = append(paddedTo, padEVMAddressTopic(a))
		}

		filter := map[string]any{
			"fromBlock": fmt.Sprintf("0x%x", fromBlock),
			"toBlock":   fmt.Sprintf("0x%x", toBlock),
			"address":   contractAddrs,
			"topics":    []any{erc20TransferTopic0, nil, paddedTo},
		}

		var logs []rpcLog
		if err := s.rpcCall(ctx, "eth_getLogs", []any{filter}, &logs); err != nil {
			return nil, err
		}

		for _, lg := range logs {
			if lg.Removed || len(lg.Topics) < 3 {
				continue
			}
			tm, ok := s.contracts[ethcommon.HexToAddress(lg.Address)]
			if !ok {
				continue
			}
			blkNum, err := parseHexUint64(lg.BlockNumber)
			if err != nil {
				continue
			}
			logIdx, err := parseHexUint64(lg.LogIndex)
			if err != nil {
				continue
			}
			rawVal := new(big.Int).SetBytes(ethcommon.FromHex(lg.Data))

			allEvents = append(allEvents, domain.TransferEvent{
				Chain:       s.chainID,
				Asset:       tm.Symbol,
				TxHash:      ethcommon.HexToHash(lg.TransactionHash).Hex(),
				LogIndex:    uint32(logIdx),
				BlockNumber: blkNum,
				BlockHash:   ethcommon.HexToHash(lg.BlockHash).Hex(),
				FromAddress: unpadEVMAddressTopic(lg.Topics[1]),
				ToAddress:   unpadEVMAddressTopic(lg.Topics[2]),
				AmountRaw:   rawVal.String(),
				Decimals:    tm.Decimals,
				Timestamp:   time.Now().UTC().Unix(),
			})
		}
	}
	return allEvents, nil
}

func (s *Scanner) GetTxStatus(ctx context.Context, txHash string) (uint64, string, bool, error) {
	var receipt *rpcReceipt
	if err := s.rpcCall(ctx, "eth_getTransactionReceipt", []any{txHash}, &receipt); err != nil {
		return 0, "", false, err
	}
	if receipt == nil {
		return 0, "", true, nil // dropped / reorged out
	}
	blkNum, err := parseHexUint64(receipt.BlockNumber)
	if err != nil {
		return 0, "", false, err
	}
	statusVal, statusErr := hexutil.DecodeUint64(strings.TrimSpace(receipt.Status))
	reverted := statusErr != nil || statusVal != 1
	return blkNum, ethcommon.HexToHash(receipt.BlockHash).Hex(), reverted, nil
}

type rpcLog struct {
	Address         string   `json:"address"`
	Topics          []string `json:"topics"`
	Data            string   `json:"data"`
	BlockNumber     string   `json:"blockNumber"`
	BlockHash       string   `json:"blockHash"`
	TransactionHash string   `json:"transactionHash"`
	LogIndex        string   `json:"logIndex"`
	Removed         bool     `json:"removed"`
}

type rpcReceipt struct {
	BlockNumber string `json:"blockNumber"`
	BlockHash   string `json:"blockHash"`
	Status      string `json:"status"`
}

func (s *Scanner) rpcCall(ctx context.Context, method string, params any, result any) error {
	endpoint, err := s.pool.Pick()
	if err != nil {
		return err
	}

	reqBody, err := json.Marshal(map[string]any{
		"jsonrpc": "2.0",
		"id":      1,
		"method":  method,
		"params":  params,
	})
	if err != nil {
		return err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(reqBody))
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
		return fmt.Errorf("rpc %s status %d", method, resp.StatusCode)
	}

	var envelope struct {
		Result json.RawMessage `json:"result"`
		Error  *struct {
			Code    int    `json:"code"`
			Message string `json:"message"`
		} `json:"error"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&envelope); err != nil {
		s.pool.ReportFailure(endpoint)
		return err
	}
	if envelope.Error != nil {
		s.pool.ReportFailure(endpoint)
		return fmt.Errorf("rpc %s error %d: %s", method, envelope.Error.Code, envelope.Error.Message)
	}
	s.pool.ReportSuccess(endpoint)
	if len(envelope.Result) == 0 || string(envelope.Result) == "null" {
		return nil
	}
	return json.Unmarshal(envelope.Result, result)
}

func padEVMAddressTopic(addr string) string {
	return ethcommon.BytesToHash(ethcommon.HexToAddress(addr).Bytes()).Hex()
}

func unpadEVMAddressTopic(topic string) string {
	return ethcommon.HexToAddress(topic).Hex()
}

func parseHexUint64(hexStr string) (uint64, error) {
	return hexutil.DecodeUint64(strings.TrimSpace(hexStr))
}
