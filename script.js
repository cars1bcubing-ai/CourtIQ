/* ===========================
   CourtIQ — script.js
   Vanilla JS App Logic
   =========================== */

// ===========================
// STORAGE HELPERS
// ===========================
const LS = {
  get: (k, def = null) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch { return def; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del: (k)    => { try { localStorage.removeItem(k); } catch {} },
};

// ===========================
// AUTH — multi-user via localStorage
// ===========================
// Users stored as: ciq_users = { email: { passwordHash, uid, created, profile } }
// Current session: ciq_session = uid
// Per-user data keyed by uid: ciq_data_{uid} = { games, plan, favDrills, drillsDone }

function hashPassword(pw) {
  // Simple deterministic hash (not cryptographic — suitable for local-only demo)
  let hash = 0;
  for (let i = 0; i < pw.length; i++) {
    hash = ((hash << 5) - hash) + pw.charCodeAt(i);
    hash |= 0;
  }
  return 'h_' + Math.abs(hash).toString(36) + '_' + pw.length;
}

function getUsers()         { return LS.get('ciq_users', {}); }
function saveUsers(u)       { LS.set('ciq_users', u); }
function getSession()       { return LS.get('ciq_session', null); }
function setSession(uid)    { LS.set('ciq_session', uid); }
function clearSession()     { LS.del('ciq_session'); }

function getUserByEmail(email) {
  const users = getUsers();
  return Object.values(users).find(u => u.email.toLowerCase() === email.toLowerCase()) || null;
}
function getUserByUid(uid) {
  const users = getUsers();
  return Object.values(users).find(u => u.uid === uid) || null;
}

let CURRENT_USER = null; // populated after login

function loadUserData(uid) {
  const data = LS.get('ciq_data_' + uid, {});
  STATE.games      = data.games      || [];
  STATE.plan       = data.plan       || null;
  STATE.favDrills  = data.favDrills  || [];
  STATE.drillsDone = data.drillsDone || 0;
}

function saveUserData() {
  if (!CURRENT_USER) return;
  LS.set('ciq_data_' + CURRENT_USER.uid, {
    games:      STATE.games,
    plan:       STATE.plan,
    favDrills:  STATE.favDrills,
    drillsDone: STATE.drillsDone,
  });
}

// ===========================
// STATE — per-user runtime data
// ===========================
let STATE = { games: [], plan: null, favDrills: [], drillsDone: 0 };

function saveState() {
  saveUserData();
  // Sync to Firestore in background if player is on a team
  if (getMyTeam && getMyTeam()) {
    const db = getFirestoreDb ? getFirestoreDb() : null;
    if (db) syncPlayerDataToFirestore(db);
  }
}

// ===========================
// AUTH UI
// ===========================
const authScreen = document.getElementById('authScreen');
const appShell   = document.getElementById('appShell');

function showApp() {
  authScreen.style.display = 'none';
  appShell.style.display   = 'block';
}
function showAuth() {
  authScreen.style.display = 'flex';
  appShell.style.display   = 'none';
}

// Switch panels
document.getElementById('toRegister').addEventListener('click', () => {
  document.getElementById('loginPanel').style.display    = 'none';
  document.getElementById('registerPanel').style.display = 'block';
});
document.getElementById('toLogin').addEventListener('click', () => {
  document.getElementById('registerPanel').style.display = 'none';
  document.getElementById('loginPanel').style.display    = 'block';
});

// Password visibility toggle
document.querySelectorAll('.pw-toggle').forEach(btn => {
  btn.addEventListener('click', () => {
    const inp = document.getElementById(btn.dataset.target);
    inp.type  = inp.type === 'password' ? 'text' : 'password';
    btn.textContent = inp.type === 'password' ? '👁' : '🙈';
  });
});

// LOGIN
document.getElementById('loginBtn').addEventListener('click', doLogin);
document.getElementById('loginPassword').addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });

function doLogin() {
  const email = document.getElementById('loginEmail').value.trim();
  const pw    = document.getElementById('loginPassword').value;
  const errEl = document.getElementById('loginError');
  errEl.style.display = 'none';

  if (!email || !pw) { showAuthError(errEl, 'Please fill in all fields.'); return; }
  const user = getUserByEmail(email);
  if (!user) { showAuthError(errEl, 'No account found with that email.'); return; }
  if (user.passwordHash !== hashPassword(pw)) { showAuthError(errEl, 'Incorrect password.'); return; }

  loginSuccess(user);
}

// REGISTER
document.getElementById('registerBtn').addEventListener('click', doRegister);

function doRegister() {
  const first    = document.getElementById('regFirst').value.trim();
  const last     = document.getElementById('regLast').value.trim();
  const email    = document.getElementById('regEmail').value.trim();
  const pw       = document.getElementById('regPassword').value;
  const position = document.getElementById('regPosition').value;
  const jersey   = document.getElementById('regJersey').value;
  const errEl    = document.getElementById('regError');
  errEl.style.display = 'none';

  if (!first || !last || !email || !pw) { showAuthError(errEl, 'Please fill in all required fields.'); return; }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { showAuthError(errEl, 'Please enter a valid email address.'); return; }
  if (pw.length < 6) { showAuthError(errEl, 'Password must be at least 6 characters.'); return; }
  if (getUserByEmail(email)) { showAuthError(errEl, 'An account with that email already exists.'); return; }

  const uid  = 'u_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
  const user = {
    uid, email,
    passwordHash: hashPassword(pw),
    created: new Date().toISOString(),
    profile: {
      firstName: first, lastName: last,
      position, jersey: jersey || '',
      height: '', weight: '', team: '', city: '',
      bio: '', goal: '', hand: 'Right', years: '', gradYear: '',
      strengths: '', weaknesses: '',
      hudl: '', insta: '', twitter: '', maxpreps: '',
      avatarDataUrl: '',
    }
  };

  const users = getUsers();
  users[uid] = user;
  saveUsers(users);
  loginSuccess(user);
}

function loginSuccess(user) {
  CURRENT_USER = user;
  setSession(user.uid);
  loadUserData(user.uid);
  applyProfileToUI(user.profile);
  showApp();
  init();
}

function showAuthError(el, msg) {
  el.textContent = msg;
  el.style.display = 'block';
}

// SIGN OUT
document.getElementById('signOutBtn').addEventListener('click', () => {
  if (!confirm('Sign out of CourtIQ?')) return;
  clearSession();
  CURRENT_USER = null;
  STATE = { games: [], plan: null, favDrills: [], drillsDone: 0 };
  showAuth();
  // Reset nav
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.getElementById('page-dashboard').classList.add('active');
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  document.querySelector('[data-page="dashboard"]').classList.add('active');
});

// ===========================
// PROFILE PAGE
// ===========================
function applyProfileToUI(profile) {
  if (!profile) return;
  const fullName = `${profile.firstName || ''} ${profile.lastName || ''}`.trim() || 'Player';
  const initials = ((profile.firstName?.[0] || '') + (profile.lastName?.[0] || '')).toUpperCase() || 'PL';

  // Sidebar
  document.getElementById('sidebarName').textContent = fullName;
  document.getElementById('sidebarPos').textContent  = profile.position || '—';

  // Avatars
  ['sidebarAvatar', 'topbarAvatar', 'profileAvatarCircle'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    if (profile.avatarDataUrl) {
      el.innerHTML = `<img src="${profile.avatarDataUrl}" alt="avatar" style="width:100%;height:100%;object-fit:cover;border-radius:50%"/>`;
    } else {
      el.textContent = initials;
    }
  });

  // Profile card display
  document.getElementById('profileNameDisplay').textContent = fullName;
  document.getElementById('profilePosDisplay').textContent  = profile.position || '—';
  document.getElementById('profileJerseyDisplay').textContent = profile.jersey ? '#' + profile.jersey : '#—';

  if (CURRENT_USER) {
    document.getElementById('profileEmailDisplay').textContent = CURRENT_USER.email;
    document.getElementById('profileSinceDisplay').textContent = new Date(CURRENT_USER.created).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  }

  // Fill form fields
  const fields = {
    pfFirst: 'firstName', pfLast: 'lastName', pfJersey: 'jersey',
    pfPosition: 'position', pfHeight: 'height', pfWeight: 'weight',
    pfTeam: 'team', pfCity: 'city', pfBio: 'bio', pfGoal: 'goal',
    pfHand: 'hand', pfYears: 'years', pfGradYear: 'gradYear',
    pfStrengths: 'strengths', pfWeaknesses: 'weaknesses',
    pfHudl: 'hudl', pfInsta: 'insta', pfTwitter: 'twitter', pfMaxpreps: 'maxpreps',
  };
  Object.entries(fields).forEach(([elId, key]) => {
    const el = document.getElementById(elId);
    if (el && profile[key] !== undefined) el.value = profile[key];
  });
}

// Save profile
document.getElementById('saveProfileBtn').addEventListener('click', saveProfile);

function saveProfile() {
  if (!CURRENT_USER) return;
  const get = id => { const el = document.getElementById(id); return el ? el.value : ''; };

  const profile = {
    firstName:   get('pfFirst'),
    lastName:    get('pfLast'),
    jersey:      get('pfJersey'),
    position:    get('pfPosition'),
    height:      get('pfHeight'),
    weight:      get('pfWeight'),
    team:        get('pfTeam'),
    city:        get('pfCity'),
    bio:         get('pfBio'),
    goal:        get('pfGoal'),
    hand:        get('pfHand'),
    years:       get('pfYears'),
    gradYear:    get('pfGradYear'),
    strengths:   get('pfStrengths'),
    weaknesses:  get('pfWeaknesses'),
    hudl:        get('pfHudl'),
    insta:       get('pfInsta'),
    twitter:     get('pfTwitter'),
    maxpreps:    get('pfMaxpreps'),
    avatarDataUrl: CURRENT_USER.profile.avatarDataUrl || '',
  };

  CURRENT_USER.profile = profile;
  const users = getUsers();
  users[CURRENT_USER.uid] = CURRENT_USER;
  saveUsers(users);
  applyProfileToUI(profile);
  renderTeamStatus();

  // Sync position to training plan default
  const tPos = document.getElementById('tPosition');
  if (tPos && profile.position) tPos.value = profile.position;

  // Push to Firestore so coach sees profile changes live
  if (getMyTeam && getMyTeam()) {
    const db = getFirestoreDb ? getFirestoreDb() : null;
    if (db) syncPlayerDataToFirestore(db);
  }

  showToast('✅ Profile saved!');
}

// Avatar upload
document.getElementById('avatarUpload').addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = ev => {
    if (!CURRENT_USER) return;
    CURRENT_USER.profile.avatarDataUrl = ev.target.result;
    applyProfileToUI(CURRENT_USER.profile);
  };
  reader.readAsDataURL(file);
});

// Change password
document.getElementById('changePasswordBtn').addEventListener('click', () =>
  document.getElementById('changePwModal').classList.add('open')
);
document.getElementById('closeChangePwModal').addEventListener('click', () =>
  document.getElementById('changePwModal').classList.remove('open')
);
document.getElementById('changePwBtn').addEventListener('click', () => {
  const cur     = document.getElementById('cpCurrent').value;
  const nw      = document.getElementById('cpNew').value;
  const confirm = document.getElementById('cpConfirm').value;
  const errEl   = document.getElementById('changePwError');
  errEl.style.display = 'none';

  if (!CURRENT_USER) return;
  if (hashPassword(cur) !== CURRENT_USER.passwordHash) { showAuthError(errEl, 'Current password is incorrect.'); return; }
  if (nw.length < 6) { showAuthError(errEl, 'New password must be at least 6 characters.'); return; }
  if (nw !== confirm) { showAuthError(errEl, 'Passwords do not match.'); return; }

  CURRENT_USER.passwordHash = hashPassword(nw);
  const users = getUsers();
  users[CURRENT_USER.uid] = CURRENT_USER;
  saveUsers(users);
  document.getElementById('changePwModal').classList.remove('open');
  ['cpCurrent','cpNew','cpConfirm'].forEach(id => document.getElementById(id).value = '');
  showToast('🔒 Password updated!');
});

// Delete account
document.getElementById('deleteAccountBtn').addEventListener('click', () => {
  if (!confirm('This will permanently delete your account and all data. Are you sure?')) return;
  if (!confirm('Last chance — this cannot be undone.')) return;
  const uid = CURRENT_USER.uid;
  const users = getUsers();
  delete users[uid];
  saveUsers(users);
  LS.del('ciq_data_' + uid);
  clearSession();
  CURRENT_USER = null;
  STATE = { games: [], plan: null, favDrills: [], drillsDone: 0 };
  showAuth();
});

// Toast helper
function showToast(msg) {
  const t = document.createElement('div');
  t.className = 'profile-toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3000);
}

// ===========================
// BOOT — check session on load
// ===========================
(function boot() {
  const uid = getSession();
  if (uid) {
    const user = getUserByUid(uid);
    if (user) { loginSuccess(user); return; }
  }
  showAuth();
})();



// ===========================
// NAVIGATION  (set up after DOM ready)
// ===========================
function setupNav() {
  const navItems = document.querySelectorAll('.nav-item');
  const pages    = document.querySelectorAll('.page');

  window.showPage = function(id) {
    pages.forEach(p => p.classList.remove('active'));
    navItems.forEach(n => n.classList.remove('active'));
    const page = document.getElementById('page-' + id);
    if (page) page.classList.add('active');
    const btn  = document.querySelector(`[data-page="${id}"]`);
    if (btn)  btn.classList.add('active');
    document.getElementById('sidebar').classList.remove('mobile-open');
    if (id === 'dashboard') renderDashboard();
    if (id === 'stats')     renderStats();
    if (id === 'gamelog')   renderGameLog();
    if (id === 'drills')    renderDrills();
    if (id === 'profile' && CURRENT_USER) { applyProfileToUI(CURRENT_USER.profile); renderTeamStatus(); renderRecruitingCard(); }
  };

  navItems.forEach(n => n.addEventListener('click', () => window.showPage(n.dataset.page)));

  const menuToggle = document.getElementById('menuToggle');
  if (menuToggle) menuToggle.addEventListener('click', () =>
    document.getElementById('sidebar').classList.toggle('mobile-open')
  );
}

// ===========================
// DATE (set during init)
// ===========================
function setupDate() {
  const dateEl = document.getElementById('headerDate');
  if (!dateEl) return;
  const now = new Date();
  const days = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  dateEl.textContent = `${days[now.getDay()]}, ${months[now.getMonth()]} ${now.getDate()} ${now.getFullYear()}`;
}

// ===========================
// STAT UTILITIES
// ===========================
function avg(arr, key) {
  const vals = arr.map(g => parseFloat(g[key]) || 0);
  if (!vals.length) return null;
  return (vals.reduce((a, b) => a + b, 0) / vals.length);
}
function pct(made, att) {
  const m = parseFloat(made) || 0, a = parseFloat(att) || 0;
  return a > 0 ? ((m / a) * 100) : null;
}
function fmt(v, dec = 1) {
  if (v === null || v === undefined || isNaN(v)) return '—';
  return v.toFixed(dec);
}
function fmtPct(v) { return v === null ? '—' : v.toFixed(1) + '%'; }

