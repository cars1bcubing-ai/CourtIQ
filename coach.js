/* ===========================
   CourtIQ Coach — coach.js
   Firebase Auth + Firestore
   =========================== */

'use strict';

// ===========================
// FIREBASE CONFIG
// ===========================
// 🔧 SETUP INSTRUCTIONS:
//   1. Go to https://console.firebase.google.com
//   2. Create a project called "CourtIQ"
//   3. Add a Web App — copy the firebaseConfig object below
//   4. Enable Authentication → Email/Password
//   5. Enable Firestore Database (start in test mode)
//   6. Replace the placeholder config below with yours

const firebaseConfig = {
  apiKey:            "AIzaSyBeXkhsE0_n9v3wkfvBCGbkl0Qf5Pk9A1c",
  authDomain:        "courtiq-ca946.firebaseapp.com",
  projectId:         "courtiq-ca946",
  storageBucket:     "courtiq-ca946.firebasestorage.app",
  messagingSenderId: "949340836985",
  appId:             "1:949340836985:web:946f148db7cf8e064ef0a8",
};

// ===========================
// INIT FIREBASE
// ===========================
let app, auth, db;
let COACH   = null;   // current coach profile doc
let PLAYERS = [];     // loaded player data

try {
  app  = firebase.initializeApp(firebaseConfig);
  auth = firebase.auth();
  db   = firebase.firestore();
  hideLoading();
} catch (e) {
  console.error('Firebase init failed:', e);
  showConfigError();
}

function hideLoading() {
  const ov = document.getElementById('loadingOverlay');
  if (ov) ov.style.display = 'none';
}
function showConfigError() {
  const ov = document.getElementById('loadingOverlay');
  if (ov) ov.innerHTML = `
    <div style="text-align:center;padding:30px;max-width:440px">
      <div style="font-size:2rem;margin-bottom:12px">⚙️</div>
      <h2 style="font-family:'Bebas Neue',sans-serif;font-size:1.6rem;color:#ff6b2b;margin-bottom:10px">Firebase Not Configured</h2>
      <p style="color:#8892aa;font-size:.88rem;line-height:1.6;margin-bottom:16px">
        To use the Coach Dashboard you need a Firebase project.<br/><br/>
        <strong style="color:#e8eaf2">Steps:</strong><br/>
        1. Go to <a href="https://console.firebase.google.com" target="_blank" style="color:#3b82f6">console.firebase.google.com</a><br/>
        2. Create a project → Add Web App<br/>
        3. Enable <strong>Authentication (Email/Password)</strong><br/>
        4. Enable <strong>Firestore Database</strong><br/>
        5. Paste your config into <code style="color:#ff6b2b">coach.js</code> at the top<br/>
      </p>
      <a href="index.html" style="display:inline-block;padding:10px 24px;background:#3b82f6;color:#fff;border-radius:8px;text-decoration:none;font-weight:600">← Back to Player App</a>
    </div>`;
}

// ===========================
// FIRESTORE SCHEMA
// ===========================
// coaches/{uid}           → { firstName, lastName, email, team, level, bio, teamCode, createdAt }
// players/{uid}           → { firstName, lastName, email, position, jersey, coachId, joinedAt }
// playerData/{uid}        → { games:[], plan:{}, drillsDone:0 }  (written by player app)
// invites/{code}          → { coachId, coachTeam, createdAt, expiresAt, usedBy, used }

// ===========================
// AUTH STATE
// ===========================
auth.onAuthStateChanged(async user => {
  hideLoading();
  if (user) {
    await loadCoachProfile(user);
    showApp();
    loadRoster();
  } else {
    showAuth();
  }
});

// ===========================
// LIVE LISTENERS (onSnapshot)
// ===========================
let _rosterUnsubs = []; // track listener unsubscribers so we can clean up on sign-out

async function loadCoachProfile(user) {
  // One-time fetch for coach profile (coaches don't change their own profile in real-time)
  const snap = await db.collection('coaches').doc(user.uid).get();
  if (snap.exists) {
    COACH = { uid: user.uid, ...snap.data() };
    applyCoachToUI();
  }
}

function startLiveRoster() {
  if (!COACH) return;
  stopLiveListeners();

  document.getElementById('rosterSub').textContent = 'Connecting…';

  // Listen for roster changes (players joining/leaving)
  const rosterUnsub = db.collection('players')
    .where('coachId', '==', COACH.uid)
    .onSnapshot(async playerSnaps => {
      PLAYERS = [];
      const dataPromises = playerSnaps.docs.map(async doc => {
        const player = { uid: doc.id, ...doc.data() };
        const dataSnap = await db.collection('playerData').doc(doc.id).get();
        player.data = dataSnap.exists ? dataSnap.data() : { games: [], plan: null, drillsDone: 0 };
        return player;
      });
      PLAYERS = await Promise.all(dataPromises);
      renderRoster(PLAYERS);

      // Now attach per-player data listeners for live updates
      stopDataListeners();
      PLAYERS.forEach(p => attachPlayerDataListener(p.uid));
    }, err => {
      console.error('Roster listener error:', err);
      document.getElementById('rosterSub').textContent = 'Error — try refreshing';
    });

  _rosterUnsubs.push(rosterUnsub);
}

const _dataUnsubs = {};

function attachPlayerDataListener(uid) {
  if (_dataUnsubs[uid]) return; // already listening
  const unsub = db.collection('playerData').doc(uid)
    .onSnapshot(snap => {
      const idx = PLAYERS.findIndex(p => p.uid === uid);
      if (idx === -1) return;
      PLAYERS[idx].data = snap.exists ? snap.data() : { games: [], plan: null, drillsDone: 0 };

      // Also update player record fields from players collection (name, position, jersey)
      db.collection('players').doc(uid).get().then(psnap => {
        if (psnap.exists) Object.assign(PLAYERS[idx], psnap.data());
        // Refresh whichever view is visible
        const activeView = document.querySelector('.view.active');
        if (activeView?.id === 'view-roster') {
          renderRoster(PLAYERS);
        } else if (activeView?.id === 'view-player' && currentPlayer?.uid === uid) {
          // Live update open player detail
          currentPlayer = PLAYERS[idx];
          renderPlayerGames(currentPlayer);
          renderPlayerTraining(currentPlayer);
          // Refresh stat cards
          const avgs = calcPlayerAvgs(currentPlayer);
          document.getElementById('playerStatCards').innerHTML = [
            ['PPG', avgs.ppg], ['RPG', avgs.rpg], ['APG', avgs.apg],
            ['SPG', avgs.spg], ['FG%', avgs.fg],  ['3PT%', avgs.thp],
          ].map(([l, v]) => `
            <div class="stat-card">
              <div class="stat-label">${l}</div>
              <div class="stat-value">${v}</div>
            </div>`).join('');
          // Flash live indicator
          showLivePing();
        } else if (activeView?.id === 'view-leaderboard') {
          renderLeaderboard();
        }
      });
    }, err => console.warn('Player data listener error:', uid, err));

  _dataUnsubs[uid] = unsub;
}

