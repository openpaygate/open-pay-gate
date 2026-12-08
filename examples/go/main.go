package main

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strconv"
	"time"
)

func signHMAC(secret, message string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(message))
	return hex.EncodeToString(mac.Sum(nil))
}

func VerifyWebhook(webhookSecret, timestamp, rawBody, signature string) bool {
	expected := signHMAC(webhookSecret, timestamp+"."+rawBody)
	return hmac.Equal([]byte(expected), []byte(signature))
}

func main() {
	baseURL := os.Getenv("OPG_BASE_URL")
	if baseURL == "" {
		baseURL = "http://localhost:8080"
	}
	apiKey := os.Getenv("OPG_API_KEY")
	apiSecret := os.Getenv("OPG_API_SECRET")

	path := "/v1/orders"
	payload := map[string]any{
		"merchant_order_id": fmt.Sprintf("ORD-%d", time.Now().Unix()),
		"fiat_currency":     "USD",
		"fiat_amount":       "19.90",
		"chain":             "bsc",
		"asset":             "USDT",
	}
	rawBody, _ := json.Marshal(payload)
	ts := strconv.FormatInt(time.Now().Unix(), 10)
	sig := signHMAC(apiSecret, ts+".POST."+path+"."+string(rawBody))

	req, _ := http.NewRequest(http.MethodPost, baseURL+path, bytes.NewReader(rawBody))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-API-Key", apiKey)
	req.Header.Set("X-Timestamp", ts)
	req.Header.Set("X-Signature", sig)
	req.Header.Set("Idempotency-Key", fmt.Sprintf("idem-%d", time.Now().UnixNano()))

	resp, err := (&http.Client{Timeout: 10 * time.Second}).Do(req)
	if err != nil {
		panic(err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	fmt.Printf("Status %d:\n%s\n", resp.StatusCode, string(body))
}
