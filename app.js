// Famowi Hub v2.0 — Core State, Auth, API Client, Fuzzy Search & Toast

// =========================================================================
// CONFIG: Paste your Apps Script Web App URL (.../exec) below.
// Safe in a public GitHub repo: contains NO tokens, NO keys, and NO data.
// =========================================================================
var API_URL = 'https://script.google.com/macros/s/AKfycbxBl3bYp7w_U3QZ9IKEagrED79J64-qLPB1iPEsyq5qlQUNDfaF8l8R3mdtk0QTPGhr1A/exec';
var IS_LIVE_API = (API_URL && API_URL.indexOf('https://script.google.com/') === 0);

var TG = (window.Telegram && window.Telegram.WebApp) ? window.Telegram.WebApp : null;
if (TG) {
  try {
    TG.ready();
    TG.expand();
  } catch (e) {}
}

function callApi(action, data, onOk, onErr) {
  fetch(API_URL, {
    method: 'POST',
    redirect: 'follow',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      miniApp: true,
      action: action,
      auth: getAuth(),
      data: data || {}
    })
  })
    .then(function(r) { return r.json(); })
    .then(function(json) {
      if (json && json.ok === false) {
        if (onErr) onErr(new Error(json.error || 'Request failed'));
      } else {
        if (onOk) onOk(json);
      }
    })
    .catch(function(err) {
      if (onErr) onErr(err);
    });
}

var STATE = {
  pin: '',
  activeTab: 'dates',
  dateStatus: 'ACTIVE',
  nearMe: false,
  radiusKm: 0,
  userLoc: null,
  invFilter: 'LOW',
  spotlightIdea: null,
  ideas: [],
  toBuy: [],
  inventory: [],
  chores: [],
  recentCompletedChores: [],
  calendar: []
};

function getAuth() {
  return {
    initData: (TG && TG.initData) ? TG.initData : '',
    pin: STATE.pin || ''
  };
}

function showToast(msg, actionLabel, actionFn, durationMs) {
  var el = document.getElementById('toast');
  el.innerHTML = '';
  var span = document.createElement('span');
  span.textContent = msg;
  el.appendChild(span);

  if (actionLabel && typeof actionFn === 'function') {
    var btn = document.createElement('button');
    btn.className = 'toast-action';
    btn.textContent = actionLabel;
    btn.onclick = function() {
      clearTimeout(window._toastTimer);
      el.classList.remove('show');
      el.classList.remove('has-action');
      actionFn();
    };
    el.appendChild(btn);
    el.classList.add('has-action');
  } else {
    el.classList.remove('has-action');
  }

  el.classList.add('show');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(function() {
    el.classList.remove('show');
    el.classList.remove('has-action');
  }, durationMs || 2200);
}

function esc(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function mapsUrlFor(name, area) {
  var q = String(name || '') + (area ? (' ' + area) : '') + ' Singapore';
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q.trim());
}