function stopDataListeners() {
  Object.values(_dataUnsubs).forEach(unsub => unsub());
  Object.keys(_dataUnsubs).forEach(k => delete _dataUnsubs[k]);
}

function stopLiveListeners() {
  _rosterUnsubs.forEach(u => u());
  _rosterUnsubs = [];
  stopDataListeners();
}

// Live ping animation — small indicator when data updates in real time
function showLivePing() {
  let ping = document.getElementById('livePing');
  if (!ping) {
    ping = document.createElement('div');
    ping.id = 'livePing';
    ping.style.cssText = `
      position:fixed; bottom:20px; right:20px; z-index:9999;
      background:#22c55e; color:#fff; padding:8px 14px;
      border-radius:8px; font-size:.78rem; font-weight:700;
      display:flex; align-items:center; gap:6px;
      box-shadow:0 4px 16px #22c55e44;
      animation: pingIn .3s ease;
    `;
    ping.innerHTML = '🟢 Live update received';
    if (!document.getElementById('pingKeyframes')) {
      const s = document.createElement('style');
      s.id = 'pingKeyframes';
      s.textContent = `@keyframes pingIn { from { opacity:0; transform:translateY(8px); } to { opacity:1; transform:none; } }`;
      document.head.appendChild(s);
    }
    document.body.appendChild(ping);
  }
  ping.style.display = 'flex';
  clearTimeout(ping._t);
  ping._t = setTimeout(() => { ping.style.display = 'none'; }, 2500);
}

// Replace old one-shot loadRoster with live version
async function loadRoster() {
  startLiveRoster();
}

function applyCoachToUI() {
  if (!COACH) return;
  const name = `${COACH.firstName || ''} ${COACH.lastName || ''}`.trim() || 'Coach';
  document.getElementById('coachName').textContent      = name;
  document.getElementById('coachTeamLabel').textContent  = COACH.team || '—';
  document.getElementById('coachAvatar').textContent     = initials(COACH.firstName, COACH.lastName);
  document.getElementById('teamCodeDisplay').textContent = COACH.teamCode || '—';
  document.getElementById('inviteCodeDisplay').textContent = COACH.teamCode || '—';

  // Settings form
  setVal('setFirst', COACH.firstName);
  setVal('setLast',  COACH.lastName);
  setVal('setTeam',  COACH.team);
  setVal('setBio',   COACH.bio);
  const lvlSel = document.getElementById('setLevel');
  if (lvlSel && COACH.level) lvlSel.value = COACH.level;
}

function showApp() {
  document.getElementById('authScreen').style.display = 'none';
  document.getElementById('appShell').style.display   = 'flex';
}
function showAuth() {
  document.getElementById('authScreen').style.display = 'flex';
  document.getElementById('appShell').style.display   = 'none';
}

// ===========================
// AUTH — LOGIN
// ===========================
document.getElementById('loginBtn').addEventListener('click', doLogin);
document.getElementById('loginPw').addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });

async function doLogin() {
  const email = document.getElementById('loginEmail').value.trim();
  const pw    = document.getElementById('loginPw').value;
  const err   = document.getElementById('loginErr');
  err.textContent = '';

  if (!email || !pw) { err.textContent = 'Please fill in all fields.'; return; }
  setBtnLoading('loginBtn', true);
  try {
    await auth.signInWithEmailAndPassword(email, pw);
  } catch (e) {
    err.textContent = friendlyAuthError(e.code);
  }
  setBtnLoading('loginBtn', false);
}

// AUTH — REGISTER
document.getElementById('regBtn').addEventListener('click', doRegister);

async function doRegister() {
  const first = document.getElementById('regFirst').value.trim();
  const last  = document.getElementById('regLast').value.trim();
  const email = document.getElementById('regEmail').value.trim();
  const pw    = document.getElementById('regPw').value;
  const team  = document.getElementById('regTeam').value.trim();
  const level = document.getElementById('regLevel').value;
  const err   = document.getElementById('regErr');
  err.textContent = '';

  if (!first || !last || !email || !pw) { err.textContent = 'Please fill in all fields.'; return; }
  if (pw.length < 6) { err.textContent = 'Password must be at least 6 characters.'; return; }

  setBtnLoading('regBtn', true);
  try {
    const cred = await auth.createUserWithEmailAndPassword(email, pw);
    const uid  = cred.user.uid;
    const teamCode = generateTeamCode();

    await db.collection('coaches').doc(uid).set({
      firstName: first, lastName: last,
      email, team, level, bio: '',
      teamCode,
      createdAt: firebase.firestore.FieldValue.serverTimestamp(),
    });
    // onAuthStateChanged will fire and load the profile
  } catch (e) {
    err.textContent = friendlyAuthError(e.code);
  }
  setBtnLoading('regBtn', false);
}

// SIGN OUT
document.getElementById('signOutBtn').addEventListener('click', async () => {
  if (!confirm('Sign out?')) return;
  stopLiveListeners();
  await auth.signOut();
  COACH = null; PLAYERS = [];
});

// Panel toggle
document.getElementById('toReg').addEventListener('click',   () => { togglePanels(false); });
document.getElementById('toLogin').addEventListener('click', () => { togglePanels(true);  });
function togglePanels(showLogin) {
  document.getElementById('loginPanel').style.display    = showLogin ? 'block' : 'none';
  document.getElementById('registerPanel').style.display = showLogin ? 'none'  : 'block';
}

// PW toggle
document.querySelectorAll('.pw-toggle').forEach(btn => {
  btn.addEventListener('click', () => {
    const inp = document.getElementById(btn.dataset.t);
    inp.type = inp.type === 'password' ? 'text' : 'password';
    btn.textContent = inp.type === 'password' ? '👁' : '🙈';
  });
});

// ===========================
// NAVIGATION
// ===========================
const views   = document.querySelectorAll('.view');
const navBtns = document.querySelectorAll('.nav-item');