function calcAverages(games) {
  if (!games.length) return null;
  const n = games.length;
  const sum = k => games.reduce((a, g) => a + (parseFloat(g[k]) || 0), 0);
  const totalFGM = sum('fgm'), totalFGA = sum('fga');
  const total3PM = sum('tpm'), total3PA = sum('tpa');
  return {
    ppg:  fmt(sum('pts') / n),
    rpg:  fmt(sum('reb') / n),
    apg:  fmt(sum('ast') / n),
    spg:  fmt(sum('stl') / n),
    bpg:  fmt(sum('blk') / n),
    tpg:  fmt(sum('to')  / n),
    fg:   fmtPct(totalFGA > 0 ? (totalFGM / totalFGA * 100) : null),
    thp:  fmtPct(total3PA > 0 ? (total3PM / total3PA * 100) : null),
    wins: games.filter(g => g.result === 'W').length,
    losses: games.filter(g => g.result === 'L').length,
  };
}

// ===========================
// DASHBOARD
// ===========================
function renderDashboard() {
  const games = STATE.games;
  const avgs  = calcAverages(games);

  // greeting
  const h = now.getHours();
  const greet = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  const firstName = CURRENT_USER?.profile?.firstName ? `, ${CURRENT_USER.profile.firstName}` : '';
  document.getElementById('dashGreeting').textContent = `${greet}${firstName}. Let's get better today.`;

  // stat cards
  if (avgs) {
    document.getElementById('dashPPG').textContent = avgs.ppg;
    document.getElementById('dashAPG').textContent = avgs.apg;
    document.getElementById('dashRPG').textContent = avgs.rpg;
    document.getElementById('dash3PT').textContent = avgs.thp;
    document.getElementById('dashFG').textContent  = avgs.fg;
  }
  document.getElementById('dashGames').textContent = games.length;

  // training progress
  if (STATE.plan) {
    const p = STATE.plan;
    const pct = Math.min(100, Math.round((p.daysCompleted || 0) / p.totalDays * 100));
    document.getElementById('planName').textContent = `${p.position} — ${p.goal}`;
    document.getElementById('planPct').textContent  = pct + '%';
    document.getElementById('planProgress').style.width = pct + '%';
    document.getElementById('planDays').textContent = `${p.daysCompleted || 0} / ${p.totalDays} days completed`;
    document.getElementById('activePlanBadge').textContent = p.difficulty;
  }

  // activity
  document.getElementById('drillsCompleted').textContent = STATE.drillsDone;
  document.getElementById('gamesLogged').textContent     = games.length;
  document.getElementById('savedDrills').textContent     = STATE.favDrills.length;

  // recent games
  const rgEl = document.getElementById('recentGames');
  if (games.length === 0) {
    rgEl.innerHTML = '<p class="empty-state">No games logged yet</p>';
  } else {
    const recent = [...games].reverse().slice(0, 4);
    rgEl.innerHTML = recent.map(g => `
      <div class="recent-game-item">
        <span class="rg-result ${g.result}">${g.result}</span>
        <span>${g.opponent}</span>
        <span class="rg-stat">${g.pts}pts / ${g.ast}ast / ${g.reb}reb</span>
      </div>
    `).join('');
  }

  // trend chart
  renderMiniTrendChart('dashTrendChart', games.slice(-8));

  // player badge
  if (STATE.plan) {
    document.getElementById('playerBadge').querySelector('.player-pos').textContent = STATE.plan.position;
  }
}

// ===========================
// TRAINING PLAN GENERATOR
// ===========================
const generateBtn = document.getElementById('generatePlanBtn');
generateBtn.addEventListener('click', generatePlan);

const DRILL_DB_BY_GOAL = {
  Shooting:    ['Form shooting (10 min)', 'Catch & shoot (12 min)', 'Pull-up jumper (10 min)', 'Spot shooting drill (15 min)', 'Elbow jumpers (10 min)', 'Free throw routine (8 min)'],
  Handles:     ['Two-ball dribbling (10 min)', 'Crossover series (12 min)', 'Spider dribble (8 min)', 'Change of pace drill (10 min)', 'Tennis ball dribble (8 min)', 'Figure-8 dribble (6 min)'],
  Finishing:   ['Euro step layups (10 min)', 'Floater series (12 min)', 'Contact finishing (15 min)', 'Reverse layup drill (8 min)', 'Up-and-under moves (10 min)', 'Power layup (8 min)'],
  Defense:     ['Defensive slides (12 min)', 'Close-out drill (10 min)', 'Ball pressure series (10 min)', 'Deny the wing drill (8 min)', 'Charge taking practice (10 min)', 'Box-out drill (8 min)'],
  Athleticism: ['Box jumps (10 min)', 'Sprint intervals (15 min)', 'Cone agility drill (12 min)', 'Jump rope (8 min)', 'Lateral bounds (10 min)', 'Reactive drill (10 min)'],
};
const WARMUP_DRILLS = ['Dynamic stretching (5 min)', 'Jog / layups (5 min)', 'Ball-handling warmup (5 min)'];
const CONDITIONING  = ['Suicides (8 min)', 'Half-court sprints (6 min)', '3/4 court sprint series (8 min)'];

const DIFFICULTY_CONFIG = {
  Easy:   { durationMult: 0.7, repMult: 0.7, sectionCount: 3 },
  Normal: { durationMult: 1.0, repMult: 1.0, sectionCount: 4 },
  Hard:   { durationMult: 1.3, repMult: 1.3, sectionCount: 5 },
  Pro:    { durationMult: 1.7, repMult: 1.7, sectionCount: 6 },
};

function generatePlan() {
  const height   = document.getElementById('tHeight').value || '?';
  const weight   = document.getElementById('tWeight').value || '?';
  const position = document.getElementById('tPosition').value;
  const goal     = document.getElementById('tGoal').value;
  const days     = parseInt(document.getElementById('tLength').value);
  const diff     = document.getElementById('tDifficulty').value;

  const cfg = DIFFICULTY_CONFIG[diff];
  const goalDrills = DRILL_DB_BY_GOAL[goal] || DRILL_DB_BY_GOAL.Shooting;

  // Build day plans
  const planDays = [];
  for (let i = 1; i <= days; i++) {
    if (i % 7 === 0) { planDays.push({ day: i, rest: true }); continue; }
    const sections = [];
    // Warmup always
    sections.push({ name: 'Warmup', drills: WARMUP_DRILLS.slice(0, 2) });
    // Goal-specific section
    const gDrills = shuffle([...goalDrills]).slice(0, Math.min(cfg.sectionCount, goalDrills.length));
    sections.push({ name: goal, drills: gDrills });
    // Always add shooting if goal isn't shooting
    if (goal !== 'Shooting' && cfg.sectionCount >= 4) {
      sections.push({ name: 'Shooting', drills: shuffle([...DRILL_DB_BY_GOAL.Shooting]).slice(0, 2) });
    }
    // Conditioning
    if (cfg.sectionCount >= 4) {
      sections.push({ name: 'Conditioning', drills: CONDITIONING.slice(0, diff === 'Easy' ? 1 : 2) });
    }
    planDays.push({ day: i, rest: false, sections });
  }

  STATE.plan = { position, goal, totalDays: days, difficulty: diff, height, weight, daysCompleted: 0, completedDays: [], created: Date.now(), days: planDays };
  saveState();

  // Update active plan info card
  document.getElementById('activePlanBadge').textContent = diff;
  updateActivePlanCard();
  renderPlanOutput(planDays);
}

function renderPlanOutput(planDays) {
  const area = document.getElementById('planOutputArea');
  const completed = STATE.plan ? (STATE.plan.completedDays || []) : [];

  // Streak bar — show first 30 days max as dots
  const totalDays  = planDays.filter(d => !d.rest).length;
  const doneDays   = completed.length;
  const streakDots = planDays.filter(d => !d.rest).slice(0, 30).map(d => {
    const isDone = completed.includes(d.day);
    const isNext = !isDone && !completed.includes(d.day) && d.day === nextIncompleteDay(planDays, completed);
    return `<div class="streak-dot ${isDone ? 'done' : isNext ? 'today' : ''}" title="Day ${d.day}"></div>`;
  }).join('');

  const streakCount = calcStreak(planDays, completed);

  area.innerHTML = `
    <div class="streak-bar">
      <div class="streak-item"><span class="streak-num">${doneDays}</span>&nbsp;Days Done</div>
      <div class="streak-item">🔥&nbsp;<span class="streak-num">${streakCount}</span>&nbsp;Day Streak</div>
      <div class="streak-item">${totalDays - doneDays} remaining</div>
      <div class="streak-dots">${streakDots}</div>
    </div>
  ` + planDays.reduce((html, d, idx) => {
    // Group into weeks
    if (idx % 7 === 0) {
      if (idx > 0) html += '</div></div>';
      html += `<div class="plan-week"><div class="plan-week-title">Week ${Math.floor(idx / 7) + 1}</div><div class="plan-days-grid">`;
    }
    const isDone = completed.includes(d.day);
    if (d.rest) {
      html += `<div class="rest-day-card">Day ${d.day}<br>🛌 Rest & Recovery</div>`;
    } else {
      html += `
        <div class="day-card ${isDone ? 'completed' : ''}" data-day="${d.day}">
          <div class="day-card-header">
            <span>Day ${d.day}</span>
            <div style="display:flex;align-items:center;gap:7px;">
              ${isDone ? '<span class="day-complete-badge">✅ Done</span>' : `<span class="day-duration">~${estimateDuration(d)} min</span>`}
            </div>
          </div>
          <div class="day-card-body">
            ${d.sections.map(s => `
              <div class="workout-section">
                <div class="workout-section-title">${s.name}</div>
                ${s.drills.map(dr => `
                  <div class="workout-drill-item">
                    <span>${dr.split('(')[0].trim()}</span>
                    <span class="drill-time">${extractTime(dr)}</span>
                  </div>`).join('')}
              </div>`).join('')}
            <div style="margin-top:10px;font-size:.74rem;color:var(--text3);text-align:center">
              Tap for full instructions →
            </div>
          </div>
        </div>`;
    }
    if (idx === planDays.length - 1) html += '</div></div>';
    return html;
  }, '');

  // Attach click listeners
  area.querySelectorAll('.day-card[data-day]').forEach(card => {
    card.addEventListener('click', () => {
      const dayNum = parseInt(card.dataset.day);
      openDayModal(dayNum);
    });
  });
}

function nextIncompleteDay(planDays, completed) {
  const next = planDays.find(d => !d.rest && !completed.includes(d.day));
  return next ? next.day : null;
}

function calcStreak(planDays, completed) {
  // Count consecutive completed days ending at the most recent
  const workDays = planDays.filter(d => !d.rest).map(d => d.day).sort((a, b) => a - b);
  let streak = 0;
  for (let i = workDays.length - 1; i >= 0; i--) {
    if (completed.includes(workDays[i])) streak++;
    else break;
  }
  return streak;
}

// ===========================
// DAY DETAIL MODAL
// ===========================
let currentDayNum = null;

function openDayModal(dayNum) {
  if (!STATE.plan) return;
  const dayData  = STATE.plan.days.find(d => d.day === dayNum);
  if (!dayData || dayData.rest) return;

  currentDayNum  = dayNum;
  const completed = STATE.plan.completedDays || [];
  const isDone    = completed.includes(dayNum);
  const totalDays = STATE.plan.totalDays;

  document.getElementById('dayModalTitle').textContent = `Day ${dayNum} Workout`;
  document.getElementById('dayModalSub').textContent =
    `${STATE.plan.position} · ${STATE.plan.goal} · ${STATE.plan.difficulty} · ~${estimateDuration(dayData)} min`;

  const completeBtn = document.getElementById('dayCompleteBtn');
  if (isDone) {
    completeBtn.textContent = '↩ Mark Incomplete';
    completeBtn.className   = 'btn btn-ghost btn-sm';
  } else {
    completeBtn.textContent = '✅ Complete Day';
    completeBtn.className   = 'btn btn-primary btn-sm';
  }

  // Build body: each section with expandable drill cards
  let bodyHtml = '';
  dayData.sections.forEach(section => {
    bodyHtml += `<div class="day-section-label">${sectionIcon(section.name)} ${section.name}</div>`;
    section.drills.forEach((drillName, di) => {
      const cleanName = drillName.split('(')[0].trim();
      const time      = extractTime(drillName);
      // Try to match against DRILLS library for full detail
      const libDrill  = findDrillByName(cleanName);
      const blockId   = `ddblock-${dayNum}-${section.name.replace(/\s/g,'')}-${di}`;

      if (libDrill) {
        bodyHtml += `
          <div class="day-drill-block" id="${blockId}">
            <div class="day-drill-block-header" onclick="toggleDrillBlock('${blockId}')">
              <div class="day-drill-block-name">
                <span class="drill-diff diff-${libDrill.diff.replace(' ','')}" style="font-size:.65rem;padding:2px 6px">${libDrill.diff}</span>
                ${libDrill.name}
              </div>
              <div class="day-drill-block-meta">
                ${time ? `<span>⏱ ${time}</span>` : ''}
                <span>🎯 ${libDrill.reps}</span>
                <span class="day-drill-expand" id="expand-${blockId}">▼</span>
              </div>
            </div>
            <div class="day-drill-detail" id="detail-${blockId}">
              <div style="font-size:.75rem;color:var(--text3);margin-bottom:6px;">🏀 Equipment: ${libDrill.equip}</div>
              <ol class="day-drill-steps">${libDrill.steps.map(s => `<li>${s}</li>`).join('')}</ol>
              <a href="${libDrill.vid}" target="_blank" rel="noopener"
                 style="font-size:.78rem;color:var(--accent);text-decoration:none;display:inline-flex;align-items:center;gap:5px;margin-top:4px;">
                🎥 Watch on YouTube →
              </a>
            </div>
          </div>`;
      } else {
        // Generic drill without library entry
        bodyHtml += `
          <div class="day-drill-block">
            <div class="day-drill-block-header" style="cursor:default">
              <div class="day-drill-block-name">${cleanName}</div>
              <div class="day-drill-block-meta">${time ? `<span>⏱ ${time}</span>` : ''}</div>
            </div>
          </div>`;
      }
    });
  });

  // Nav + done button at bottom
  const allWorkDays = STATE.plan.days.filter(d => !d.rest).map(d => d.day);
  const curIdx      = allWorkDays.indexOf(dayNum);
  const prevDay     = curIdx > 0 ? allWorkDays[curIdx - 1] : null;
  const nextDay     = curIdx < allWorkDays.length - 1 ? allWorkDays[curIdx + 1] : null;

  bodyHtml += `
    <div class="day-modal-footer">
      <div class="day-nav-btns">
        ${prevDay ? `<button class="btn btn-ghost btn-sm" onclick="openDayModal(${prevDay})">← Day ${prevDay}</button>` : '<span></span>'}
        ${nextDay ? `<button class="btn btn-ghost btn-sm" onclick="openDayModal(${nextDay})">Day ${nextDay} →</button>` : ''}
      </div>
      ${!isDone
        ? `<button class="btn btn-primary" onclick="completeDay(${dayNum})">✅ Mark Day ${dayNum} Complete</button>`
        : `<button class="btn btn-ghost" onclick="uncompleteDay(${dayNum})">↩ Undo Completion</button>`}
    </div>`;

  document.getElementById('dayModalBody').innerHTML = bodyHtml;
  document.getElementById('dayModal').classList.add('open');
}

