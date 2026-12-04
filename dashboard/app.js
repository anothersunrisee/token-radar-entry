/* Token Radar — renders window.BOARD_DATA. No network, no framework.
   Sorting, filters and detail view; deep links via location.hash:
   #detail=<slug>  #q=<text>  #chain=<name>  #category=<name> */
(function () {
  'use strict';
  var DATA = window.BOARD_DATA || { as_of: '', rows: [], stats: {} };
  var ROWS = DATA.rows || [];
  var AS_OF = DATA.as_of || '';

  /* Category base — the same per-category TVL multiples as lib/model.ts.
     Fee-earning, capital-heavy businesses score above 1.0; thin-margin or
     pass-through businesses below it; anything unlisted scores 1.0. */
  var CATEGORY_BASE = {
    'Lending': 1.2, 'RWA': 1.2, 'CDP': 1.15, 'CDP Manager': 1.1,
    'Collateral Management': 1.1, 'Collateral Markets': 1.1, 'Yield': 1.1,
    'Yield Aggregator': 1.1, 'Liquid Staking': 1.15, 'Liquid Restaking': 1.15,
    'Restaking': 1.1, 'Restaked BTC': 1.05, 'Staking Pool': 1.05,
    'Dexs': 1.0, 'Derivatives': 1.05, 'Options': 1.0, 'Options Vault': 1.0,
    'Synthetics': 1.0, 'Interest Rate Derivatives': 1.0, 'Basis Trading': 1.0,
    'Leveraged Farming': 0.95, 'Farm': 0.95, 'Liquidity Manager': 1.0,
    'Onchain Capital Allocator': 1.1, 'Risk Curators': 1.05, 'Launchpad': 1.1,
    'Prediction Market': 1.05, 'NFT Marketplace': 0.9, 'Insurance': 1.05,
    'Indexes': 1.0, 'Payments': 0.95, 'Crypto Card Issuer': 0.9,
    'Stablecoin Issuer': 0.9, 'Algo-Stables': 0.85,
    'Dual-Token Stablecoin': 0.85, 'Stablecoin Wrapper': 0.8,
    'Anchor BTC': 0.9, 'Decentralized BTC': 0.9, 'Governance Incentives': 0.9,
    'Token Locker': 0.9, 'Reserve Currency': 0.9,
    'Uncollateralized Lending': 1.0, 'CeDeFi': 0.85, 'Chain': 0.8,
    'DOR': 0.9, 'OTC Marketplace': 0.85, 'Privacy': 0.95,
    'AI Agents': 1.0, 'Decentralized AI': 1.0, 'Bridge': 0.7,
    'Canonical Bridge': 0.7, 'Cross Chain Bridge': 0.7, 'CEX': 0.75
  };
  var DEFAULT_BASE = 1.0;

  function categoryBase(cat) {
    return cat === null || cat === undefined ? DEFAULT_BASE : (CATEGORY_BASE[cat] || DEFAULT_BASE);
  }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function daysSince(listedAt) {
    if (!listedAt) return null;
    var ms = Date.parse(AS_OF + 'T00:00:00Z') - Date.parse(listedAt + 'T00:00:00Z');
    if (isNaN(ms)) return null;
    return Math.max(0, Math.floor(ms / 86400000));
  }
  function growthFactor(ch) {
    if (ch === null || ch === undefined || isNaN(ch)) return 1.0;
    return 1 + clamp(ch / 100, -0.3, 0.5);
  }
  function ageFactor(days) {
    if (days === null) return 1.0;
    return 1 + 0.4 * Math.min(1, Math.log(1 + days) / Math.log(1096));
  }
  /* Recompute the model value from the snapshot figures, so the detail view
     can show every input instead of just quoting the board number. */
  function modelValue(row) {
    var m = categoryBase(row.category) * growthFactor(row.change_7d) *
      ageFactor(daysSince(row.listed_at));
    return { mult: m, value: Math.round(row.tvl_usd * m) };
  }

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function money(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + n;
  }
  function moneyFull(n) { return '$' + Number(n).toLocaleString('en-US'); }
  function pct(ch) {
    if (ch === null || ch === undefined) return '<span class="flat">n/a</span>';
    var cls = ch > 0 ? 'up' : (ch < 0 ? 'down' : 'flat');
    return '<span class="' + cls + '">' + (ch > 0 ? '+' : '') + ch.toFixed(2) + '%</span>';
  }
  function fmtDate(d) { return d || 'n/a'; }

  var state = { q: '', chain: '', category: '', sortKey: 'rank', sortDir: 1, detail: '' };

  var qEl = document.getElementById('q');
  var chainEl = document.getElementById('chain');
  var catEl = document.getElementById('category');
  var rowsEl = document.getElementById('rows');
  var countEl = document.getElementById('count');
  var detailEl = document.getElementById('detail');

  function fillSelect(el, values) {
    values.forEach(function (v) {
      var o = document.createElement('option');
      o.value = v; o.textContent = v;
      el.appendChild(o);
    });
  }
  var chains = [], cats = [];
  ROWS.forEach(function (r) {
    (r.chains || []).forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); });
    if (r.category && cats.indexOf(r.category) < 0) cats.push(r.category);
  });
  fillSelect(chainEl, chains.sort());
  fillSelect(catEl, cats.sort());

  /* Header stats — the separation the board is built on. */
  var st = DATA.stats || {};
  document.getElementById('stat-rows').textContent = st.rows || ROWS.length;
  document.getElementById('stat-watch').textContent = (st.watchlist_covered || 0) + ' / 40';
  document.getElementById('stat-below').textContent = st.pre_token_below_floor || 0;
  document.getElementById('stat-excluded').textContent = st.token_trading_excluded || 0;
  document.getElementById('stat-asof').textContent = AS_OF;
  document.getElementById('foot-asof').textContent = AS_OF;

  function filtered() {
    var q = state.q.trim().toLowerCase();
    return ROWS.filter(function (r) {
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.toLowerCase().indexOf(q) < 0) return false;
      if (state.chain && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (state.category && r.category !== state.category) return false;
      return true;
    });
  }
  function sorted(list) {
    var k = state.sortKey, d = state.sortDir;
    return list.slice().sort(function (a, b) {
      var av = a[k], bv = b[k];
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      if (typeof av === 'string') return d * av.localeCompare(bv);
      return d * (av - bv);
    });
  }
  function chainPills(r) {
    var list = r.chains || [];
    var shown = list.slice(0, 3).map(function (c) {
      return '<span class="pill">' + esc(c) + '</span>';
    }).join('');
    if (list.length > 3) shown += '<span class="pill">+' + (list.length - 3) + ' more</span>';
    return shown;
  }
  function renderTable() {
    var list = sorted(filtered());
    countEl.textContent = 'Showing ' + list.length + ' of ' + ROWS.length + ' protocols';
    if (!list.length) {
      rowsEl.innerHTML = '<tr><td class="empty" colspan="8">No protocols match these filters. Try clearing the search or a dropdown.</td></tr>';
      return;
    }
    rowsEl.innerHTML = list.map(function (r) {
      var sel = state.detail === r.slug ? ' class="selected"' : '';
      return '<tr data-slug="' + esc(r.slug) + '" tabindex="0"' + sel + '>' +
        '<td class="rank">' + r.rank + '</td>' +
        '<td class="name"><b>' + esc(r.name) + '</b><span>' + esc(r.slug) + '</span></td>' +
        '<td><span class="pill cat">' + esc(r.category || 'Uncategorised') + '</span></td>' +
        '<td>' + chainPills(r) + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num">' + pct(r.change_7d) + '</td>' +
        '<td class="num"><b>' + money(r.implied_value_usd) + '</b></td>' +
        '<td class="num">' + fmtDate(r.listed_at) + '</td></tr>';
    }).join('');
    document.querySelectorAll('#board thead button').forEach(function (b) {
      var k = b.getAttribute('data-sort');
      b.textContent = b.textContent.replace(/ [▲▼]$/, '');
      b.removeAttribute('aria-sort');
      if (k === state.sortKey) {
        b.textContent += state.sortDir === 1 ? ' ▲' : ' ▼';
        b.setAttribute('aria-sort', state.sortDir === 1 ? 'ascending' : 'descending');
      }
    });
  }

  function renderDetail() {
    var row = null;
    ROWS.forEach(function (r) { if (r.slug === state.detail) row = r; });
    if (!row) { detailEl.hidden = true; return; }
    var days = daysSince(row.listed_at);
    var base = categoryBase(row.category);
    var gf = growthFactor(row.change_7d);
    var af = ageFactor(days);
    var mv = modelValue(row);
    var tieNote = mv.value !== row.implied_value_usd
      ? '<p>Board value is ' + moneyFull(row.implied_value_usd) + ' — $1 lower than the raw product where a tie with the row above was broken so values strictly decrease down the board.</p>'
      : '';
    document.getElementById('detail-name').textContent = '#' + row.rank + ' — ' + row.name;
    document.getElementById('detail-body').innerHTML =
      '<dl class="kv">' +
      '<div><dt>Implied value</dt><dd>' + moneyFull(row.implied_value_usd) + '</dd></div>' +
      '<div><dt>TVL</dt><dd>' + moneyFull(row.tvl_usd) + '</dd></div>' +
      '<div><dt>7-day TVL change</dt><dd>' + (row.change_7d === null ? 'not reported' : (row.change_7d > 0 ? '+' : '') + row.change_7d.toFixed(2) + '%') + '</dd></div>' +
      '<div><dt>Category</dt><dd>' + esc(row.category || 'Uncategorised') + '</dd></div>' +
      '<div><dt>Listed since</dt><dd>' + fmtDate(row.listed_at) + (days === null ? '' : ' (' + days + ' days)') + '</dd></div>' +
      '<div><dt>Chains</dt><dd>' + (row.chains || []).length + '</dd></div>' +
      '</dl>' +
      '<h3>Value breakdown</h3>' +
      '<div class="formula"><code>implied = TVL × category base × growth × age</code><br>' +
      moneyFull(row.tvl_usd) + ' × ' + base.toFixed(2) + ' (' + esc(row.category || 'default') + ') × ' +
      gf.toFixed(4) + ' (7d ' + (row.change_7d === null ? 'unreported → 1.0000' : row.change_7d.toFixed(2) + '%, clamped −30% to +50%') + ') × ' +
      af.toFixed(4) + ' (age ' + (days === null ? 'unlisted → 1.0000' : days + ' days, log-scaled to +40% at 3 years') + ')<br>' +
      '= multiplier ' + mv.mult.toFixed(4) + ' → ' + moneyFull(mv.value) + '</div>' +
      tieNote +
      '<h3>Chains</h3><p>' + (row.chains || []).map(function (c) {
        return '<span class="pill">' + esc(c) + '</span>';
      }).join('') + '</p>' +
      '<h3>How to farm it — 6 steps</h3>' +
      '<ol>' + row.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
      '<p class="flat">This protocol records no token in the snapshot, which is why it is on the board. That is the record, not proof it has none — and no implied value here predicts a token will be issued, or when.</p>';
    detailEl.hidden = false;
  }

  function render() { renderTable(); renderDetail(); }

  /* Deep links: #detail=<slug>, #q=<text>, #chain=<name>, #category=<name>. */
  function readHash() {
    var h = location.hash.replace(/^#/, '');
    var next = { q: '', chain: '', category: '', detail: '' };
    h.split('&').forEach(function (part) {
      var kv = part.split('=');
      if (kv.length !== 2) return;
      var k = kv[0], v = decodeURIComponent(kv[1].replace(/\+/g, ' '));
      if (k === 'q') next.q = v;
      if (k === 'chain') next.chain = v;
      if (k === 'category') next.category = v;
      if (k === 'detail') next.detail = v;
    });
    return next;
  }
  function writeHash() {
    var parts = [];
    if (state.q) parts.push('q=' + encodeURIComponent(state.q));
    if (state.chain) parts.push('chain=' + encodeURIComponent(state.chain));
    if (state.category) parts.push('category=' + encodeURIComponent(state.category));
    if (state.detail) parts.push('detail=' + encodeURIComponent(state.detail));
    var h = parts.length ? '#' + parts.join('&') : '';
    if (location.hash !== h) history.replaceState(null, '', h || location.pathname);
  }
  function applyHash() {
    var n = readHash();
    state.q = n.q; state.chain = n.chain; state.category = n.category; state.detail = n.detail;
    qEl.value = n.q; chainEl.value = n.chain; catEl.value = n.category;
    render();
  }
  window.addEventListener('hashchange', applyHash);

  qEl.addEventListener('input', function () { state.q = qEl.value; renderTable(); writeHash(); });
  chainEl.addEventListener('change', function () { state.chain = chainEl.value; renderTable(); writeHash(); });
  catEl.addEventListener('change', function () { state.category = catEl.value; renderTable(); writeHash(); });
  document.getElementById('reset').addEventListener('click', function () {
    state.q = ''; state.chain = ''; state.category = ''; state.detail = '';
    qEl.value = ''; chainEl.value = ''; catEl.value = '';
    render(); writeHash();
  });
  document.querySelectorAll('#board thead button').forEach(function (b) {
    b.addEventListener('click', function () {
      var k = b.getAttribute('data-sort');
      if (state.sortKey === k) { state.sortDir = -state.sortDir; }
      else {
        state.sortKey = k;
        state.sortDir = (k === 'name' || k === 'category' || k === 'rank') ? 1 : -1;
      }
      renderTable();
    });
  });
  rowsEl.addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-slug]');
    if (!tr) return;
    state.detail = tr.getAttribute('data-slug');
    render(); writeHash();
    detailEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  rowsEl.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var tr = e.target.closest('tr[data-slug]');
    if (!tr) return;
    e.preventDefault();
    state.detail = tr.getAttribute('data-slug');
    render(); writeHash();
    detailEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  document.getElementById('detail-close').addEventListener('click', function () {
    state.detail = ''; render(); writeHash();
  });

  applyHash();
})();
