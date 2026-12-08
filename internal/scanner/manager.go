package scanner

import (
	"context"
	"log/slog"
	"sort"
	"sync"
	"time"

	"github.com/openpaygate/openpaygate/internal/chain"
	"github.com/openpaygate/openpaygate/internal/domain"
	"github.com/openpaygate/openpaygate/internal/metrics"
)

// ChainHealth summarizes live runtime health for a single chain scanner worker.
type ChainHealth struct {
	Chain        string    `json:"chain"`
	Status       string    `json:"status"` // healthy, degraded, idle
	LatestBlock  uint64    `json:"latest_block"`
	ScannedBlock uint64    `json:"scanned_block"`
	LagBlocks    uint64    `json:"lag_blocks"`
	LastError    string    `json:"last_error,omitempty"`
	LastScanAt   time.Time `json:"last_scan_at"`
}

type workerHandle struct {
	scanner domain.ChainScanner
	cancel  context.CancelFunc
	done    chan struct{}
}

// Manager orchestrates independent per-chain scanner goroutines with chunked catch-up,
// live per-chain hot-reload, and graceful shutdown.
type Manager struct {
	store    domain.Store
	handler  domain.TransferHandler
	interval time.Duration

	mu      sync.RWMutex
	baseCtx context.Context
	running bool
	pending map[string]domain.ChainScanner // scanners registered before Run()
	workers map[string]*workerHandle
	health  map[string]ChainHealth
}

func NewManager(store domain.Store, handler domain.TransferHandler, scanners []domain.ChainScanner, interval time.Duration) *Manager {
	if interval <= 0 {
		interval = 4 * time.Second
	}
	pending := make(map[string]domain.ChainScanner, len(scanners))
	h := make(map[string]ChainHealth, len(scanners))
	for _, sc := range scanners {
		pending[sc.ChainID()] = sc
		h[sc.ChainID()] = ChainHealth{Chain: sc.ChainID(), Status: "idle"}
	}
	return &Manager{
		store:    store,
		handler:  handler,
		interval: interval,
		pending:  pending,
		workers:  make(map[string]*workerHandle),
		health:   h,
	}
}

// HealthSnapshots returns the latest runtime health for all configured chain scanners.
func (m *Manager) HealthSnapshots() []ChainHealth {
	m.mu.RLock()
	defer m.mu.RUnlock()
	keys := make([]string, 0, len(m.health))
	for k := range m.health {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	out := make([]ChainHealth, 0, len(keys))
	for _, k := range keys {
		out = append(out, m.health[k])
	}
	return out
}

// HasChain reports whether a scanner is configured and active for the given chain ID.
func (m *Manager) HasChain(chainID string) bool {
	m.mu.RLock()
	defer m.mu.RUnlock()
	if m.running {
		_, ok := m.workers[chainID]
		return ok
	}
	_, ok := m.pending[chainID]
	return ok
}

func (m *Manager) setHealth(ch ChainHealth) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.running {
		if _, ok := m.workers[ch.Chain]; !ok {
			return
		}
	}
	m.health[ch.Chain] = ch
}

// ReloadChain dynamically starts, restarts, or stops a single chain scanner worker without restarting the server.
// Passing sc == nil stops and removes the chain worker.
func (m *Manager) ReloadChain(chainID string, sc domain.ChainScanner) {
	m.mu.Lock()
	if !m.running {
		if sc == nil {
			delete(m.pending, chainID)
			delete(m.health, chainID)
		} else {
			m.pending[chainID] = sc
			m.health[chainID] = ChainHealth{Chain: chainID, Status: "idle"}
		}
		m.mu.Unlock()
		return
	}

	old := m.workers[chainID]
	if old != nil {
		delete(m.workers, chainID)
		old.cancel()
	}
	if sc == nil {
		delete(m.health, chainID)
	}
	baseCtx := m.baseCtx
	m.mu.Unlock()

	if old != nil {
		<-old.done
	}

	if sc == nil || baseCtx == nil || baseCtx.Err() != nil {
		slog.Info("scanner worker disabled via hot-reload", "chain", chainID)
		return
	}

	m.mu.Lock()
	defer m.mu.Unlock()
	if !m.running || m.baseCtx.Err() != nil {
		return
	}
	m.startWorkerLocked(chainID, sc)
	slog.Info("scanner worker reloaded", "chain", chainID)
}

func (m *Manager) startWorkerLocked(chainID string, sc domain.ChainScanner) {
	wCtx, cancel := context.WithCancel(m.baseCtx)
	done := make(chan struct{})
	m.workers[chainID] = &workerHandle{scanner: sc, cancel: cancel, done: done}
	m.health[chainID] = ChainHealth{Chain: chainID, Status: "idle"}
	go func() {
		defer close(done)
		m.runChainWorker(wCtx, sc)
	}()
}

// Run blocks until ctx is cancelled and waits for all chain workers to persist their current cursor cleanly.
func (m *Manager) Run(ctx context.Context) {
	m.mu.Lock()
	m.baseCtx = ctx
	m.running = true
	for cid, sc := range m.pending {
		m.startWorkerLocked(cid, sc)
	}
	m.pending = make(map[string]domain.ChainScanner)
	m.mu.Unlock()

	<-ctx.Done()

	m.mu.Lock()
	handles := make([]*workerHandle, 0, len(m.workers))
	for _, h := range m.workers {
		h.cancel()
		handles = append(handles, h)
	}
	m.running = false
	m.mu.Unlock()

	for _, h := range handles {
		<-h.done
	}
}

