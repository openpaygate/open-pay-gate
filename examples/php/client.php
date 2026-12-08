<?php
declare(strict_types=1);

$baseUrl       = rtrim(getenv('OPG_BASE_URL') ?: 'http://localhost:8080', '/');
$apiKey        = getenv('OPG_API_KEY') ?: 'pk_replace_me';
$apiSecret     = getenv('OPG_API_SECRET') ?: 'replace_me';
$webhookSecret = getenv('OPG_WEBHOOK_SECRET') ?: 'replace_me';

function opg_create_order(string $baseUrl, string $apiKey, string $apiSecret, array $payload, string $idempotencyKey): array {
    $path    = '/v1/orders';
    $method  = 'POST';
    $rawBody = json_encode($payload, JSON_UNESCAPED_SLASHES);
    $ts      = (string) time();
    $sig     = hash_hmac('sha256', "{$ts}.{$method}.{$path}.{$rawBody}", $apiSecret);

    $ch = curl_init($baseUrl . $path);
    curl_setopt_array($ch, [
        CURLOPT_POST           => true,
        CURLOPT_POSTFIELDS     => $rawBody,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 10,
        CURLOPT_HTTPHEADER     => [
            'Content-Type: application/json',
            "X-API-Key: {$apiKey}",
            "X-Timestamp: {$ts}",
            "X-Signature: {$sig}",
            "Idempotency-Key: {$idempotencyKey}",
        ],
    ]);
    $resp = curl_exec($ch);
    $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    return ['status' => $code, 'body' => json_decode((string) $resp, true)];
}

function opg_verify_webhook(string $webhookSecret, string $timestamp, string $rawBody, string $signature): bool {
    $expected = hash_hmac('sha256', "{$timestamp}.{$rawBody}", $webhookSecret);
    return hash_equals($expected, $signature);
}

$res = opg_create_order($baseUrl, $apiKey, $apiSecret, [
    'merchant_order_id' => 'ORD-' . time(),
    'fiat_currency'     => 'USD',
    'fiat_amount'       => '19.90',
    'chain'             => 'tron',
    'asset'             => 'USDT',
], 'idem-' . time());

echo json_encode($res, JSON_PRETTY_PRINT) . PHP_EOL;