function toggleDrillBlock(blockId) {
  const detail = document.getElementById('detail-' + blockId);
  const expand = document.getElementById('expand-' + blockId);
  if (!detail) return;
  detail.classList.toggle('open');
  if (expand) expand.classList.toggle('open');
}

function findDrillByName(name) {
  const n = name.toLowerCase().trim();
  return DRILLS.find(d => d.name.toLowerCase().includes(n) || n.includes(d.name.toLowerCase().split(' ').slice(0, 2).join(' ')));
}

function sectionIcon(name) {
  const icons = { Warmup: '🔥', Shooting: '🎯', Handles: '🏀', 'Ball Handling': '🏀', Finishing: '💥', Defense: '🛡️', Conditioning: '⚡', Passing: '📤', Footwork: '👟' };
  return icons[name] || '▸';
}

function completeDay(dayNum) {
  if (!STATE.plan) return;
  if (!STATE.plan.completedDays) STATE.plan.completedDays = [];
  if (!STATE.plan.completedDays.includes(dayNum)) {
    STATE.plan.completedDays.push(dayNum);
    STATE.plan.daysCompleted = STATE.plan.completedDays.length;
    STATE.drillsDone += (STATE.plan.days.find(d => d.day === dayNum)?.sections.reduce((t, s) => t + s.drills.length, 0) || 0);
    saveState();
  }
  // Close modal and re-render plan
  document.getElementById('dayModal').classList.remove('open');
  renderPlanOutput(STATE.plan.days);
  updateActivePlanCard();
}

function uncompleteDay(dayNum) {
  if (!STATE.plan || !STATE.plan.completedDays) return;
  STATE.plan.completedDays = STATE.plan.completedDays.filter(d => d !== dayNum);
  STATE.plan.daysCompleted = STATE.plan.completedDays.length;
  saveState();
  document.getElementById('dayModal').classList.remove('open');
  renderPlanOutput(STATE.plan.days);
  updateActivePlanCard();
}

function updateActivePlanCard() {
  if (!STATE.plan) return;
  const pct = Math.min(100, Math.round((STATE.plan.daysCompleted || 0) / STATE.plan.totalDays * 100));
  const infoEl = document.getElementById('activePlanInfo');
  if (infoEl) {
    infoEl.innerHTML = `
      <div class="plan-summary-item"><span>Position</span><span>${STATE.plan.position}</span></div>
      <div class="plan-summary-item"><span>Goal</span><span>${STATE.plan.goal}</span></div>
      <div class="plan-summary-item"><span>Length</span><span>${STATE.plan.totalDays} Days</span></div>
      <div class="plan-summary-item"><span>Difficulty</span><span>${STATE.plan.difficulty}</span></div>
      <div style="margin-top:14px;">
        <div class="progress-label"><span>Progress</span><span>${pct}%</span></div>
        <div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>
        <p class="sub-text">${STATE.plan.daysCompleted} / ${STATE.plan.totalDays} days completed</p>
      </div>`;
  }
}

// Close day modal
document.getElementById('closeDayModal').addEventListener('click', () =>
  document.getElementById('dayModal').classList.remove('open')
);
document.getElementById('dayModal').addEventListener('click', e => {
  if (e.target === e.currentTarget) e.currentTarget.classList.remove('open');
});
// Header complete button
document.getElementById('dayCompleteBtn').addEventListener('click', () => {
  if (currentDayNum === null) return;
  const isDone = (STATE.plan.completedDays || []).includes(currentDayNum);
  isDone ? uncompleteDay(currentDayNum) : completeDay(currentDayNum);
});

function estimateDuration(dayPlan) {
  return dayPlan.sections.reduce((total, s) =>
    total + s.drills.reduce((t, d) => t + (extractMinutes(d) || 8), 0), 0);
}
function extractTime(drill) { const m = drill.match(/\((\d+) min\)/); return m ? m[1] + 'min' : ''; }
function extractMinutes(drill) { const m = drill.match(/\((\d+) min\)/); return m ? parseInt(m[1]) : 0; }
function shuffle(arr) { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; }

