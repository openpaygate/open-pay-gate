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

	reloadMu sync.Mutex // serializes ReloadChain calls to prevent duplicate worker leaks
	mu       sync.RWMutex
	baseCtx  context.Context
	running  bool
	pending  map[string]domain.ChainScanner
	workers  map[string]*workerHandle
	health   map[string]ChainHealth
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
		store: store, handler: handler, interval: interval,
		pending: pending, workers: make(map[string]*workerHandle), health: h,
	}
}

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

// ReloadChain dynamically starts, restarts, or stops a single chain scanner worker safely.
func (m *Manager) ReloadChain(chainID string, sc domain.ChainScanner) {
	m.reloadMu.Lock()
	defer m.reloadMu.Unlock()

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
		old.cancel()
	}
	if sc == nil {
		delete(m.workers, chainID)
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
	m.workers = make(map[string]*workerHandle)
	m.running = false
	m.mu.Unlock()

	for _, h := range handles {
		<-h.done
	}
	slog.Info("scanner manager stopped cleanly")
}

func (m *Manager) runChainWorker(ctx context.Context, sc domain.ChainScanner) {
	chainID := sc.ChainID()
	slog.Info("scanner worker started", "chain", chainID, "interval", m.interval)

	ticker := time.NewTicker(m.interval)
	defer ticker.Stop()

	var lastConfirmedTip uint64
	for {
		m.scanOnce(ctx, sc, &lastConfirmedTip)
		select {
		case <-ctx.Done():
			slog.Info("scanner worker stopped", "chain", chainID)
			return
		case <-ticker.C:
		}
	}
}