function showView(id) {
  views.forEach(v => v.classList.remove('active'));
  navBtns.forEach(n => n.classList.remove('active'));
  const v = document.getElementById('view-' + id);
  if (v) v.classList.add('active');
  const n = document.querySelector(`[data-view="${id}"]`);
  if (n) n.classList.add('active');
  document.getElementById('sidebar').classList.remove('open');

  if (id === 'leaderboard') renderLeaderboard();
  if (id === 'invites')     renderInvites();
}

navBtns.forEach(btn => {
  if (btn.dataset.view) btn.addEventListener('click', () => showView(btn.dataset.view));
});

document.getElementById('menuToggle').addEventListener('click', () =>
  document.getElementById('sidebar').classList.toggle('open')
);

// ===========================
// LOAD ROSTER
// ===========================
async function loadRoster() {
  if (!COACH) return;
  document.getElementById('rosterSub').textContent = 'Loading…';

  try {
    // Get all players linked to this coach
    const playerSnaps = await db.collection('players')
      .where('coachId', '==', COACH.uid)
      .get();

    PLAYERS = [];
    for (const doc of playerSnaps.docs) {
      const player = { uid: doc.id, ...doc.data() };
      // Load their game/training data
      const dataSnap = await db.collection('playerData').doc(doc.id).get();
      player.data = dataSnap.exists ? dataSnap.data() : { games: [], plan: null, drillsDone: 0 };
      PLAYERS.push(player);
    }

    renderRoster(PLAYERS);
  } catch (e) {
    console.error('loadRoster error:', e);
    document.getElementById('rosterSub').textContent = 'Error loading roster.';
  }
}

document.getElementById('refreshRosterBtn').addEventListener('click', loadRoster);

// ===========================
// RENDER ROSTER
// ===========================
function renderRoster(players) {
  const grid     = document.getElementById('playerGrid');
  const emptyEl  = document.getElementById('emptyRoster');
  const search   = document.getElementById('rosterSearch').value.toLowerCase();
  const sortMode = document.getElementById('rosterSort').value;

  let filtered = [...players];
  if (search) {
    filtered = filtered.filter(p =>
      `${p.firstName} ${p.lastName}`.toLowerCase().includes(search) ||
      (p.position || '').toLowerCase().includes(search)
    );
  }

  filtered.sort((a, b) => {
    if (sortMode === 'ppg')      return getAvg(b, 'pts') - getAvg(a, 'pts');
    if (sortMode === 'games')    return (b.data?.games?.length || 0) - (a.data?.games?.length || 0);
    if (sortMode === 'activity') return (b.lastActive || 0) - (a.lastActive || 0);
    return `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`);
  });

  // Summary bar
  const totalGames = players.reduce((t, p) => t + (p.data?.games?.length || 0), 0);
  const allPPGs    = players.map(p => getAvg(p, 'pts')).filter(v => v > 0);
  const rosterPPG  = allPPGs.length ? (allPPGs.reduce((a, b) => a + b, 0) / allPPGs.length).toFixed(1) : '—';
  const activePlans = players.filter(p => p.data?.plan).length;

  document.getElementById('sumPlayers').textContent  = players.length;
  document.getElementById('sumGames').textContent    = totalGames;
  document.getElementById('sumPPG').textContent      = rosterPPG;
  document.getElementById('sumPlansActive').textContent = activePlans;
  document.getElementById('rosterSub').textContent   = `${players.length} player${players.length !== 1 ? 's' : ''} on your roster`;

  if (!filtered.length) {
    grid.innerHTML = '';
    grid.appendChild(emptyEl);
    emptyEl.style.display = 'flex';
    return;
  }
  emptyEl.style.display = 'none';

  grid.innerHTML = filtered.map(p => {
    const avgs    = calcPlayerAvgs(p);
    const games   = p.data?.games?.length || 0;
    const plan    = p.data?.plan;
    const planPct = plan ? Math.round(((plan.daysCompleted || 0) / plan.totalDays) * 100) : null;
    const ini     = initials(p.firstName, p.lastName);
    const lastGame = p.data?.games?.length
      ? new Date(Math.max(...p.data.games.map(g => g.id || 0)))
      : null;
    const isRecent = lastGame && (Date.now() - lastGame.getTime() < 7 * 24 * 60 * 60 * 1000);

    return `
    <div class="player-card" data-uid="${p.uid}">
      <div class="player-card-top">
        <div class="player-card-avatar">${ini}</div>
        <div>
          <div class="player-card-name">${p.firstName} ${p.lastName}</div>
          <div class="player-card-meta">${p.position || '—'} · ${p.email || ''}</div>
        </div>
        <div class="player-card-jersey">#${p.jersey || '—'}</div>
      </div>
      <div class="player-card-stats">
        <div class="player-card-stat"><div class="pcs-val">${avgs.ppg}</div><div class="pcs-label">PPG</div></div>
        <div class="player-card-stat"><div class="pcs-val">${avgs.rpg}</div><div class="pcs-label">RPG</div></div>
        <div class="player-card-stat"><div class="pcs-val">${avgs.apg}</div><div class="pcs-label">APG</div></div>
        <div class="player-card-stat"><div class="pcs-val">${games}</div><div class="pcs-label">Games</div></div>
      </div>
      <div class="player-card-footer">
        <span><span class="player-active-dot ${isRecent ? 'recent' : ''}"></span>${isRecent ? 'Active recently' : games ? 'Last game: ' + fmtDate(p.data.games[p.data.games.length - 1]?.date) : 'No games yet'}</span>
        ${planPct !== null ? `<span style="color:var(--accent)">${planPct}% plan done</span>` : '<span>No plan</span>'}
      </div>
    </div>`;
  }).join('');

  // Attach click
  grid.querySelectorAll('.player-card').forEach(card => {
    card.addEventListener('click', () => openPlayerDetail(card.dataset.uid));
  });
}

document.getElementById('rosterSearch').addEventListener('input', () => renderRoster(PLAYERS));
document.getElementById('rosterSort').addEventListener('change',  () => renderRoster(PLAYERS));

// ===========================
// PLAYER DETAIL
// ===========================
let currentPlayer = null;