function normalizeForSearch(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshteinBounded(a, b, maxDist) {
  var la = a.length;
  var lb = b.length;
  if (Math.abs(la - lb) > maxDist) return maxDist + 1;
  if (la === 0) return lb;
  if (lb === 0) return la;
  var prev = [];
  for (var j = 0; j <= lb; j++) prev[j] = j;
  for (var i = 1; i <= la; i++) {
    var cur = [i];
    var rowMin = i;
    var ca = a.charCodeAt(i - 1);
    for (var k = 1; k <= lb; k++) {
      var cost = (ca === b.charCodeAt(k - 1)) ? 0 : 1;
      var val = Math.min(
        prev[k] + 1,
        cur[k - 1] + 1,
        prev[k - 1] + cost
      );
      cur[k] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    prev = cur;
  }
  return prev[lb];
}

function isSubsequence(needle, hay) {
  var ni = 0;
  for (var hi = 0; hi < hay.length && ni < needle.length; hi++) {
    if (hay.charCodeAt(hi) === needle.charCodeAt(ni)) ni++;
  }
  return ni === needle.length;
}

function fuzzyTokenScore(token, textNorm, words) {
  if (!token) return 0;
  if (textNorm.indexOf(token) !== -1) {
    return textNorm.indexOf(token) === 0 ? 100 : 85;
  }
  var maxTypos = token.length >= 7 ? 2 : (token.length >= 4 ? 1 : 0);
  var best = 0;
  for (var i = 0; i < words.length; i++) {
    var w = words[i];
    if (!w) continue;
    if (w.indexOf(token) === 0) {
      if (92 > best) best = 92;
      continue;
    }
    if (maxTypos > 0) {
      var dist = levenshteinBounded(token, w, maxTypos);
      if (dist <= maxTypos) {
        var sc = 78 - dist * 16;
        if (sc > best) best = sc;
      } else if (w.length > token.length) {
        // Also check typo against word prefix (e.g. "macphersn" vs "macpherson")
        var prefDist = levenshteinBounded(token, w.slice(0, token.length + 1), maxTypos);
        if (prefDist <= maxTypos) {
          var psc = 70 - prefDist * 16;
          if (psc > best) best = psc;
        }
      }
    }
    if (best === 0 && token.length >= 3 && w.length >= token.length && isSubsequence(token, w)) {
      best = 42;
    }
  }
  if (best === 0 && token.length >= 4 && isSubsequence(token, textNorm.replace(/\s+/g, ''))) {
    best = 35;
  }
  return best;
}

function fuzzyMatchScore(queryRaw, primaryText, secondaryText) {
  var qNorm = normalizeForSearch(queryRaw);
  if (!qNorm) return 1;
  var tokens = qNorm.split(' ').filter(Boolean);
  var pNorm = normalizeForSearch(primaryText);
  var sNorm = normalizeForSearch(secondaryText);
  var combined = (pNorm + ' ' + sNorm).trim();
  var pWords = pNorm ? pNorm.split(' ') : [];
  var allWords = combined ? combined.split(' ') : [];

  var total = 0;
  for (var i = 0; i < tokens.length; i++) {
    var t = tokens[i];
    var pScore = fuzzyTokenScore(t, pNorm, pWords);
    var aScore = fuzzyTokenScore(t, combined, allWords);
    var tokScore = Math.max(pScore * 1.25, aScore);
    if (tokScore <= 0) return 0;
    total += tokScore;
  }
  return total / tokens.length;
}

function switchTab(tab) {
  STATE.activeTab = tab;
  var panes = ['dates', 'buy', 'inv', 'cal'];
  for (var i = 0; i < panes.length; i++) {
    var p = panes[i];
    document.getElementById('pane-' + p).classList.toggle('active', p === tab);
    document.getElementById('nav-' + p).classList.toggle('active', p === tab);
  }
  window.scrollTo(0, 0);
}

function submitPin() {
  var val = document.getElementById('pinInput').value.trim();
  if (!val) {
    showToast('Enter your PIN first');
    return;
  }
  STATE.pin = val;
  try { localStorage.setItem('famowi_pin', val); } catch (e) {}
  loadAllData();
if (IS_LIVE_API) {
  requestLiveLocation(true);
}
}

function updateTabCounts() {
  var wishCount = STATE.ideas.filter(function(x) { return x.status !== 'Skip'; }).length;
  var buyCount = STATE.toBuy.filter(function(x) { return !x._checked; }).length;
  var lowCount = STATE.inventory.filter(function(x) { return x.status === 'Low' || x.status === 'Out'; }).length;
  var choreCount = STATE.chores.length;

  document.getElementById('lbl-dates').textContent = 'Dates (' + wishCount + ')';
  document.getElementById('lbl-buy').textContent = buyCount > 0 ? ('To-Buy (' + buyCount + ')') : 'To-Buy';
  document.getElementById('lbl-inv').textContent = lowCount > 0 ? ('Kitchen (' + lowCount + ')') : 'Kitchen';
  document.getElementById('lbl-cal').textContent = choreCount > 0 ? ('Chores (' + choreCount + ')') : 'Chores';
}

function loadAllData() {
  document.getElementById('statusLine').textContent = 'Syncing...';

  if (!IS_LIVE_API) {
    document.getElementById('previewBanner').style.display = 'block';
    applyLoadedData({
      user: { name: 'Zhuoli' },
      updatedAt: 'Preview',
      ideas: [
        { idea: 'Zhup Zhup', category: 'Dining', areaVibe: 'MacPherson / Claypot Hokkien Mee & Prawn Mee', status: 'Wishlist', suggestedBy: 'Zhuoli', notes: '20-hour prawn-head & pork-bone broth', lat: 1.3266, lng: 103.8891 },
        { idea: 'Lolla', category: 'Dining', areaVibe: 'Ann Siang / Mediterranean Small Plates', status: 'Planned', suggestedBy: 'Google Maps', notes: 'Sea urchin pudding, counter seats', lat: 1.2810, lng: 103.8458 },
        { idea: 'Nutmeg & Clove', category: 'Drinks & Tea', areaVibe: 'Purvis St / Craft Cocktails', status: 'Wishlist', suggestedBy: 'Google Maps', notes: 'SG-inspired cocktail bar', lat: 1.2966, lng: 103.8551 },
        { idea: 'National Gallery Singapore', category: 'Culture & Museum', areaVibe: 'City Hall / Art & Rooftop', status: 'Visited', suggestedBy: 'Toto', notes: 'Great weekend afternoon spot', lat: 1.2903, lng: 103.8515 }
      ],
      toBuy: [
        { item: 'Kettle Sea Salt & Vinegar Chips', store: 'RedMart', priority: 'Normal', addedBy: 'Toto', status: 'Pending', notes: 'Toto fuel running low' },
        { item: 'Meiji Fresh Milk 2L', store: 'Cold Storage', priority: 'High', addedBy: 'Zhuoli', status: 'Pending', notes: '' }
      ],
      inventory: [
        { item: 'Lee Kum Kee Premium Oyster Sauce', location: 'Fridge', packSize: '510g', store: 'RedMart', status: 'Low', notes: '' },
        { item: 'Nando Peri-Peri Sauce', location: 'Fridge', packSize: '250g', store: 'Cold Storage', status: 'Low', notes: 'x2' },
        { item: 'Barilla Spaghetti No. 5', location: 'Pantry', packSize: '500g', store: 'RedMart', status: 'In Stock', notes: '' },
        { item: 'Hokkaido Scallops', location: 'Freezer', packSize: '500g', store: 'RedMart', status: 'In Stock', notes: '' }
      ],
      chores: [
        { task: 'LUCE Home Cleaning', assignedTo: 'Both', dueDate: '2026-12-18', recurrence: 'Biweekly', notes: '6:30 PM' },
        { task: 'Reorder Coffee Beans', assignedTo: 'Zhuoli', dueDate: '2027-01-15', recurrence: 'One-off', notes: '14-10d degassing lead' }
      ],
      calendar: [
        { dateLabel: 'Fri, 18 Dec', timeLabel: '6:30 PM', title: 'LUCE Home Cleaning', location: '' },
        { dateLabel: 'Sun, 20 Dec', timeLabel: '2:30 PM', title: 'Toto dental appointment', location: '' },
        { dateLabel: 'Thu, 24 Dec', timeLabel: '6:30 PM', title: 'Reservation at Whitegrass', location: 'CHIJMES' }
      ]
    });
    return;
  }

  callApi(
    'load',
    {},
    function(res) {
      applyLoadedData(res);
    },
    function(err) {
      var msg = (err && err.message) ? err.message : String(err || 'Unable to load');
      if (msg.indexOf('AUTH_REQUIRED') !== -1 || msg.indexOf('Unauthorized') !== -1 || msg.indexOf('not authorized') !== -1) {
        document.getElementById('mainApp').style.display = 'none';
        document.getElementById('bottomNav').style.display = 'none';
        document.getElementById('authGate').style.display = 'block';
        if (STATE.pin) {
          document.getElementById('authMsg').textContent = 'Incorrect PIN or unauthorized Telegram session.';
        }
      } else {
        document.getElementById('mainApp').style.display = 'none';
        document.getElementById('bottomNav').style.display = 'none';
        document.getElementById('authGate').style.display = 'block';
        document.getElementById('authMsg').textContent = 'Could not reach Ninbot backend (' + msg.slice(0, 90) + '). Check that Code.gs is deployed as v1.9 (New version) and API_URL ends with /exec.';
      }
    }
  );
}

function applyLoadedData(res) {
  document.getElementById('authGate').style.display = 'none';
  document.getElementById('mainApp').style.display = 'block';
  document.getElementById('bottomNav').style.display = 'grid';

  STATE.ideas = res.ideas || [];
  STATE.toBuy = (res.toBuy || []).map(function(x) {
    x._checked = false;
    return x;
  });
  STATE.inventory = res.inventory || [];
  STATE.chores = res.chores || [];
  STATE.calendar = res.calendar || [];

  var who = (res.user && res.user.name) ? res.user.name : 'Family';
  document.getElementById('statusLine').textContent = who + ' · Updated ' + (res.updatedAt || 'now');

  updateTabCounts();
  renderDates();
  renderToBuy();
  renderInventory();
  renderChoresAndCal();
}
