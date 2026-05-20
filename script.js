/* CricFixture - IPL-style tournament generator
 * Vanilla JS, LocalStorage persistence
 */
(() => {
  'use strict';

  // ---------- STATE ----------
  const STORAGE_KEY = 'cricfixture_v1';
  const state = {
    tournament: { name: '', start: '', perDay: 1, rounds: 2, time: '19:30', rest: 0 },
    teams: [],   // {id, name, short}
    venues: [],  // strings
    matches: [], // {id, num, stage, teamA, teamB, date, time, venue, result, winner}
    view: 'list',
    editingMatchId: null,
  };

  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const uid = () => Math.random().toString(36).slice(2, 9);

  // ---------- PERSISTENCE ----------
  function save() { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      Object.assign(state.tournament, d.tournament || {});
      state.teams = d.teams || [];
      state.venues = d.venues || [];
      state.matches = d.matches || [];
    } catch (e) { console.warn('load failed', e); }
  }

  // ---------- TOAST ----------
  let toastTimer;
  function toast(msg, type = '') {
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'toast show ' + type;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
  }

  // ---------- THEME ----------
  function initTheme() {
    const saved = localStorage.getItem('theme') || 'dark';
    document.documentElement.dataset.theme = saved;
    $('#themeToggle').textContent = saved === 'dark' ? '🌙' : '☀️';
  }
  $('#themeToggle').addEventListener('click', () => {
    const cur = document.documentElement.dataset.theme;
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('theme', next);
    $('#themeToggle').textContent = next === 'dark' ? '🌙' : '☀️';
  });

  // ---------- TEAMS ----------
  function renderTeams() {
    const ul = $('#teamList');
    ul.innerHTML = '';
    state.teams.forEach((t, i) => {
      const li = document.createElement('li');
      li.draggable = true;
      li.dataset.id = t.id;
      li.innerHTML = `
        <span class="handle">⋮⋮</span>
        <span class="badge">${escapeHtml(t.short)}</span>
        <span class="name">${escapeHtml(t.name)}</span>
        <button data-remove="${t.id}">✕</button>`;
      ul.appendChild(li);
    });
    setupDrag();
    $('#statTeams').textContent = state.teams.length;
  }
  function addTeam(name, short) {
    name = (name || '').trim();
    short = (short || '').trim().toUpperCase();
    if (!name) return toast('Enter a team name', 'error');
    if (!short) short = name.slice(0, 3).toUpperCase();
    if (state.teams.some(t => t.name.toLowerCase() === name.toLowerCase())) return toast('Team exists', 'error');
    state.teams.push({ id: uid(), name, short });
    save(); renderTeams();
  }
  $('#addTeam').addEventListener('click', () => {
    addTeam($('#teamName').value, $('#teamShort').value);
    $('#teamName').value = ''; $('#teamShort').value = '';
    $('#teamName').focus();
  });
  $('#teamName').addEventListener('keydown', e => { if (e.key === 'Enter') $('#addTeam').click(); });
  $('#teamList').addEventListener('click', e => {
    const id = e.target.dataset.remove;
    if (!id) return;
    state.teams = state.teams.filter(t => t.id !== id);
    save(); renderTeams();
  });

  // Drag-and-drop reorder
  let dragId = null;
  function setupDrag() {
    $$('#teamList li').forEach(li => {
      li.addEventListener('dragstart', () => { dragId = li.dataset.id; li.classList.add('drag'); });
      li.addEventListener('dragend', () => { li.classList.remove('drag'); dragId = null; });
      li.addEventListener('dragover', e => { e.preventDefault(); });
      li.addEventListener('drop', e => {
        e.preventDefault();
        const tgt = li.dataset.id;
        if (!dragId || dragId === tgt) return;
        const from = state.teams.findIndex(t => t.id === dragId);
        const to = state.teams.findIndex(t => t.id === tgt);
        const [moved] = state.teams.splice(from, 1);
        state.teams.splice(to, 0, moved);
        save(); renderTeams();
      });
    });
  }

  // ---------- VENUES ----------
  function renderVenues() {
    const ul = $('#venueList');
    ul.innerHTML = state.venues.map((v, i) =>
      `<li>${escapeHtml(v)} <button data-vrm="${i}">×</button></li>`).join('');
  }
  $('#addVenue').addEventListener('click', () => {
    const v = $('#venueName').value.trim();
    if (!v) return;
    state.venues.push(v); save(); renderVenues();
    $('#venueName').value = '';
  });
  $('#venueName').addEventListener('keydown', e => { if (e.key === 'Enter') $('#addVenue').click(); });
  $('#venueList').addEventListener('click', e => {
    const i = e.target.dataset.vrm;
    if (i === undefined) return;
    state.venues.splice(+i, 1); save(); renderVenues();
  });

  // ---------- TOURNAMENT INPUTS ----------
  function syncInputs() {
    $('#tName').value = state.tournament.name;
    $('#tStart').value = state.tournament.start;
    $('#tPerDay').value = state.tournament.perDay;
    $('#tRounds').value = state.tournament.rounds;
    $('#tTime').value = state.tournament.time;
    $('#tRest').value = state.tournament.rest;
  }
  ['tName', 'tStart', 'tPerDay', 'tRounds', 'tTime', 'tRest'].forEach(id => {
    $('#' + id).addEventListener('change', () => {
      const map = { tName: 'name', tStart: 'start', tPerDay: 'perDay', tRounds: 'rounds', tTime: 'time', tRest: 'rest' };
      const v = $('#' + id).value;
      state.tournament[map[id]] = ['perDay', 'rounds', 'rest'].includes(map[id]) ? +v : v;
      save();
    });
  });

  // ---------- FIXTURE GENERATION (Round Robin via Circle method) ----------
  function generateRoundRobin(teams) {
    // Returns array of rounds; each round = list of [a,b] pairs
    const n = teams.length;
    const arr = teams.slice();
    if (n % 2) arr.push(null); // bye
    const m = arr.length;
    const rounds = [];
    for (let r = 0; r < m - 1; r++) {
      const pairs = [];
      for (let i = 0; i < m / 2; i++) {
        const a = arr[i], b = arr[m - 1 - i];
        if (a && b) pairs.push([a, b]);
      }
      rounds.push(pairs);
      // rotate (keep first fixed)
      arr.splice(1, 0, arr.pop());
    }
    return rounds;
  }

  function generateFixture() {
    if (state.teams.length < 4) return toast('Add at least 4 teams', 'error');
    if (!state.tournament.start) return toast('Pick a start date', 'error');
    if (!state.tournament.name) state.tournament.name = 'Cricket Tournament';

    const rounds = state.tournament.rounds;
    const perDay = Math.max(1, state.tournament.perDay);
    const restEvery = state.tournament.rest;
    let pool = [];

    for (let r = 0; r < rounds; r++) {
      const rr = generateRoundRobin(state.teams);
      rr.forEach(round => {
        // alternate home/away on even rounds
        round.forEach(([a, b]) => {
          pool.push(r % 2 === 0 ? [a, b] : [b, a]);
        });
      });
    }

    // Schedule across days avoiding same team twice in one day
    const matches = [];
    let curDate = new Date(state.tournament.start + 'T00:00:00');
    let dayMatches = [];
    let dayCount = 0;
    let matchNo = 1;

    const flushDay = () => {
      dayMatches.forEach(m => matches.push(m));
      dayMatches = [];
      dayCount++;
      curDate.setDate(curDate.getDate() + 1);
      if (restEvery > 0 && dayCount % restEvery === 0) curDate.setDate(curDate.getDate() + 1);
    };

    // Greedy: cycle through pool, place each match in next day that has capacity & no conflict
    let safety = 0;
    while (pool.length && safety++ < 10000) {
      let placed = false;
      for (let i = 0; i < pool.length; i++) {
        const [a, b] = pool[i];
        const conflict = dayMatches.some(m => m.teamA.id === a.id || m.teamA.id === b.id || m.teamB.id === a.id || m.teamB.id === b.id);
        if (!conflict && dayMatches.length < perDay) {
          dayMatches.push({
            id: uid(),
            num: matchNo++,
            stage: 'League',
            teamA: { id: a.id, name: a.name, short: a.short },
            teamB: { id: b.id, name: b.name, short: b.short },
            date: ymd(curDate),
            time: state.tournament.time,
            venue: state.venues[(matchNo) % Math.max(1, state.venues.length)] || '',
            result: '',
            winner: null,
          });
          pool.splice(i, 1);
          placed = true;
          if (dayMatches.length >= perDay) break;
        }
      }
      if (!placed || dayMatches.length >= perDay) flushDay();
    }
    if (dayMatches.length) flushDay();

    // Playoffs (4 placeholder slots)
    const lastDate = matches.length ? new Date(matches[matches.length - 1].date + 'T00:00:00') : new Date(state.tournament.start);
    const next = (gap) => { const d = new Date(lastDate); d.setDate(d.getDate() + gap); return ymd(d); };
    const playoff = (stage, gap) => ({
      id: uid(), num: matchNo++, stage,
      teamA: { id: null, name: 'TBD', short: 'TBD' },
      teamB: { id: null, name: 'TBD', short: 'TBD' },
      date: next(gap), time: state.tournament.time,
      venue: state.venues[0] || '', result: '', winner: null,
    });
    matches.push(playoff('Qualifier 1', 2));
    matches.push(playoff('Eliminator', 3));
    matches.push(playoff('Qualifier 2', 5));
    matches.push(playoff('Final', 7));

    state.matches = matches;
    save();
    renderAll();
    toast('Fixture generated 🎉', 'success');
    setTimeout(() => $('#fixtures').scrollIntoView({ behavior: 'smooth' }), 200);
  }

  // ---------- POINTS TABLE ----------
  function computeStandings() {
    const map = new Map();
    state.teams.forEach(t => map.set(t.id, { team: t, P: 0, W: 0, L: 0, NR: 0, pts: 0, form: [] }));
    state.matches.filter(m => m.stage === 'League').forEach(m => {
      if (!m.result) return;
      const a = map.get(m.teamA.id), b = map.get(m.teamB.id);
      if (!a || !b) return;
      a.P++; b.P++;
      if (m.result === 'A') { a.W++; b.L++; a.pts += 2; a.form.push('W'); b.form.push('L'); }
      else if (m.result === 'B') { b.W++; a.L++; b.pts += 2; b.form.push('W'); a.form.push('L'); }
      else if (m.result === 'NR') { a.NR++; b.NR++; a.pts++; b.pts++; a.form.push('N'); b.form.push('N'); }
    });
    return Array.from(map.values()).sort((x, y) => y.pts - x.pts || y.W - x.W);
  }

  function renderStandings() {
    const rows = computeStandings();
    const tbody = $('#pointsBody');
    tbody.innerHTML = rows.map((r, i) => `
      <tr class="${i < 4 ? 'qualified' : ''}">
        <td>${i + 1}</td>
        <td><strong>${escapeHtml(r.team.short)}</strong> <span class="muted small">${escapeHtml(r.team.name)}</span></td>
        <td>${r.P}</td><td>${r.W}</td><td>${r.L}</td><td>${r.NR}</td>
        <td class="pts">${r.pts}</td>
        <td><div class="form">${r.form.slice(-5).map(f => `<span class="${f}">${f}</span>`).join('')}</div></td>
      </tr>`).join('');

    // Auto-fill playoff teams when all league matches done
    const leagueDone = state.matches.filter(m => m.stage === 'League').every(m => m.result);
    if (leagueDone && rows.length >= 4) {
      const [s1, s2, s3, s4] = rows;
      assignPlayoff('Qualifier 1', s1.team, s2.team);
      assignPlayoff('Eliminator', s3.team, s4.team);
      // Qualifier 2 & Final depend on results
      const q1 = state.matches.find(m => m.stage === 'Qualifier 1');
      const el = state.matches.find(m => m.stage === 'Eliminator');
      const q2 = state.matches.find(m => m.stage === 'Qualifier 2');
      const fn = state.matches.find(m => m.stage === 'Final');
      const loser = (m) => m.result === 'A' ? m.teamB : m.result === 'B' ? m.teamA : null;
      const winner = (m) => m.result === 'A' ? m.teamA : m.result === 'B' ? m.teamB : null;
      if (q1.result && el.result) {
        const lq1 = loser(q1), wel = winner(el);
        if (lq1 && wel) { q2.teamA = lq1; q2.teamB = wel; }
      }
      if (q1.result) { fn.teamA = winner(q1) || fn.teamA; }
      if (q2.result) { fn.teamB = winner(q2) || fn.teamB; }
      save();
    }
  }
  function assignPlayoff(stage, a, b) {
    const m = state.matches.find(x => x.stage === stage);
    if (!m) return;
    if (m.teamA.id !== a.id || m.teamB.id !== b.id) {
      m.teamA = { id: a.id, name: a.name, short: a.short };
      m.teamB = { id: b.id, name: b.name, short: b.short };
    }
  }

  // ---------- RENDERING FIXTURES ----------
  function stageClass(s) {
    return { 'Qualifier 1': 'stage-Q1', 'Eliminator': 'stage-E', 'Qualifier 2': 'stage-Q2', 'Final': 'stage-F' }[s] || '';
  }

  function matchCard(m) {
    const win = m.winner || (m.result === 'A' ? 'A' : m.result === 'B' ? 'B' : null);
    return `
      <div class="match ${stageClass(m.stage)}" data-id="${m.id}">
        <div class="head">
          <span class="num">Match ${m.num}</span>
          <span class="stage-tag">${m.stage}</span>
        </div>
        <div class="teams">
          <div class="team ${win === 'A' ? 'winner' : ''}">
            <span class="badge-sm">${escapeHtml(m.teamA.short)}</span>${escapeHtml(m.teamA.name)}
          </div>
          <span class="vs">VS</span>
          <div class="team right ${win === 'B' ? 'winner' : ''}">
            ${escapeHtml(m.teamB.name)}<span class="badge-sm">${escapeHtml(m.teamB.short)}</span>
          </div>
        </div>
        <div class="meta">
          <span>📅 ${formatDate(m.date)} • ${m.time}</span>
          <span>${m.venue ? '📍 ' + escapeHtml(m.venue) : ''}</span>
        </div>
      </div>`;
  }

  function renderFixtures() {
    const term = $('#searchBox').value.trim().toLowerCase();
    const stage = $('#stageFilter').value;
    const filtered = state.matches.filter(m => {
      if (stage && m.stage !== stage) return false;
      if (!term) return true;
      return [m.teamA.name, m.teamB.name, m.teamA.short, m.teamB.short, m.venue]
        .some(x => (x || '').toLowerCase().includes(term));
    });
    if (state.view === 'list') {
      $('#fixtureList').classList.remove('hidden');
      $('#fixtureCalendar').classList.add('hidden');
      $('#fixtureList').innerHTML = filtered.map(matchCard).join('') || '<p class="muted">No matches.</p>';
    } else {
      $('#fixtureList').classList.add('hidden');
      $('#fixtureCalendar').classList.remove('hidden');
      const byDate = {};
      filtered.forEach(m => { (byDate[m.date] ||= []).push(m); });
      $('#fixtureCalendar').innerHTML = Object.keys(byDate).sort().map(d => `
        <div class="cal-day">
          <h4><span class="day-pill">${formatDate(d)}</span> <span class="muted small">${byDate[d].length} match${byDate[d].length > 1 ? 'es' : ''}</span></h4>
          <div class="matches">${byDate[d].map(matchCard).join('')}</div>
        </div>`).join('') || '<p class="muted">No matches.</p>';
    }
    $('#statMatches').textContent = state.matches.length;
    $('#statDays').textContent = new Set(state.matches.map(m => m.date)).size;
  }

  // ---------- PROGRESS ----------
  let countdownTimer;
  function renderProgress() {
    if (!state.matches.length) return;
    const done = state.matches.filter(m => m.result).length;
    const pct = Math.round(done / state.matches.length * 100);
    $('#progressFill').style.width = pct + '%';
    $('#progressCount').textContent = `${done}/${state.matches.length} matches completed (${pct}%)`;
    $('#progressTitle').textContent = state.tournament.name || 'Tournament Progress';

    const next = state.matches.find(m => !m.result);
    const wrap = $('#nextMatch');
    if (!next) { wrap.innerHTML = '🏆 <strong>Tournament complete!</strong>'; clearInterval(countdownTimer); return; }
    const update = () => {
      const dt = new Date(`${next.date}T${next.time}:00`);
      const diff = dt - new Date();
      let cd = 'Live / Past';
      if (diff > 0) {
        const d = Math.floor(diff / 86400000);
        const h = Math.floor(diff % 86400000 / 3600000);
        const mi = Math.floor(diff % 3600000 / 60000);
        const s = Math.floor(diff % 60000 / 1000);
        cd = `${d}d ${h}h ${mi}m ${s}s`;
      }
      wrap.innerHTML = `
        <div><span class="muted small">Next match · ${next.stage}</span><br>
        <strong>${escapeHtml(next.teamA.short)} vs ${escapeHtml(next.teamB.short)}</strong> · ${formatDate(next.date)} ${next.time}</div>
        <div class="countdown">⏱ ${cd}</div>`;
    };
    update();
    clearInterval(countdownTimer);
    countdownTimer = setInterval(update, 1000);
  }

  // ---------- EDIT MATCH ----------
  $('#fixtureList').addEventListener('click', onMatchClick);
  $('#fixtureCalendar').addEventListener('click', onMatchClick);
  function onMatchClick(e) {
    const card = e.target.closest('.match');
    if (!card) return;
    const m = state.matches.find(x => x.id === card.dataset.id);
    if (!m) return;
    state.editingMatchId = m.id;
    $('#modalTitle').textContent = `Edit ${m.stage} · Match ${m.num}`;
    $('#mDate').value = m.date;
    $('#mTime').value = m.time;
    $('#mVenue').value = m.venue || '';
    $('#mResult').value = m.result || '';
    $('#modal').classList.remove('hidden');
  }
  $('#modalCancel').addEventListener('click', () => $('#modal').classList.add('hidden'));
  $('#modal').addEventListener('click', e => { if (e.target.id === 'modal') $('#modal').classList.add('hidden'); });
  $('#modalSave').addEventListener('click', () => {
    const m = state.matches.find(x => x.id === state.editingMatchId);
    if (!m) return;
    m.date = $('#mDate').value || m.date;
    m.time = $('#mTime').value || m.time;
    m.venue = $('#mVenue').value;
    m.result = $('#mResult').value;
    save(); $('#modal').classList.add('hidden'); renderAll();
    toast('Match updated', 'success');
  });

  // ---------- EXPORTS ----------
  function copyFixture() {
    const lines = [state.tournament.name || 'Tournament', ''];
    state.matches.forEach(m => {
      lines.push(`#${m.num} [${m.stage}] ${m.teamA.name} vs ${m.teamB.name} — ${formatDate(m.date)} ${m.time}${m.venue ? ' @ ' + m.venue : ''}`);
    });
    navigator.clipboard.writeText(lines.join('\n')).then(
      () => toast('Copied to clipboard', 'success'),
      () => toast('Copy failed', 'error'));
  }

  function exportPDF() {
    if (!window.jspdf) return toast('PDF lib loading…', 'error');
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();
    doc.setFontSize(18); doc.text(state.tournament.name || 'Tournament Fixture', 14, 18);
    doc.setFontSize(10); doc.setTextColor(120);
    doc.text(`${state.matches.length} matches • ${state.teams.length} teams`, 14, 25);
    doc.autoTable({
      startY: 32,
      head: [['#', 'Stage', 'Date', 'Time', 'Team A', 'Team B', 'Venue', 'Result']],
      body: state.matches.map(m => [
        m.num, m.stage, formatDate(m.date), m.time,
        m.teamA.name, m.teamB.name, m.venue || '-',
        m.result === 'A' ? m.teamA.short + ' won' : m.result === 'B' ? m.teamB.short + ' won' : m.result === 'NR' ? 'No result' : '-'
      ]),
      styles: { fontSize: 8 },
      headStyles: { fillColor: [255, 107, 44] },
    });
    doc.save(`${slug(state.tournament.name || 'fixture')}.pdf`);
  }

  function exportExcel() {
    if (!window.XLSX) return toast('Excel lib loading…', 'error');
    const data = state.matches.map(m => ({
      'Match #': m.num, Stage: m.stage, Date: m.date, Time: m.time,
      'Team A': m.teamA.name, 'Team B': m.teamB.name, Venue: m.venue || '',
      Result: m.result || '',
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), 'Fixtures');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(computeStandings().map((r, i) => ({
      Pos: i + 1, Team: r.team.name, P: r.P, W: r.W, L: r.L, NR: r.NR, Pts: r.pts,
    }))), 'Standings');
    XLSX.writeFile(wb, `${slug(state.tournament.name || 'fixture')}.xlsx`);
  }

  $('#copyBtn').addEventListener('click', copyFixture);
  $('#pdfBtn').addEventListener('click', exportPDF);
  $('#xlsxBtn').addEventListener('click', exportExcel);
  $('#printBtn').addEventListener('click', () => window.print());

  // ---------- TOOLBAR ----------
  $('#searchBox').addEventListener('input', renderFixtures);
  $('#stageFilter').addEventListener('change', renderFixtures);
  $$('.tab').forEach(t => t.addEventListener('click', () => {
    $$('.tab').forEach(x => x.classList.remove('active'));
    t.classList.add('active');
    state.view = t.dataset.view;
    renderFixtures();
  }));

  // ---------- BUTTONS ----------
  $('#generateBtn').addEventListener('click', generateFixture);
  $('#clearAll').addEventListener('click', () => {
    if (!confirm('Reset everything?')) return;
    localStorage.removeItem(STORAGE_KEY);
    Object.assign(state, {
      tournament: { name: '', start: '', perDay: 1, rounds: 2, time: '19:30', rest: 0 },
      teams: [], venues: [], matches: [],
    });
    syncInputs(); renderAll();
    toast('Reset complete');
  });
  $('#loadSample').addEventListener('click', () => {
    state.teams = [
      ['Mumbai Indians', 'MI'], ['Chennai Super Kings', 'CSK'], ['Royal Challengers', 'RCB'],
      ['Kolkata Knight Riders', 'KKR'], ['Delhi Capitals', 'DC'], ['Punjab Kings', 'PBKS'],
      ['Rajasthan Royals', 'RR'], ['Sunrisers Hyderabad', 'SRH'], ['Gujarat Titans', 'GT'],
      ['Lucknow Super Giants', 'LSG'],
    ].map(([name, short]) => ({ id: uid(), name, short }));
    state.venues = ['Wankhede Stadium', 'M.A. Chidambaram', 'Eden Gardens', 'Chinnaswamy'];
    state.tournament.name = 'Premier Cricket League 2026';
    state.tournament.start = ymd(new Date(Date.now() + 86400000));
    state.tournament.perDay = 2;
    state.tournament.rounds = 2;
    save(); syncInputs(); renderTeams(); renderVenues();
    toast('Sample loaded', 'success');
    setTimeout(generateFixture, 100);
  });

  // Scroll buttons
  $$('[data-scroll]').forEach(b => b.addEventListener('click', () => {
    const el = $(b.dataset.scroll);
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  }));

  // ---------- HELPERS ----------
  function ymd(d) {
    return d.toISOString().slice(0, 10);
  }
  function formatDate(s) {
    if (!s) return '';
    const d = new Date(s + 'T00:00:00');
    return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  }
  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function slug(s) { return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

  // ---------- RENDER ALL ----------
  function renderAll() {
    renderTeams(); renderVenues();
    const hasMatches = state.matches.length > 0;
    $('#fixtures').classList.toggle('hidden', !hasMatches);
    $('#standings').classList.toggle('hidden', !hasMatches);
    $('#progress').classList.toggle('hidden', !hasMatches);
    if (hasMatches) { renderFixtures(); renderStandings(); renderProgress(); }
  }

  // ---------- INIT ----------
  initTheme();
  load();
  syncInputs();
  renderAll();

  // Default start date if empty
  if (!state.tournament.start) {
    $('#tStart').value = ymd(new Date(Date.now() + 86400000));
  }
})();