// ===========================
// DRILLS LIBRARY
// ===========================
const DRILLS = [
  // SHOOTING
  { id: 1,  name: 'Form Shooting Drill',        cat: 'Shooting',     diff: 'Beginner',     equip: 'Basketball, Hoop',    reps: '50 makes',    steps: ['Stand 3 feet from the basket', 'Align your shooting hand under the ball', 'Use one hand to shoot focusing on arc and follow-through', 'Watch wrist flick on every rep', 'Track makes and concentrate on pure form'], vid: 'https://www.youtube.com/results?search_query=form+shooting+drill+basketball' },
  { id: 2,  name: 'Catch & Shoot Spots',        cat: 'Shooting',     diff: 'Intermediate', equip: 'Basketball, Hoop, Partner', reps: '10 per spot (5 spots)', steps: ['Set up at 5 spots around the arc', 'Have partner pass to you', 'Catch in shooting pocket immediately', 'Release quickly — no hesitation', 'Track percentage per spot'], vid: 'https://www.youtube.com/results?search_query=catch+and+shoot+basketball+drill' },
  { id: 3,  name: 'Pull-Up Jumper Drill',       cat: 'Shooting',     diff: 'Intermediate', equip: 'Basketball, Hoop',    reps: '3 sets × 10',   steps: ['Start at half court with the ball', 'Drive toward the elbow at game speed', 'Plant and pull up at the elbow', 'Focus on balance and consistent release', 'Alternate left and right elbow'], vid: 'https://www.youtube.com/results?search_query=pull+up+jumper+drill' },
  { id: 4,  name: 'Elbow Jumper Series',        cat: 'Shooting',     diff: 'Intermediate', equip: 'Basketball, Hoop',    reps: '5 sets × 8',    steps: ['Start at right elbow', 'Shoot 5 makes then move to left elbow', 'Focus on consistent shot pocket', 'Land on balance — no fading', 'Use chair as passer simulation if alone'], vid: 'https://www.youtube.com/results?search_query=elbow+jumper+basketball+workout' },
  { id: 5,  name: 'Free Throw Routine',         cat: 'Shooting',     diff: 'Beginner',     equip: 'Basketball, Hoop',    reps: '100 FTs',       steps: ['Step to the line with a consistent pre-shot routine', 'Dribble the same number of times each rep', 'Breathe in, shoot on exhale', 'Follow through and hold the finish', 'Track makes / misses every session'], vid: 'https://www.youtube.com/results?search_query=free+throw+routine+basketball' },
  { id: 6,  name: 'Corner Three Shooting',      cat: 'Shooting',     diff: 'Intermediate', equip: 'Basketball, Hoop',    reps: '10 per corner',  steps: ['Post up in left corner', 'Shoot 10 threes focused on balance', 'Move to right corner — 10 more', 'Get a rebounder or use a ball return', 'Track makes percentage each corner'], vid: 'https://www.youtube.com/results?search_query=corner+three+shooting+drill' },
  { id: 7,  name: 'Stepback Three Drill',       cat: 'Shooting',     diff: 'Advanced',     equip: 'Basketball, Hoop',    reps: '5 sets × 5',    steps: ['Start at the top of the key with the ball', 'Take 2 hard dribbles toward basket', 'Plant hard on inside foot and step back', 'Rise and fire — stay balanced', 'Add a defender for live reps'], vid: 'https://www.youtube.com/results?search_query=stepback+three+point+drill+basketball' },
  { id: 8,  name: 'Off-Screen Shooting',        cat: 'Shooting',     diff: 'Advanced',     equip: 'Basketball, Hoop, Chair', reps: '3 sets × 10', steps: ['Set a chair to simulate a screen', 'Sprint off the chair at game speed', 'Catch the imaginary pass in your shooting pocket', 'Shoot in rhythm without slowing down', 'Practice both curl and flare movements'], vid: 'https://www.youtube.com/results?search_query=off+screen+shooting+drill+basketball' },
  { id: 9,  name: 'One Motion Shooting',        cat: 'Shooting',     diff: 'Beginner',     equip: 'Basketball, Hoop',    reps: '60 reps',       steps: ['Start close — 5 feet from hoop', 'Catch ball low in shooting pocket', 'In one fluid motion — up and release', 'No dipping or re-loading', 'Move back a foot every 10 makes'], vid: 'https://www.youtube.com/results?search_query=one+motion+shooting+basketball' },
  { id: 10, name: 'Mid-Range Money Series',     cat: 'Shooting',     diff: 'Intermediate', equip: 'Basketball, Hoop',    reps: '40 reps',       steps: ['Set up at 4 mid-range spots', 'Shot fake to defender — then shoot', 'Off the dribble: 2 dribbles then shot', 'Track makes per spot', 'Rotate clockwise each round'], vid: 'https://www.youtube.com/results?search_query=midrange+shooting+workout+basketball' },

  // BALL HANDLING
  { id: 11, name: 'Two-Ball Dribbling',         cat: 'Ball Handling', diff: 'Intermediate', equip: '2 Basketballs',       reps: '3 × 60 sec',   steps: ['Get two balls at hip height', 'Alternate dribbles — right, left, right', 'Keep eyes up the entire time', 'Gradually increase pace', 'Add crossovers: both balls cross simultaneously'], vid: 'https://www.youtube.com/results?search_query=two+ball+dribbling+drill+basketball' },
  { id: 12, name: 'Crossover Series',           cat: 'Ball Handling', diff: 'Beginner',     equip: 'Basketball',          reps: '4 × 45 sec',   steps: ['Start in athletic stance', 'Dribble right, crossover to left, crossover back', 'Low and quick — not sloppy', 'Add momentum: lean into each cross', 'Finish series with a full-speed drive'], vid: 'https://www.youtube.com/results?search_query=crossover+dribbling+drill+basketball' },
  { id: 13, name: 'Spider Dribble',             cat: 'Ball Handling', diff: 'Intermediate', equip: 'Basketball',          reps: '4 × 30 sec',   steps: ['Stand with legs shoulder-width apart', 'Dribble front right, front left, back right, back left — one tap each', 'Speed up gradually', 'Keep fingertips on ball — not palms', 'Forward and reverse direction each set'], vid: 'https://www.youtube.com/results?search_query=spider+dribble+drill' },
  { id: 14, name: 'Between the Legs Walk',      cat: 'Ball Handling', diff: 'Beginner',     equip: 'Basketball',          reps: '2 lengths of court', steps: ['Walk forward while dribbling between legs each step', 'Push ball through on your stride leg', 'Stay low and in control', 'Increase speed to a jog when comfortable', 'Return with behind-the-back instead'], vid: 'https://www.youtube.com/results?search_query=between+the+legs+dribbling+walk+basketball' },
  { id: 15, name: 'Tennis Ball Dribbling',      cat: 'Ball Handling', diff: 'Advanced',     equip: 'Basketball, Tennis Ball', reps: '5 × 45 sec', steps: ['Dribble basketball with dominant hand', 'Toss tennis ball in air with other hand', 'Catch tennis ball while maintaining dribble', 'Switch: dribble with weak hand, toss with strong', 'Add crossovers every 5 seconds'], vid: 'https://www.youtube.com/results?search_query=tennis+ball+dribbling+drill' },
  { id: 16, name: 'In & Out Crossover',         cat: 'Ball Handling', diff: 'Intermediate', equip: 'Basketball, Cones',   reps: '3 × 45 sec',   steps: ['Set up 3 cones in a straight line', 'Approach first cone — in and out move', 'Attack the next cone at full speed', 'Crossover at the second cone', 'Through the legs at the third cone'], vid: 'https://www.youtube.com/results?search_query=in+and+out+crossover+drill+basketball' },
  { id: 17, name: 'Pound Dribble Series',       cat: 'Ball Handling', diff: 'Beginner',     equip: 'Basketball',          reps: '3 × 60 sec',   steps: ['Right hand pound for 20 seconds', 'Left hand pound for 20 seconds', 'Alternate with crossover every 5 pounds', 'Keep body low throughout', 'Eyes forward — no looking down'], vid: 'https://www.youtube.com/results?search_query=pound+dribble+series+basketball' },
  { id: 18, name: 'Change-of-Pace Drill',       cat: 'Ball Handling', diff: 'Intermediate', equip: 'Basketball, Cones',   reps: '5 reps',       steps: ['Start at one end of court', 'Walk dribble for 5 steps', 'Explode to full speed for 5 steps', 'Back to walk — alternate all court', 'Use head fake before each burst'], vid: 'https://www.youtube.com/results?search_query=change+of+pace+basketball+dribble+drill' },
  { id: 19, name: 'Hesitation Move Drill',      cat: 'Ball Handling', diff: 'Advanced',     equip: 'Basketball, Hoop',    reps: '4 sets × 6',   steps: ['Drive hard toward defender / cone', 'Hesi: slow body — keep ball bouncing fast', 'Gauge defender reaction', 'If frozen — burst by for layup', 'If closed out — crossover or stepback'], vid: 'https://www.youtube.com/results?search_query=hesitation+basketball+drill' },
  { id: 20, name: 'Full Court Combo Dribble',   cat: 'Ball Handling', diff: 'Advanced',     equip: 'Basketball',          reps: '4 lengths',    steps: ['Start baseline with crossover', '2 dribbles — between legs', '2 dribbles — behind back', '2 dribbles — spin move', 'Finish with layup or pull-up'], vid: 'https://www.youtube.com/results?search_query=full+court+dribbling+combo+basketball' },

  // FINISHING
  { id: 21, name: 'Euro Step Layup',            cat: 'Finishing',    diff: 'Intermediate', equip: 'Basketball, Hoop',    reps: '3 × 10',       steps: ['Drive baseline at game speed', 'Take a long gather step right', 'Step left to avoid help defender', 'Use off hand to protect ball', 'Finish soft off the glass'], vid: 'https://www.youtube.com/results?search_query=euro+step+layup+drill' },
  { id: 22, name: 'Floater Series',             cat: 'Finishing',    diff: 'Advanced',     equip: 'Basketball, Hoop',    reps: '3 × 8',        steps: ['Attack the paint from both sides', 'Two dribbles then gather early', 'Pop up high — not flat', 'Use high arc to clear shot blockers', 'Practice both hands equally'], vid: 'https://www.youtube.com/results?search_query=floater+finishing+basketball+drill' },
  { id: 23, name: 'Mikan Drill',                cat: 'Finishing',    diff: 'Beginner',     equip: 'Basketball, Hoop',    reps: '50 makes',     steps: ['Stand under the basket', 'Alternate left and right side layups', 'No dribble — catch off the board', 'Keep ball high — chin level', 'Increase speed each set'], vid: 'https://www.youtube.com/results?search_query=mikan+drill+basketball' },
  { id: 24, name: 'Reverse Layup Drill',        cat: 'Finishing',    diff: 'Intermediate', equip: 'Basketball, Hoop',    reps: '3 × 10',       steps: ['Come down the lane from right side', 'Keep ball on right side past the backboard', 'Reverse and use right hand on opposite side', 'Use the rim as your shield', 'Same from left side with left hand'], vid: 'https://www.youtube.com/results?search_query=reverse+layup+drill+basketball' },
  { id: 25, name: 'Up-and-Under Move',          cat: 'Finishing',    diff: 'Advanced',     equip: 'Basketball, Hoop',    reps: '3 × 10',       steps: ['Post up in low block', 'Fake a shot with ball and eyes', 'Step through as defender jumps', 'Finish on the other side softly', 'Add contact from partner or pad'], vid: 'https://www.youtube.com/results?search_query=up+and+under+basketball+move' },
  { id: 26, name: 'Power Layup Drill',          cat: 'Finishing',    diff: 'Intermediate', equip: 'Basketball, Hoop',    reps: '3 × 10',       steps: ['Start at the elbow or wing', 'Drive hard — gather with two feet', 'Jump off two feet — brace for contact', 'Use body to protect ball', 'Absorb and finish strong'], vid: 'https://www.youtube.com/results?search_query=power+layup+drill+basketball' },
  { id: 27, name: 'Scoop Layup Series',         cat: 'Finishing',    diff: 'Advanced',     equip: 'Basketball, Hoop',    reps: '3 × 8 each hand', steps: ['Enter the paint at full speed from wing', 'Gather early — scoop with wrist', 'High arc to clear defenders', 'Alternate left and right hand', 'Partner can contest to add realism'], vid: 'https://www.youtube.com/results?search_query=scoop+layup+basketball' },
  { id: 28, name: 'Drop Step Finish',           cat: 'Finishing',    diff: 'Intermediate', equip: 'Basketball, Hoop',    reps: '4 × 8',        steps: ['Catch in the post on the block', 'Seal defender with body', 'Drop step baseline with power', 'Explode to the rim', 'Finish with a power layup or dunk'], vid: 'https://www.youtube.com/results?search_query=drop+step+post+move+basketball' },

  // DEFENSE
  { id: 29, name: 'Defensive Slide Drill',      cat: 'Defense',      diff: 'Beginner',     equip: 'None / Cones',        reps: '4 × 30 sec',   steps: ['Get in wide defensive stance', 'Push off back foot laterally — never cross feet', 'Stay low — hips below hands', 'Touch cone on each side', 'Drive arm in direction of slide for momentum'], vid: 'https://www.youtube.com/results?search_query=defensive+slide+drill+basketball' },
  { id: 30, name: 'Close-Out Drill',            cat: 'Defense',      diff: 'Intermediate', equip: 'Basketball, Hoop',    reps: '3 × 10',       steps: ['Start under the basket', 'Partner on perimeter holds ball', 'Sprint close out at ¾ speed', 'Chop steps at final 3 feet', 'High hand to contest — no fly by'], vid: 'https://www.youtube.com/results?search_query=close+out+drill+basketball+defense' },
  { id: 31, name: 'Ball Pressure Series',       cat: 'Defense',      diff: 'Intermediate', equip: 'Basketball',          reps: '5 × 30 sec',   steps: ['Defender gets in tight stance on ball handler', 'Mirror ball movement with quick hands', 'Stay disciplined — no reaching', 'Try to tip or deflect', 'Ball handler tries to get by or create space'], vid: 'https://www.youtube.com/results?search_query=ball+pressure+defense+drill+basketball' },
  { id: 32, name: 'Shell Defense Drill',        cat: 'Defense',      diff: 'Advanced',     equip: 'Basketball, 4 Players', reps: '10 min',     steps: ['4-on-4 halfcourt setup', 'Offense passes only — no driving initially', 'Defense rotates properly on every pass', 'Call out screens loudly', 'Add driving when comfortable'], vid: 'https://www.youtube.com/results?search_query=shell+drill+basketball+defense' },
  { id: 33, name: 'Charge Taking Drill',        cat: 'Defense',      diff: 'Intermediate', equip: 'Basketball, Hoop, Pad', reps: '3 × 8',      steps: ['Defender sets feet in charge circle', 'Offensive player drives at game speed', 'Defender gets feet set before contact', 'Fall straight back — take the hit', 'Learn legal charge position'], vid: 'https://www.youtube.com/results?search_query=charge+taking+drill+basketball' },
  { id: 34, name: 'Box-Out Drill',              cat: 'Defense',      diff: 'Beginner',     equip: 'Basketball, Hoop',    reps: '3 × 10',       steps: ['Defender positions between offensive player and hoop', 'On shot, find offensive player first', 'Seal with body — both arms up', 'Explode to the ball for rebound', 'Secure with two hands — chin it'], vid: 'https://www.youtube.com/results?search_query=boxing+out+drill+basketball' },
  { id: 35, name: 'Deny the Wing Drill',        cat: 'Defense',      diff: 'Intermediate', equip: 'Basketball',          reps: '4 × 30 sec per side', steps: ['Ball on top — defender denies wing', 'Arm bar in passing lane', 'Stay in denial stance — never give up position', 'On ball reversal, quickly adjust', 'Offensive player tries to get open'], vid: 'https://www.youtube.com/results?search_query=deny+the+wing+basketball+drill' },

  // PASSING
  { id: 36, name: 'Wall Passing Drill',         cat: 'Passing',      diff: 'Beginner',     equip: 'Basketball, Wall',    reps: '3 × 60 sec',   steps: ['Stand 5 feet from wall', 'Chest pass — catch and repeat', '30 sec chest pass, 30 sec bounce pass', 'Aim at a target on the wall', 'Increase speed as accuracy improves'], vid: 'https://www.youtube.com/results?search_query=wall+passing+drill+basketball' },
  { id: 37, name: 'Two-Man Passing Drill',      cat: 'Passing',      diff: 'Beginner',     equip: 'Basketball, Partner', reps: '3 × 50 passes', steps: ['10 feet apart — chest passes', 'Move to 15 feet — bounce passes', 'One behind the back pass every 5', 'Move while passing — simulate game', 'Add a defender to create passing angles'], vid: 'https://www.youtube.com/results?search_query=two+man+passing+drill+basketball' },
  { id: 38, name: 'Skip Pass Drill',            cat: 'Passing',      diff: 'Intermediate', equip: 'Basketball, 3 Players', reps: '4 × 10',     steps: ['3 players set up in a line across halfcourt', 'Middle player catches and skip passes across', 'Receiver catches in shooting position', 'Middle player reads where to skip', 'Make it competitive — point per catch'], vid: 'https://www.youtube.com/results?search_query=skip+pass+drill+basketball' },
  { id: 39, name: 'No-Look Pass Drill',         cat: 'Passing',      diff: 'Advanced',     equip: 'Basketball, Partner', reps: '3 × 10',       steps: ['Face away from target', 'Use peripheral vision to locate cutter', 'Deliver bullet pass without looking', 'Add movement for both players', 'Incorporate into 3-man weave'], vid: 'https://www.youtube.com/results?search_query=no+look+pass+drill+basketball' },
  { id: 40, name: 'Pick-and-Roll Read Drill',   cat: 'Passing',      diff: 'Advanced',     equip: 'Basketball, Hoop, 2+ Players', reps: '5 × 8', steps: ['Set up a pick-and-roll with 3 players', 'Ball handler reads the coverage', 'Turn corner — roll man is open? Hit him', 'Defender goes over? Pop for mid-range', 'Defense switches? Lob or slip pass'], vid: 'https://www.youtube.com/results?search_query=pick+and+roll+passing+drill+basketball' },

  // FOOTWORK
  { id: 41, name: 'Pivot Footwork Drill',       cat: 'Footwork',     diff: 'Beginner',     equip: 'Basketball',          reps: '3 × 5 min',    steps: ['Establish a pivot foot', 'Front pivot, back pivot each direction', 'Add ball fakes while pivoting', 'Never lift pivot foot', 'Practice from both feet'], vid: 'https://www.youtube.com/results?search_query=pivot+footwork+basketball+drill' },
  { id: 42, name: 'Jump Stop Series',           cat: 'Footwork',     diff: 'Beginner',     equip: 'Basketball, Hoop',    reps: '3 × 10',       steps: ['Drive from half court', 'Gather and jump stop — two feet land simultaneously', 'Either foot can now pivot', 'Practice pull-up off jump stop', 'Add shot fake then drive from jump stop'], vid: 'https://www.youtube.com/results?search_query=jump+stop+basketball+footwork' },
  { id: 43, name: 'Jab Step Drill',             cat: 'Footwork',     diff: 'Intermediate', equip: 'Basketball, Hoop',    reps: '4 × 8 each side', steps: ['Triple threat position at wing', 'Jab right — gauge defender reaction', 'If defender doesn\'t react — shoot', 'If defender steps back — drive', 'Practice from both sides of the floor'], vid: 'https://www.youtube.com/results?search_query=jab+step+basketball+drill' },
  { id: 44, name: 'Ladder Footwork',            cat: 'Footwork',     diff: 'Intermediate', equip: 'Agility Ladder',      reps: '5 × 3 patterns', steps: ['Set ladder flat on ground', 'Two feet in each square — forward', 'Lateral two-in — shuffle pattern', 'In-out weave drill', 'Sprint out of last box at full speed'], vid: 'https://www.youtube.com/results?search_query=agility+ladder+basketball+footwork' },
  { id: 45, name: 'Post Footwork Series',       cat: 'Footwork',     diff: 'Intermediate', equip: 'Basketball, Hoop',    reps: '3 × 10',       steps: ['Establish position on the block', 'Catch pass from perimeter', 'Drop step baseline — power move', 'Drop step middle — hook shot', 'Up and under move to finish'], vid: 'https://www.youtube.com/results?search_query=post+footwork+basketball+drill' },
  { id: 46, name: 'V-Cut Reading Drill',        cat: 'Footwork',     diff: 'Beginner',     equip: 'Basketball, Partner', reps: '3 × 10',       steps: ['Start on the wing', 'Walk toward basket (setting up cut)', 'Burst up toward the three-point line', 'Catch the pass in shooting position', 'Read defender: catch-and-shoot or attack'], vid: 'https://www.youtube.com/results?search_query=v+cut+basketball+footwork' },

  // CONDITIONING
  { id: 47, name: 'Suicide Sprints',            cat: 'Conditioning', diff: 'Intermediate', equip: 'Court',               reps: '5 sets',       steps: ['Start at baseline', 'Sprint to free throw line, back', 'Sprint to half court, back', 'Sprint to far free throw line, back', 'Sprint full court, back — that\'s 1 set'], vid: 'https://www.youtube.com/results?search_query=suicide+sprints+basketball+conditioning' },
  { id: 48, name: '17s Drill',                  cat: 'Conditioning', diff: 'Advanced',     equip: 'Court',               reps: '3 rounds',     steps: ['Start at one sideline', 'Sprint to far sideline — 1 rep', 'Complete 17 sideline-to-sideline sprints', 'Finish all 17 in under 60 seconds', 'Rest 90 seconds between rounds'], vid: 'https://www.youtube.com/results?search_query=17s+basketball+conditioning+drill' },
  { id: 49, name: 'Full-Court Layup Run',       cat: 'Conditioning', diff: 'Beginner',     equip: 'Basketball, Hoop',    reps: '3 × 60 sec',   steps: ['Dribble full court as fast as possible', 'Finish layup, grab the ball', 'Full court other direction — layup', 'Count makes in 60 seconds', 'Track improvement over sessions'], vid: 'https://www.youtube.com/results?search_query=full+court+layup+drill+basketball+conditioning' },
  { id: 50, name: 'Box Jump Series',            cat: 'Conditioning', diff: 'Intermediate', equip: 'Plyo Box',            reps: '4 × 8',        steps: ['Stand in front of a sturdy box', 'Quarter squat, explode up', 'Land softly on box with both feet', 'Step down — reset — repeat', 'Add depth jumps when comfortable'], vid: 'https://www.youtube.com/results?search_query=box+jump+basketball+plyometrics' },
  { id: 51, name: 'Jump Rope Intervals',        cat: 'Conditioning', diff: 'Beginner',     equip: 'Jump Rope',           reps: '10 × 1 min',   steps: ['30 seconds regular jump', '30 seconds double unders or high knees', '15 second rest between sets', 'Build to 10 consecutive minutes', 'Mix in crossovers and alternating feet'], vid: 'https://www.youtube.com/results?search_query=jump+rope+basketball+workout' },
  { id: 52, name: 'Lateral Bound Drill',        cat: 'Conditioning', diff: 'Intermediate', equip: 'None',                reps: '4 × 10 bounds', steps: ['Single-leg standing — left foot', 'Explode laterally to the right', 'Stick landing on right foot', 'Hold for 1 second — then bound back', 'Progress to continuous bounds'], vid: 'https://www.youtube.com/results?search_query=lateral+bound+drill+basketball' },
  { id: 53, name: 'Sprint & Backpedal Drill',   cat: 'Conditioning', diff: 'Beginner',     equip: 'Court, Cones',        reps: '6 reps',       steps: ['Set cones at baseline, FT line, halfcourt', 'Sprint to half court', 'Backpedal all the way back to baseline', 'Focus on low hips when backpedaling', 'Add defensive reactions to each cone'], vid: 'https://www.youtube.com/results?search_query=sprint+backpedal+basketball+drill' },
  { id: 54, name: 'Reactive Sprint Drill',      cat: 'Conditioning', diff: 'Advanced',     equip: 'Court, Partner',      reps: '5 × 10 reacts', steps: ['Start in defensive stance at halfcourt', 'Partner calls direction randomly', 'Explode to that direction immediately', 'Plant and return to center', 'React to 10 commands — that\'s 1 set'], vid: 'https://www.youtube.com/results?search_query=reactive+sprint+basketball+conditioning' },

  // MORE SHOOTING
  { id: 55, name: 'Spot Shooting Circuit',      cat: 'Shooting',     diff: 'Intermediate', equip: 'Basketball, Hoop',    reps: '5 spots × 10', steps: ['5 spots: corners, wings, top of key', '10 shots per spot, track makes', 'Move to next spot only after 10 shots', 'Aim for 70%+ from each spot', 'Improve your worst spot each session'], vid: 'https://www.youtube.com/results?search_query=spot+shooting+workout+basketball' },
  { id: 56, name: 'Dribble-into-Jumper',        cat: 'Shooting',     diff: 'Advanced',     equip: 'Basketball, Hoop',    reps: '3 × 8',        steps: ['Start at half court', 'Drive to elbow with 2-3 hard dribbles', 'Crossover into pull-up', 'Focus on footwork — left or right pivot', 'Alternate sides each set'], vid: 'https://www.youtube.com/results?search_query=dribble+into+jumper+basketball' },
  { id: 57, name: 'Partner Shooting Relay',     cat: 'Shooting',     diff: 'Intermediate', equip: 'Basketball, Hoop, Partner', reps: '20 min total', steps: ['Two players rotate shooting and rebounding', 'Shooter shoots from 3 spots in sequence', 'Rebounder dishes back quickly', '5 makes at each spot before rotating', 'Add time pressure for competition'], vid: 'https://www.youtube.com/results?search_query=partner+shooting+relay+basketball' },

  // MORE HANDLES
  { id: 58, name: 'Behind-the-Back Series',     cat: 'Ball Handling', diff: 'Advanced',    equip: 'Basketball',          reps: '3 × 45 sec',   steps: ['Dribble right, wrap behind back to left', 'Keep ball low — tight wrap', 'Don\'t slow down on the wrap', 'Add a crossover after each wrap', 'Full court: behind back every 3 dribbles'], vid: 'https://www.youtube.com/results?search_query=behind+the+back+dribble+drill' },
  { id: 59, name: 'Weak Hand Dribbling',        cat: 'Ball Handling', diff: 'Beginner',    equip: 'Basketball',          reps: '5 × 60 sec',   steps: ['Use only your weak hand', 'Start stationary — 60 seconds', 'Walk while dribbling weak hand', 'Crossover to strong then back', 'Full speed layup with weak hand to finish'], vid: 'https://www.youtube.com/results?search_query=weak+hand+dribbling+basketball+drill' },

  // MORE DEFENSE  
  { id: 60, name: 'One-on-One Containment',     cat: 'Defense',      diff: 'Advanced',     equip: 'Basketball, Hoop, Partner', reps: '5 × 3 possessions', steps: ['Defender starts in ball pressure stance', 'Offensive player tries to score', 'Defender must not get beaten to basket', 'No fouls — clean and controlled', 'Track stops vs scores'], vid: 'https://www.youtube.com/results?search_query=one+on+one+containment+basketball+defense' },
  { id: 61, name: 'Pick-and-Roll Defense',      cat: 'Defense',      diff: 'Advanced',     equip: 'Basketball, Hoop, 2 Players', reps: '4 × 8', steps: ['Defender on ball, teammate covers roller', 'Communication: "screen left!"', 'Decide coverage: hedge, switch, drop', 'Execute the coverage correctly', 'Rotate to contest the open man'], vid: 'https://www.youtube.com/results?search_query=pick+and+roll+defense+drill+basketball' },

  // MORE FINISHING
  { id: 62, name: 'Contact Finishing Drill',    cat: 'Finishing',    diff: 'Advanced',     equip: 'Basketball, Hoop, Pad', reps: '3 × 10',     steps: ['Drive hard toward the basket', 'Partner/trainer hits with a pad on approach', 'Absorb contact — stay composed', 'Finish through it with proper technique', 'Practice left and right attacks equally'], vid: 'https://www.youtube.com/results?search_query=contact+finishing+basketball+drill' },
  { id: 63, name: 'Spin Move Finish',           cat: 'Finishing',    diff: 'Advanced',     equip: 'Basketball, Hoop',    reps: '3 × 8',        steps: ['Drive baseline', 'Spin away from help defender', 'Keep ball protected in spin', 'Gather and finish on opposite side', 'Alternate from left and right attacks'], vid: 'https://www.youtube.com/results?search_query=spin+move+finish+basketball+drill' },

  // MORE FOOTWORK
  { id: 64, name: 'Triple Threat Moves',        cat: 'Footwork',     diff: 'Beginner',     equip: 'Basketball, Hoop',    reps: '3 × 10',       steps: ['Catch ball at wing in triple threat', 'Read imaginary defender', '1: Jab — shoot', '2: Jab — drive right', '3: Jab — drive left'], vid: 'https://www.youtube.com/results?search_query=triple+threat+basketball+moves+drill' },
  { id: 65, name: 'Flare Screen Curl Drill',    cat: 'Footwork',     diff: 'Intermediate', equip: 'Basketball, Hoop, Chair', reps: '3 × 10',    steps: ['Set up a chair as a screen', 'Approach on a tight curl — catch and shoot', 'Same spot — flare off the screen', 'Read which option based on defender', 'Catch in consistent shooting position every time'], vid: 'https://www.youtube.com/results?search_query=flare+curl+screen+basketball+drill' },

  // MORE PASSING
  { id: 66, name: 'Overhead Pass Drill',        cat: 'Passing',      diff: 'Beginner',     equip: 'Basketball, Partner', reps: '3 × 20',       steps: ['10 feet from partner', 'Throw a sharp overhead pass', 'Snap wrists downward on release', 'Used to avoid defenders — not lazy lobing', 'Gradually increase distance'], vid: 'https://www.youtube.com/results?search_query=overhead+pass+basketball+drill' },
  { id: 67, name: 'Full-Court Passing Drill',   cat: 'Passing',      diff: 'Intermediate', equip: 'Basketball, 2 Partners', reps: '5 × full court', steps: ['3 players, 2 balls, spread the floor', 'Outlet pass triggers fast break', 'Fill lanes — pass ahead to cutter', 'Layup finish on both ends', 'No dribbling allowed — passes only'], vid: 'https://www.youtube.com/results?search_query=full+court+passing+drill+basketball' },

  // MORE CONDITIONING
  { id: 68, name: '3-Man Weave Conditioning',   cat: 'Conditioning', diff: 'Intermediate', equip: 'Basketball, Hoop, 3 Players', reps: '10 min', steps: ['3 players line up at baseline', 'Weave full court — always pass to person running behind you', 'Finish with a layup', 'Return down the other sideline', 'No stopping — continuous movement'], vid: 'https://www.youtube.com/results?search_query=3+man+weave+basketball+drill' },
  { id: 69, name: 'Wall Sit + Dribble',         cat: 'Conditioning', diff: 'Intermediate', equip: 'Basketball, Wall',    reps: '4 × 45 sec',   steps: ['Get into wall sit position (90 degrees)', 'Dribble basketball with one hand', 'Alternate hands every 15 seconds', 'Don\'t let your hips drop', 'Increases leg endurance and ball control simultaneously'], vid: 'https://www.youtube.com/results?search_query=wall+sit+dribble+basketball' },
  { id: 70, name: 'Full-Court Zigzag Drill',    cat: 'Conditioning', diff: 'Advanced',     equip: 'Basketball, Cones',   reps: '4 lengths',    steps: ['Set cones in zigzag pattern full court', 'Attack each cone at full speed', 'Crossover or between-legs at each cone', 'Beat every cone — no slowing down', 'Finish with layup'], vid: 'https://www.youtube.com/results?search_query=zigzag+dribbling+drill+basketball+full+court' },
];

