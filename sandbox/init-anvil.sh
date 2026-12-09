#!/bin/sh
set -eu

RPC_URL="${ANVIL_RPC_URL:-http://anvil:8545}"
# Anvil default account #0 (pre-funded with 10,000 ETH)
TEST_ACCOUNT="0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"
TEST_PK="0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"

# Mainnet contract addresses matching internal/chain/registry.go
BASE_USDC="0x833589fcd6edb6e08f4c7c32d4f71b54bda02913"
BSC_USDT="0x55d398326f99059ff775485246999027b3197955"
BSC_USDC="0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d"

echo "[sandbox-init] Waiting for Foundry Anvil at ${RPC_URL}..."
i=0
until cast block-number --rpc-url "${RPC_URL}" >/dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -gt 60 ]; then
    echo "[sandbox-init] ERROR: timed out waiting for Anvil"
    exit 1
  fi
  sleep 1
done
echo "[sandbox-init] Anvil is ready."

# Skip if Base USDC code is already injected (e.g. on container restart)
EXISTING_CODE="$(cast code "${BASE_USDC}" --rpc-url "${RPC_URL}" 2>/dev/null || echo "0x")"
if [ "${EXISTING_CODE}" != "0x" ] && [ -n "${EXISTING_CODE}" ]; then
  echo "[sandbox-init] MockERC20 contracts already initialized, skipping."
  exit 0
fi

echo "[sandbox-init] Compiling MockERC20.sol with forge..."
cd /sandbox
forge build --root /sandbox --out /tmp/forge-out --cache-path /tmp/forge-cache
BYTECODE="$(forge inspect --root /sandbox --out /tmp/forge-out --cache-path /tmp/forge-cache MockERC20 deployedBytecode)"

inject_token() {
  ADDR="$1"
  NAME="$2"
  SYMBOL="$3"
  DECIMALS="$4"
  MINT_RAW="$5"

  echo "[sandbox-init] Injecting ${SYMBOL} (${DECIMALS} decimals) at ${ADDR}..."
  cast rpc anvil_setCode "${ADDR}" "${BYTECODE}" --rpc-url "${RPC_URL}" >/dev/null
  cast send "${ADDR}" "initialize(string,string,uint8)" "${NAME}" "${SYMBOL}" "${DECIMALS}" \
    --private-key "${TEST_PK}" --rpc-url "${RPC_URL}" >/dev/null
  cast send "${ADDR}" "mint(address,uint256)" "${TEST_ACCOUNT}" "${MINT_RAW}" \
    --private-key "${TEST_PK}" --rpc-url "${RPC_URL}" >/dev/null
}

# Mint 1,000,000 tokens of each stablecoin to Anvil default account #0
inject_token "${BASE_USDC}" "USD Coin" "USDC" 6  "1000000000000"
inject_token "${BSC_USDT}"  "Tether USD" "USDT" 18 "1000000000000000000000000"
inject_token "${BSC_USDC}"  "USD Coin" "USDC" 18 "1000000000000000000000000"

echo "[sandbox-init] Done! Test account ${TEST_ACCOUNT} funded with 1,000,000 USDC/USDT."
