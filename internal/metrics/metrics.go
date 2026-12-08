package metrics

import (
	"fmt"
	"net/http"
	"sort"
	"strings"
	"sync"
)

// Registry is a lightweight, zero-dependency Prometheus text-format metrics collector.
type Registry struct {
	mu       sync.RWMutex
	counters map[string]uint64
	gauges   map[string]float64
}

var Default = NewRegistry()

func NewRegistry() *Registry {
	return &Registry{
		counters: make(map[string]uint64),
		gauges:   make(map[string]float64),
	}
}

func (r *Registry) IncCounter(name string, labels map[string]string) {
	key := formatKey(name, labels)
	r.mu.Lock()
	r.counters[key]++
	r.mu.Unlock()
}

func (r *Registry) SetGauge(name string, labels map[string]string, val float64) {
	key := formatKey(name, labels)
	r.mu.Lock()
	r.gauges[key] = val
	r.mu.Unlock()
}

func (r *Registry) Handler() http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) {
		r.mu.RLock()
		defer r.mu.RUnlock()

		w.Header().Set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")

		cKeys := make([]string, 0, len(r.counters))
		for k := range r.counters {
			cKeys = append(cKeys, k)
		}
		sort.Strings(cKeys)
		for _, k := range cKeys {
			_, _ = fmt.Fprintf(w, "%s %d\n", k, r.counters[k])
		}

		gKeys := make([]string, 0, len(r.gauges))
		for k := range r.gauges {
			gKeys = append(gKeys, k)
		}
		sort.Strings(gKeys)
		for _, k := range gKeys {
			_, _ = fmt.Fprintf(w, "%s %g\n", k, r.gauges[k])
		}
	}
}

func formatKey(name string, labels map[string]string) string {
	if len(labels) == 0 {
		return name
	}
	keys := make([]string, 0, len(labels))
	for k := range labels {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	parts := make([]string, 0, len(keys))
	for _, k := range keys {
		parts = append(parts, fmt.Sprintf(`%s="%s"`, k, strings.ReplaceAll(labels[k], `"`, `\"`)))
	}
	return fmt.Sprintf("%s{%s}", name, strings.Join(parts, ","))
}
