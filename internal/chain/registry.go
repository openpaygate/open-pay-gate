package chain

import (
	"fmt"
	"sort"
	"strings"
	"sync"

	"github.com/btcsuite/btcd/btcutil/base58"
	ethcommon "github.com/ethereum/go-ethereum/common"
	solanago "github.com/gagliardetto/solana-go"
	"github.com/shopspring/decimal"
)

type Family string

const (
	FamilyEVM    Family = "evm"
	FamilyTron   Family = "tron"
	FamilySolana Family = "solana"
)

type TokenMeta struct {
	Symbol          string
	Aliases         []string
	ContractAddress string
	Decimals        uint8
	IsEnabled       bool
}

type ChainMeta struct {
	ID                    string
	Name                  string
	Family                Family
	TokenStandard         string // e.g. TRC-20, BEP-20, ERC-20
	EVMChainID            uint64 // non-zero for EVM chains
	ExplorerTxBaseURL     string // prefix before txHash
	ExplorerTokenBaseURL  string // prefix before token contract address
	RequiredConfirmations int
	ReorgLookbackBlocks   uint64
	MaxScanBlockRange     uint64
	IsEnabled             bool
	Tokens                map[string]TokenMeta
}

var defaultRegistry = map[string]ChainMeta{
	"tron": {
		ID:                    "tron",
		Name:                  "Tron",
		Family:                FamilyTron,
		TokenStandard:         "TRC-20",
		ExplorerTxBaseURL:     "https://tronscan.org/#/transaction/",
		ExplorerTokenBaseURL:  "https://tronscan.org/#/token20/",
		RequiredConfirmations: 19,
		ReorgLookbackBlocks:   20,
		MaxScanBlockRange:     50,
		IsEnabled:             true,
		Tokens: map[string]TokenMeta{
			"USDT": {
				Symbol:          "USDT",
				ContractAddress: "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t",
				Decimals:        6,
				IsEnabled:       true,
			},
		},
	},
	"solana": {
		ID:                    "solana",
		Name:                  "Solana",
		Family:                FamilySolana,
		TokenStandard:         "SPL",
		ExplorerTxBaseURL:     "https://solscan.io/tx/",
		ExplorerTokenBaseURL:  "https://solscan.io/token/",
		RequiredConfirmations: 32,
		ReorgLookbackBlocks:   64,
		MaxScanBlockRange:     1000,
		IsEnabled:             true,
		Tokens: map[string]TokenMeta{
			"USDC": {
				Symbol:          "USDC",
				ContractAddress: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
				Decimals:        6,
				IsEnabled:       true,
			},
			"USDT": {
				Symbol:          "USDT",
				ContractAddress: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
				Decimals:        6,
				IsEnabled:       true,
			},
		},
	},
	"bsc": {
		ID:                    "bsc",
		Name:                  "BNB Smart Chain",
		Family:                FamilyEVM,
		TokenStandard:         "BEP-20",
		EVMChainID:            56,
		ExplorerTxBaseURL:     "https://bscscan.com/tx/",
		ExplorerTokenBaseURL:  "https://bscscan.com/token/",
		RequiredConfirmations: 15,
		ReorgLookbackBlocks:   20,
		MaxScanBlockRange:     200,
		IsEnabled:             true,
		Tokens: map[string]TokenMeta{
			"USDT": {
				Symbol:          "USDT",
				ContractAddress: "0x55d398326f99059ff775485246999027b3197955",
				Decimals:        18,
				IsEnabled:       true,
			},
			"USDC": {
				Symbol:          "USDC",
				ContractAddress: "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d",
				Decimals:        18,
				IsEnabled:       true,
			},
		},
	},
	"base": {
		ID:                    "base",
		Name:                  "Base",
		Family:                FamilyEVM,
		TokenStandard:         "ERC-20",
		EVMChainID:            8453,
		ExplorerTxBaseURL:     "https://basescan.org/tx/",
		ExplorerTokenBaseURL:  "https://basescan.org/token/",
		RequiredConfirmations: 20,
		ReorgLookbackBlocks:   25,
		MaxScanBlockRange:     500,
		IsEnabled:             true,
		Tokens: map[string]TokenMeta{
			"USDC": {
				Symbol:          "USDC",
				ContractAddress: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
				Decimals:        6,
				IsEnabled:       true,
			},
		},
	},
	"ethereum": {
		ID:                    "ethereum",
		Name:                  "Ethereum",
		Family:                FamilyEVM,
		TokenStandard:         "ERC-20",
		EVMChainID:            1,
		ExplorerTxBaseURL:     "https://etherscan.io/tx/",
		ExplorerTokenBaseURL:  "https://etherscan.io/token/",
		RequiredConfirmations: 20,
		ReorgLookbackBlocks:   25,
		MaxScanBlockRange:     200,
		IsEnabled:             true,
		Tokens: map[string]TokenMeta{
			"USDT": {
				Symbol:          "USDT",
				ContractAddress: "0xdac17f958d2ee523a2206206994597c13d831ec7",
				Decimals:        6,
				IsEnabled:       true,
			},
			"USDC": {
				Symbol:          "USDC",
				ContractAddress: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
				Decimals:        6,
				IsEnabled:       true,
			},
		},
	},
	"polygon": {
		ID:                    "polygon",
		Name:                  "Polygon PoS",
		Family:                FamilyEVM,
		TokenStandard:         "ERC-20",
		EVMChainID:            137,
		ExplorerTxBaseURL:     "https://polygonscan.com/tx/",
		ExplorerTokenBaseURL:  "https://polygonscan.com/token/",
		RequiredConfirmations: 64,
		ReorgLookbackBlocks:   128,
		MaxScanBlockRange:     200,
		IsEnabled:             true,
		Tokens: map[string]TokenMeta{
			"USDC": {
				Symbol:          "USDC",
				ContractAddress: "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359",
				Decimals:        6,
				IsEnabled:       true,
			},
			"USDT0": {
				Symbol:          "USDT0",
				Aliases:         []string{"USDT"},
				ContractAddress: "0xc2132d05d31c914a87c6611c10748aeb04b58e8f",
				Decimals:        6,
				IsEnabled:       true,
			},
		},
	},
	"arbitrum": {
		ID:                    "arbitrum",
		Name:                  "Arbitrum One",
		Family:                FamilyEVM,
		TokenStandard:         "ERC-20",
		EVMChainID:            42161,
		ExplorerTxBaseURL:     "https://arbiscan.io/tx/",
		ExplorerTokenBaseURL:  "https://arbiscan.io/token/",
		RequiredConfirmations: 20,
		ReorgLookbackBlocks:   25,
		MaxScanBlockRange:     500,
		IsEnabled:             true,
		Tokens: map[string]TokenMeta{
			"USDC": {
				Symbol:          "USDC",
				ContractAddress: "0xaf88d065e77c8cc2239327c5edb3a432268e5831",
				Decimals:        6,
				IsEnabled:       true,
			},
			"USDT0": {
				Symbol:          "USDT0",
				Aliases:         []string{"USDT"},
				ContractAddress: "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9",
				Decimals:        6,
				IsEnabled:       true,
			},
		},
	},
}