func (m *Manager) scanOnce(ctx context.Context, sc domain.ChainScanner, lastConfirmedTip *uint64) {
	chainID := sc.ChainID()
	now := time.Now().UTC()
	meta, ok := chain.GetChain(chainID)
	if !ok {
		return
	}

	latest, err := sc.GetLatestBlock(ctx)
	if err != nil {
		slog.Warn("get latest block failed", "chain", chainID, "err", err)
		metrics.Default.IncCounter("openpaygate_scanner_errors_total", map[string]string{"chain": chainID})
		m.setHealth(ChainHealth{Chain: chainID, Status: "degraded", LastError: err.Error(), LastScanAt: now})
		return
	}

	cursor, exists, err := m.store.GetScannerCursor(ctx, chainID)
	if err != nil {
		slog.Error("get scanner cursor failed", "chain", chainID, "err", err)
		return
	}

	if !exists {
		if err := m.store.UpsertScannerCursor(ctx, chainID, latest); err != nil {
			slog.Error("init scanner cursor failed", "chain", chainID, "err", err)
			return
		}
		m.setHealth(ChainHealth{Chain: chainID, Status: "healthy", LatestBlock: latest, ScannedBlock: latest, LastScanAt: now})
		return
	}

	if latest < cursor {
		// Chain tip regressed below stored cursor (e.g. deep reorg, Anvil evm_revert, or sandbox restart).
		// Rewind cursor so the new canonical tip is scanned and confirming transactions are re-checked immediately.
		slog.Warn("chain tip regressed below scanner cursor; rewinding cursor",
			"chain", chainID, "latest", latest, "cursor", cursor)
		rewound := uint64(0)
		if latest > 0 {
			rewound = latest - 1
		}
		if err := m.store.UpsertScannerCursor(ctx, chainID, rewound); err != nil {
			slog.Error("rewind scanner cursor failed", "chain", chainID, "err", err)
			return
		}
		cursor = rewound
		*lastConfirmedTip = 0
	}

	if latest <= cursor {
		// Only advance confirmations if tip actually changed since last check (prevents redundant RPC polling).
		if latest != *lastConfirmedTip {
			if err := m.handler.AdvanceConfirmations(ctx, chainID, latest, sc); err != nil {
				slog.Warn("advance confirmations failed", "chain", chainID, "err", err)
			} else {
				*lastConfirmedTip = latest
			}
		}
		m.setHealth(ChainHealth{Chain: chainID, Status: "healthy", LatestBlock: latest, ScannedBlock: cursor, LastScanAt: now})
		return
	}

	// Fast path: if there are no active watched addresses, advance cursor in a single DB write.
	watchAddrs, err := m.store.ListWatchAddresses(ctx, chainID, now)
	if err != nil {
		slog.Error("list watch addresses failed", "chain", chainID, "err", err)
		return
	}
	if len(watchAddrs) == 0 {
		if latest != *lastConfirmedTip {
			if err := m.handler.AdvanceConfirmations(ctx, chainID, latest, sc); err != nil {
				slog.Warn("advance confirmations failed", "chain", chainID, "err", err)
			} else {
				*lastConfirmedTip = latest
			}
		}
		if err := m.store.UpsertScannerCursor(ctx, chainID, latest); err != nil {
			slog.Error("advance idle cursor failed", "chain", chainID, "err", err)
			return
		}
		metrics.Default.SetGauge("openpaygate_scanner_lag_blocks", map[string]string{"chain": chainID}, 0)
		m.setHealth(ChainHealth{Chain: chainID, Status: "healthy", LatestBlock: latest, ScannedBlock: latest, LastScanAt: now})
		return
	}

	maxRange := meta.MaxScanBlockRange
	if maxRange == 0 {
		maxRange = 200
	}

	from := cursor + 1
	chunk := maxRange
	scanned := cursor
	backoff := 200 * time.Millisecond

	for from <= latest {
		if ctx.Err() != nil {
			return
		}
		// Refresh watched addresses per chunk so newly created orders during catch-up are never missed.
		watchAddrs, err = m.store.ListWatchAddresses(ctx, chainID, time.Now().UTC())
		if err != nil {
			slog.Error("list watch addresses failed", "chain", chainID, "err", err)
			return
		}

		to := min(from+chunk-1, latest)
		var evs []domain.TransferEvent
		if len(watchAddrs) > 0 {
			evs, err = sc.ScanBlockRange(ctx, from, to, watchAddrs)
			if err != nil {
				if chunk > 10 {
					chunk /= 2
					slog.Warn("scan chunk failed, backing off and halving range", "chain", chainID, "new_chunk", chunk, "err", err)
					select {
					case <-ctx.Done():
						return
					case <-time.After(backoff):
						backoff = min(backoff*2, 2*time.Second)
					}
					continue
				}
				slog.Error("scan block range failed", "chain", chainID, "from", from, "to", to, "err", err)
				metrics.Default.IncCounter("openpaygate_scanner_errors_total", map[string]string{"chain": chainID})
				m.setHealth(ChainHealth{Chain: chainID, Status: "degraded", LatestBlock: latest, ScannedBlock: scanned, LagBlocks: latest - scanned, LastError: err.Error(), LastScanAt: time.Now().UTC()})
				return
			}
			if len(evs) > 0 {
				if err := m.handler.HandleTransferEvents(ctx, chainID, latest, evs); err != nil {
					slog.Error("handle transfer events failed", "chain", chainID, "err", err)
					return
				}
			}
		}

		if err := m.store.UpsertScannerCursor(ctx, chainID, to); err != nil {
			slog.Error("upsert scanner cursor failed", "chain", chainID, "block", to, "err", err)
			return
		}
		scanned = to
		from = to + 1
		backoff = 200 * time.Millisecond
	}

	if err := m.handler.AdvanceConfirmations(ctx, chainID, latest, sc); err != nil {
		slog.Warn("advance confirmations failed", "chain", chainID, "err", err)
	} else {
		*lastConfirmedTip = latest
	}

	lag := uint64(0)
	if latest > scanned {
		lag = latest - scanned
	}
	metrics.Default.SetGauge("openpaygate_scanner_lag_blocks", map[string]string{"chain": chainID}, float64(lag))
	m.setHealth(ChainHealth{Chain: chainID, Status: "healthy", LatestBlock: latest, ScannedBlock: scanned, LagBlocks: lag, LastScanAt: time.Now().UTC()})
}