function openPlayerDetail(uid) {
  currentPlayer = PLAYERS.find(p => p.uid === uid);
  if (!currentPlayer) return;

  const p    = currentPlayer;
  const avgs = calcPlayerAvgs(p);
  const ini  = initials(p.firstName, p.lastName);
  const plan = p.data?.plan;

  // Hide roster, show player view
  showView('_player_detail');
  document.getElementById('view-roster').classList.remove('active');
  document.getElementById('view-player').classList.add('active');

  // Header
  document.getElementById('playerDetailName').textContent = `${p.firstName} ${p.lastName}`;
  document.getElementById('playerDetailSub').textContent  = `${p.position || '—'} · ${p.email}`;

  // Profile card
  document.getElementById('playerProfileCard').innerHTML = `
    <div class="player-profile-avatar">${ini}</div>
    <div class="player-profile-info">
      <div class="player-profile-name">${p.firstName} ${p.lastName}</div>
      <div class="player-profile-meta">${p.email} · Joined ${fmtDate(p.joinedAt?.toDate?.() || p.joinedAt)}</div>
      <div class="player-profile-tags">
        ${p.position ? `<span class="profile-tag">📍 ${p.position}</span>` : ''}
        ${p.jersey   ? `<span class="profile-tag">#${p.jersey}</span>` : ''}
        ${plan       ? `<span class="profile-tag" style="color:var(--accent)">📋 ${plan.goal} plan · ${plan.difficulty}</span>` : '<span class="profile-tag">No active plan</span>'}
        <span class="profile-tag">${p.data?.games?.length || 0} games logged</span>
      </div>
    </div>
  `;

  // Stat cards
  document.getElementById('playerStatCards').innerHTML = [
    ['PPG', avgs.ppg], ['RPG', avgs.rpg], ['APG', avgs.apg],
    ['SPG', avgs.spg], ['FG%', avgs.fg],  ['3PT%', avgs.thp],
  ].map(([l, v]) => `
    <div class="stat-card">
      <div class="stat-label">${l}</div>
      <div class="stat-value">${v}</div>
    </div>`).join('');

  // Tab content — games
  renderPlayerGames(p);
  renderPlayerTraining(p);
  renderPlayerCharts(p);
}

function renderPlayerGames(p) {
  const games = p.data?.games || [];
  const el    = document.getElementById('playerGamesTable');
  if (!games.length) {
    el.innerHTML = '<p class="empty-state">No games logged yet</p>';
    return;
  }
  el.innerHTML = `
    <div class="table-wrap">
      <table class="games-table">
        <thead><tr>
          <th>Date</th><th>Opponent</th><th>Result</th>
          <th>PTS</th><th>REB</th><th>AST</th><th>STL</th><th>FGM/A</th><th>3PM/A</th>
        </tr></thead>
        <tbody>
          ${[...games].reverse().map(g => `
          <tr>
            <td>${fmtDate(g.date)}</td>
            <td>${g.opponent}</td>
            <td class="result-${g.result}">${g.result}</td>
            <td>${g.pts}</td><td>${g.reb}</td><td>${g.ast}</td><td>${g.stl}</td>
            <td>${g.fgm}/${g.fga}</td><td>${g.tpm}/${g.tpa}</td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>`;
}

function renderPlayerTraining(p) {
  const plan = p.data?.plan;
  const el   = document.getElementById('playerTrainingDetail');
  if (!plan) {
    el.innerHTML = '<p class="empty-state">Player has no active training plan</p>';
    return;
  }
  const pct  = Math.min(100, Math.round(((plan.daysCompleted || 0) / plan.totalDays) * 100));
  const done = plan.completedDays?.length || 0;

  el.innerHTML = `
    <div class="training-plan-info">
      <div class="training-stat-row"><span>Plan</span><span>${plan.position} · ${plan.goal}</span></div>
      <div class="training-stat-row"><span>Difficulty</span><span>${plan.difficulty}</span></div>
      <div class="training-stat-row"><span>Length</span><span>${plan.totalDays} Days</span></div>
      <div class="training-stat-row"><span>Days Completed</span><span>${done} / ${plan.totalDays}</span></div>
      <div class="training-stat-row"><span>Progress</span><span>${pct}%</span></div>
      <div class="progress-bar" style="margin-top:12px">
        <div class="progress-fill" style="width:${pct}%"></div>
      </div>
    </div>
    ${plan.completedDays?.length
      ? `<div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:14px 16px">
          <div style="font-size:.75rem;font-weight:700;text-transform:uppercase;letter-spacing:.07em;color:var(--text3);margin-bottom:10px">Completed Days</div>
          <div style="display:flex;flex-wrap:wrap;gap:6px">
            ${plan.completedDays.sort((a,b)=>a-b).map(d =>
              `<span style="background:var(--bg3);border:1px solid #22c55e55;border-radius:6px;padding:4px 10px;font-size:.78rem;color:var(--green)">Day ${d}</span>`
            ).join('')}
          </div>
        </div>`
      : ''}`;
}

function renderPlayerCharts(p) {
  const games = p.data?.games || [];
  drawLineChart('playerScoringChart',  games.map(g => parseFloat(g.pts) || 0), 'PPG');
  drawBarChart('playerShootingChart',  games);
}

// Tab switching inside player detail
document.querySelectorAll('.detail-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.detail-tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.detail-tab-content').forEach(c => c.classList.remove('active'));
    tab.classList.add('active');
    document.getElementById('tab-' + tab.dataset.tab).classList.add('active');
    if (tab.dataset.tab === 'charts' && currentPlayer) renderPlayerCharts(currentPlayer);
    if (tab.dataset.tab === 'film'   && currentPlayer) renderFilmReview(currentPlayer);
  });
});

// ===========================
// FILM REVIEW SYSTEM
// ===========================
// Firestore: filmNotes/{coachId}_{playerUid}_{gameId} → { notes: [{id, ts, text, tag, createdAt}] }

let filmState = {
  player:      null,
  game:        null,      // selected game object
  notes:       [],        // loaded notes for selected game
  ytPlayer:    null,      // YouTube IFrame API player
  docId:       null,      // current Firestore doc id
};

// YouTube IFrame API — load once
let ytApiReady = false;
function ensureYTApi() {
  if (ytApiReady || document.getElementById('yt-api-script')) return;
  const s = document.createElement('script');
  s.id  = 'yt-api-script';
  s.src = 'https://www.youtube.com/iframe_api';
  document.head.appendChild(s);
}
window.onYouTubeIframeAPIReady = () => { ytApiReady = true; };

