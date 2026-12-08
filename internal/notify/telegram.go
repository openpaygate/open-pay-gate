package notify

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"
)

// TelegramNotifier sends lightweight non-blocking operational alerts to a Telegram chat.
// It supports thread-safe runtime credential updates.
type TelegramNotifier struct {
	mu       sync.RWMutex
	enabled  bool
	botToken string
	chatID   string
	client   *http.Client
}

func NewTelegramNotifier(botToken, chatID string) *TelegramNotifier {
	botToken = strings.TrimSpace(botToken)
	chatID = strings.TrimSpace(chatID)
	if botToken == "" || chatID == "" {
		return nil
	}
	return &TelegramNotifier{
		enabled:  true,
		botToken: botToken,
		chatID:   chatID,
		client:   &http.Client{Timeout: 5 * time.Second},
	}
}

// NewDynamicTelegramNotifier always returns a non-nil notifier that can be toggled and updated at runtime.
func NewDynamicTelegramNotifier(enabled bool, botToken, chatID string) *TelegramNotifier {
	return &TelegramNotifier{
		enabled:  enabled,
		botToken: strings.TrimSpace(botToken),
		chatID:   strings.TrimSpace(chatID),
		client:   &http.Client{Timeout: 5 * time.Second},
	}
}

// Update atomically updates Telegram notification credentials and enabled state.
func (t *TelegramNotifier) Update(enabled bool, botToken, chatID string) {
	if t == nil {
		return
	}
	t.mu.Lock()
	t.enabled = enabled
	t.botToken = strings.TrimSpace(botToken)
	t.chatID = strings.TrimSpace(chatID)
	t.mu.Unlock()
}

// SendAsync dispatches a Telegram message in a background goroutine so settlement is never blocked.
func (t *TelegramNotifier) SendAsync(title, body string) {
	if t == nil {
		return
	}
	t.mu.RLock()
	active := t.enabled && t.botToken != "" && t.chatID != ""
	t.mu.RUnlock()
	if !active {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
		defer cancel()
		if err := t.Send(ctx, title, body); err != nil {
			slog.Warn("telegram alert failed", "title", title, "err", err)
		}
	}()
}

func (t *TelegramNotifier) Send(ctx context.Context, title, body string) error {
	if t == nil {
		return nil
	}
	t.mu.RLock()
	enabled := t.enabled
	botToken := t.botToken
	chatID := t.chatID
	t.mu.RUnlock()
	if !enabled || botToken == "" || chatID == "" {
		return nil
	}
	text := fmt.Sprintf("*%s*\n%s", title, body)
	payload, err := json.Marshal(map[string]any{
		"chat_id":    chatID,
		"text":       text,
		"parse_mode": "Markdown",
	})
	if err != nil {
		return err
	}
	endpoint := fmt.Sprintf("https://api.telegram.org/bot%s/sendMessage", botToken)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := t.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("telegram api status %d", resp.StatusCode)
	}
	return nil
}
