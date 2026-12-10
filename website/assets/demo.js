(function () {
  var root = document.getElementById('demo-hub-root');
  if (!root) return;

  var lang = root.getAttribute('data-lang') === 'zh' ? 'zh' : 'en';
  var isZh = lang === 'zh';
  var SANDBOX_ORIGIN = 'https://demo-openpaygate.web3libs.cn.eu.org';

  var SCENARIOS = {
    standard: {
      key: '1',
      title: isZh ? '标准多链直达收款' : 'Standard Non-Custodial Flow',
      cta: function (amt) {
        return isZh ? '⚡ 启动真实沙盒：体验 $' + amt + ' 标准收款 →' : '⚡ Launch Live Sandbox: $' + amt + ' Standard Flow →';
      },
      fpTail: '76',
      steps: isZh
        ? [
            { t: '生成防碰撞随机金额指纹', d: '订单基准价附加 4 位小数尾数，单地址高并发零冲突。' },
            { t: '私有 Anvil 链广播真实 ERC-20 转账', d: '免钱包一键触发 MockERC20 转账并推进确认区块。' },
            { t: 'SSE 实时跳绿 + HMAC-SHA256 自动验签', d: '收银台毫秒级感知确认，内置接收器展示签名验证结果。' },
          ]
        : [
            { t: 'Collision-Free Amount Fingerprint', d: 'Appends a 4-decimal suffix locked by a partial unique SQLite index.' },
            { t: 'Real ERC-20 Transfer on Private Anvil', d: '1-click walletless MockERC20 transfer & block mining via sandbox proxy.' },
            { t: 'Real-Time SSE + HMAC-SHA256 Verification', d: 'Checkout turns Paid via SSE and verifies the signed webhook live.' },
          ],
    },
    reorg: {
      key: '2',
      title: isZh ? '防分叉 Reorg 回滚演练' : 'Chain Reorg Protection Drill',
      cta: function (amt) {
        return isZh ? '🔄 启动真实沙盒：演练 $' + amt + ' 链重组回滚 →' : '🔄 Launch Live Sandbox: $' + amt + ' Reorg Drill →';
      },
      fpTail: '82',
      steps: isZh
        ? [
            { t: '发起 1-Block 入账进入 Confirming', d: '交易上链但未达安全确认数，网关锁定不放行。' },
            { t: '执行真实 evm_revert 触发分叉回滚', d: '一键回滚 Anvil 区块，模拟主链重组导致交易失效。' },
            { t: '扫块引擎检测并安全回退订单状态', d: '订单回退等待重新确认，彻底杜绝双花假单风险。' },
          ]
        : [
            { t: 'Send 1-Block Transfer into Confirming', d: 'Transaction is mined but below confirmation threshold; order stays locked.' },
            { t: 'Trigger Real evm_revert Chain Reorg', d: 'Reverts the Anvil block to simulate a real chain reorganization.' },
            { t: 'Scanner Detects & Rolls Back Safely', d: 'Order reverts cleanly instead of firing a false-positive webhook.' },
          ],
    },
    orphan: {
      key: '3',
      title: isZh ? '交易所少付 1U 孤儿补单' : 'Underpay Orphan Recovery',
      cta: function (amt) {
        return isZh ? '⚠️ 启动真实沙盒：演练 $' + amt + ' 少付补单 →' : '⚠️ Launch Live Sandbox: $' + amt + ' Orphan Recovery →';
      },
      fpTail: '95',
      steps: isZh
        ? [
            { t: '模拟交易所提币扣费导致少付', d: '发送低于应付金额的链上转账，触发金额不匹配。' },
            { t: '自动捕获至 Orphan 孤儿交易台账', d: '资金绝不丢失，完整记录链上哈希与实到金额。' },
            { t: '只读后台一键绑定补单并补发回调', d: '在沙盒管理后台核实后一键绑定目标订单完成履约。' },
          ]
        : [
            { t: 'Simulate Exchange Fee Underpayment', d: 'Broadcasts a transfer below expected amount to trigger mismatch.' },
            { t: 'Captured in Orphan Transaction Ledger', d: 'Zero fund loss: tx hash and received amount are recorded automatically.' },
            { t: '1-Click Recovery in Read-Only Admin', d: 'Bind the orphan tx to the target order and dispatch webhook.' },
          ],
    },
    easypay: {
      key: '4',
      title: isZh ? 'EasyPay 易支付零改动跳转' : 'EasyPay Drop-in Redirect',
      cta: function (amt) {
        return isZh ? '🔌 启动真实沙盒：体验 $' + amt + ' EasyPay 跳转 →' : '🔌 Launch Live Sandbox: $' + amt + ' EasyPay Redirect →';
      },
      fpTail: '04',
      steps: isZh
        ? [
            { t: '生成 /easypay/submit.php 签名跳转', d: '原生兼容独角数卡、V2Board、XBoard 等发卡与面板系统。' },
            { t: '在托管收银台完成链上模拟支付', d: '无需改造业务代码，复用同一套多链非托管收银台。' },
            { t: 'MD5 签名回调验签 + 同步跳转回商户页', d: '完整验证异步通知与同步回跳闭环。' },
          ]
        : [
            { t: 'Signed /easypay/submit.php Redirect', d: 'Drop-in compatibility for card shops, V2Board, and XBoard.' },
            { t: 'Pay on Hosted Non-Custodial Checkout', d: 'Zero business code changes required to accept stablecoins.' },
            { t: 'MD5 Callback Verification & Return Redirect', d: 'Verifies both async notify and synchronous return URL.' },
          ],
    },
  };

  var params = new URLSearchParams(window.location.search);
  var initIntent = params.get('intent');
  var state = {
    intent: SCENARIOS[initIntent] ? initIntent : 'standard',
    amount: /^\d+(\.\d{1,2})?$/.test(params.get('amount') || '') ? params.get('amount') : '19.90',
  };

  var intentBtns = root.querySelectorAll('[data-intent]');
  var amtBtns = root.querySelectorAll('[data-amount]');
  var amtInput = document.getElementById('demo-custom-amount');
  var launchBtn = document.getElementById('demo-launch-btn');
  var fpBaseEl = document.getElementById('demo-fp-base');
  var fpTailEl = document.getElementById('demo-fp-tail');
  var stepsEl = document.getElementById('demo-steps-list');
  var statusPill = document.getElementById('demo-sandbox-status');
  var statusText = document.getElementById('demo-sandbox-status-text');
  var fallbackAlert = document.getElementById('demo-fallback-alert');

  // Undo Toast
  var toastEl = document.getElementById('demo-toast');
  var toastMsg = document.getElementById('demo-toast-msg');
  var toastUndoBtn = document.getElementById('demo-toast-undo');
  var undoTimer = null;
  var lastUndoFn = null;

  function showToast(message, undoFn) {
    if (!toastEl || !toastMsg) return;
    lastUndoFn = typeof undoFn === 'function' ? undoFn : null;
    toastMsg.textContent = message;
    if (toastUndoBtn) {
      toastUndoBtn.hidden = !lastUndoFn;
    }
    toastEl.classList.add('show');
    if (undoTimer) clearTimeout(undoTimer);
    undoTimer = setTimeout(function () {
      toastEl.classList.remove('show');
      lastUndoFn = null;
    }, 5500);
  }

  if (toastUndoBtn) {
    toastUndoBtn.addEventListener('click', function () {
      if (lastUndoFn) {
        var fn = lastUndoFn;
        lastUndoFn = null;
        toastEl.classList.remove('show');
        fn();
      }
    });
  }

  function buildSandboxUrl(targetIntent) {
    var q = new URLSearchParams();
    q.set('intent', targetIntent || state.intent);
    q.set('amount', state.amount);
    q.set('lang', lang);
    return SANDBOX_ORIGIN + '/?' + q.toString();
  }

  function render() {
    var sc = SCENARIOS[state.intent];
    intentBtns.forEach(function (btn) {
      btn.setAttribute('aria-checked', btn.getAttribute('data-intent') === state.intent ? 'true' : 'false');
    });
    amtBtns.forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-amount') === state.amount);
    });
    if (launchBtn) {
      launchBtn.textContent = sc.cta(state.amount);
      launchBtn.href = buildSandboxUrl(state.intent);
    }
    if (fpBaseEl && fpTailEl) {
      var parsedAmt = Number(state.amount);
      var baseStr = (isFinite(parsedAmt) && parsedAmt > 0 ? parsedAmt : 19.9).toFixed(2);
      fpBaseEl.textContent = baseStr;
      fpTailEl.textContent = sc.fpTail;
    }
    if (stepsEl) {
      stepsEl.innerHTML = sc.steps
        .map(function (s, i) {
          return (
            '<li><span class="demo-step-badge">' +
            (i + 1) +
            '</span><div><strong>' +
            s.t +
            '</strong><span>' +
            s.d +
            '</span></div></li>'
          );
        })
        .join('');
    }
    // Context-aware URL sync
    var nextParams = new URLSearchParams(window.location.search);
    nextParams.set('intent', state.intent);
    nextParams.set('amount', state.amount);
    window.history.replaceState(null, '', window.location.pathname + '?' + nextParams.toString());
  }

  function setIntent(next, withUndo) {
    if (!SCENARIOS[next] || next === state.intent) return;
    var prev = state.intent;
    state.intent = next;
    render();
    if (withUndo) {
      showToast(
        (isZh ? '已切换至：' : 'Switched to: ') + SCENARIOS[next].title,
        function () {
          state.intent = prev;
          render();
        }
      );
    }
  }

  function setAmount(next, withUndo) {
    if (next === state.amount) return;
    var prev = state.amount;
    state.amount = next;
    render();
    if (withUndo) {
      showToast(
        (isZh ? '订单金额已改为 $' : 'Order amount set to $') + next,
        function () {
          state.amount = prev;
          render();
        }
      );
    }
  }

  intentBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      setIntent(btn.getAttribute('data-intent'), true);
    });
  });

  amtBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (amtInput) amtInput.value = '';
      setAmount(btn.getAttribute('data-amount'), true);
    });
  });

  if (amtInput) {
    amtInput.addEventListener('input', function () {
      var v = amtInput.value.replace(/[^\d.]/g, '');
      amtInput.value = v;
      if (/^\d+(\.\d{1,2})?$/.test(v) && Number(v) > 0 && Number(v) <= 10000) {
        state.amount = v;
        render();
      }
    });
    amtInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        window.open(buildSandboxUrl(state.intent), '_blank', 'noopener');
      }
    });
  }

  // Lightweight non-blocking sandbox reachability probe (no-cors avoids console CORS noise)
  function probeSandbox() {
    if (!statusPill || !statusText || typeof fetch !== 'function') return;
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, 3500) : null;
    fetch(SANDBOX_ORIGIN + '/api/demo/runtime', {
      mode: 'no-cors',
      cache: 'no-store',
      signal: controller ? controller.signal : undefined,
    })
      .then(function () {
        if (timer) clearTimeout(timer);
        statusPill.classList.remove('offline');
        statusPill.classList.add('online');
        statusText.textContent = isZh
          ? '真实 Anvil 沙盒在线 · 每 6 小时自动重置'
          : 'Live Anvil Sandbox Online · Resets every 6h';
        if (fallbackAlert) fallbackAlert.hidden = true;
      })
      .catch(function () {
        if (timer) clearTimeout(timer);
        statusPill.classList.remove('online');
        statusPill.classList.add('offline');
        statusText.textContent = isZh
          ? '公共沙盒正在重置或当前网络受限'
          : 'Public sandbox resetting or unreachable';
        if (fallbackAlert) fallbackAlert.hidden = false;
      });
  }

  // Command Palette (Cmd/Ctrl+K or /)
  var palette = document.getElementById('demo-palette');
  var paletteInput = document.getElementById('demo-palette-input');
  var paletteList = document.getElementById('demo-palette-list');
  var paletteOpenBtn = document.getElementById('demo-open-palette');
  var activeIdx = 0;

  var COMMANDS = [
    {
      label: SCENARIOS.standard.title,
      sub: isZh ? '打开真实沙盒体验标准多链收款' : 'Open live sandbox for standard flow',
      kbd: '1',
      run: function () { window.open(buildSandboxUrl('standard'), '_blank', 'noopener'); },
    },
    {
      label: SCENARIOS.reorg.title,
      sub: isZh ? '打开真实沙盒演练 evm_revert 链重组回滚' : 'Open live sandbox for real evm_revert reorg drill',
      kbd: '2',
      run: function () { window.open(buildSandboxUrl('reorg'), '_blank', 'noopener'); },
    },
    {
      label: SCENARIOS.orphan.title,
      sub: isZh ? '打开真实沙盒模拟少付并体验孤儿补单' : 'Open live sandbox for underpay orphan recovery',
      kbd: '3',
      run: function () { window.open(buildSandboxUrl('orphan'), '_blank', 'noopener'); },
    },
    {
      label: SCENARIOS.easypay.title,
      sub: isZh ? '打开真实沙盒体验 /easypay/submit.php 跳转' : 'Open live sandbox for EasyPay redirect',
      kbd: '4',
      run: function () { window.open(buildSandboxUrl('easypay'), '_blank', 'noopener'); },
    },
    {
      label: isZh ? '复制本地 Docker Anvil 沙盒启动命令' : 'Copy Local Docker Anvil Sandbox Command',
      sub: 'docker compose -f docker-compose.test.yml up dev',
      kbd: 'D',
      run: function () {
        var cmd = 'git clone https://github.com/openpaygate/openpaygate.git && cd openpaygate && docker compose -f docker-compose.test.yml up dev';
        if (navigator.clipboard) {
          navigator.clipboard.writeText(cmd);
          showToast(isZh ? '已复制本地 Docker 沙盒启动命令' : 'Copied local Docker sandbox command', null);
        }
      },
    },
  ];

  function renderPalette(q) {
    if (!paletteList) return;
    var query = (q || '').trim().toLowerCase();
    var filtered = COMMANDS.filter(function (c) {
      return !query || (c.label + ' ' + c.sub).toLowerCase().indexOf(query) !== -1;
    });
    if (activeIdx >= filtered.length) activeIdx = 0;
    paletteList.innerHTML = filtered
      .map(function (c, i) {
        return (
          '<button type="button" class="demo-palette-item' +
          (i === activeIdx ? ' active' : '') +
          '" data-cmd-idx="' +
          i +
          '"><span><strong>' +
          c.label +
          '</strong><small>' +
          c.sub +
          '</small></span><kbd class="demo-kbd">' +
          c.kbd +
          '</kbd></button>'
        );
      })
      .join('');
    paletteList.querySelectorAll('[data-cmd-idx]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var idx = Number(btn.getAttribute('data-cmd-idx'));
        closePalette();
        if (filtered[idx]) filtered[idx].run();
      });
    });
    paletteList._filtered = filtered;
  }

  function openPalette() {
    if (!palette) return;
    palette.classList.add('open');
    palette.setAttribute('aria-hidden', 'false');
    activeIdx = 0;
    if (paletteInput) {
      paletteInput.value = '';
      renderPalette('');
      setTimeout(function () { paletteInput.focus(); }, 10);
    }
  }

  function closePalette() {
    if (!palette) return;
    palette.classList.remove('open');
    palette.setAttribute('aria-hidden', 'true');
  }

  if (paletteOpenBtn) paletteOpenBtn.addEventListener('click', openPalette);
  if (palette) {
    palette.addEventListener('click', function (e) {
      if (e.target === palette) closePalette();
    });
  }
  if (paletteInput) {
    paletteInput.addEventListener('input', function () {
      activeIdx = 0;
      renderPalette(paletteInput.value);
    });
    paletteInput.addEventListener('keydown', function (e) {
      var list = (paletteList && paletteList._filtered) || [];
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        activeIdx = list.length ? (activeIdx + 1) % list.length : 0;
        renderPalette(paletteInput.value);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        activeIdx = list.length ? (activeIdx - 1 + list.length) % list.length : 0;
        renderPalette(paletteInput.value);
      } else if (e.key === 'Enter' && list[activeIdx]) {
        e.preventDefault();
        closePalette();
        list[activeIdx].run();
      } else if (e.key === 'Escape') {
        closePalette();
      }
    });
  }

  document.addEventListener('keydown', function (e) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (palette && palette.classList.contains('open')) closePalette();
      else openPalette();
      return;
    }
    var tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || (palette && palette.classList.contains('open'))) return;
    if (e.key === '/') {
      e.preventDefault();
      openPalette();
    } else if (e.key === '1') {
      setIntent('standard', true);
    } else if (e.key === '2') {
      setIntent('reorg', true);
    } else if (e.key === '3') {
      setIntent('orphan', true);
    } else if (e.key === '4') {
      setIntent('easypay', true);
    } else if (e.key.toLowerCase() === 'z' && lastUndoFn) {
      e.preventDefault();
      var fn = lastUndoFn;
      lastUndoFn = null;
      toastEl.classList.remove('show');
      fn();
    }
  });

  var PRESET_AMOUNTS = ['9.90', '19.90', '49.90', '99.00'];
  if (amtInput && PRESET_AMOUNTS.indexOf(state.amount) === -1) {
    amtInput.value = state.amount;
  }

  render();
  probeSandbox();
})();