async function renderFilmReview(player) {
  filmState.player = player;
  const panel = document.getElementById('filmReviewPanel');
  const games = (player.data?.games || []).filter(g => g.film && g.film.trim());

  if (!games.length) {
    panel.innerHTML = `
      <div class="film-no-video" style="aspect-ratio:unset;padding:50px 20px;border-radius:var(--radius)">
        <div class="film-no-video-icon">🎬</div>
        <div class="film-no-video-text">No film links found</div>
        <div class="film-no-video-sub">Player hasn't attached film to any games yet</div>
      </div>`;
    return;
  }

  // Build layout shell
  panel.innerHTML = `
    <div class="film-game-strip" id="filmGameStrip"></div>
    <div class="film-review-layout">
      <div>
        <div id="filmVideoArea"></div>
        <div class="film-add-note" id="filmAddNote" style="display:none">
          <input  type="text" class="film-ts-input"    id="filmTsInput"   placeholder="0:00" title="Timestamp"/>
          <select class="film-tag-select"              id="filmTagSelect">
            <option value="General">🏷 General</option>
            <option value="Good">✅ Good</option>
            <option value="Fix">🔴 Fix This</option>
            <option value="Key Play">⭐ Key Play</option>
            <option value="Question">❓ Question</option>
          </select>
          <input  type="text" class="film-note-input"  id="filmNoteInput"  placeholder="Add a coaching note…"/>
          <button class="btn btn-primary btn-sm"       id="filmAddNoteBtn">Add Note</button>
        </div>
        <div id="filmVideoMeta" style="margin-top:10px;font-size:.78rem;color:var(--text3)"></div>
      </div>
      <div class="film-notes-panel">
        <div class="film-notes-header">
          <span>Coach Notes</span>
          <span class="film-notes-count" id="filmNotesCount">0</span>
        </div>
        <div class="film-notes-list" id="filmNotesList">
          <div class="film-empty"><div class="film-empty-icon">📝</div>Select a game to start adding timestamped notes</div>
        </div>
      </div>
    </div>`;

  // Populate game chips
  const strip = document.getElementById('filmGameStrip');
  games.forEach((g, i) => {
    const chip = document.createElement('button');
    chip.className = 'film-game-chip';
    chip.innerHTML = `<span class="chip-result chip-result-${g.result}">${g.result}</span> vs ${g.opponent} <span style="color:var(--text3)">${fmtDate(g.date)}</span>`;
    chip.addEventListener('click', () => {
      strip.querySelectorAll('.film-game-chip').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      loadFilmGame(g);
    });
    strip.appendChild(chip);
    if (i === 0) { chip.classList.add('active'); loadFilmGame(g); }
  });

  // Add note button handler
  document.getElementById('filmAddNoteBtn').addEventListener('click', addFilmNote);
  document.getElementById('filmNoteInput').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); addFilmNote(); }
  });

  ensureYTApi();
}

async function loadFilmGame(game) {
  filmState.game  = game;
  filmState.notes = [];
  filmState.docId = `${COACH.uid}_${filmState.player.uid}_${game.id}`;

  // Load existing notes from Firestore
  try {
    const snap = await db.collection('filmNotes').doc(filmState.docId).get();
    filmState.notes = snap.exists ? (snap.data().notes || []) : [];
  } catch (e) { filmState.notes = []; }

  renderVideoEmbed(game.film);
  renderNotesList();
  document.getElementById('filmAddNote').style.display = 'flex';

  const meta = document.getElementById('filmVideoMeta');
  if (meta) meta.textContent = `Film: ${game.film.length > 60 ? game.film.slice(0, 60) + '…' : game.film}`;
}

function renderVideoEmbed(url) {
  const area = document.getElementById('filmVideoArea');
  if (!area) return;

  const ytId = extractYouTubeId(url);

  if (ytId) {
    // YouTube embed with IFrame API for timestamp seeking
    area.innerHTML = `<div class="film-player-wrap"><div id="ytPlayerDiv"></div></div>`;
    // Resize the inner div to fill
    document.querySelector('.film-player-wrap').style.aspectRatio = '16/9';

    const tryCreatePlayer = () => {
      if (typeof YT !== 'undefined' && YT.Player) {
        filmState.ytPlayer = new YT.Player('ytPlayerDiv', {
          videoId: ytId,
          playerVars: { rel: 0, modestbranding: 1 },
          height: '100%', width: '100%',
        });
      } else {
        setTimeout(tryCreatePlayer, 300);
      }
    };
    tryCreatePlayer();
    return;
  }

  // Hudl / other embeddable links — try generic iframe
  if (url.includes('hudl.com') || url.includes('vimeo.com')) {
    area.innerHTML = `
      <div class="film-player-wrap">
        <iframe src="${url}" allowfullscreen allow="autoplay; fullscreen"></iframe>
      </div>`;
    return;
  }

  // Non-embeddable (Google Drive, etc.) — show link card
  area.innerHTML = `
    <div class="film-no-video">
      <div class="film-no-video-icon">🎬</div>
      <div class="film-no-video-text">Film linked — can't embed directly</div>
      <div class="film-no-video-sub" style="margin-bottom:14px">${url}</div>
      <a href="${url}" target="_blank" rel="noopener" class="btn btn-primary btn-sm">Open Film ↗</a>
    </div>`;
  filmState.ytPlayer = null;
}

function extractYouTubeId(url) {
  if (!url) return null;
  const patterns = [
    /youtube\.com\/watch\?v=([^&]+)/,
    /youtu\.be\/([^?]+)/,
    /youtube\.com\/embed\/([^?]+)/,
    /youtube\.com\/shorts\/([^?]+)/,
  ];
  for (const p of patterns) {
    const m = url.match(p);
    if (m) return m[1];
  }
  return null;
}

// Get current video time for auto-fill timestamp
function getCurrentVideoTime() {
  try {
    if (filmState.ytPlayer && typeof filmState.ytPlayer.getCurrentTime === 'function') {
      const t = Math.floor(filmState.ytPlayer.getCurrentTime());
      const m = Math.floor(t / 60);
      const s = String(t % 60).padStart(2, '0');
      return `${m}:${s}`;
    }
  } catch {}
  return '';
}

// Auto-fill timestamp on input focus
document.addEventListener('focusin', e => {
  if (e.target.id === 'filmTsInput' && !e.target.value) {
    const t = getCurrentVideoTime();
    if (t) e.target.value = t;
  }
});

async function addFilmNote() {
  const tsRaw  = document.getElementById('filmTsInput').value.trim();
  const text   = document.getElementById('filmNoteInput').value.trim();
  const tag    = document.getElementById('filmTagSelect').value;

  if (!text) {
    document.getElementById('filmNoteInput').focus();
    return;
  }

  // Normalise timestamp — accept 1:23, 83, 1m23s etc.
  const ts = normaliseTimestamp(tsRaw) || '0:00';

  const note = {
    id:        Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
    ts,
    tsSeconds: tsToSeconds(ts),
    text,
    tag,
    coachName: `${COACH.firstName} ${COACH.lastName}`.trim(),
    createdAt: new Date().toISOString(),
  };

  filmState.notes.push(note);
  filmState.notes.sort((a, b) => a.tsSeconds - b.tsSeconds);

  // Persist to Firestore
  try {
    await db.collection('filmNotes').doc(filmState.docId).set({
      coachId:   COACH.uid,
      playerUid: filmState.player.uid,
      gameId:    filmState.game.id,
      gameOpp:   filmState.game.opponent,
      gameDate:  filmState.game.date,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      notes:     filmState.notes,
    }, { merge: true });
  } catch (e) { console.warn('Save note failed:', e); }

  // Clear inputs
  document.getElementById('filmNoteInput').value = '';
  document.getElementById('filmTsInput').value   = '';

  renderNotesList(note.id);
}