let currentDrillFilter = 'All';
let currentDrillSearch  = '';

function renderDrills() {
  const grid = document.getElementById('drillsGrid');
  const favs = STATE.favDrills;
  let filtered = DRILLS;
  if (currentDrillFilter !== 'All') filtered = filtered.filter(d => d.cat === currentDrillFilter);
  if (currentDrillSearch) {
    const q = currentDrillSearch.toLowerCase();
    filtered = filtered.filter(d => d.name.toLowerCase().includes(q) || d.cat.toLowerCase().includes(q));
  }
  if (!filtered.length) {
    grid.innerHTML = '<div class="no-results">No drills found matching your search.</div>';
    return;
  }
  grid.innerHTML = filtered.map(d => `
    <div class="drill-card" data-id="${d.id}">
      <div class="drill-card-cat">${d.cat}</div>
      <div class="drill-card-name">${d.name}</div>
      <div class="drill-card-footer">
        <span class="drill-diff diff-${d.diff.replace(' ','')}">${d.diff}</span>
        <button class="fav-btn ${favs.includes(d.id) ? 'favorited' : ''}" data-fav="${d.id}" title="Save drill">
          ${favs.includes(d.id) ? '★' : '☆'}
        </button>
      </div>
    </div>
  `).join('');

  // card click → modal
  grid.querySelectorAll('.drill-card').forEach(card => {
    card.addEventListener('click', e => {
      if (e.target.classList.contains('fav-btn')) return;
      const id = parseInt(card.dataset.id);
      openDrillModal(id);
    });
  });
  // fav click
  grid.querySelectorAll('.fav-btn').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const id = parseInt(btn.dataset.fav);
      toggleFav(id);
      btn.classList.toggle('favorited');
      btn.textContent = STATE.favDrills.includes(id) ? '★' : '☆';
    });
  });
}

function toggleFav(id) {
  if (STATE.favDrills.includes(id)) STATE.favDrills = STATE.favDrills.filter(f => f !== id);
  else STATE.favDrills.push(id);
  saveState();
}

function openDrillModal(id) {
  const d = DRILLS.find(x => x.id === id);
  if (!d) return;
  document.getElementById('drillModalTitle').textContent = d.name;
  document.getElementById('drillModalBody').innerHTML = `
    <div class="drill-meta">
      <span class="drill-meta-tag">📂 ${d.cat}</span>
      <span class="drill-meta-tag drill-diff diff-${d.diff.replace(' ','')}">${d.diff}</span>
      <span class="drill-meta-tag">🎯 Reps: ${d.reps}</span>
      <span class="drill-meta-tag">🏀 Equipment: ${d.equip}</span>
    </div>
    <div class="modal-section-title">Instructions</div>
    <ol class="drill-steps">${d.steps.map(s => `<li>${s}</li>`).join('')}</ol>
    <div class="drill-video">
      🎥 <strong>Video Reference</strong><br/>
      <a href="${d.vid}" target="_blank" rel="noopener">Watch on YouTube →</a>
    </div>
    <button class="btn btn-ghost" style="margin-top:14px;width:100%" onclick="STATE.drillsDone++;saveState();">✅ Mark as Completed</button>
  `;
  document.getElementById('drillModal').classList.add('open');
}

// Drills search & filter
document.getElementById('drillSearch').addEventListener('input', e => {
  currentDrillSearch = e.target.value;
  renderDrills();
});
document.querySelectorAll('.filter-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.filter-tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    currentDrillFilter = tab.dataset.cat;
    renderDrills();
  });
});

// Close modals
document.getElementById('closeDrillModal').addEventListener('click', () =>
  document.getElementById('drillModal').classList.remove('open')
);
document.getElementById('drillModal').addEventListener('click', e => {
  if (e.target === e.currentTarget) e.currentTarget.classList.remove('open');
});

// ===========================
// GAME LOG
// ===========================
document.getElementById('openGameModal').addEventListener('click', () => {
  // set today's date
  document.getElementById('gDate').value = new Date().toISOString().split('T')[0];
  document.getElementById('gameModal').classList.add('open');
});
document.getElementById('closeGameModal').addEventListener('click', () =>
  document.getElementById('gameModal').classList.remove('open')
);
document.getElementById('gameModal').addEventListener('click', e => {
  if (e.target === e.currentTarget) e.currentTarget.classList.remove('open');
});

document.getElementById('saveGameBtn').addEventListener('click', saveGame);

function saveGame() {
  const g = {
    id:       Date.now(),
    opponent: document.getElementById('gOpponent').value || 'Unknown',
    date:     document.getElementById('gDate').value,
    result:   document.getElementById('gResult').value,
    score:    document.getElementById('gScore').value,
    pts:      document.getElementById('gPTS').value   || 0,
    reb:      document.getElementById('gREB').value   || 0,
    ast:      document.getElementById('gAST').value   || 0,
    stl:      document.getElementById('gSTL').value   || 0,
    blk:      document.getElementById('gBLK').value   || 0,
    to:       document.getElementById('gTO').value    || 0,
    fgm:      document.getElementById('gFGM').value   || 0,
    fga:      document.getElementById('gFGA').value   || 0,
    tpm:      document.getElementById('g3PM').value   || 0,
    tpa:      document.getElementById('g3PA').value   || 0,
    ftm:      document.getElementById('gFTM').value   || 0,
    fta:      document.getElementById('gFTA').value   || 0,
    film:     document.getElementById('gFilm').value,
    notes:    document.getElementById('gNotes').value,
  };
  STATE.games.push(g);
  saveState();
  document.getElementById('gameModal').classList.remove('open');
  // clear form
  ['gOpponent','gScore','gFilm','gNotes'].forEach(id => document.getElementById(id).value = '');
  ['gPTS','gREB','gAST','gSTL','gBLK','gTO','gFGM','gFGA','g3PM','g3PA','gFTM','gFTA'].forEach(id => document.getElementById(id).value = '');
  renderGameLog();
}

function renderGameLog() {
  const games = STATE.games;
  const avgs  = calcAverages(games);

  // season averages bar
  if (avgs) {
    document.getElementById('avgPPG').textContent = avgs.ppg;
    document.getElementById('avgRPG').textContent = avgs.rpg;
    document.getElementById('avgAPG').textContent = avgs.apg;
    document.getElementById('avgSPG').textContent = avgs.spg;
    document.getElementById('avgBPG').textContent = avgs.bpg;
    document.getElementById('avgFG').textContent  = avgs.fg;
    document.getElementById('avg3PT').textContent = avgs.thp;
  }

  const listEl = document.getElementById('gamesList');
  if (!games.length) {
    listEl.innerHTML = '<p class="empty-state">No games logged. Hit "+ Add Game" to start tracking.</p>';
    return;
  }
  listEl.innerHTML = [...games].reverse().map(g => {
    const fgPct = g.fga > 0 ? ((g.fgm / g.fga) * 100).toFixed(0) + '%' : '—';
    return `
    <div class="game-card" data-gid="${g.id}">
      <div class="game-result-badge ${g.result}">${g.result}</div>
      <div class="game-info">
        <div class="game-opponent">vs. ${g.opponent}</div>
        <div class="game-date">${formatDate(g.date)}${g.score ? ' · ' + g.score : ''}</div>
        <div id="feedback-badge-${g.id}"></div>
      </div>
      <div class="game-statline">
        <span>${g.pts} PTS</span>
        <span>${g.ast} AST</span>
        <span>${g.reb} REB</span>
        <span>${fgPct} FG</span>
      </div>
      <div class="game-actions">
        <button class="btn-icon" onclick="openGameDetail(${g.id})" title="View game">📋</button>
        ${g.film ? `<button class="btn-icon" onclick="window.open('${g.film}','_blank')" title="Watch film">🎬</button>` : ''}
        <button class="btn-icon" onclick="deleteGame(${g.id})" title="Delete">🗑️</button>
      </div>
    </div>`;
  }).join('');

  // Async: populate coach feedback badges for games that have them
  loadFeedbackBadges(games);
}

async function loadFeedbackBadges(games) {
  const team = getMyTeam();
  if (!team || typeof firebase === 'undefined') return;
  try {
    const db = firebase.firestore();
    for (const g of games) {
      const docId = `${team.coachId}_${CURRENT_USER.uid}_${g.id}`;
      const snap  = await db.collection('filmNotes').doc(docId).get();
      if (!snap.exists) continue;
      const count = (snap.data().notes || []).length;
      if (!count) continue;
      const el = document.getElementById(`feedback-badge-${g.id}`);
      if (el) el.innerHTML = `<span style="font-size:.7rem;color:var(--accent);font-weight:700;margin-top:3px;display:inline-block">🎬 ${count} coach note${count !== 1 ? 's' : ''}</span>`;
    }
  } catch(e) { /* silently skip if Firestore not configured */ }
}

