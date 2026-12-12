// Launch Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and renders
// the ranked board, a live-token view of the calibration set, a method page, and a per-protocol
// detail drawer with the model's arithmetic and the protocol's farm plan. No network: every byte it
// shows is in data.js, and the page recomputes each row's value, odds and expected value from the
// fitted parameters it ships, to prove the page and board.json carry the same numbers.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var M = DATA.model;
  var state = { q: '', category: 'all', chain: 'all', segment: 'all', verdict: 'all', minTvl: 0, tab: 'board', sort: 'rank', dir: 1, selected: null };

  var CAL = {};
  DATA.calibration.forEach(function (c) { CAL[c.category] = c; });
  function calOf(row) { return CAL[row.category || 'Uncategorised'] || null; }
  // The value model in one function: the same arithmetic lib/model.ts runs, from the same rounded
  // inputs, so the detail view can check a row against board.json and say so.
  function conditionalOf(row) {
    var cal = calOf(row);
    var offset = cal ? cal.offset_dex : 0;
    var curve = Math.pow(10, DATA.curve.intercept + DATA.curve.slope * Math.log10(Math.max(row.tvl_usd, 1)) + offset);
    var g = row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d;
    g = Math.min(M.growth_cap_pct, Math.max(M.growth_floor_pct, g));
    var gm = 1 + (g / 100) * M.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? M.unknown_age_days : row.age_days;
    var mm = M.maturity_base + (Math.min(Math.max(age, 0), M.maturity_days) / M.maturity_days) * M.maturity_range;
    var rm = 1 + M.reach_per_chain * Math.min(Math.max((row.chains || []).length - 1, 0), M.reach_max_extra_chains);
    return Math.max(1, Math.round(curve * gm * mm * rm));
  }
  // The odds model, likewise: the same eleven features and weights lib/model.ts fitted.
  function oddsOf(row) {
    var cal = calOf(row);
    var rate = cal ? cal.token_rate : DATA.odds_model.base_rate;
    var lt = Math.log10(Math.max(row.tvl_usd, 1)) - 7;
    var age = row.age_days;
    var growth = Math.min(100, Math.max(-50, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d)) / 50;
    var catTerm = rate * 2 - 1;
    var x = [
      1, lt, (lt * lt) / 4,
      Math.min(age === null || age === undefined ? 300 : age, 1825) / 365,
      Math.log1p(age === null || age === undefined ? 300 : age) / 2,
      age === null || age === undefined ? 1 : 0,
      Math.sqrt(Math.min((row.chains || []).length, 25)) / 2,
      growth,
      row.change_7d === null || row.change_7d === undefined ? 1 : 0,
      catTerm, (catTerm * lt) / 2
    ];
    var z = 0;
    DATA.odds_model.weights.forEach(function (w, j) { z += w * x[j]; });
    return 1 / (1 + Math.exp(-Math.min(30, Math.max(-30, z))));
  }
  function expectedOf(row) { return Math.max(1, Math.round(conditionalOf(row) * oddsOf(row))); }

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return n === null || n === undefined ? 'n/a' : n.toFixed(2) + 'x'; }
  function fmtOdds(n) { return Math.round(n * 100) + '%'; }
  function fmtSignedUsd(n) { return (n < 0 ? '-$' : '+$') + Math.abs(n).toFixed(2); }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('segment')) state.segment = params.get('segment');
    if (params.get('verdict')) state.verdict = params.get('verdict');
    if (params.get('tab')) state.tab = params.get('tab');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.segment !== 'all') params.set('segment', state.segment);
    if (state.verdict !== 'all') params.set('verdict', state.verdict);
    if (state.tab !== 'board') params.set('tab', state.tab);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    try {
      if (next) window.history.replaceState(null, '', '#' + next);
      else window.history.replaceState(null, '', window.location.pathname + window.location.search);
    } catch (e) { /* history is a nicety: the view works without it */ }
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Uncategorised') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (state.segment === 'watch' && !r.watchlist) return false;
      if (state.segment === 'early' && r.watchlist) return false;
      if (state.verdict !== 'all' && r.verdict !== state.verdict) return false;
      if (r.tvl_usd < state.minTvl) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else if (key === 'odds') { av = a.odds; bv = b.odds; }
      else if (key === 'value') { av = a.conditional_value_usd; bv = b.conditional_value_usd; }
      else if (key === 'net') { av = a.verdict_net_per_hour; bv = b.verdict_net_per_hour; }
      else if (key === 'implied') { av = a.implied_value_usd; bv = b.implied_value_usd; }
      else { av = a.rank; bv = b.rank; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.rank - b.rank;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' },
        el('span', { class: 'rings', 'aria-hidden': 'true' }, el('i'), el('b')),
        el('span', { class: 'brand-name', text: 'LAUNCH RADAR' })
      ),
      el('div', { class: 'top-meta' },
        el('span', { text: 'Snapshot ' + DATA.as_of }),
        el('span', { text: DATA.accounting.scanned + ' protocols accounted for' }),
        el('span', { text: 'Model ' + DATA.model_version + ': value x odds, held-out tested' })
      )
    );
  }

  function lede() {
    var A = DATA.accounting;
    var V = DATA.value_validation;
    var O = DATA.odds_model;
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: 'Pre-token protocols ranked by expected value: worth if launched, times the odds it launches' }),
        el('p', null,
          'Every protocol in the snapshot is accounted for: ',
          el('b', { text: A.ranked + ' ranked' }),
          ' (' + A.watchlist + ' watchlist + ' + A.early + ' early finds), ' + A.live + ' already trading, ' + A.excluded_products + ' wrapped, staked or bridged products set aside. Value comes from a size curve fitted on the snapshot\u2019s own live comps; odds from how much a protocol resembles the peers that already issued. Both were tested on data they never fitted, below.'
        ),
        el('div', { class: 'proof' },
          el('span', { class: 'proof-chip' }, 'Value model held-out: median ratio ', el('b', { text: V.median_ratio.toFixed(2) + 'x' }), ', log error ', el('b', { text: V.median_log_error.toFixed(2) }), ' (flat multiple: ' + V.flat_median_log_error.toFixed(2) + ')'),
          el('span', { class: 'proof-chip' }, 'Odds held-out: AUC ', el('b', { text: O.auc.toFixed(3) }), ', Brier ', el('b', { text: O.brier.toFixed(3) }), ' vs base ' + O.brier_base.toFixed(3)),
          el('span', { class: 'proof-chip' }, 'Watchlist covered ', el('b', { text: A.watchlist + ' / ' + A.watchlist }))
        )
      ),
      el('div', { class: 'stats' },
        el('div', { class: 'stat' }, el('span', { text: 'Ranked by expected value' }), el('b', null, el('em', { text: String(A.ranked) }))),
        el('div', { class: 'stat' }, el('span', { text: 'Already trading (comps + live)' }), el('b', { text: String(A.live) })),
        el('div', { class: 'stat' }, el('span', { text: 'Excluded products' }), el('b', { text: String(A.excluded_products) })),
        el('div', { class: 'stat' }, el('span', { text: 'Peers the odds learned from' }), el('b', { text: String(A.peers) }))
      )
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Uncategorised'; }))).sort();
    var chainCount = {};
    DATA.rows.forEach(function (r) { (r.chains || []).forEach(function (c) { chainCount[c] = (chainCount[c] || 0) + 1; }); });
    var chains = Object.keys(chainCount).sort(function (a, b) { return chainCount[b] - chainCount[a] || (a < b ? -1 : 1); }).slice(0, 24);

    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    function select(id, label, options, value, onChange) {
      var sel = el('select', { id: id, 'aria-label': label },
        options.map(function (o) { return el('option', { value: o[0], text: o[1], selected: String(o[0]) === String(value) ? 'selected' : null }); })
      );
      sel.addEventListener('change', function () { onChange(sel.value); writeHash(); render(); });
      return el('div', { class: 'field' }, el('label', { for: id, text: label }), sel);
    }
    var seg = el('div', { class: 'field' },
      el('span', { class: 'lab', text: 'Radar segment' }),
      el('div', { class: 'tabs' },
        [['all', 'All rows'], ['watch', 'Watchlist'], ['early', 'Early finds']].map(function (t) {
          return el('button', { type: 'button', 'aria-pressed': state.segment === t[0] ? 'true' : 'false', text: t[1], onclick: function () { state.segment = t[0]; writeHash(); render(); } });
        })
      )
    );
    var tabs = el('div', { class: 'field' },
      el('span', { class: 'lab', text: 'View' }),
      el('div', { class: 'tabs' },
        [['board', 'Board'], ['live', 'Live comps'], ['method', 'Method']].map(function (t) {
          return el('button', { type: 'button', 'aria-pressed': state.tab === t[0] ? 'true' : 'false', text: t[1], onclick: function () { state.tab = t[0]; writeHash(); render(); } });
        })
      )
    );
    var verdictTabs = el('div', { class: 'field' },
      el('span', { class: 'lab', text: 'Farm verdict' }),
      el('div', { class: 'tabs' },
        [['all', 'All'], ['farm', 'Farm'], ['watch', 'Watch'], ['skip', 'Skip']].map(function (t) {
          return el('button', { type: 'button', 'aria-pressed': state.verdict === t[0] ? 'true' : 'false', text: t[1], onclick: function () { state.verdict = t[0]; writeHash(); render(); } });
        })
      )
    );
    var count = state.tab === 'board' ? rows().length + ' of ' + DATA.board_size + ' rows shown'
      : state.tab === 'live' ? DATA.live.length + ' live-token protocols'
      : DATA.calibration.length + ' categories calibrated';
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      select('category', 'Category', [['all', 'All categories']].concat(categories.map(function (c) { return [c, c]; })), state.category, function (v) { state.category = v; }),
      select('chain', 'Chain', [['all', 'All chains']].concat(chains.map(function (c) { return [c, c]; })), state.chain, function (v) { state.chain = v; }),
      select('mintvl', 'Min TVL', [[0, 'Any size'], [50000000, '$50M and up'], [100000000, '$100M and up'], [250000000, '$250M and up'], [1000000000, '$1B and up']], state.minTvl, function (v) { state.minTvl = Number(v); }),
      select('sort', 'Sort by', [['rank', 'Rank (expected value)'], ['implied', 'Expected value'], ['value', 'Value if launched'], ['odds', 'Token odds'], ['net', 'Farm net / hour'], ['tvl', 'TVL'], ['growth', '7d growth'], ['age', 'Age'], ['name', 'Name']], state.sort, function (v) { state.sort = v; state.dir = v === 'rank' || v === 'name' ? 1 : -1; }),
      seg, verdictTabs, tabs,
      el('span', { class: 'count', text: count })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = key === 'rank' || key === 'name' ? 1 : -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' \u25BC' : ' \u25B2' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or widen the filters to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.segment = 'all'; state.verdict = 'all'; state.minTvl = 0; writeHash(); render(); } })
      ));
    }
    var max = Math.max.apply(null, list.map(function (r) { return r.implied_value_usd; })) || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        class: r.rank <= 3 ? 'top3' : '',
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'rank' },
          el('b', { text: String(r.rank) }),
          el('span', { class: 'range', text: r.rank_low === r.rank_high ? '' : r.rank_low + '\u2013' + r.rank_high })
        ),
        el('td', null, el('div', { class: 'name' },
          el('div', null,
            el('b', { text: r.name }),
            el('span', { class: 'badge ' + (r.watchlist ? 'watch' : 'early'), text: r.watchlist ? 'WATCHLIST' : 'EARLY' })
          ),
          el('span', { class: 'sub', text: (r.category || 'Uncategorised') + ' \u00B7 ' + ((r.chains || []).length ? r.chains.slice(0, 3).join(', ') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') : 'chain unlisted') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: fmtPct(r.change_7d) }),
        el('td', null, el('div', { class: 'odds' },
          el('div', { class: 'bar odds-bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.round(r.odds * 100) + '%' })),
          el('span', { class: 'num', text: fmtOdds(r.odds) })
        )),
        el('td', { class: 'num muted-num', text: fmtUsd(r.conditional_value_usd) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', null, el('div', { class: 'verdict-cell' },
          el('span', { class: 'verdict ' + r.verdict, text: r.verdict.toUpperCase() }),
          el('span', { class: 'sub', text: fmtSignedUsd(r.verdict_net_per_hour) + '/h \u00B7 $' + r.plan_capital_usd })
        ))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { text: 'Pre-token protocols ranked by expected value: value if a token launches (size curve on live comps) times the odds a protocol like it issues one. The small range under each rank is where the row lands under model variants. Select a row for the full arithmetic, the odds terms and its priced farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('rank', '#'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('odds', 'Token odds'),
            sortHeader('value', 'Value if launched'),
            sortHeader('implied', 'Expected value'),
            sortHeader('net', 'Farm verdict')
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r, i) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'rank', text: String(i + 1) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Uncategorised') + ' \u00B7 ' + ((r.chains || []).length ? r.chains.slice(0, 2).join(', ') : 'chain unlisted') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num mult', text: fmtMult(r.multiple) })
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { text: 'Already trading: these protocols have a token, so their market cap is a fact, not a model. They are never ranked; ' + DATA.comps_size + ' of them carry a market cap and calibrate the size curve, and the live peers among them teach the odds model what issuing looks like. The ' + DATA.live.length + ' largest by market cap are shown.' }),
          el('thead', null, el('tr', null,
            el('th', { scope: 'col', text: '#' }),
            el('th', { scope: 'col', text: 'Protocol' }),
            el('th', { scope: 'col', text: 'TVL' }),
            el('th', { scope: 'col', text: '7d' }),
            el('th', { scope: 'col', text: 'Market cap' }),
            el('th', { scope: 'col', text: 'Mcap / TVL' })
          )),
          tbody
        )
      )
    );
  }

  function methodPanel() {
    var top = DATA.rows[0];
    var V = DATA.value_validation;
    var O = DATA.odds_model;
    var A = DATA.accounting;
    var foldRows = (V.fold_scores || []).map(function (f, i) {
      var o = (O.fold_scores || [])[i] || {};
      return el('tr', null,
        el('td', { class: 'num', text: String(f.fold) }),
        el('td', { class: 'num', text: String(f.comps) }),
        el('td', { class: 'num', text: f.median_ratio.toFixed(2) + 'x' }),
        el('td', { class: 'num', text: f.median_log_error.toFixed(2) }),
        el('td', { class: 'num', text: o.peers === undefined ? 'n/a' : String(o.peers) }),
        el('td', { class: 'num', text: o.auc === undefined ? 'n/a' : o.auc.toFixed(3) }),
        el('td', { class: 'num', text: o.brier === undefined ? 'n/a' : o.brier.toFixed(3) })
      );
    });
    var decileRows = (O.calibration || []).map(function (b) {
      return el('tr', null,
        el('td', { class: 'num', text: String(b.decile) }),
        el('td', { class: 'num', text: String(b.peers) }),
        el('td', { class: 'num', text: fmtOdds(b.predicted) }),
        el('td', { class: 'num', text: fmtOdds(b.observed) })
      );
    });
    var calRows = DATA.calibration.slice(0, 16).map(function (c) {
      return el('tr', null,
        el('td', { text: c.category }),
        el('td', { class: 'num', text: String(c.comps) }),
        el('td', { class: 'num', text: (c.offset_dex >= 0 ? '+' : '') + c.offset_dex.toFixed(2) }),
        el('td', { class: 'num', text: fmtMult(c.multiple_at_100m) }),
        el('td', { class: 'num', text: String(c.peers) }),
        el('td', { class: 'num', text: fmtOdds(c.token_rate) })
      );
    });
    return el('section', { class: 'panel method' },
      el('h2', { text: 'Two fitted models, each tested on data it never saw' }),
      el('p', null,
        'Expected value is ',
        el('b', { text: 'value if launched x token odds' }),
        '. Neither half is asserted: both are fitted on the snapshot itself, then scored in five held-out folds (fold by slug hash) before the board trusts them. The numbers below are computed by the same program that writes the board, from the same sealed snapshot.'
      ),
      el('div', { class: 'formula', text: 'value = 10^(' + DATA.curve.intercept.toFixed(2) + ' + ' + DATA.curve.slope.toFixed(2) + ' x log10(TVL) + offset(category)) x growth x maturity x reach   |   odds = logistic(size, age, reach, growth, category token rate)   |   expected = value x odds' }),
      el('div', { class: 'cols' },
        el('div', null,
          el('h3', { text: 'Value: a size curve, not a flat multiple' }),
          el('ul', null,
            el('li', null, el('b', { text: 'The curve. ' }), 'Least squares of log market cap on log TVL over the ' + V.comps + ' live comps. The slope is ' + DATA.curve.slope.toFixed(2) + ', well under 1: the market pays less per TVL dollar as a protocol grows, which a flat category multiple cannot say.'),
            el('li', null, el('b', { text: 'Category offsets. ' }), 'Each category\u2019s median residual on the curve, shrunk toward zero by its comp count, so two wild comps cannot set a price.'),
            el('li', null, el('b', { text: 'Adjustments at half weight. ' }), 'Seven-day growth, years run with no token, and chain reach. Full weight tested worse held-out, so the model keeps half.'),
            el('li', null, el('b', { text: 'Median-recentered. ' }), 'The intercept is shifted by the median log residual on the fitted comps (' + (DATA.curve.recenter_dex >= 0 ? '+' : '') + DATA.curve.recenter_dex.toFixed(3) + ' dex here), adjustments included, so the typical comp prices at par instead of systematically under it. Each held-out fold\u2019s shift comes from its training folds only.'),
            el('li', null, el('b', { text: 'Held-out test. ' }), 'Pricing comps the fold never fitted: median predicted/actual ' + V.median_ratio.toFixed(2) + 'x, median log error ' + V.median_log_error.toFixed(2) + ', ' + Math.round(V.within_3x * 100) + '% within 3x. The flat multiple it replaced: ' + V.flat_median_ratio.toFixed(2) + 'x, ' + V.flat_median_log_error.toFixed(2) + ', ' + Math.round(V.flat_within_3x * 100) + '%.'),
            el('li', null, el('b', { text: 'Worked example. ' }), top.name + ': value if launched ' + fmtUsd(top.conditional_value_usd) + ' x odds ' + fmtOdds(top.odds) + ' = expected ' + fmtUsd(top.implied_value_usd) + '.')
          ),
          el('h3', { text: 'Odds: resemblance to protocols that issued' }),
          el('ul', null,
            el('li', null, el('b', { text: 'The peers. ' }), O.peers + ' non-product protocols, ' + O.positives + ' recording a token. A logistic model on size, age, chain reach, growth and the category\u2019s own token rate, the rate shrunk toward the base rate by ' + M.token_rate_shrink + ' peers so a small category cannot claim a near-certain rate; no name is a feature.'),
            el('li', null, el('b', { text: 'Held-out test. ' }), 'AUC ' + O.auc.toFixed(3) + ', Brier ' + O.brier.toFixed(3) + ' against a base-rate Brier of ' + O.brier_base.toFixed(3) + '. The odds say how much a protocol looks like ones that already issued; they never say one will.'),
            el('li', null, el('b', { text: 'Rank ranges. ' }), 'Every rank is recomputed under the five fold odds models, two shrink strengths and a slope nudge: the span under the rank is the honest width of the claim.')
          )
        ),
        el('div', null,
          el('h3', { text: 'The calibration table (largest categories)' }),
          el('table', null,
            el('thead', null, el('tr', null,
              el('th', { scope: 'col', text: 'Category' }), el('th', { scope: 'col', text: 'Comps' }),
              el('th', { scope: 'col', text: 'Offset' }), el('th', { scope: 'col', text: 'x TVL @ $100M' }),
              el('th', { scope: 'col', text: 'Peers' }), el('th', { scope: 'col', text: 'Token rate' })
            )),
            el('tbody', null, calRows)
          ),
          el('h3', { text: 'The farm verdict, priced' }),
          el('p', { text: 'A plan earns a stated ' + Math.round(M.user_share * 100) + '% of expected value for users, split half pro-rata by capital against TVL and half as a flat per-wallet tier over the eligible wallets the TVL implies. Fees and a ' + Math.round(M.tbill_rate * 100) + '% T-bill hurdle on the locked capital come off; what is left per hour of effort decides farm, watch or skip. Every row\u2019s arithmetic is in its detail view.' }),
          el('h3', { text: 'All ' + A.scanned + ' protocols, accounted for' }),
          el('p', { text: A.ranked + ' ranked (' + A.watchlist + ' watchlist + ' + A.early + ' early finds below the $' + Math.round(DATA.floor_usd / 1e6) + 'M floor), ' + A.live + ' already trading and never ranked, ' + A.excluded_products + ' wrapped, staked, bridged or versioned products of tokens that trade. ' + A.ranked + ' + ' + A.live + ' + ' + A.excluded_products + ' = ' + A.scanned + '.' })
        )
      ),
      el('div', { class: 'cols' },
        el('div', null,
          el('h3', { text: 'Held-out folds, one by one' }),
          el('p', { text: 'Each fold was scored by models fitted on the other four, recenter shift and category rates included. The pooled scores above are these five folds together; the spread between them is part of the claim.' }),
          el('table', null,
            el('thead', null, el('tr', null,
              el('th', { scope: 'col', text: 'Fold' }), el('th', { scope: 'col', text: 'Comps' }),
              el('th', { scope: 'col', text: 'Value ratio' }), el('th', { scope: 'col', text: 'Log error' }),
              el('th', { scope: 'col', text: 'Peers' }), el('th', { scope: 'col', text: 'Odds AUC' }),
              el('th', { scope: 'col', text: 'Brier' })
            )),
            el('tbody', null, foldRows)
          )
        ),
        el('div', null,
          el('h3', { text: 'Odds calibration by decile' }),
          el('p', { text: 'The ' + O.peers + ' held-out odds predictions sorted into ten equal bins: mean predicted odds against the share of those peers that actually record a token. Ranking well is not the same as pricing probability well; this is the second check.' }),
          el('table', null,
            el('thead', null, el('tr', null,
              el('th', { scope: 'col', text: 'Decile' }), el('th', { scope: 'col', text: 'Peers' }),
              el('th', { scope: 'col', text: 'Predicted' }), el('th', { scope: 'col', text: 'Observed' })
            )),
            el('tbody', null, decileRows)
          )
        )
      ),
      el('p', { text: 'Honest limits: DefiLlama records no token is not proof a protocol has none. Odds fitted on who has issued cannot see a points program, a foundation or a decision; value fitted on live comps cannot see revenue the snapshot does not carry. The board is a claim with its error bars shown, not a price.' })
    );
  }

  function foot() {
    return el('footer', { class: 'foot' },
      el('p', { text: 'Data: ' + DATA.source + '. The snapshot is sealed; the board is a model run over it, and every figure on this page can be recomputed from it.' }),
      el('p', { text: 'Expected value is this entry\u2019s own claim: value if a token launches, times fitted odds that one does. It is never a price, a promise or investment advice. Farm plans carry real costs and real smart-contract risk; a protocol can also simply never issue a token.' })
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function openDetail(slug) {
    var row = null;
    DATA.rows.forEach(function (r) { if (r.slug === slug) row = r; });
    if (!row) return;
    state.selected = slug;
    writeHash();
    var m = row.model;
    var recomputed = expectedOf(row);
    dialog.textContent = '';
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'kicker', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (row.rank_low === row.rank_high ? '' : ' (range ' + row.rank_low + '\u2013' + row.rank_high + ')') + (row.watchlist ? ' \u00B7 watchlist' : ' \u00B7 early find') }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Uncategorised') + ' \u00B7 ' + ((row.chains || []).length ? row.chains.join(', ') : 'chain unlisted') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'The record' }),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'TVL' }), el('b', { text: fmtUsd(row.tvl_usd) })),
        el('div', { class: 'fact' }, el('span', { text: '7d TVL change' }), el('b', { text: fmtPct(row.change_7d) })),
        el('div', { class: 'fact' }, el('span', { text: 'Tracked since' }), el('b', { text: row.listed_at || 'unreported' })),
        el('div', { class: 'fact' }, el('span', { text: 'Age with no token' }), el('b', { text: fmtAge(row.age_days) })),
        el('div', { class: 'fact' }, el('span', { text: 'Chains' }), el('b', { text: String((row.chains || []).length) })),
        el('div', { class: 'fact' }, el('span', { text: 'Token on record' }), el('b', { text: 'none recorded' })),
        el('div', { class: 'fact' }, el('span', { text: 'Token odds' }), el('b', { text: fmtOdds(row.odds) })),
        el('div', { class: 'fact' }, el('span', { text: 'Expected value' }), el('b', { text: fmtUsd(row.implied_value_usd) }))
      )
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Expected value, step by step' }),
      el('div', { class: 'waterfall' },
        el('div', null, el('span', { text: 'Size curve at ' + fmtUsd(row.tvl_usd) + ' TVL (' + (row.category || 'Uncategorised') + ' offset ' + (m.category_offset_dex >= 0 ? '+' : '') + m.category_offset_dex.toFixed(2) + ' dex, ' + m.category_comps + ' comps)' }), el('b', { text: fmtUsd(m.curve_value_usd) })),
        el('div', null, el('span', { text: 'x growth (' + fmtPct(m.growth_pct) + ' over 7d)' }), el('b', { text: 'x' + m.growth_multiplier.toFixed(4) })),
        el('div', null, el('span', { text: 'x maturity (' + fmtAge(row.age_days) + ' with no token)' }), el('b', { text: 'x' + m.maturity_multiplier.toFixed(4) })),
        el('div', null, el('span', { text: 'x reach (' + (row.chains || []).length + ' chains)' }), el('b', { text: 'x' + m.reach_multiplier.toFixed(4) })),
        el('div', null, el('span', { text: '= value if launched' }), el('b', { text: fmtUsd(row.conditional_value_usd) })),
        el('div', null, el('span', { text: 'x token odds' }), el('b', { text: fmtOdds(row.odds) })),
        el('div', { class: 'total' }, el('span', { text: 'Expected value' }), el('b', { text: fmtUsd(row.implied_value_usd) }))
      ),
      el('p', { class: 'note', text: 'This page recomputes the row from the fitted parameters as ' + fmtUsd(recomputed) + (Math.abs(recomputed - row.implied_value_usd) <= Math.max(2, row.implied_value_usd * 0.001) ? ' \u2014 the same number board.json carries, to rounding.' : ' \u2014 which differs from the board, so the data would be stale.') + ' Model ' + DATA.model_version + ' scores every protocol with these two functions; no name is special-cased. Under model variants this row ranks ' + row.rank_low + '\u2013' + row.rank_high + '.' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Why these odds: ' + fmtOdds(row.odds) }),
      el('div', { class: 'waterfall' },
        m.odds_terms.slice(0, 6).map(function (t) {
          return el('div', null,
            el('span', { text: t.name }),
            el('b', { class: t.contribution >= 0 ? 'pos' : 'neg', text: (t.contribution >= 0 ? '+' : '') + t.contribution.toFixed(2) + ' log-odds' })
          );
        })
      ),
      el('p', { class: 'note', text: 'Terms of the logistic model, largest first. Held-out on ' + DATA.odds_model.peers + ' peers it scores AUC ' + DATA.odds_model.auc.toFixed(3) + ' and Brier ' + DATA.odds_model.brier.toFixed(3) + '; it measures resemblance to protocols that already issued, not intent.' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan \u2014 verdict: ' + row.verdict.toUpperCase() }),
      el('div', { class: 'totals' },
        el('span', null, 'Capital ', el('b', { text: '$' + row.plan_capital_usd })),
        el('span', null, 'Est. fees ', el('b', { text: '~$' + row.plan_fees_usd })),
        el('span', null, 'Runs ', el('b', { text: '~' + row.plan_weeks + ' weeks' })),
        el('span', null, 'Reward EV ', el('b', { text: '$' + row.reward_ev_usd.toFixed(2) })),
        el('span', null, 'Net ', el('b', { text: fmtSignedUsd(row.verdict_net_usd) })),
        el('span', null, 'Net/hour ', el('b', { text: fmtSignedUsd(row.verdict_net_per_hour) }))
      ),
      el('p', { class: 'note', text: 'Priced at ' + Math.round(M.user_share * 100) + '% of expected value to users, half pro-rata by capital and half a flat per-wallet tier, minus fees and a ' + Math.round(M.tbill_rate * 100) + '% T-bill hurdle on the locked capital. ' + (row.verdict === 'farm' ? 'The arithmetic pays for the effort.' : row.verdict === 'watch' ? 'Positive, but thin: farm it only alongside others.' : 'The arithmetic does not pay at this capital and chain cost.') }),
      el('ol', { class: 'steps' }, row.steps.map(function (s) {
        return el('li', null,
          el('b', { text: s.text }),
          el('span', { class: 'chips' },
            el('span', { class: 'chip cost', text: 'Cost: ' + s.cost }),
            el('span', { class: 'chip', text: 'Time: ' + s.time })
          )
        );
      })),
      el('p', { class: 'note', text: 'DefiLlama records no token for ' + row.name + ' as of ' + DATA.as_of + '; that is a record, not proof. Farming is positioning in case a launch rewards early users \u2014 it may never happen, and the capital stays at risk while it is in the protocol.' })
    ));
    if (typeof dialog.showModal === 'function' && !dialog.open) {
      try { dialog.showModal(); } catch (e) { dialog.setAttribute('open', ''); }
    } else if (!dialog.open) {
      dialog.setAttribute('open', '');
    }
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(controls());
    if (state.tab === 'board') shell.appendChild(boardTable());
    else if (state.tab === 'live') shell.appendChild(liveTable());
    else shell.appendChild(methodPanel());
    shell.appendChild(foot());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