var defaultChainOrder = []string{"tron", "solana", "bsc", "base", "ethereum", "polygon", "arbitrum"}

var (
	registryMu     sync.RWMutex
	activeRegistry map[string]ChainMeta
	activeOrder    []string
)

func init() {
	ResetDefaultRegistry()
}

func cloneChainMeta(cm ChainMeta) ChainMeta {
	cp := cm
	cp.Tokens = make(map[string]TokenMeta, len(cm.Tokens))
	for k, v := range cm.Tokens {
		tv := v
		if norm, err := NormalizeAddressByFamily(cm.Family, tv.ContractAddress); err == nil {
			tv.ContractAddress = norm
		}
		if len(v.Aliases) > 0 {
			tv.Aliases = append([]string(nil), v.Aliases...)
		}
		cp.Tokens[k] = tv
	}
	return cp
}

// ResetDefaultRegistry restores the in-memory registry to the built-in defaults.
func ResetDefaultRegistry() {
	registryMu.Lock()
	defer registryMu.Unlock()
	activeRegistry = make(map[string]ChainMeta, len(defaultRegistry))
	for k, v := range defaultRegistry {
		activeRegistry[k] = cloneChainMeta(v)
	}
	activeOrder = append([]string(nil), defaultChainOrder...)
}

// DefaultChains returns the built-in default chains in display order (used for initial DB seeding).
func DefaultChains() []ChainMeta {
	out := make([]ChainMeta, 0, len(defaultChainOrder))
	for _, id := range defaultChainOrder {
		if cm, ok := defaultRegistry[id]; ok {
			out = append(out, cloneChainMeta(cm))
		}
	}
	return out
}

// ReplaceRegistry atomically updates the active runtime chain/token registry from database configs.
func ReplaceRegistry(chains []ChainMeta) {
	registryMu.Lock()
	defer registryMu.Unlock()
	next := make(map[string]ChainMeta, len(chains))
	order := make([]string, 0, len(chains))
	for _, cm := range chains {
		id := strings.ToLower(strings.TrimSpace(cm.ID))
		if id == "" {
			continue
		}
		cp := cloneChainMeta(cm)
		cp.ID = id
		next[id] = cp
		order = append(order, id)
	}
	activeRegistry = next
	activeOrder = order
}

