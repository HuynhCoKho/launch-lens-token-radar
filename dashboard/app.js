/* Launch Lens: a local, inspectable reader of the sealed data produced by main.ts. */
(() => {
  'use strict';
  const data = window.RADAR_DATA;
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  if (!data || !Array.isArray(data.rows)) { $('#load-error').hidden = false; return; }
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const dollars = (value, full = false) => {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 'Unavailable';
    return new Intl.NumberFormat('en-US', {style:'currency', currency:'USD', notation:full ? 'standard' : 'compact', maximumFractionDigits:full ? 0 : 2}).format(value);
  };
  const num = (value, digits = 2) => Number.isFinite(value) ? Number(value).toFixed(digits) : '—';
  const pct = (value) => Number.isFinite(value) ? `${value > 0 ? '+' : ''}${value.toFixed(2)}%` : 'Not reported';
  const growthClass = (value) => Number.isFinite(value) ? (value >= 0 ? 'growth-up' : 'growth-down') : '';
  const initials = (name) => String(name).split(/[^a-z0-9]+/i).filter(Boolean).slice(0,2).map((s) => s[0]).join('').toUpperCase();
  const date = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) ? value : 'Not reported';
  const age = (days) => Number.isFinite(days) ? (days >= 365 ? `${(days / 365).toFixed(1)} years` : `${days} days`) : 'Unknown';
  const labels = {all:'Launch radar', watchlist:'Watchlist', early:'Extended set', live:'Recorded tokens', method:'Method & limits'};
  const params = new URLSearchParams(location.search);
  const state = {view:labels[params.get('view')] ? params.get('view') : 'all', sort:'implied_value_usd', direction:-1, visible:[], selected:null};
  const index = new Map([...data.rows, ...(data.live || [])].map((p) => [p.slug, p]));
  let lastFocus = null;
  let toastTimer;
  $('#snapshot-date').textContent = data.as_of;
  $('#snapshot-date').dateTime = data.as_of;
  $('#ranked-count').textContent = data.rows.length;
  $('#watchlist-count').textContent = data.rows.filter((r) => r.watchlist).length;
  $('#watchlist-total').textContent = data.stats.watchlist;
  $('#early-count').textContent = data.rows.filter((r) => !r.watchlist).length;
  $('#source').textContent = `Source: ${data.source}. Tracking age is measured at ${data.as_of}; this is not a live feed.`;
  for (const key of ['all','watchlist','early','live']) {
    $('#nav-' + key).textContent = key === 'all' ? data.rows.length : key === 'watchlist' ? data.stats.watchlist : key === 'early' ? data.rows.filter((r) => !r.watchlist).length : (data.live || []).length;
  }
  const protocols = [...data.rows, ...(data.live || [])];
  const categories = [...new Set(protocols.map((p) => p.category || 'Uncategorised'))].sort();
  const chains = [...new Set(protocols.flatMap((p) => p.chains || []))].sort();
  $('#category').innerHTML += categories.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
  $('#chain').innerHTML += chains.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('');

  function renderScatter(rows) {
    const width = 510, height = 164, left = 46, right = 12, top = 10, bottom = 34;
    const points = rows.filter((r) => r.tvl_usd > 0 && r.implied_value_usd > 0);
    if (!points.length) { $('#scatter').innerHTML = ''; return; }
    const xmin = Math.floor(Math.log10(Math.min(...points.map((p) => p.tvl_usd))));
    const xmax = Math.ceil(Math.log10(Math.max(...points.map((p) => p.tvl_usd))));
    const ymin = Math.floor(Math.log10(Math.min(...points.map((p) => p.implied_value_usd))));
    const ymax = Math.ceil(Math.log10(Math.max(...points.map((p) => p.implied_value_usd))));
    const x = (v) => left + (Math.log10(v) - xmin) / Math.max(1, xmax - xmin) * (width - left - right);
    const y = (v) => height - bottom - (Math.log10(v) - ymin) / Math.max(1, ymax - ymin) * (height - top - bottom);
    let grid = '';
    for (let k=xmin;k<=xmax;k++) grid += `<line class="gridline" x1="${x(10 ** k)}" y1="${top}" x2="${x(10 ** k)}" y2="${height-bottom}"/><text x="${x(10 ** k)}" y="${height-18}" text-anchor="middle">${dollars(10 ** k)}</text>`;
    for (let k=ymin;k<=ymax;k++) grid += `<line class="gridline" x1="${left}" y1="${y(10 ** k)}" x2="${width-right}" y2="${y(10 ** k)}"/><text x="${left-7}" y="${y(10 ** k)+3}" text-anchor="end">${dollars(10 ** k)}</text>`;
    $('#scatter').innerHTML = `<svg role="img" aria-label="TVL horizontally and implied value vertically, both on logarithmic scales" viewBox="0 0 ${width} ${height}"><title>Candidate size versus model value. Both axes use logarithmic scales.</title>${grid}<line class="axis" x1="${left}" y1="${height-bottom}" x2="${width-right}" y2="${height-bottom}"/>${points.slice().reverse().map((p) => `<circle cx="${x(p.tvl_usd).toFixed(2)}" cy="${y(p.implied_value_usd).toFixed(2)}" r="${p.watchlist ? 3.3 : 2.5}" fill="${p.watchlist ? '#007c91' : '#a9bfd2'}" opacity=".84"><title>${esc(p.name)}: TVL ${dollars(p.tvl_usd)}, implied ${dollars(p.implied_value_usd)}</title></circle>`).join('')}<text x="${width-right}" y="${height-2}" text-anchor="end">TVL · log scale</text><text x="${left}" y="${height-2}">Implied value · log scale</text></svg>`;
  }

  function quality(row) {
    const label = row.valuation?.confidence || 'Limited evidence';
    const isLimited = /low|limit|sparse|thin|fallback|missing/i.test(label) || (row.valuation?.peer_n ?? 0) < 3;
    return `<span class="quality ${isLimited ? 'quality-low' : ''}" title="Data and peer coverage, not probability of launch">${esc(label)}</span>`;
  }

  function filteredRows() {
    const query = $('#search').value.trim().toLowerCase();
    const category = $('#category').value;
    const chain = $('#chain').value;
    let rows = state.view === 'live' ? (data.live || []) : data.rows;
    if (state.view === 'watchlist') rows = rows.filter((r) => r.watchlist);
    if (state.view === 'early') rows = rows.filter((r) => !r.watchlist);
    rows = rows.filter((r) => (!query || [r.name, r.slug, r.category, ...(r.chains || [])].join(' ').toLowerCase().includes(query)) && (!category || (r.category || 'Uncategorised') === category) && (!chain || (r.chains || []).includes(chain)));
    return rows.slice().sort((a,b) => {
      let av = a[state.sort], bv = b[state.sort];
      if (state.view === 'live' && state.sort === 'implied_value_usd') { av = a.mcap_usd; bv = b.mcap_usd; }
      if (state.sort === 'mcap_usd') { if (!(av > 0)) av = null; if (!(bv > 0)) bv = null; }
      if (av == null) return bv == null ? a.slug.localeCompare(b.slug) : 1;
      if (bv == null) return -1;
      return (typeof av === 'string' ? av.localeCompare(bv) : av - bv) * state.direction || a.slug.localeCompare(b.slug);
    });
  }

  function renderTable() {
    const live = state.view === 'live';
    const columns = [{key:live ? null : 'rank',label:live ? 'No.' : 'Rank'}, {key:'name',label:'Protocol / category'}, {key:'tvl_usd',label:'TVL'}, {key:'change_7d',label:'7d TVL'}, {key:live ? null : 'age_days',label:live ? 'Token recorded' : 'Tracking age'}, {key:live ? 'mcap_usd' : 'implied_value_usd',label:live ? 'Recorded market cap' : 'Implied value'}, {key:null,label:live ? 'Token symbol' : 'Evidence basis'}];
    $('#table-head').innerHTML = `<tr>${columns.map((col) => `<th scope="col"${col.key === state.sort ? ` aria-sort="${state.direction === 1 ? 'ascending' : 'descending'}"` : ''}>${col.key ? `<button data-sort="${col.key}" aria-label="Sort by ${col.label}">${col.label}<span aria-hidden="true">${col.key === state.sort ? (state.direction === 1 ? '↑' : '↓') : '↕'}</span></button>` : col.label}</th>`).join('')}</tr>`;
    state.visible = filteredRows();
    $('#row-count').textContent = `${state.visible.length} shown / ${live ? (data.live || []).length : data.rows.length} ${live ? 'recorded tokens' : 'ranked candidates'}`;
    $('#table-body').innerHTML = state.visible.map((r,i) => `<tr><td>${live ? i+1 : r.rank}</td><td><button class="protocol-button" data-slug="${esc(r.slug)}" aria-label="Inspect ${esc(r.name)}"><span class="initials" aria-hidden="true">${esc(initials(r.name))}</span><span><span class="protocol-name">${esc(r.name)}${r.watchlist ? '<span class="watch-mark">W</span>' : ''}</span><span class="protocol-meta" title="${esc((r.chains || []).join(', '))}">${esc(r.category || 'Uncategorised')} · ${esc((r.chains || []).slice(0,2).join(', ') || 'Chain not reported')}${(r.chains || []).length > 2 ? ` +${r.chains.length-2}` : ''}</span></span></button></td><td>${dollars(r.tvl_usd)}</td><td class="${growthClass(r.change_7d)}">${pct(r.change_7d)}</td><td>${live ? 'Yes' : age(r.age_days)}${!live && r.age_days === null ? '<span class="subvalue">365d model fallback</span>' : ''}</td><td><span class="${live ? '' : 'value'}">${dollars(live ? r.mcap_usd : r.implied_value_usd)}</span>${!live ? `<span class="subvalue">${dollars(r.low_value_usd)} – ${dollars(r.high_value_usd)}</span>` : '<span class="subvalue">Snapshot observation</span>'}</td><td>${live ? esc(r.symbol || 'Not reported') : quality(r)}${!live ? `<span class="subvalue">${r.valuation?.peer_n || 0} category peers</span>` : ''}</td></tr>`).join('');
    $('#empty').hidden = state.visible.length > 0;
    $('#table-footnote').textContent = live ? 'Observed token records, kept outside the launch ranking. Missing or non-positive market caps are unavailable.' : 'Ranks stay fixed when you sort. Ranges are 0.55×–1.65× model scenarios, not confidence intervals.';
  }

  function renderMethod() {
    const peers = data.calibration.peers;
    const peerRows = (Array.isArray(peers) ? peers : Object.entries(peers || {}).map(([category,v]) => typeof v === 'number' ? {category, multiple:v} : {category, ...v})).map((p) => ({...p, blended_multiple:p.shrunk_multiple ?? p.blended_multiple ?? p.multiple}));
    const caveats = Array.isArray(data.calibration.caveats) ? data.calibration.caveats : [data.calibration.caveats].filter(Boolean);
    $('#method').innerHTML = `<h2>A value model you can take apart.</h2><p>Model ${esc(data.calibration.version)} uses only this sealed snapshot. It estimates a conditional market-cap analogue for a hypothetical token. It does not estimate a token price, fully diluted valuation, airdrop allocation, or probability of issuance.</p><div class="formula">TVL × blended peer multiple × growth adjustment × tracking maturity = implied value</div><h3>First, separate observations from assumptions</h3><p><strong>Observed:</strong> TVL, seven-day TVL change, category, chains, token record and first-tracked date from DefiLlama, as captured on ${esc(data.as_of)}. A protocol's first-tracked date is not its founding or launch date. No token fields recorded is not proof that no token exists.</p><p><strong>Assumed:</strong> the relationship between TVL and token market cap, modest growth and maturity adjustments, and scenario widths. These are screening heuristics, not a valuation of equity, revenue, or token holder rights.</p><h3>Peer calibration</h3><p>Eligible token-bearing peers with a positive recorded market cap and TVL supply market-cap/TVL ratios. Each ratio is clipped to 0.02–5.00 before taking medians. Category medians are shrunk toward the global median with weight <code>n / (n + 5)</code>. The global multiple is <strong>${num(data.calibration.global_multiple,4)}×</strong>. A category with no peers uses that global fallback. Category peer counts describe evidence coverage, not launch confidence.</p><div class="table-wrap"><table class="peer-table"><thead><tr><th scope="col">Category</th><th scope="col">Peers</th><th scope="col">Blended multiple</th></tr></thead><tbody>${peerRows.map((p) => `<tr><td>${esc(p.category || p.name || 'Unknown')}</td><td>${esc(p.n ?? p.count ?? p.peer_n ?? '—')}</td><td>${num(p.blended_multiple ?? p.multiple ?? p.peer_multiple,4)}×</td></tr>`).join('')}</tbody></table></div><h3>Adjustments &amp; scenarios</h3><ol><li>Growth: <code>1 + 0.35 × clamp(change_7d, −60, 120) / 100</code>. A missing seven-day change is neutral (0%).</li><li>Tracking maturity: <code>0.65 + 0.35 × min(age_days, 730) / 730</code>. Missing age uses 365 days; it is flagged on the row.</li><li>Base value is the positive whole-dollar product. Low and high scenarios are 0.55× and 1.65× base. These fixed stress cases are not statistical confidence intervals.</li><li>Ranks are assigned by base value, highest first, with slug as a deterministic tie-break. Sorting and filtering never rewrite those ranks.</li></ol><h3>Coverage &amp; exclusions</h3><p>Every one of the ${data.stats.watchlist} authoritative watchlist protocols is retained. Beyond that list, the radar applies token-record, exchange, version-marker and wrapped/staked/bridge-product screens. The snapshot does not carry parentProtocol, so independent status outside the watchlist cannot be fully verified. ${data.stats.ranked} candidates are ranked; ${data.stats.live} token records are separate; ${data.stats.excluded} other records are screened out.</p><h3>Plans are conditional research checklists</h3><p>Each plan is tailored to the recorded protocol category and chains. Budgets and timing are indicative assumptions, with capital exposure separated from irrecoverable fees. Verify the official application, supported chain, asset, contract and withdrawal route first. If a step is not offered or its risk cannot be assessed, skip it. No points or airdrop eligibility is implied, and there is no need to transact to use this radar.</p><div class="limits"><h3>What the model cannot know</h3><ul>${caveats.map((s) => `<li>${esc(s)}</li>`).join('')}<li>A single snapshot cannot establish trends, organic growth, security, tokenomics or actual future returns. TVL can be duplicated or change with asset prices.</li><li>No protocol name receives a valuation override. All rows use the same formula and recorded category.</li></ul></div>`;
  }

  function setView(view) {
    state.view = view;
    state.sort = view === 'live' ? 'mcap_usd' : 'implied_value_usd';
    state.direction = -1;
    const method = view === 'method';
    $('#view-crumb').textContent = labels[view];
    $('#page-title').textContent = method ? 'Know what the model knows.' : view === 'live' ? 'Already in the record.' : view === 'early' ? 'Extend the research set.' : view === 'watchlist' ? 'The watchlist, fully covered.' : 'Look before the launch.';
    $('#page-description').textContent = method ? 'Every multiplier, fallback and limitation, in one place.' : view === 'live' ? 'Protocols with a recorded token indicator. These never enter the launch ranking.' : view === 'early' ? 'Candidates beyond the house watchlist, with the same transparent valuation model.' : 'Protocols with no token recorded, ranked by a transparent value model.';
    $('#board-title').textContent = labels[view];
    $('#view-note').textContent = view === 'live' ? 'Recorded market caps are observations, not model outputs' : view === 'early' ? 'Outside the authoritative watchlist; independent status needs review' : view === 'watchlist' ? 'W denotes a protocol on the authoritative house watchlist' : 'No token recorded in the snapshot';
    $('#overview').hidden = method || view === 'live';
    $('#board-section').hidden = method;
    $('#method').hidden = !method;
    $('#export').hidden = method;
    $$('.sidebar [data-view]').forEach((button) => { button.classList.toggle('active',button.dataset.view === view); button.setAttribute('aria-current',button.dataset.view === view ? 'page' : 'false'); });
    if (method) renderMethod(); else renderTable();
  }

  function closeDetail() {
    $('#detail').close(); state.selected = null;
    if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
  }

  function openDetail(slug) {
    const r = index.get(slug);
    if (!r) return;
    state.selected = slug;
    lastFocus = document.activeElement;
    const valued = Number.isFinite(r.implied_value_usd);
    $('#detail-heading').innerHTML = `<div class="detail-kicker">${valued ? `Research profile · Rank ${r.rank}${r.watchlist ? ' · Watchlist' : ' · Extended set'}` : 'Recorded token · Outside launch ranking'}</div><h2 id="detail-title">${esc(r.name)}</h2><p>${esc(r.category || 'Uncategorised')} · ${esc((r.chains || []).join(', ') || 'Chain not reported')}</p>`;
    const facts = `<div class="detail-facts"><div><span>Observed TVL</span><strong>${dollars(r.tvl_usd)}</strong><small>Snapshot fact</small></div><div><span>7-day TVL change</span><strong class="${growthClass(r.change_7d)}">${pct(r.change_7d)}</strong><small>${r.change_7d == null ? 'Neutral model fallback' : 'Snapshot fact'}</small></div><div><span>Tracking history</span><strong>${valued ? age(r.age_days) : date(r.listed_at)}</strong><small>First tracked: ${date(r.listed_at)}</small></div><div><span>Token record</span><strong>${valued ? 'Not recorded' : esc(r.symbol || 'Recorded')}</strong><small>${valued ? 'Absence is unverified' : 'Not a launch candidate'}</small></div></div>`;
    if (!valued) {
      $('#detail-content').innerHTML = facts + `<div class="token-summary"><h3>Token-bearing protocols are kept separate.</h3><p>The snapshot records a symbol, CoinGecko ID or market-cap value for this protocol. It is excluded from the pre-token ranking. A non-positive or missing market cap is shown as unavailable, never as a negative valuation.</p><dl class="waterfall"><div><dt>Recorded market cap</dt><dd>${dollars(r.mcap_usd,true)}</dd></div><div><dt>Token symbol</dt><dd>${esc(r.symbol || 'Not reported')}</dd></div><div><dt>CoinGecko record ID</dt><dd>${esc(r.gecko_id || 'Not reported')}</dd></div></dl><p>No launch-farming plan is inferred for an already recorded token. Review the protocol and its actual tokenomics separately.</p></div>`;
    } else {
      const v = r.valuation;
      const plans = Array.isArray(r.plan) ? r.plan : r.farm_steps.map((action,i) => ({title:`Research step ${i+1}`,action,cost:'Verify before acting',time:'Protocol dependent',stop:'Skip if unverified'}));
      $('#detail-content').innerHTML = facts + `<div class="detail-columns"><section><span class="evidence-tag">Model estimate</span><div class="valuation-box"><span>Conditional implied value</span><strong>${dollars(r.implied_value_usd)}</strong><span>USD market-cap analogue · not FDV</span><div class="range"><div>Low case<b>${dollars(r.low_value_usd)}</b></div><div>Base case<b>${dollars(r.implied_value_usd)}</b></div><div>High case<b>${dollars(r.high_value_usd)}</b></div></div><dl class="waterfall"><div><dt>TVL</dt><dd>${dollars(r.tvl_usd,true)}</dd></div><div><dt>× Blended peer multiple</dt><dd>${num(v.peer_multiple,4)}×</dd></div><div><dt>× 7-day growth adjustment</dt><dd>${num(v.growth_multiplier,4)}×</dd></div><div><dt>× Tracking maturity</dt><dd>${num(v.maturity_multiplier,4)}×</dd></div><div class="total"><dt>= Base, rounded</dt><dd>${dollars(r.implied_value_usd,true)}</dd></div></dl></div><p class="small-note">${esc(v.peer_scope)} basis, ${v.peer_n} category peers. Growth input clipped to ${num(v.clipped_growth,2)}%. ${r.age_days == null ? 'Tracking age missing: 365-day fallback.' : `Tracking age: ${r.age_days} days.`} Range cases are 0.55× / 1.65× base, not confidence intervals.</p>${quality(r)}<div class="risks-box"><h3>Reasons to pause</h3><ul class="risk-list">${(r.risks || []).map((risk) => `<li>${esc(risk)}</li>`).join('')}</ul></div></section><section class="detail-plan"><span class="evidence-tag">Conditional action plan</span><h3>Research first. Commit selectively.</h3><p class="plan-intro">Indicative USD budgets and timing, not quoted fees. Capital is at risk; rewards and eligibility are unknown. Verify every action is actually offered.</p><ol class="plan">${plans.map((s) => `<li><h4>${esc(s.title)}</h4><p>${esc(s.action)}</p><div class="plan-meta"><span>Budget: ${esc(s.cost)}</span><span>Time: ${esc(s.time)}</span></div><p class="stop">Stop: ${esc(s.stop)}</p></li>`).join('')}</ol></section></div><div class="detail-source">Snapshot ${esc(data.as_of)}. Nothing in this profile connects a wallet, approves a contract or executes a transaction.</div>`;
    }
    if (!$('#detail').open) $('#detail').showModal();
    $('#detail').scrollTop = 0;
    $('#close-detail').focus();
  }

  function resetFilters() { $('#search').value = ''; $('#category').value = ''; $('#chain').value = ''; renderTable(); }
  function csvCell(value) { const s = String(value ?? ''); return '"' + (/^[=+\-@\t\r]/.test(s) ? "'" : '') + s.replace(/"/g,'""') + '"'; }
  function exportCsv() {
    const live = state.view === 'live';
    const headers = ['rank','slug','name','category','chains','tvl_usd','change_7d',live ? 'recorded_mcap_usd' : 'implied_value_usd','low_value_usd','high_value_usd','snapshot_as_of'];
    const lines = [headers, ...state.visible.map((r) => [r.rank ?? '',r.slug,r.name,r.category,(r.chains || []).join('; '),r.tvl_usd,r.change_7d,live ? (r.mcap_usd > 0 ? r.mcap_usd : '') : r.implied_value_usd,r.low_value_usd ?? '',r.high_value_usd ?? '',data.as_of])];
    const blob = new Blob(['\ufeff' + lines.map((line) => line.map(csvCell).join(',')).join('\r\n')], {type:'text/csv;charset=utf-8'});
    const url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url; link.download = `launch-lens-${state.view}-${data.as_of}.csv`; document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url),1000);
    $('#toast').textContent = `Exported ${state.visible.length} visible rows.`; $('#toast').hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('#toast').hidden = true; },3000);
  }
  document.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.view) { setView(button.dataset.view); return; }
    if (button.dataset.slug) { openDetail(button.dataset.slug); return; }
    if (button.dataset.sort) { state.direction = state.sort === button.dataset.sort ? -state.direction : (['name','rank'].includes(button.dataset.sort) ? 1 : -1); state.sort = button.dataset.sort; renderTable(); }
  });
  $('#search').addEventListener('input',renderTable);
  $('#category').addEventListener('change',renderTable);
  $('#chain').addEventListener('change',renderTable);
  $('#reset').addEventListener('click',resetFilters);
  $('#empty-reset').addEventListener('click',resetFilters);
  $('#export').addEventListener('click',exportCsv);
  $('#close-detail').addEventListener('click',closeDetail);
  $('#detail').addEventListener('cancel', () => { state.selected = null; });
  $('#detail').addEventListener('click', (event) => { if (event.target === $('#detail')) { const r = $('#detail').getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) closeDetail(); } });
  renderScatter(data.rows);
  setView(state.view);
  if (params.get('detail')) openDetail(params.get('detail'));
})();
