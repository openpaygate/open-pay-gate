package api

import (
	"crypto/subtle"
	"encoding/json"
	"io/fs"
	"net"
	"net/http"
	"path"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"github.com/openpaygate/openpaygate/internal/api/admin"
	"github.com/openpaygate/openpaygate/internal/api/easypay"
	v1 "github.com/openpaygate/openpaygate/internal/api/v1"
	"github.com/openpaygate/openpaygate/internal/domain"
	"github.com/openpaygate/openpaygate/internal/metrics"
)

type RouterDeps struct {
	Store        domain.Store
	V1Handler    *v1.Handler
	EasyPay      *easypay.Handler
	Admin        *admin.Handler
	FrontendFS   fs.FS // optional embedded Vite SPA dist/
	TrustedProxy bool
	MetricsToken string
}

func NewRouter(deps RouterDeps) http.Handler {
	r := chi.NewRouter()
	r.Use(middleware.RequestID)
	if deps.TrustedProxy {
		r.Use(middleware.RealIP)
	}
	r.Use(middleware.Recoverer)
	r.Use(func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("X-Robots-Tag", "noindex, nofollow, noarchive")
			next.ServeHTTP(w, r)
		})
	})

	r.Get("/robots.txt", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("User-agent: *\nDisallow: /\n"))
	})

	r.Get("/healthz", func(w http.ResponseWriter, r *http.Request) {
		if err := deps.Store.Ping(r.Context()); err != nil {
			writeJSON(w, http.StatusServiceUnavailable, map[string]string{"status": "unhealthy"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	r.With(metricsAuthMiddleware(deps.Store, deps.MetricsToken)).Get("/metrics", metrics.Default.Handler())

	if deps.V1Handler != nil {
		r.Group(func(r chi.Router) {
			r.Use(RateLimitByIP(120))
			r.Mount("/v1", deps.V1Handler.Routes())
		})
	}
	if deps.EasyPay != nil {
		r.Group(func(r chi.Router) {
			r.Use(middleware.Timeout(60 * time.Second))
			r.Use(RateLimitByIP(120))
			r.Mount("/easypay", deps.EasyPay.Routes())
		})
	}
	if deps.Admin != nil {
		loginLimiter := RateLimitByIP(15)
		r.Group(func(r chi.Router) {
			r.Use(middleware.Timeout(60 * time.Second))
			r.Use(RateLimitByIP(120))
			r.Use(func(next http.Handler) http.Handler {
				return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					if r.URL.Path == "/admin/api/login" || r.URL.Path == "/admin/api/setup" {
						loginLimiter(next).ServeHTTP(w, r)
						return
					}
					next.ServeHTTP(w, r)
				})
			})
			r.Mount("/admin/api", deps.Admin.Routes())
		})
	}

	if deps.FrontendFS != nil {
		r.NotFound(spaHandler(deps.FrontendFS))
	}

	return r
}

func spaHandler(staticFS fs.FS) http.HandlerFunc {
	fileServer := http.FileServer(http.FS(staticFS))
	return func(w http.ResponseWriter, r *http.Request) {
		cleanPath := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		if cleanPath == "" || cleanPath == "." {
			cleanPath = "index.html"
		}
		if f, err := staticFS.Open(cleanPath); err == nil {
			_ = f.Close()
			fileServer.ServeHTTP(w, r)
			return
		}
		// SPA fallback to index.html for client-side routes (/checkout/:token, /admin/*)
		r2 := r.Clone(r.Context())
		r2.URL.Path = "/"
		fileServer.ServeHTTP(w, r2)
	}
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func metricsAuthMiddleware(store domain.Store, token string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if token != "" {
				auth := r.Header.Get("Authorization")
				const prefix = "Bearer "
				if strings.HasPrefix(auth, prefix) && subtle.ConstantTimeCompare([]byte(auth[len(prefix):]), []byte(token)) == 1 {
					next.ServeHTTP(w, r)
					return
				}
				writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
				return
			}

			// Without METRICS_TOKEN: allow loopback scraping (127.0.0.1 / ::1) or authenticated admin session.
			host := r.RemoteAddr
			if h, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
				host = h
			}
			if ip := net.ParseIP(host); ip != nil && ip.IsLoopback() {
				next.ServeHTTP(w, r)
				return
			}
			if store != nil {
				if cookie, err := r.Cookie(admin.SessionCookieName); err == nil && cookie.Value != "" {
					if sess, err := store.GetAdminSession(r.Context(), cookie.Value); err == nil && time.Now().UTC().Before(sess.ExpiresAt) {
						next.ServeHTTP(w, r)
						return
					}
				}
			}
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "metrics restricted to localhost or admin session"})
		})
	}
}