async function openGameDetail(id) {
  const g = STATE.games.find(x => x.id === id);
  if (!g) return;
  const fgPct = g.fga > 0 ? ((g.fgm / g.fga) * 100).toFixed(1) + '%' : '—';
  const tpPct = g.tpa > 0 ? ((g.tpm / g.tpa) * 100).toFixed(1) + '%' : '—';
  const ftPct = g.fta > 0 ? ((g.ftm / g.fta) * 100).toFixed(1) + '%' : '—';

  document.getElementById('gameDetailTitle').textContent = `vs. ${g.opponent}`;
  document.getElementById('gameDetailBody').innerHTML = `
    <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:16px">
      <span class="badge" style="background:${g.result==='W'?'#22c55e22':'#ef444422'};color:${g.result==='W'?'#22c55e':'#ef4444'}">${g.result==='W'?'WIN':'LOSS'}</span>
      <span class="badge">${formatDate(g.date)}</span>
      ${g.score ? `<span class="badge">Score: ${g.score}</span>` : ''}
    </div>
    <div class="modal-section-title">Stats</div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-bottom:16px">
      ${[['Points',g.pts],['Rebounds',g.reb],['Assists',g.ast],['Steals',g.stl],['Blocks',g.blk],['Turnovers',g.to]].map(([l,v]) => `
        <div style="background:var(--bg3);border-radius:8px;padding:12px;text-align:center">
          <div style="font-size:.7rem;color:var(--text3);font-weight:600;text-transform:uppercase;margin-bottom:4px">${l}</div>
          <div style="font-family:'Bebas Neue',sans-serif;font-size:1.8rem;color:var(--text)">${v}</div>
        </div>`).join('')}
    </div>
    <div class="modal-section-title">Shooting</div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:16px">
      <div style="flex:1;background:var(--bg3);border-radius:8px;padding:12px;text-align:center">
        <div style="font-size:.7rem;color:var(--text3);text-transform:uppercase;font-weight:600">FG</div>
        <div style="font-size:.95rem;color:var(--text);font-weight:600">${g.fgm}/${g.fga}</div>
        <div style="font-size:.85rem;color:var(--accent)">${fgPct}</div>
      </div>
      <div style="flex:1;background:var(--bg3);border-radius:8px;padding:12px;text-align:center">
        <div style="font-size:.7rem;color:var(--text3);text-transform:uppercase;font-weight:600">3PT</div>
        <div style="font-size:.95rem;color:var(--text);font-weight:600">${g.tpm}/${g.tpa}</div>
        <div style="font-size:.85rem;color:var(--accent)">${tpPct}</div>
      </div>
      <div style="flex:1;background:var(--bg3);border-radius:8px;padding:12px;text-align:center">
        <div style="font-size:.7rem;color:var(--text3);text-transform:uppercase;font-weight:600">FT</div>
        <div style="font-size:.95rem;color:var(--text);font-weight:600">${g.ftm}/${g.fta}</div>
        <div style="font-size:.85rem;color:var(--accent)">${ftPct}</div>
      </div>
    </div>
    ${g.notes ? `<div class="modal-section-title">Notes</div><p style="color:var(--text2);font-size:.88rem;line-height:1.6">${g.notes}</p>` : ''}
    ${g.film  ? `<div style="margin-top:14px"><a href="${g.film}" target="_blank" rel="noopener" class="btn btn-primary full-width">🎬 Watch Film</a></div>` : ''}
    <div id="coachFeedbackSection" style="margin-top:18px">
      <div class="modal-section-title" style="display:flex;align-items:center;gap:8px">
        🎬 Coach Film Notes
        <span style="font-size:.7rem;color:var(--text3);font-weight:400;text-transform:none;letter-spacing:0">Loading…</span>
      </div>
      <div id="coachFeedbackList"></div>
    </div>
  `;
  document.getElementById('gameDetailModal').classList.add('open');

  // Load coach feedback from Firestore if player is on a team
  await loadCoachFeedbackForGame(g);
}

async function loadCoachFeedbackForGame(game) {
  const section = document.getElementById('coachFeedbackSection');
  const listEl  = document.getElementById('coachFeedbackList');
  if (!section || !listEl) return;

  const team = getMyTeam();
  if (!team || typeof firebase === 'undefined') {
    section.style.display = 'none';
    return;
  }

  try {
    // filmNotes doc id format: {coachId}_{playerUid}_{gameId}
    const docId   = `${team.coachId}_${CURRENT_USER.uid}_${game.id}`;
    const snap    = await firebase.firestore().collection('filmNotes').doc(docId).get();
    const notes   = snap.exists ? (snap.data().notes || []) : [];

    // Update header
    const header = section.querySelector('.modal-section-title');
    if (header) {
      header.innerHTML = notes.length
        ? `🎬 Coach Film Notes <span style="background:var(--accent-dim);color:var(--accent);border-radius:20px;padding:2px 8px;font-size:.7rem;font-weight:700">${notes.length}</span>`
        : `🎬 Coach Film Notes`;
    }

    if (!notes.length) {
      listEl.innerHTML = `<p style="font-size:.82rem;color:var(--text3);padding:8px 0">No coaching notes for this game yet.</p>`;
      return;
    }

    const tagColors = {
      'Good':      { bg:'#22c55e22', color:'#22c55e' },
      'Fix':       { bg:'#ef444422', color:'#ef4444' },
      'Key Play':  { bg:'#3b82f622', color:'#3b82f6' },
      'Question':  { bg:'#f59e0b22', color:'#f59e0b' },
      'General':   { bg:'#52527822', color:'#8892aa' },
    };

    listEl.innerHTML = `
      <div style="border:1px solid var(--border);border-radius:var(--radius);overflow:hidden;margin-top:8px">
        ${notes.map((n, i) => {
          const tc = tagColors[n.tag] || tagColors['General'];
          return `
          <div style="padding:11px 14px;${i < notes.length-1 ? 'border-bottom:1px solid var(--border);' : ''}display:flex;align-items:flex-start;gap:10px">
            <div style="flex-shrink:0">
              <span style="font-family:'JetBrains Mono',monospace;font-size:.78rem;font-weight:700;color:var(--accent);
                background:var(--accent-dim);border-radius:4px;padding:2px 7px;display:inline-block">
                ▶ ${n.ts}
              </span>
            </div>
            <div style="flex:1;min-width:0">
              <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px">
                <span style="font-size:.65rem;font-weight:700;text-transform:uppercase;letter-spacing:.05em;
                  background:${tc.bg};color:${tc.color};border-radius:3px;padding:1px 6px">${n.tag}</span>
                <span style="font-size:.72rem;color:var(--text3)">${n.coachName || 'Coach'}</span>
              </div>
              <div style="font-size:.86rem;color:var(--text);line-height:1.45">${escHtmlPlayer(n.text)}</div>
            </div>
            ${game.film
              ? `<a href="${game.film}${youtubeTimestampSuffix(game.film, n.tsSeconds)}"
                   target="_blank" rel="noopener"
                   style="flex-shrink:0;font-size:.72rem;color:var(--blue);text-decoration:none;
                     background:var(--blue-dim,#3b82f611);border:1px solid #3b82f633;
                     border-radius:4px;padding:3px 7px;transition:.15s"
                   title="Jump to this moment in film">▶ Jump</a>`
              : ''}
          </div>`;
        }).join('')}
      </div>`;
  } catch(e) {
    console.warn('loadCoachFeedback error:', e);
    section.style.display = 'none';
  }
}

// Build a YouTube timestamp query suffix (e.g. &t=83 or #t=83)
function youtubeTimestampSuffix(url, secs) {
  if (!secs) return '';
  if (/youtube\.com|youtu\.be/.test(url)) {
    return url.includes('?') ? `&t=${secs}` : `?t=${secs}`;
  }
  return '';
}

function escHtmlPlayer(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Add blue-dim CSS var to player styles if missing (coach portal already has it)
(function() {
  if (!getComputedStyle(document.documentElement).getPropertyValue('--blue-dim').trim()) {
    document.documentElement.style.setProperty('--blue-dim', '#3b82f622');
  }
})();

function deleteGame(id) {
  if (!confirm('Delete this game?')) return;
  STATE.games = STATE.games.filter(g => g.id !== id);
  saveState();
  renderGameLog();
}

document.getElementById('closeGameDetailModal').addEventListener('click', () =>
  document.getElementById('gameDetailModal').classList.remove('open')
);
document.getElementById('gameDetailModal').addEventListener('click', e => {
  if (e.target === e.currentTarget) e.currentTarget.classList.remove('open');
});

function formatDate(d) {
  if (!d) return '';
  const dt = new Date(d + 'T00:00:00');
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

// ===========================
// STATS PAGE
// ===========================
function renderStats() {
  const games = STATE.games;
  const avgs  = calcAverages(games);

  // Per game table
  const pgEl = document.getElementById('perGameTable');
  if (!avgs) {
    pgEl.innerHTML = '<p class="empty-state">Log games to see stats</p>';
  } else {
    pgEl.innerHTML = [
      ['Points',  avgs.ppg], ['Rebounds', avgs.rpg], ['Assists', avgs.apg],
      ['Steals',  avgs.spg], ['Blocks',   avgs.bpg], ['Turnovers', avgs.tpg],
      ['FG%',     avgs.fg],  ['3PT%',     avgs.thp],
    ].map(([n, v]) => `
      <div class="per-game-row">
        <span class="stat-name">${n}</span>
        <span class="stat-num">${v}</span>
      </div>
    `).join('');
  }

  // Best game
  const bestEl = document.getElementById('bestGameCard');
  if (games.length) {
    const best = [...games].sort((a, b) => parseFloat(b.pts) - parseFloat(a.pts))[0];
    bestEl.innerHTML = `
      <div class="game-result-badge ${best.result}" style="margin-bottom:10px;width:100%;border-radius:8px;height:36px">${best.result}</div>
      <p style="font-size:.95rem;font-weight:600;margin-bottom:4px">vs. ${best.opponent}</p>
      <p style="font-size:.8rem;color:var(--text3);margin-bottom:10px">${formatDate(best.date)}</p>
      <div style="display:flex;gap:12px;font-family:'JetBrains Mono',monospace;font-size:.82rem;color:var(--text2)">
        <span>${best.pts}pts</span><span>${best.ast}ast</span><span>${best.reb}reb</span>
      </div>
    `;
  }

  // Charts
  drawScoringChart(games);
  drawShootingChart(games);
  drawWinLossChart(games);
}

// ===========================
// CHARTS (Canvas)
// ===========================
function renderMiniTrendChart(canvasId, games) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const W = canvas.offsetWidth || 300;
  canvas.width = W; canvas.height = 120;
  ctx.clearRect(0, 0, W, 120);

  if (!games.length) {
    ctx.fillStyle = '#525d78';
    ctx.font = '13px DM Sans';
    ctx.textAlign = 'center';
    ctx.fillText('Log games to see scoring trend', W / 2, 60);
    return;
  }

  const pts = games.map(g => parseFloat(g.pts) || 0);
  const max = Math.max(...pts, 1);
  const pad = 20;
  const chartW = W - pad * 2;
  const chartH = 80;

  // gradient fill
  const grad = ctx.createLinearGradient(0, 0, 0, chartH + pad);
  grad.addColorStop(0, 'rgba(255,107,43,.4)');
  grad.addColorStop(1, 'rgba(255,107,43,0)');

  ctx.beginPath();
  pts.forEach((v, i) => {
    const x = pad + (i / Math.max(pts.length - 1, 1)) * chartW;
    const y = pad + chartH - (v / max) * chartH;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  // close fill
  const lastX = pad + chartW;
  ctx.lineTo(lastX, pad + chartH);
  ctx.lineTo(pad, pad + chartH);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // line
  ctx.beginPath();
  pts.forEach((v, i) => {
    const x = pad + (i / Math.max(pts.length - 1, 1)) * chartW;
    const y = pad + chartH - (v / max) * chartH;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = '#ff6b2b';
  ctx.lineWidth = 2.5;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // dots
  pts.forEach((v, i) => {
    const x = pad + (i / Math.max(pts.length - 1, 1)) * chartW;
    const y = pad + chartH - (v / max) * chartH;
    ctx.beginPath();
    ctx.arc(x, y, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ff6b2b';
    ctx.fill();
  });
}

function drawScoringChart(games) {
  const canvas = document.getElementById('scoringChart');
  if (!canvas) return;
  const W = canvas.offsetWidth || 600;
  canvas.width = W; canvas.height = 160;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, 160);

  if (!games.length) {
    ctx.fillStyle = '#525d78'; ctx.font = '13px DM Sans'; ctx.textAlign = 'center';
    ctx.fillText('No games logged yet', W / 2, 80); return;
  }

  const pts = games.map(g => parseFloat(g.pts) || 0);
  const max = Math.max(...pts, 1);
  const pad = { t: 20, r: 20, b: 30, l: 40 };
  const cW = W - pad.l - pad.r;
  const cH = 160 - pad.t - pad.b;

  // grid lines
  ctx.strokeStyle = '#252a3a'; ctx.lineWidth = 1;
  [0, .25, .5, .75, 1].forEach(f => {
    const y = pad.t + cH - f * cH;
    ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(W - pad.r, y); ctx.stroke();
    ctx.fillStyle = '#525d78'; ctx.font = '10px JetBrains Mono'; ctx.textAlign = 'right';
    ctx.fillText(Math.round(f * max), pad.l - 5, y + 4);
  });

  // bars
  const bW = Math.min(24, cW / (pts.length + 1) - 4);
  pts.forEach((v, i) => {
    const x = pad.l + (i / pts.length) * cW + (cW / pts.length - bW) / 2;
    const bH = (v / max) * cH;
    const y  = pad.t + cH - bH;
    const g  = ctx.createLinearGradient(0, y, 0, pad.t + cH);
    g.addColorStop(0, '#ff6b2b'); g.addColorStop(1, '#ff3d0066');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x, y, bW, bH, 4) : ctx.rect(x, y, bW, bH);
    ctx.fill();
    ctx.fillStyle = '#8892aa'; ctx.font = '9px DM Sans'; ctx.textAlign = 'center';
    ctx.fillText('G' + (i + 1), x + bW / 2, pad.t + cH + 14);
    // value above bar
    ctx.fillStyle = '#e8eaf2';
    ctx.fillText(v, x + bW / 2, y - 4);
  });
}

function drawShootingChart(games) {
  const canvas = document.getElementById('shootingChart');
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
    { label: 'FG%',  val: totalFGA > 0 ? totalFGM / totalFGA : 0, color: '#ff6b2b' },
    { label: '3PT%', val: total3PA > 0 ? total3PM / total3PA : 0, color: '#3b82f6' },
    { label: 'FT%',  val: totalFTA > 0 ? totalFTM / totalFTA : 0, color: '#22c55e' },
  ];

  const pad = { t: 20, r: 20, b: 50, l: 50 };
  const cW = W - pad.l - pad.r;
  const cH = 200 - pad.t - pad.b;
  const bW = cW / bars.length - 20;

  [0, .25, .5, .75, 1].forEach(f => {
    const y = pad.t + cH - f * cH;
    ctx.strokeStyle = '#252a3a'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(W - pad.r, y); ctx.stroke();
    ctx.fillStyle = '#525d78'; ctx.font = '10px JetBrains Mono'; ctx.textAlign = 'right';
    ctx.fillText((f * 100).toFixed(0) + '%', pad.l - 5, y + 4);
  });

  bars.forEach((b, i) => {
    const x  = pad.l + i * (cW / bars.length) + 10;
    const bH = b.val * cH;
    const y  = pad.t + cH - bH;
    const g  = ctx.createLinearGradient(0, y, 0, pad.t + cH);
    g.addColorStop(0, b.color);
    g.addColorStop(1, b.color + '44');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x, y, bW, bH, 4) : ctx.rect(x, y, bW, bH);
    ctx.fill();
    ctx.fillStyle = '#e8eaf2'; ctx.font = '11px DM Sans'; ctx.textAlign = 'center';
    ctx.fillText((b.val * 100).toFixed(1) + '%', x + bW / 2, y - 6);
    ctx.fillStyle = '#8892aa';
    ctx.fillText(b.label, x + bW / 2, pad.t + cH + 18);
  });
}

function drawWinLossChart(games) {
  const canvas = document.getElementById('winLossChart');
  if (!canvas) return;
  const W = canvas.offsetWidth || 300;
  canvas.width = W; canvas.height = 200;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, 200);

  const wins   = games.filter(g => g.result === 'W').length;
  const losses = games.filter(g => g.result === 'L').length;
  const total  = wins + losses;

  if (!total) {
    ctx.fillStyle = '#525d78'; ctx.font = '13px DM Sans'; ctx.textAlign = 'center';
    ctx.fillText('No games yet', W / 2, 100); return;
  }

  const cx = W / 2, cy = 90, r = 65;
  const startAngle = -Math.PI / 2;

  if (wins > 0) {
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r, startAngle, startAngle + (wins / total) * Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = '#22c55e';
    ctx.fill();
  }
  if (losses > 0) {
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r, startAngle + (wins / total) * Math.PI * 2, startAngle + Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = '#ef4444';
    ctx.fill();
  }

  // Donut hole
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.6, 0, Math.PI * 2);
  ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--card').trim() || '#181c27';
  ctx.fill();

  // Center text
  ctx.fillStyle = '#e8eaf2'; ctx.font = `bold 18px Bebas Neue`; ctx.textAlign = 'center';
  ctx.fillText(`${wins}-${losses}`, cx, cy + 7);

  // Legend
  ctx.fillStyle = '#22c55e'; ctx.fillRect(cx - 60, 168, 12, 12);
  ctx.fillStyle = '#8892aa'; ctx.font = '11px DM Sans'; ctx.textAlign = 'left';
  ctx.fillText(`Wins (${wins})`, cx - 44, 179);
  ctx.fillStyle = '#ef4444'; ctx.fillRect(cx + 10, 168, 12, 12);
  ctx.fillStyle = '#8892aa';
  ctx.fillText(`Losses (${losses})`, cx + 26, 179);
}

