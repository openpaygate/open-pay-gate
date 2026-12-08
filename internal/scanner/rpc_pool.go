package scanner

import (
	"errors"
	"sync"
	"time"
)

type endpointState struct {
	url          string
	failures     int
	openUntil    time.Time
}

// RPCPool manages multiple RPC endpoints per chain with exponential-backoff circuit breaking.
type RPCPool struct {
	mu        sync.Mutex
	endpoints []*endpointState
	cursor    int
}

func NewRPCPool(urls []string) *RPCPool {
	eps := make([]*endpointState, 0, len(urls))
	for _, u := range urls {
		if u != "" {
			eps = append(eps, &endpointState{url: u})
		}
	}
	return &RPCPool{endpoints: eps}
}

func (p *RPCPool) Pick() (string, error) {
	p.mu.Lock()
	defer p.mu.Unlock()

	if len(p.endpoints) == 0 {
		return "", errors.New("no RPC endpoints configured")
	}

	now := time.Now()
	for i := 0; i < len(p.endpoints); i++ {
		idx := (p.cursor + i) % len(p.endpoints)
		ep := p.endpoints[idx]
		if now.After(ep.openUntil) {
			p.cursor = (idx + 1) % len(p.endpoints)
			return ep.url, nil
		}
	}
	// All circuits open: fall back to the first endpoint so recovery can be probed.
	return p.endpoints[0].url, nil
}

func (p *RPCPool) ReportSuccess(url string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	for _, ep := range p.endpoints {
		if ep.url == url {
			ep.failures = 0
			ep.openUntil = time.Time{}
			return
		}
	}
}

func (p *RPCPool) ReportFailure(url string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	for _, ep := range p.endpoints {
		if ep.url == url {
			ep.failures++
			backoff := time.Duration(1<<min(ep.failures, 6)) * time.Second
			if backoff > 2*time.Minute {
				backoff = 2 * time.Minute
			}
			ep.openUntil = time.Now().Add(backoff)
			return
		}
	}
}