function renderNotesList(highlightId) {
  const list  = document.getElementById('filmNotesList');
  const count = document.getElementById('filmNotesCount');
  if (!list) return;

  count.textContent = filmState.notes.length;

  if (!filmState.notes.length) {
    list.innerHTML = `
      <div class="film-empty">
        <div class="film-empty-icon">📝</div>
        No notes yet for this game.<br/>
        Use the form below the video to add your first timestamped note.
      </div>`;
    return;
  }

  list.innerHTML = filmState.notes.map(n => `
    <div class="film-note-card ${highlightId === n.id ? 'highlight-new' : ''}" id="fnc-${n.id}">
      <div>
        <span class="film-note-ts" data-secs="${n.tsSeconds}" onclick="seekFilmTo(${n.tsSeconds})">
          ▶ <span class="ts-play">▶</span>${n.ts}
        </span>
        <span class="film-note-tag tag-${CSS.escape(n.tag)}">${n.tag}</span>
      </div>
      <div class="film-note-text">${escHtml(n.text)}</div>
      <div class="film-note-actions">
        <button class="film-note-del" onclick="deleteFilmNote('${n.id}')" title="Delete note">✕</button>
      </div>
    </div>`).join('');

  // Scroll new note into view
  if (highlightId) {
    setTimeout(() => {
      const el = document.getElementById('fnc-' + highlightId);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 100);
  }
}

function seekFilmTo(seconds) {
  try {
    if (filmState.ytPlayer && typeof filmState.ytPlayer.seekTo === 'function') {
      filmState.ytPlayer.seekTo(seconds, true);
      filmState.ytPlayer.playVideo();
    }
  } catch {}
}

async function deleteFilmNote(noteId) {
  filmState.notes = filmState.notes.filter(n => n.id !== noteId);
  try {
    await db.collection('filmNotes').doc(filmState.docId).update({
      notes:     filmState.notes,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
    });
  } catch (e) { console.warn('Delete note failed:', e); }
  renderNotesList();
}

// Timestamp utilities
function normaliseTimestamp(raw) {
  if (!raw) return null;
  raw = raw.trim();
  // Already M:SS or MM:SS
  if (/^\d+:\d{2}$/.test(raw)) return raw;
  // Pure seconds
  if (/^\d+$/.test(raw)) {
    const s = parseInt(raw);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }
  // 1m23s or 1m 23s
  const msSplit = raw.match(/(\d+)\s*m\s*(\d+)\s*s?/i);
  if (msSplit) return `${msSplit[1]}:${String(parseInt(msSplit[2])).padStart(2, '0')}`;
  return null;
}

function tsToSeconds(ts) {
  if (!ts) return 0;
  const parts = ts.split(':').map(Number);
  return parts.length === 2 ? parts[0] * 60 + parts[1] : parts[0];
}

function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Expose helpers to inline onclick
window.seekFilmTo     = seekFilmTo;
window.deleteFilmNote = deleteFilmNote;

// Back to roster
document.getElementById('backToRosterBtn').addEventListener('click', () => {
  document.getElementById('view-player').classList.remove('active');
  showView('roster');
  renderRoster(PLAYERS);
});

// Remove player
document.getElementById('removePlayerBtn').addEventListener('click', async () => {
  if (!currentPlayer) return;
  const name = `${currentPlayer.firstName} ${currentPlayer.lastName}`;
  if (!confirm(`Remove ${name} from your roster? This cannot be undone.`)) return;
  try {
    await db.collection('players').doc(currentPlayer.uid).update({ coachId: null });
    PLAYERS = PLAYERS.filter(p => p.uid !== currentPlayer.uid);
    document.getElementById('view-player').classList.remove('active');
    showView('roster');
    renderRoster(PLAYERS);
  } catch (e) {
    alert('Error removing player: ' + e.message);
  }
});

// ===========================
// LEADERBOARD
// ===========================
document.getElementById('lbStat').addEventListener('change', renderLeaderboard);

function renderLeaderboard() {
  const stat = document.getElementById('lbStat').value;
  const el   = document.getElementById('leaderboardList');

  if (!PLAYERS.length) {
    el.innerHTML = '<p class="empty-state">No players on roster yet</p>';
    return;
  }

  const scored = PLAYERS.map(p => {
    let val;
    const avgs = calcPlayerAvgs(p);
    if (stat === 'ppg')      val = parseFloat(avgs.ppg) || 0;
    else if (stat === 'rpg') val = parseFloat(avgs.rpg) || 0;
    else if (stat === 'apg') val = parseFloat(avgs.apg) || 0;
    else if (stat === 'fg')  val = parseFloat(avgs.fg)  || 0;
    else if (stat === 'games')    val = p.data?.games?.length || 0;
    else if (stat === 'training') val = p.data?.plan?.daysCompleted || 0;
    return { ...p, _score: val };
  }).sort((a, b) => b._score - a._score);

  const statLabels = { ppg:'PPG', rpg:'RPG', apg:'APG', fg:'FG%', games:'Games', training:'Training Days' };
  const rankClasses = ['gold','silver','bronze'];

  el.innerHTML = `
    <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);overflow:hidden;overflow-x:auto">
      <table class="lb-table" style="width:100%">
        <thead><tr>
          <th>#</th><th>Player</th><th>Position</th>
          <th>Games</th><th>PPG</th><th>RPG</th><th>APG</th>
          <th style="color:var(--accent)">${statLabels[stat]}</th>
        </tr></thead>
        <tbody>
          ${scored.map((p, i) => {
            const avgs = calcPlayerAvgs(p);
            const rankCls = rankClasses[i] || '';
            const val = stat === 'fg' ? p._score.toFixed(1) + '%'
                       : stat === 'training' ? p._score + ' days'
                       : p._score.toFixed(1);
            return `
            <tr data-uid="${p.uid}">
              <td class="lb-rank ${rankCls}">${i + 1}</td>
              <td><strong style="color:var(--text)">${p.firstName} ${p.lastName}</strong></td>
              <td style="color:var(--text2)">${p.position || '—'}</td>
              <td>${p.data?.games?.length || 0}</td>
              <td>${avgs.ppg}</td><td>${avgs.rpg}</td><td>${avgs.apg}</td>
              <td class="lb-val">${val}</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>`;

  // Click row → player detail
  el.querySelectorAll('tr[data-uid]').forEach(row => {
    row.addEventListener('click', () => openPlayerDetail(row.dataset.uid));
  });
}

// ===========================
// INVITES
// ===========================
document.getElementById('openInviteModalBtn').addEventListener('click', () =>
  document.getElementById('inviteModal').classList.add('open')
);
document.getElementById('closeInviteModal').addEventListener('click', () =>
  document.getElementById('inviteModal').classList.remove('open')
);
document.getElementById('inviteModal').addEventListener('click', e => {
  if (e.target === e.currentTarget) e.currentTarget.classList.remove('open');
});

document.getElementById('copyInviteCodeBtn').addEventListener('click', () => {
  copyText(COACH?.teamCode || '');
});
document.getElementById('copyTeamCodeBtn').addEventListener('click', () => {
  copyText(COACH?.teamCode || '');
  document.getElementById('settingsSaved').textContent = '✅ Copied!';
  document.getElementById('settingsSaved').style.display = 'block';
  setTimeout(() => document.getElementById('settingsSaved').style.display = 'none', 2000);
});

document.getElementById('genLinkBtn').addEventListener('click', async () => {
  if (!COACH) return;
  const code  = generateInviteCode();
  const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  await db.collection('invites').doc(code).set({
    coachId: COACH.uid, coachTeam: COACH.team || '',
    createdAt: firebase.firestore.FieldValue.serverTimestamp(),
    expiresAt: expires, used: false, usedBy: null,
  });
  const link = `${window.location.origin}/index.html?invite=${code}`;
  document.getElementById('inviteLinkField').value = link;
  document.getElementById('inviteLinkOut').style.display = 'block';
  renderInvites();
});

document.getElementById('copyInviteLinkBtn').addEventListener('click', () => {
  copyText(document.getElementById('inviteLinkField').value);
});

document.getElementById('genInviteBtn').addEventListener('click', async () => {
  if (!COACH) return;
  const code    = generateInviteCode();
  const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  await db.collection('invites').doc(code).set({
    coachId: COACH.uid, coachTeam: COACH.team || '',
    createdAt: firebase.firestore.FieldValue.serverTimestamp(),
    expiresAt: expires, used: false, usedBy: null,
  });
  renderInvites();
});

async function renderInvites() {
  if (!COACH) return;
  const el = document.getElementById('invitesList');
  el.innerHTML = '<p style="color:var(--text3);font-size:.85rem">Loading…</p>';

  const snaps = await db.collection('invites')
    .where('coachId', '==', COACH.uid)
    .orderBy('createdAt', 'desc')
    .limit(20)
    .get();

  if (snaps.empty) {
    el.innerHTML = '<p class="empty-state">No invite codes yet. Click "+ Generate" to create one.</p>';
    return;
  }

  el.innerHTML = snaps.docs.map(doc => {
    const d = doc.data();
    const exp = d.expiresAt?.toDate ? d.expiresAt.toDate() : new Date(d.expiresAt);
    const isExpired = exp < new Date();
    const status = d.used ? 'used' : isExpired ? 'expired' : 'pending';
    const statusLabel = d.used ? 'Used' : isExpired ? 'Expired' : 'Active';
    return `
      <div class="invite-row">
        <span class="invite-code">${doc.id}</span>
        <span class="invite-meta">Expires ${exp.toLocaleDateString()}${d.usedBy ? ' · Used by player' : ''}</span>
        <span class="invite-badge ${status}">${statusLabel}</span>
        <button class="btn btn-ghost btn-sm" onclick="copyText('${doc.id}')">📋 Copy</button>
      </div>`;
  }).join('');
}

// ===========================
// SETTINGS
// ===========================
document.getElementById('saveSettingsBtn').addEventListener('click', async () => {
  if (!COACH) return;
  const updates = {
    firstName: document.getElementById('setFirst').value.trim(),
    lastName:  document.getElementById('setLast').value.trim(),
    team:      document.getElementById('setTeam').value.trim(),
    level:     document.getElementById('setLevel').value,
    bio:       document.getElementById('setBio').value.trim(),
  };
  await db.collection('coaches').doc(COACH.uid).update(updates);
  Object.assign(COACH, updates);
  applyCoachToUI();
  document.getElementById('settingsSaved').textContent = '✅ Saved!';
  document.getElementById('settingsSaved').style.display = 'block';
  setTimeout(() => document.getElementById('settingsSaved').style.display = 'none', 2500);
});

// ===========================
// CHARTS
// ===========================
function drawLineChart(canvasId, values, label) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  const W = canvas.offsetWidth || 400;
  canvas.width = W; canvas.height = 160;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, 160);

  if (!values.length) {
    ctx.fillStyle = '#525d78'; ctx.font = '13px DM Sans'; ctx.textAlign = 'center';
    ctx.fillText('No games logged yet', W / 2, 80); return;
  }

  const max = Math.max(...values, 1);
  const pad = { t: 20, r: 20, b: 30, l: 40 };
  const cW  = W - pad.l - pad.r;
  const cH  = 160 - pad.t - pad.b;

  // Grid
  [0, .25, .5, .75, 1].forEach(f => {
    const y = pad.t + cH - f * cH;
    ctx.strokeStyle = '#252a3a'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(W - pad.r, y); ctx.stroke();
    ctx.fillStyle = '#525d78'; ctx.font = '10px JetBrains Mono'; ctx.textAlign = 'right';
    ctx.fillText(Math.round(f * max), pad.l - 4, y + 4);
  });

  // Gradient fill
  const grad = ctx.createLinearGradient(0, 0, 0, cH + pad.t);
  grad.addColorStop(0, 'rgba(59,130,246,.35)');
  grad.addColorStop(1, 'rgba(59,130,246,0)');
  ctx.beginPath();
  values.forEach((v, i) => {
    const x = pad.l + (i / Math.max(values.length - 1, 1)) * cW;
    const y = pad.t + cH - (v / max) * cH;
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  });
  ctx.lineTo(pad.l + cW, pad.t + cH);
  ctx.lineTo(pad.l, pad.t + cH);
  ctx.closePath(); ctx.fillStyle = grad; ctx.fill();

  // Line
  ctx.beginPath();
  values.forEach((v, i) => {
    const x = pad.l + (i / Math.max(values.length - 1, 1)) * cW;
    const y = pad.t + cH - (v / max) * cH;
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  });
  ctx.strokeStyle = '#3b82f6'; ctx.lineWidth = 2.5; ctx.lineJoin = 'round'; ctx.stroke();

  // Dots
  values.forEach((v, i) => {
    const x = pad.l + (i / Math.max(values.length - 1, 1)) * cW;
    const y = pad.t + cH - (v / max) * cH;
    ctx.beginPath(); ctx.arc(x, y, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = '#3b82f6'; ctx.fill();
  });

  // Labels
  values.forEach((v, i) => {
    const x = pad.l + (i / Math.max(values.length - 1, 1)) * cW;
    ctx.fillStyle = '#8892aa'; ctx.font = '9px DM Sans'; ctx.textAlign = 'center';
    ctx.fillText('G' + (i + 1), x, pad.t + cH + 14);
  });
}

function drawBarChart(canvasId, games) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  const W = canvas.offsetWidth || 300;
  canvas.width = W; canvas.height = 200;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, 200);

  if (!games.length) {
    ctx.fillStyle = '#525d78'; ctx.font = '13px DM Sans'; ctx.textAlign = 'center';
    ctx.fillText('No data yet', W / 2, 100); return;
  }

  const totalFGM = games.reduce((a, g) => a + (parseFloat(g.fgm) || 0), 0);
  const totalFGA = games.reduce((a, g) => a + (parseFloat(g.fga) || 0), 0);
  const total3PM = games.reduce((a, g) => a + (parseFloat(g.tpm) || 0), 0);
  const total3PA = games.reduce((a, g) => a + (parseFloat(g.tpa) || 0), 0);
  const totalFTM = games.reduce((a, g) => a + (parseFloat(g.ftm) || 0), 0);
  const totalFTA = games.reduce((a, g) => a + (parseFloat(g.fta) || 0), 0);

  const bars = [
    { label: 'FG%',  val: totalFGA > 0 ? totalFGM / totalFGA : 0, color: '#3b82f6' },
    { label: '3PT%', val: total3PA > 0 ? total3PM / total3PA : 0, color: '#ff6b2b' },
    { label: 'FT%',  val: totalFTA > 0 ? totalFTM / totalFTA : 0, color: '#22c55e' },
  ];

  const pad = { t: 20, r: 20, b: 50, l: 50 };
  const cW  = W - pad.l - pad.r;
  const cH  = 200 - pad.t - pad.b;
  const bW  = cW / bars.length - 20;

  [0, .25, .5, .75, 1].forEach(f => {
    const y = pad.t + cH - f * cH;
    ctx.strokeStyle = '#252a3a'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(W - pad.r, y); ctx.stroke();
    ctx.fillStyle = '#525d78'; ctx.font = '10px JetBrains Mono'; ctx.textAlign = 'right';
    ctx.fillText((f * 100).toFixed(0) + '%', pad.l - 4, y + 4);
  });

  bars.forEach((b, i) => {
    const x  = pad.l + i * (cW / bars.length) + 10;
    const bH = b.val * cH;
    const y  = pad.t + cH - bH;
    const g  = ctx.createLinearGradient(0, y, 0, pad.t + cH);
    g.addColorStop(0, b.color); g.addColorStop(1, b.color + '44');
    ctx.fillStyle = g;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, bW, bH, 4); else ctx.rect(x, y, bW, bH);
    ctx.fill();
    ctx.fillStyle = '#e8eaf2'; ctx.font = '11px DM Sans'; ctx.textAlign = 'center';
    ctx.fillText((b.val * 100).toFixed(1) + '%', x + bW / 2, y - 6);
    ctx.fillStyle = '#8892aa';
    ctx.fillText(b.label, x + bW / 2, pad.t + cH + 18);
  });
}

// ===========================
// UTILITIES
// ===========================
function calcPlayerAvgs(p) {
  const games = p.data?.games || [];
  if (!games.length) return { ppg:'—', rpg:'—', apg:'—', spg:'—', fg:'—', thp:'—' };
  const n = games.length;
  const sum = k => games.reduce((a, g) => a + (parseFloat(g[k]) || 0), 0);
  const fgm = sum('fgm'), fga = sum('fga');
  const tpm = sum('tpm'), tpa = sum('tpa');
  return {
    ppg: (sum('pts') / n).toFixed(1),
    rpg: (sum('reb') / n).toFixed(1),
    apg: (sum('ast') / n).toFixed(1),
    spg: (sum('stl') / n).toFixed(1),
    fg:  fga > 0 ? ((fgm / fga) * 100).toFixed(1) + '%' : '—',
    thp: tpa > 0 ? ((tpm / tpa) * 100).toFixed(1) + '%' : '—',
  };
}

function getAvg(p, key) {
  const games = p.data?.games || [];
  if (!games.length) return 0;
  return games.reduce((a, g) => a + (parseFloat(g[key]) || 0), 0) / games.length;
}

function initials(first, last) {
  return ((first?.[0] || '') + (last?.[0] || '')).toUpperCase() || 'PL';
}

function fmtDate(d) {
  if (!d) return '—';
  const dt = typeof d === 'string' ? new Date(d + 'T00:00:00') : new Date(d);
  if (isNaN(dt)) return '—';
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function generateTeamCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

function generateInviteCode() {
  return Array.from({ length: 8 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
}

function copyText(text) {
  navigator.clipboard.writeText(text).catch(() => {
    const el = document.createElement('textarea');
    el.value = text; document.body.appendChild(el);
    el.select(); document.execCommand('copy');
    document.body.removeChild(el);
  });
}

function setVal(id, val) {
  const el = document.getElementById(id);
  if (el) el.value = val || '';
}

function setBtnLoading(id, loading) {
  const btn = document.getElementById(id);
  if (!btn) return;
  btn.disabled = loading;
  btn.textContent = loading ? 'Please wait…' : (id === 'loginBtn' ? 'Sign In' : 'Create Account');
}

function friendlyAuthError(code) {
  const map = {
    'auth/user-not-found':      'No account found with that email.',
    'auth/wrong-password':      'Incorrect password.',
    'auth/email-already-in-use':'An account with that email already exists.',
    'auth/invalid-email':       'Please enter a valid email address.',
    'auth/weak-password':       'Password must be at least 6 characters.',
    'auth/too-many-requests':   'Too many attempts. Please try again later.',
    'auth/network-request-failed': 'Network error. Check your connection.',
    'auth/invalid-api-key':     'Firebase not configured. See setup instructions.',
  };
  return map[code] || 'Something went wrong. Please try again.';
}