// ===========================
// CSV IMPORT
// ===========================

// -- Field definitions: internal key → possible CSV column names (Hudl + common variants)
const CSV_FIELD_MAP = {
  opponent: ['opponent','vs','vs.','against','team','opponent name','game','opp'],
  date:     ['date','game date','played','played on'],
  result:   ['result','w/l','win/loss','outcome','record','w-l'],
  score:    ['score','final score','final','game score'],
  pts:      ['pts','points','pts scored','player points','points scored','pt'],
  reb:      ['reb','rebounds','total reb','total rebounds','trb','boards'],
  ast:      ['ast','assists','asst','helpers'],
  stl:      ['stl','steals','steal'],
  blk:      ['blk','blocks','block','bk'],
  to:       ['to','turnovers','turnover','tov','t/o'],
  fgm:      ['fgm','fg made','field goals made','fg-m','made fg','fgs made'],
  fga:      ['fga','fg att','field goals attempted','fg-a','att fg','fgs att','fgs attempted'],
  tpm:      ['3pm','3p made','3-pt made','3 pt made','3pt made','three pt made','3pt m','threes made','3fg made','3fgm'],
  tpa:      ['3pa','3p att','3-pt att','3 pt att','3pt att','three pt att','3pt a','threes att','3fg att','3fga'],
  ftm:      ['ftm','ft made','free throws made','free throw made','ft-m'],
  fta:      ['fta','ft att','free throws attempted','free throw att','ft-a'],
  film:     ['film','film link','video','video link','hudl link','game film','link'],
  notes:    ['notes','note','comments','comment','memo'],
};

// Normalized field display labels
const FIELD_LABELS = {
  opponent:'Opponent', date:'Date', result:'Result', score:'Score',
  pts:'Points', reb:'Rebounds', ast:'Assists', stl:'Steals', blk:'Blocks', to:'Turnovers',
  fgm:'FGM', fga:'FGA', tpm:'3PM', tpa:'3PA', ftm:'FTM', fta:'FTA',
  film:'Film Link', notes:'Notes',
};

let csvState = {
  importType: 'single',
  rawHeaders: [],
  rows: [],       // array of raw string arrays
  mapping: {},    // internal key → csv column index
  parsedGames: [],
};

// -- Open / close modal
document.getElementById('openCsvModal').addEventListener('click', () => {
  resetCsvModal();
  document.getElementById('csvModal').classList.add('open');
});
document.getElementById('closeCsvModal').addEventListener('click', () =>
  document.getElementById('csvModal').classList.remove('open')
);
document.getElementById('csvModal').addEventListener('click', e => {
  if (e.target === e.currentTarget) e.currentTarget.classList.remove('open');
});

// -- Import type toggle
document.querySelectorAll('.import-type-card').forEach(card => {
  card.addEventListener('click', () => {
    document.querySelectorAll('.import-type-card').forEach(c => c.classList.remove('active'));
    card.classList.add('active');
    csvState.importType = card.dataset.type;
  });
});

// -- Drop zone
const dropZone = document.getElementById('csvDropZone');
const fileInput = document.getElementById('csvFileInput');

dropZone.addEventListener('click', () => fileInput.click());
dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('drag-over'); });
dropZone.addEventListener('dragleave',  () => dropZone.classList.remove('drag-over'));
dropZone.addEventListener('drop', e => {
  e.preventDefault(); dropZone.classList.remove('drag-over');
  const file = e.dataTransfer.files[0];
  if (file) handleCsvFile(file);
});
fileInput.addEventListener('change', e => {
  if (e.target.files[0]) handleCsvFile(e.target.files[0]);
});

function handleCsvFile(file) {
  if (!file.name.match(/\.(csv|tsv|txt)$/i)) {
    setCsvStatus('Please upload a .csv, .tsv, or .txt file', 'error');
    return;
  }
  const reader = new FileReader();
  reader.onload = e => {
    const text = e.target.result;
    parseCsvText(text, file.name);
  };
  reader.readAsText(file);
}