func (m *Manager) runChainWorker(ctx context.Context, sc domain.ChainScanner) {
	chainID := sc.ChainID()
	meta, _ := chain.GetChain(chainID)
	lookback := meta.ReorgLookbackBlocks
	if lookback == 0 {
		lookback = 20
	}
	maxRange := meta.MaxScanBlockRange
	if maxRange == 0 {
		maxRange = 200
	}

	// Rewind cursor on startup by chain-specific reorg lookback window.
	if cursor, ok, err := m.store.GetScannerCursor(ctx, chainID); err == nil && ok {
		if cursor > lookback {
			_ = m.store.UpsertScannerCursor(ctx, chainID, cursor-lookback)
		}
	}

	ticker := time.NewTicker(m.interval)
	defer ticker.Stop()

	for {
		m.scanOnce(ctx, sc, maxRange)
		select {
		case <-ctx.Done():
			slog.Info("scanner worker stopped cleanly", "chain", chainID)
			return
		case <-ticker.C:
		}
	}
}

func (m *Manager) scanOnce(ctx context.Context, sc domain.ChainScanner, maxRange uint64) {
	chainID := sc.ChainID()
	now := time.Now().UTC()
	latest, err := sc.GetLatestBlock(ctx)
	if err != nil {
		slog.Warn("get latest block failed", "chain", chainID, "err", err)
		m.setHealth(ChainHealth{Chain: chainID, Status: "degraded", LastError: err.Error(), LastScanAt: now})
		return
	}

	cursor, ok, err := m.store.GetScannerCursor(ctx, chainID)
	if err != nil {
		slog.Error("read scanner cursor failed", "chain", chainID, "err", err)
		m.setHealth(ChainHealth{Chain: chainID, Status: "degraded", LatestBlock: latest, LastError: err.Error(), LastScanAt: now})
		return
	}
	if !ok {
		// First boot: start from latest block so we don't scan genesis.
		_ = m.store.UpsertScannerCursor(ctx, chainID, latest)
		m.setHealth(ChainHealth{Chain: chainID, Status: "healthy", LatestBlock: latest, ScannedBlock: latest, LagBlocks: 0, LastScanAt: now})
		return
	}

	// Tolerate failover to a slightly lagging backup RPC node or chain reorg rollback,
	// while still running AdvanceConfirmations so reorgs and pending confirmations are processed promptly.
	if latest <= cursor {
		if latest < cursor {
			slog.Warn("chain tip behind persisted cursor (lagging RPC or chain reorg)", "chain", chainID, "latest", latest, "cursor", cursor)
		}
		metrics.Default.SetGauge("openpaygate_scanner_lag_blocks", map[string]string{"chain": chainID}, 0)
		if err := m.handler.AdvanceConfirmations(ctx, chainID, latest, sc); err != nil {
			slog.Warn("advance confirmations failed", "chain", chainID, "err", err)
		}
		m.setHealth(ChainHealth{Chain: chainID, Status: "healthy", LatestBlock: latest, ScannedBlock: cursor, LagBlocks: 0, LastScanAt: now})
		return
	}
	metrics.Default.SetGauge("openpaygate_scanner_lag_blocks", map[string]string{"chain": chainID}, float64(latest-cursor))

	watchAddrs, err := m.store.ListWatchAddresses(ctx, chainID, time.Now().UTC())
	if err != nil {
		slog.Error("list watch addresses failed", "chain", chainID, "err", err)
		return
	}

	from := cursor + 1
	chunk := maxRange
	for from <= latest {
		if ctx.Err() != nil {
			return
		}
		to := from + chunk - 1
		if to > latest {
			to = latest
		}

		if len(watchAddrs) > 0 {
			events, err := sc.ScanBlockRange(ctx, from, to, watchAddrs)
			if err != nil {
				// Dynamic half-window fallback when public RPC rejects large eth_getLogs ranges.
				if chunk > 10 {
					chunk = chunk / 2
					slog.Warn("shrinking scan window after RPC error", "chain", chainID, "new_chunk", chunk, "err", err)
					continue
				}
				slog.Warn("scan block range failed", "chain", chainID, "from", from, "to", to, "err", err)
				m.setHealth(ChainHealth{Chain: chainID, Status: "degraded", LatestBlock: latest, ScannedBlock: cursor, LagBlocks: latest - cursor, LastError: err.Error(), LastScanAt: time.Now().UTC()})
				return
			}
			if len(events) > 0 {
				if err := m.handler.HandleTransferEvents(ctx, chainID, latest, events); err != nil {
					slog.Error("handle transfer events failed", "chain", chainID, "err", err)
					return
				}
			}
		}

		if err := m.store.UpsertScannerCursor(ctx, chainID, to); err != nil {
			slog.Error("persist scanner cursor failed", "chain", chainID, "block", to, "err", err)
			return
		}
		cursor = to
		from = to + 1
	}

	if err := m.handler.AdvanceConfirmations(ctx, chainID, latest, sc); err != nil {
		slog.Warn("advance confirmations failed", "chain", chainID, "err", err)
	}
	var lag uint64
	if latest > cursor {
		lag = latest - cursor
	}
	m.setHealth(ChainHealth{Chain: chainID, Status: "healthy", LatestBlock: latest, ScannedBlock: cursor, LagBlocks: lag, LastScanAt: time.Now().UTC()})
}