// ListChains returns all registered chains in display order.
func ListChains() []ChainMeta {
	registryMu.RLock()
	defer registryMu.RUnlock()
	out := make([]ChainMeta, 0, len(activeRegistry))
	seen := make(map[string]struct{}, len(activeRegistry))
	for _, id := range activeOrder {
		if cm, ok := activeRegistry[id]; ok {
			out = append(out, cloneChainMeta(cm))
			seen[id] = struct{}{}
		}
	}
	var extra []string
	for id := range activeRegistry {
		if _, ok := seen[id]; !ok {
			extra = append(extra, id)
		}
	}
	sort.Strings(extra)
	for _, id := range extra {
		out = append(out, cloneChainMeta(activeRegistry[id]))
	}
	return out
}

// ExplorerTokenURL returns the block explorer URL for a token contract, or "" if unavailable.
func (c ChainMeta) ExplorerTokenURL(contractAddr string) string {
	if c.ExplorerTokenBaseURL == "" || strings.TrimSpace(contractAddr) == "" {
		return ""
	}
	return c.ExplorerTokenBaseURL + strings.TrimSpace(contractAddr)
}

func GetChain(chainID string) (ChainMeta, bool) {
	registryMu.RLock()
	defer registryMu.RUnlock()
	meta, ok := activeRegistry[strings.ToLower(strings.TrimSpace(chainID))]
	if !ok {
		return ChainMeta{}, false
	}
	return cloneChainMeta(meta), true
}

func GetToken(chainID, asset string) (ChainMeta, TokenMeta, error) {
	cm, ok := GetChain(chainID)
	if !ok {
		return ChainMeta{}, TokenMeta{}, fmt.Errorf("unsupported chain: %s", chainID)
	}
	normAsset := strings.ToUpper(strings.TrimSpace(asset))
	tm, ok := cm.Tokens[normAsset]
	if !ok {
		for _, candidate := range cm.Tokens {
			for _, alias := range candidate.Aliases {
				if strings.EqualFold(strings.TrimSpace(alias), normAsset) {
					tm = candidate
					ok = true
					break
				}
			}
			if ok {
				break
			}
		}
	}
	if !ok && normAsset == "USDT" {
		// Fallback alias USDT -> USDT0 on chains where Tether migrated to USDT0 (e.g. Polygon, Arbitrum)
		tm, ok = cm.Tokens["USDT0"]
	}
	if !ok {
		return ChainMeta{}, TokenMeta{}, fmt.Errorf("unsupported asset %s on chain %s", asset, chainID)
	}
	return cm, tm, nil
}

// NormalizeAddress standardizes and validates addresses using chain-specific libraries
// (go-ethereum EIP-55 for EVM, btcd Base58Check for Tron, solana-go PublicKey for Solana).
func NormalizeAddress(chainID, addr string) (string, error) {
	cm, ok := GetChain(chainID)
	if !ok {
		return "", fmt.Errorf("unsupported chain: %s", chainID)
	}
	return NormalizeAddressByFamily(cm.Family, addr)
}

// NormalizeAddressByFamily validates and returns the canonical address string for the given chain family.
func NormalizeAddressByFamily(family Family, addr string) (string, error) {
	trimmed := strings.TrimSpace(addr)
	switch family {
	case FamilyEVM:
		if !ethcommon.IsHexAddress(trimmed) {
			return "", fmt.Errorf("invalid EVM address: %s", addr)
		}
		return ethcommon.HexToAddress(trimmed).Hex(), nil
	case FamilyTron:
		payload, version, err := base58.CheckDecode(trimmed)
		if err != nil || version != 0x41 || len(payload) != 20 {
			return "", fmt.Errorf("invalid Tron Base58Check address: %s", addr)
		}
		return base58.CheckEncode(payload, version), nil
	case FamilySolana:
		pk, err := solanago.PublicKeyFromBase58(trimmed)
		if err != nil {
			return "", fmt.Errorf("invalid Solana address: %s", addr)
		}
		return pk.String(), nil
	default:
		return "", fmt.Errorf("unsupported chain family: %s", family)
	}
}

// ParseRawAmount converts an on-chain integer string into a fixed-point Decimal using token decimals.
func ParseRawAmount(raw string, decimals uint8) (decimal.Decimal, error) {
	d, err := decimal.NewFromString(strings.TrimSpace(raw))
	if err != nil {
		return decimal.Zero, fmt.Errorf("invalid raw amount %q: %w", raw, err)
	}
	return d.Shift(-int32(decimals)), nil
}