// -- CSV parser (handles quoted fields, commas inside quotes, TSV)
function parseCsvText(text, filename) {
  const lines = text.trim().split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) { setCsvStatus('CSV must have at least a header row and one data row', 'error'); return; }

  // Detect delimiter: tab or comma
  const delim = lines[0].includes('\t') ? '\t' : ',';

  function parseLine(line) {
    const result = [];
    let cur = '', inQuote = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"' && !inQuote) { inQuote = true; continue; }
      if (ch === '"' &&  inQuote) {
        if (line[i + 1] === '"') { cur += '"'; i++; } else { inQuote = false; }
        continue;
      }
      if (ch === delim && !inQuote) { result.push(cur.trim()); cur = ''; continue; }
      cur += ch;
    }
    result.push(cur.trim());
    return result;
  }

  const headers = parseLine(lines[0]).map(h => h.replace(/^["']|["']$/g, '').trim());
  const rows    = lines.slice(1).map(l => parseLine(l));

  csvState.rawHeaders = headers;
  csvState.rows       = rows;
  csvState.mapping    = autoDetectMapping(headers);

  // Update drop zone UI
  dropZone.classList.add('has-file');
  dropZone.innerHTML = `
    <div class="csv-drop-icon">✅</div>
    <div class="csv-drop-text">${filename}</div>
    <div class="csv-drop-file">${rows.length} row${rows.length !== 1 ? 's' : ''} detected · ${headers.length} columns</div>
  `;

  // Show column map UI
  buildColumnMapUI(headers);
  buildPreview();
  setCsvStatus(`${rows.length} game${rows.length !== 1 ? 's' : ''} ready to import`, 'success');
  document.getElementById('csvImportBtn').disabled = false;
}

function autoDetectMapping(headers) {
  const mapping = {};
  const norm = h => h.toLowerCase().replace(/[^a-z0-9\/]/g, ' ').replace(/\s+/g, ' ').trim();
  headers.forEach((h, idx) => {
    const hn = norm(h);
    for (const [field, aliases] of Object.entries(CSV_FIELD_MAP)) {
      if (!mapping[field] && aliases.some(a => hn === a || hn.startsWith(a))) {
        mapping[field] = idx;
      }
    }
  });
  return mapping;
}

function buildColumnMapUI(headers) {
  const area = document.getElementById('columnMapArea');
  const grid = document.getElementById('colMapGrid');
  area.style.display = 'block';

  const requiredFields = ['opponent','date','result','pts','reb','ast','fgm','fga'];
  grid.innerHTML = Object.entries(FIELD_LABELS).map(([key, label]) => {
    const isReq = requiredFields.includes(key);
    const sel = `<select class="col-map-select" data-field="${key}">
      <option value="">— skip —</option>
      ${headers.map((h, i) => `<option value="${i}" ${csvState.mapping[key] === i ? 'selected' : ''}>${h}</option>`).join('')}
    </select>`;
    return `<div class="col-map-row">
      <span class="col-map-label">${label}${isReq ? ' <span style="color:var(--accent)">*</span>' : ''}</span>
      ${sel}
    </div>`;
  }).join('');

  // Update mapping on change
  grid.querySelectorAll('.col-map-select').forEach(sel => {
    sel.addEventListener('change', () => {
      const field = sel.dataset.field;
      const val   = sel.value;
      if (val === '') delete csvState.mapping[field];
      else csvState.mapping[field] = parseInt(val);
      buildPreview();
    });
  });
}

function buildPreview() {
  // Parse games from current mapping
  const games = rowsToGames(csvState.rows, csvState.mapping);
  csvState.parsedGames = games;
  showStep2(games);
}

function rowsToGames(rows, mapping) {
  return rows.map((row, ri) => {
    const get = field => {
      const idx = mapping[field];
      return (idx !== undefined && idx < row.length) ? (row[idx] || '').trim() : '';
    };

    // Parse result
    let result = 'W';
    const rawResult = get('result').toUpperCase();
    if (rawResult.startsWith('L') || rawResult === '0' || rawResult === 'LOSS') result = 'L';
    else if (rawResult.startsWith('W') || rawResult === '1' || rawResult === 'WIN') result = 'W';

    // Normalize date
    let date = get('date');
    if (date) {
      const d = new Date(date);
      if (!isNaN(d.getTime())) date = d.toISOString().split('T')[0];
    }
    if (!date) date = new Date().toISOString().split('T')[0];

    return {
      id:       Date.now() + ri * 13,
      opponent: get('opponent') || `Game ${ri + 1}`,
      date,
      result,
      score:    get('score'),
      pts:      parseFloat(get('pts'))  || 0,
      reb:      parseFloat(get('reb'))  || 0,
      ast:      parseFloat(get('ast'))  || 0,
      stl:      parseFloat(get('stl'))  || 0,
      blk:      parseFloat(get('blk'))  || 0,
      to:       parseFloat(get('to'))   || 0,
      fgm:      parseFloat(get('fgm'))  || 0,
      fga:      parseFloat(get('fga'))  || 0,
      tpm:      parseFloat(get('tpm'))  || 0,
      tpa:      parseFloat(get('tpa'))  || 0,
      ftm:      parseFloat(get('ftm'))  || 0,
      fta:      parseFloat(get('fta'))  || 0,
      film:     get('film'),
      notes:    get('notes'),
      imported: true,
      importType: csvState.importType,
    };
  });
}

function showStep2(games) {
  document.getElementById('csvStep1').style.display = 'none';
  document.getElementById('csvStep2').style.display  = 'block';

  const typeLabel = { single: 'Single Game', tournament: 'Tournament', season: 'Full Season' };
  document.getElementById('csvPreviewSub').textContent =
    `${games.length} game${games.length !== 1 ? 's' : ''} parsed · Import type: ${typeLabel[csvState.importType]}`;

  // Build table
  const cols = ['#','Opponent','Date','Result','PTS','REB','AST','STL','BLK','TO','FGM/A','3PM/A','FTM/A'];
  const rows = games.map((g, i) => `<tr>
    <td>${i + 1}</td>
    <td class="mapped">${g.opponent}</td>
    <td class="mapped">${g.date}</td>
    <td class="mapped result-${g.result}">${g.result}</td>
    <td class="${g.pts ? 'mapped' : 'warn-cell'}">${g.pts}</td>
    <td>${g.reb}</td>
    <td>${g.ast}</td>
    <td>${g.stl}</td>
    <td>${g.blk}</td>
    <td>${g.to}</td>
    <td>${g.fgm}/${g.fga}</td>
    <td>${g.tpm}/${g.tpa}</td>
    <td>${g.ftm}/${g.fta}</td>
  </tr>`).join('');

  document.getElementById('csvPreviewTable').innerHTML = `
    <table class="csv-preview-tbl">
      <thead><tr>${cols.map(c => `<th>${c}</th>`).join('')}</tr></thead>
      <tbody>${rows}</tbody>
    </table>`;

  // Warnings
  const warnEl = document.getElementById('csvWarnings');
  const warns  = [];
  const noOpp  = games.filter(g => g.opponent.startsWith('Game ')).length;
  const noPts  = games.filter(g => g.pts === 0).length;
  if (noOpp)  warns.push(`⚠️ ${noOpp} game${noOpp > 1 ? 's' : ''} missing Opponent name — check your column mapping.`);
  if (noPts)  warns.push(`⚠️ ${noPts} game${noPts > 1 ? 's' : ''} have 0 points — Points column may not be mapped.`);
  const dups = games.filter(g => STATE.games.some(existing =>
    existing.opponent === g.opponent && existing.date === g.date
  )).length;
  if (dups)   warns.push(`⚠️ ${dups} game${dups > 1 ? 's are' : ' is'} possibly already logged (same opponent + date).`);

  warnEl.innerHTML = warns.map(w => `<div class="csv-warn-item">${w}</div>`).join('');
}

// -- Back button
document.getElementById('csvBackBtn').addEventListener('click', () => {
  document.getElementById('csvStep1').style.display = 'block';
  document.getElementById('csvStep2').style.display  = 'none';
});

// -- Import button
document.getElementById('csvImportBtn').addEventListener('click', () => {
  const games = csvState.parsedGames;
  if (!games.length) { setCsvStatus('No games to import', 'error'); return; }

  // Assign unique IDs (avoid collision)
  const now = Date.now();
  games.forEach((g, i) => { g.id = now + i; });

  STATE.games = [...STATE.games, ...games];
  saveState();

  document.getElementById('csvModal').classList.remove('open');
  showPage('gamelog');

  // Flash success banner in game log
  const list = document.getElementById('gamesList');
  const banner = document.createElement('div');
  banner.className = 'import-success-banner';
  banner.innerHTML = `✅ <strong>${games.length} game${games.length !== 1 ? 's' : ''}</strong> imported successfully from CSV`;
  list.prepend(banner);
  setTimeout(() => banner.remove(), 5000);

  renderGameLog();
  resetCsvModal();
});

function resetCsvModal() {
  csvState = { importType: 'single', rawHeaders: [], rows: [], mapping: {}, parsedGames: [] };
  document.getElementById('csvStep1').style.display = 'block';
  document.getElementById('csvStep2').style.display  = 'none';
  document.getElementById('columnMapArea').style.display = 'none';
  document.getElementById('colMapGrid').innerHTML = '';
  document.getElementById('csvPreviewTable').innerHTML = '';
  document.getElementById('csvWarnings').innerHTML = '';
  document.getElementById('csvImportBtn').disabled = true;
  setCsvStatus('');
  dropZone.classList.remove('has-file', 'drag-over');
  dropZone.innerHTML = `
    <div class="csv-drop-icon">📄</div>
    <div class="csv-drop-text">Drag & drop your CSV here</div>
    <div class="csv-drop-sub">or click to browse</div>`;
  fileInput.value = '';
  // Reset import type
  document.querySelectorAll('.import-type-card').forEach(c => c.classList.remove('active'));
  document.querySelector('.import-type-card[data-type="single"]').classList.add('active');
}

function setCsvStatus(msg, type = '') {
  const el = document.getElementById('csvStatus');
  el.textContent = msg;
  el.className = 'csv-status' + (type ? ' ' + type : '');
}

// -- Download CSV Template
document.getElementById('csvDownloadTemplate').addEventListener('click', () => {
  const headers = 'Opponent,Date,Result,Score,Points,Rebounds,Assists,Steals,Blocks,Turnovers,FGM,FGA,3PM,3PA,FTM,FTA,Film Link,Notes';
  const example1 = 'Riverside Hawks,2025-11-15,W,72-64,24,8,5,2,1,3,9,18,3,7,3,4,,Great game — hit the go-ahead shot';
  const example2 = 'Westside Eagles,2025-11-18,L,58-61,18,5,7,1,0,4,7,15,2,5,2,2,https://hudl.com/video/xxx,Struggled in 4th quarter';
  const csv = [headers, example1, example2].join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url; a.download = 'courtiq_template.csv';
  a.click(); URL.revokeObjectURL(url);
});


// ===========================
// ===========================
// TEAM / COACH CONNECTION  (Firebase-powered)
// ===========================

function getMyTeam() {
  if (!CURRENT_USER) return null;
  return CURRENT_USER.profile?.myTeam || null;
}

function getFirestoreDb() {
  return window._fbDb || null;
}

// --- Sidebar + Profile card UI ---
function renderTeamStatus() {
  const team      = getMyTeam();
  const chipEl    = document.getElementById('sidebarTeamChip');
  const joinBtnEl = document.getElementById('sidebarJoinTeamBtn');

  // Sidebar
  if (chipEl && joinBtnEl) {
    if (team) {
      chipEl.style.display    = 'block';
      joinBtnEl.style.display = 'none';
      const nameEl = document.getElementById('sidebarTeamName');
      if (nameEl) nameEl.textContent = team.teamName || 'My Team';
    } else {
      chipEl.style.display    = 'none';
      joinBtnEl.style.display = 'block';
    }
  }

  // Profile card
  const profileCard = document.getElementById('profileTeamCard');
  if (profileCard) {
    if (team) {
      profileCard.innerHTML = `
        <div class="plan-summary-item"><span>Team</span><span style="color:var(--accent);font-weight:600">${team.teamName || 'Your Team'}</span></div>
        <div class="plan-summary-item"><span>Status</span><span style="color:var(--green);font-size:.85rem">🟢 Live sync active</span></div>
        <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-ghost" style="flex:1" onclick="openJoinTeamModal()">Manage</button>
          <button class="btn btn-ghost" style="flex:1;color:var(--red);border-color:#ef444433" id="profileLeaveBtn">Leave Team</button>
        </div>`;
      document.getElementById('profileLeaveBtn')?.addEventListener('click', () => {
        document.getElementById('jtLeaveBtn')?.click();
      });
    } else {
      profileCard.innerHTML = `
        <p class="sub-text" style="margin-bottom:12px">Connect to your coach's roster to sync stats automatically.</p>
        <button class="btn btn-primary full-width" onclick="openJoinTeamModal()">🤝 Join a Team</button>`;
    }
  }
}

// --- Modal open/close ---
function openJoinTeamModal() {
  const modal = document.getElementById('joinTeamModal');
  if (!modal) return;
  const team = getMyTeam();
  document.getElementById('jtNotOnTeam').style.display = team ? 'none' : 'block';
  document.getElementById('jtOnTeam').style.display    = team ? 'block' : 'none';
  if (team) {
    const el = document.getElementById('jtTeamNameDisplay');
    if (el) el.textContent = team.teamName || 'Your Team';
  }
  const inp = document.getElementById('jtCodeInput');
  if (inp) inp.value = '';
  const err = document.getElementById('jtError');
  if (err) { err.style.display = 'none'; err.textContent = ''; }
  modal.classList.add('open');
}
window.openJoinTeamModal = openJoinTeamModal;

function setupTeamModal() {
  // Close button
  const closeBtn = document.getElementById('closeJoinTeamModal');
  if (closeBtn) closeBtn.addEventListener('click', () =>
    document.getElementById('joinTeamModal').classList.remove('open')
  );

  // Click outside to close
  const modal = document.getElementById('joinTeamModal');
  if (modal) modal.addEventListener('click', e => {
    if (e.target === e.currentTarget) e.currentTarget.classList.remove('open');
  });

  // Auto-uppercase code input
  const codeInput = document.getElementById('jtCodeInput');
  if (codeInput) {
    codeInput.addEventListener('input', e => {
      e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    });
    codeInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') document.getElementById('jtJoinBtn')?.click();
    });
  }

  // Join button
  const joinBtn = document.getElementById('jtJoinBtn');
  if (joinBtn) joinBtn.addEventListener('click', async () => {
    const code  = (document.getElementById('jtCodeInput')?.value || '').trim().toUpperCase();
    const errEl = document.getElementById('jtError');
    errEl.style.display = 'none';

    if (code.length < 4) {
      errEl.textContent = 'Please enter a valid team code.';
      errEl.style.display = 'block';
      return;
    }

    joinBtn.disabled = true;
    joinBtn.textContent = 'Looking up code…';

    try {
      const db = getFirestoreDb();
      if (!db) throw new Error('Firebase not connected. Check your internet and reload.');

      // 1. Try coaches collection (permanent team code)
      const coachSnap = await db.collection('coaches').where('teamCode', '==', code).limit(1).get();
      if (!coachSnap.empty) {
        const coachDoc = coachSnap.docs[0];
        await doJoinCoach(db, coachDoc.id, coachDoc.data().team || 'Your Team');
        return;
      }

      // 2. Try invites collection (single-use codes)
      const invSnap = await db.collection('invites').doc(code).get();
      if (!invSnap.exists) throw new Error('Code not found. Double-check with your coach.');
      const inv = invSnap.data();
      if (inv.used) throw new Error('This invite code has already been used.');
      const exp = inv.expiresAt?.toDate ? inv.expiresAt.toDate() : new Date(inv.expiresAt);
      if (exp < new Date()) throw new Error('This invite code has expired. Ask your coach for a new one.');

      await db.collection('invites').doc(code).update({ used: true, usedBy: CURRENT_USER.uid });
      await doJoinCoach(db, inv.coachId, inv.coachTeam || 'Your Team');

    } catch(e) {
      errEl.textContent = e.message || 'Something went wrong. Please try again.';
      errEl.style.display = 'block';
      joinBtn.disabled = false;
      joinBtn.textContent = 'Join Team';
    }
  });

  // Leave button
  const leaveBtn = document.getElementById('jtLeaveBtn');
  if (leaveBtn) leaveBtn.addEventListener('click', async () => {
    if (!confirm('Leave your current team? Your coach will no longer see your stats.')) return;
    try {
      const db = getFirestoreDb();
      if (db) await db.collection('players').doc(CURRENT_USER.uid).update({ coachId: null });
    } catch(e) { console.warn('Leave team error:', e); }
    delete CURRENT_USER.profile.myTeam;
    const users = getUsers();
    users[CURRENT_USER.uid] = CURRENT_USER;
    saveUsers(users);
    document.getElementById('jtOnTeam').style.display    = 'none';
    document.getElementById('jtNotOnTeam').style.display = 'block';
    // Also close modal
    document.getElementById('joinTeamModal').classList.remove('open');
    renderTeamStatus();
    showToast('👋 Left team');
  });
}

async function doJoinCoach(db, coachId, teamName) {
  const p = CURRENT_USER.profile;

  // Register in Firestore so coach sees this player
  await db.collection('players').doc(CURRENT_USER.uid).set({
    firstName: p.firstName || '', lastName: p.lastName || '',
    email:     CURRENT_USER.email || '',
    position:  p.position || '', jersey: p.jersey || '',
    coachId,
    joinedAt: firebase.firestore.FieldValue.serverTimestamp(),
  }, { merge: true });

  // Push current game/training data
  await syncPlayerDataToFirestore(db);

  // Save to local user profile
  CURRENT_USER.profile.myTeam = { coachId, teamName, joinedAt: new Date().toISOString() };
  const users = getUsers();
  users[CURRENT_USER.uid] = CURRENT_USER;
  saveUsers(users);

  // Update UI — show success state in modal
  document.getElementById('jtNotOnTeam').style.display = 'none';
  document.getElementById('jtOnTeam').style.display    = 'block';
  const el = document.getElementById('jtTeamNameDisplay');
  if (el) el.textContent = teamName;
  renderTeamStatus();

  const btn = document.getElementById('jtJoinBtn');
  if (btn) { btn.disabled = false; btn.textContent = 'Join Team'; }
}

async function syncPlayerDataToFirestore(db) {
  if (!CURRENT_USER) return;
  const d = db || getFirestoreDb();
  if (!d) return;
  try {
    const p = CURRENT_USER.profile || {};
    // Sync gameplay data
    await d.collection('playerData').doc(CURRENT_USER.uid).set({
      games:      STATE.games,
      plan:       STATE.plan,
      drillsDone: STATE.drillsDone,
      // Include profile snapshot so coach sees latest info
      profile: {
        firstName: p.firstName || '', lastName: p.lastName || '',
        position:  p.position  || '', jersey:   p.jersey   || '',
        height:    p.height    || '', weight:   p.weight   || '',
        team:      p.team      || '', city:     p.city     || '',
        goal:      p.goal      || '', bio:      p.bio      || '',
        strengths: p.strengths || '', weaknesses: p.weaknesses || '',
      },
      lastSync: firebase.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    // Also update the players collection record (name/position/jersey shown on roster cards)
    await d.collection('players').doc(CURRENT_USER.uid).set({
      firstName: p.firstName || '', lastName: p.lastName || '',
      email:     CURRENT_USER.email || '',
      position:  p.position || '', jersey: p.jersey || '',
    }, { merge: true });
  } catch(e) { console.warn('Sync failed:', e); }
}

// Auto-sync to Firestore on every save when on a team (called by saveState)
function saveStateAndSync() {
  saveUserData();
  if (getMyTeam()) {
    const db = getFirestoreDb();
    if (db) syncPlayerDataToFirestore(db);
  }
}


// ===========================
// RECRUITING PROFILE
// ===========================

function getRecruitingUrl() {
  if (!CURRENT_USER) return '';
  const base = window.location.href.replace(/[^/]*$/, '');
  return `${base}profile.html?uid=${CURRENT_USER.uid}`;
}

function renderRecruitingCard() {
  const toggle  = document.getElementById('profilePublicToggle');
  const visLabel = document.getElementById('profileVisLabel');
  const linkSection = document.getElementById('recruitingLinkSection');
  const linkDisplay = document.getElementById('recruitingLinkDisplay');
  if (!toggle) return;

  // Read saved preference (stored in playerData.profilePublic via Firestore, else localStorage)
  const isPublic = CURRENT_USER?.profile?.profilePublic === true;
  toggle.checked = isPublic;
  if (visLabel)  visLabel.textContent = isPublic ? 'On — visible to scouts' : 'Off — not visible to scouts';
  if (linkSection) linkSection.style.display = isPublic ? 'block' : 'none';
  if (linkDisplay) linkDisplay.textContent   = isPublic ? getRecruitingUrl() : '—';
}

window.toggleProfileVisibility = async function(isPublic) {
  if (!CURRENT_USER) return;
  CURRENT_USER.profile.profilePublic = isPublic;
  const users = getUsers();
  users[CURRENT_USER.uid] = CURRENT_USER;
  saveUsers(users);
  renderRecruitingCard();
  showToast(isPublic ? '🎓 Recruiting profile is now public!' : '🔒 Profile set to private');

  // Save to Firestore so profile.html can check the flag
  const db = getFirestoreDb();
  if (db) {
    try {
      await db.collection('playerData').doc(CURRENT_USER.uid).set(
        { profilePublic: isPublic },
        { merge: true }
      );
    } catch(e) { console.warn('profilePublic sync failed:', e); }
  }
};

document.getElementById('copyRecruitingLink')?.addEventListener('click', () => {
  const url = getRecruitingUrl();
  navigator.clipboard.writeText(url).catch(() => {});
  const btn = document.getElementById('copyRecruitingLink');
  const prev = btn.textContent;
  btn.textContent = '✅ Copied!';
  setTimeout(() => { btn.textContent = prev; }, 2000);
});

document.getElementById('previewRecruitingProfile')?.addEventListener('click', () => {
  window.open(getRecruitingUrl(), '_blank');
});


function init() {
  setupNav();
  setupDate();
  setupTeamModal();
  renderDashboard();
  renderDrills();
  renderTeamStatus();
  renderRecruitingCard();

  // If plan exists, restore it (patch completedDays for older saves)
  if (STATE.plan && STATE.plan.days) {
    if (!STATE.plan.completedDays) STATE.plan.completedDays = [];
    renderPlanOutput(STATE.plan.days);
    document.getElementById('activePlanBadge').textContent = STATE.plan.difficulty;
    updateActivePlanCard();
  }
}
window.addEventListener('resize', () => {
  const active = document.querySelector('.page.active');
  if (active && active.id === 'page-stats') renderStats();
  if (active && active.id === 'page-dashboard') renderMiniTrendChart('dashTrendChart', STATE.games.slice(-8));
});

