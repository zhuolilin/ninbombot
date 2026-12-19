// Famowi Hub v2.0 — Tab Renderers (Dates, To-Buy, Kitchen, Chores/Cal) & Boot

// --- TAB 1: DATES & PICKER ---
function haversineKm(lat1, lng1, lat2, lng2) {
  var R = 6371;
  var dLat = (lat2 - lat1) * Math.PI / 180;
  var dLng = (lng2 - lng1) * Math.PI / 180;
  var a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDist(km) {
  if (km === null || km === undefined || isNaN(km)) return '';
  if (km < 1) return Math.round(km * 1000) + ' m';
  return km.toFixed(1) + ' km';
}

function getDistKm(item) {
  if (!STATE.nearMe || !STATE.userLoc) return null;
  if (typeof item.lat !== 'number' || typeof item.lng !== 'number') return null;
  return haversineKm(STATE.userLoc.lat, STATE.userLoc.lng, item.lat, item.lng);
}

function activateNearMeWithCoords(lat, lng, label) {
  STATE.userLoc = { lat: lat, lng: lng };
  STATE.nearMe = true;
  var btn = document.getElementById('nearMeBtn');
  btn.classList.add('active');
  btn.textContent = '📍 Near Me: On';
  document.getElementById('radiusPills').style.display = 'flex';
  renderSpotlight();
  renderDates();
  showToast(label || 'Sorted by distance');
}

function toggleNearMe() {
  var btn = document.getElementById('nearMeBtn');
  if (STATE.nearMe) {
    STATE.nearMe = false;
    btn.classList.remove('active');
    btn.textContent = '📍 Near Me';
    document.getElementById('radiusPills').style.display = 'none';
    renderSpotlight();
    renderDates();
    return;
  }
  if (STATE.userLoc) {
    activateNearMeWithCoords(STATE.userLoc.lat, STATE.userLoc.lng, 'Sorted by distance');
    return;
  }
  requestLiveLocation(false);
}

function requestLiveLocation(silent) {
  var btn = document.getElementById('nearMeBtn');
  if (!IS_LIVE_API) {
    if (!silent) activateNearMeWithCoords(1.3500, 103.7500, 'Preview GPS: Bukit Batok');
    return;
  }

  if (!silent) btn.textContent = '📍 Locating...';
  var settled = false;

  function doneCoords(lat, lng) {
    if (settled) return;
    settled = true;
    activateNearMeWithCoords(lat, lng, silent ? '' : 'Sorted by distance');
  }

  function tryBrowserGeo() {
    if (settled) return;
    if (!navigator.geolocation) {
      settled = true;
      btn.textContent = '📍 Near Me';
      if (!silent) showToast('Location unavailable in this browser');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      function(pos) {
        doneCoords(pos.coords.latitude, pos.coords.longitude);
      },
      function() {
        if (settled) return;
        settled = true;
        btn.textContent = '📍 Near Me';
        if (!silent) showToast('Allow location access to sort by distance');
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
    );
  }

  // Try Telegram native LocationManager first (with 2.5s safety fallback to browser GPS)
  if (TG && TG.LocationManager && typeof TG.LocationManager.init === 'function') {
    var tgFallbackTimer = setTimeout(function() {
      tryBrowserGeo();
    }, 2500);
    try {
      TG.LocationManager.init(function() {
        if (settled) return;
        if (TG.LocationManager.isLocationAvailable) {
          TG.LocationManager.getLocation(function(loc) {
            clearTimeout(tgFallbackTimer);
            if (loc && typeof loc.latitude === 'number') {
              doneCoords(loc.latitude, loc.longitude);
            } else {
              tryBrowserGeo();
            }
          });
        } else {
          clearTimeout(tgFallbackTimer);
          tryBrowserGeo();
        }
      });
      return;
    } catch (e) {
      clearTimeout(tgFallbackTimer);
    }
  }
  tryBrowserGeo();
}

function setRadius(km, btn) {
  STATE.radiusKm = km;
  var btns = document.querySelectorAll('#radiusPills .pill');
  for (var i = 0; i < btns.length; i++) btns[i].classList.remove('active');
  if (btn) btn.classList.add('active');
  renderDates();
}

function setDateFilter(val, btn) {
  STATE.dateStatus = val;
  var btns = document.querySelectorAll('#dateStatusPills .pill');
  for (var i = 0; i < btns.length; i++) btns[i].classList.remove('active');
  if (btn) btn.classList.add('active');
  renderDates();
}

function getFilteredIdeas() {
  var q = document.getElementById('dateSearch').value.trim();
  var cat = document.getElementById('dateCategory').value;
  var st = STATE.dateStatus;

  var scored = [];
  for (var i = 0; i < STATE.ideas.length; i++) {
    var item = STATE.ideas[i];
    if (st === 'ACTIVE' && item.status === 'Skip') continue;
    if (st !== 'ALL' && st !== 'ACTIVE' && item.status !== st) continue;
    if (cat !== 'ALL' && item.category !== cat) continue;

    var dist = getDistKm(item);
    if (STATE.nearMe && STATE.radiusKm > 0) {
      if (dist === null || dist > STATE.radiusKm) continue;
    }

    if (q) {
      var sc = fuzzyMatchScore(q, item.idea, item.areaVibe + ' ' + item.category + ' ' + item.notes);
      if (sc <= 0) continue;
      scored.push({ item: item, score: sc, dist: dist });
    } else {
      scored.push({ item: item, score: 1, dist: dist });
    }
  }

  if (q) {
    scored.sort(function(a, b) {
      if (b.score !== a.score) return b.score - a.score;
      if (STATE.nearMe) {
        var da = (a.dist === null) ? 9999 : a.dist;
        var db = (b.dist === null) ? 9999 : b.dist;
        return da - db;
      }
      return 0;
    });
  } else if (STATE.nearMe) {
    scored.sort(function(a, b) {
      var da = (a.dist === null) ? 9999 : a.dist;
      var db = (b.dist === null) ? 9999 : b.dist;
      return da - db;
    });
  }
  return scored.map(function(x) { return x.item; });
}

function spinDatePicker() {
  var pool = getFilteredIdeas();
  if (pool.length === 0) {
    showToast('No matching spots in this filter');
    document.getElementById('spotlightCard').style.display = 'none';
    return;
  }
  var pick = pool[Math.floor(Math.random() * pool.length)];
  if (pool.length > 1 && STATE.spotlightIdea && pick.idea === STATE.spotlightIdea.idea) {
    pick = pool[(pool.indexOf(pick) + 1) % pool.length];
  }
  STATE.spotlightIdea = pick;
  renderSpotlight();
}

function renderSpotlight() {
  var box = document.getElementById('spotlightCard');
  var it = STATE.spotlightIdea;
  if (!it) {
    box.style.display = 'none';
    return;
  }
  box.style.display = 'block';
  var mapUrl = mapsUrlFor(it.idea, it.areaVibe);
  var encName = encodeURIComponent(it.idea);
  var distStr = formatDist(getDistKm(it));
  box.innerHTML =
    '<div class="spotlight-tag">🎲 Tonight\'s Pick</div>' +
    '<div class="card-head">' +
      '<div class="card-title">' + esc(it.idea) + '</div>' +
      '<div class="badge-group">' +
        (distStr ? ('<span class="badge dist">' + esc(distStr) + '</span>') : '') +
        '<span class="badge ' + esc(it.status.toLowerCase()) + '">' + esc(it.status) + '</span>' +
      '</div>' +
    '</div>' +
    '<div class="card-meta">' + esc(it.category) + (it.areaVibe ? (' · ' + esc(it.areaVibe)) : '') + '</div>' +
    (it.notes ? ('<div class="card-notes">' + esc(it.notes) + '</div>') : '') +
    '<div class="actions-row">' +
      '<button class="mini-btn primary" onclick="spinDatePicker()">🎲 Reroll</button>' +
      '<a class="mini-btn" href="' + mapUrl + '" target="_blank" rel="noopener">🗺️ Maps</a>' +
      '<button class="mini-btn" onclick="setIdeaStatus(\'' + encName + '\', \'Planned\')">📌 Plan</button>' +
      '<button class="mini-btn" onclick="setIdeaStatus(\'' + encName + '\', \'Visited\')">✓ Visited</button>' +
      '<button class="mini-btn" onclick="setIdeaStatus(\'' + encName + '\', \'Skip\')">⏭️ Skip</button>' +
    '</div>';
}

function renderDates() {
  var list = getFilteredIdeas();
  var el = document.getElementById('datesList');
  if (list.length === 0) {
    el.innerHTML = '<div class="empty">No spots match this filter.</div>';
    return;
  }
  var html = [];
  var cap = Math.min(list.length, 300);
  for (var i = 0; i < cap; i++) {
    var it = list[i];
    var encName = encodeURIComponent(it.idea);
    var mapUrl = mapsUrlFor(it.idea, it.areaVibe);
    var badgeCls = it.status.toLowerCase();
    var distStr = formatDist(getDistKm(it));
    var btns =
      '<a class="mini-btn" href="' + mapUrl + '" target="_blank" rel="noopener">🗺️ Maps</a>' +
      (it.status !== 'Planned' ? ('<button class="mini-btn" onclick="setIdeaStatus(\'' + encName + '\', \'Planned\')">📌 Plan</button>') : '') +
      (it.status !== 'Visited' ? ('<button class="mini-btn" onclick="setIdeaStatus(\'' + encName + '\', \'Visited\')">✓ Visited</button>') : '') +
      (it.status !== 'Wishlist' ? ('<button class="mini-btn" onclick="setIdeaStatus(\'' + encName + '\', \'Wishlist\')">↩️ Wishlist</button>') : '') +
      (it.status !== 'Skip' ? ('<button class="mini-btn" onclick="setIdeaStatus(\'' + encName + '\', \'Skip\')">⏭️ Skip</button>') : '');

    html.push(
      '<div class="card">' +
        '<div class="card-head">' +
          '<div class="card-title">' + esc(it.idea) + '</div>' +
          '<div class="badge-group">' +
            (distStr ? ('<span class="badge dist">' + esc(distStr) + '</span>') : '') +
            '<span class="badge ' + esc(badgeCls) + '">' + esc(it.status) + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="card-meta">' + esc(it.category) + (it.areaVibe ? (' · ' + esc(it.areaVibe)) : '') + '</div>' +
        (it.notes ? ('<div class="card-notes">' + esc(it.notes) + '</div>') : '') +
        '<div class="actions-row">' + btns + '</div>' +
      '</div>'
    );
  }
  if (list.length > cap) {
    html.push('<div class="empty">Showing first ' + cap + ' of ' + list.length + ' — use search to narrow down.</div>');
  }
  el.innerHTML = html.join('');
}

function setIdeaStatus(encName, newStatus) {
  var name = decodeURIComponent(encName);
  for (var i = 0; i < STATE.ideas.length; i++) {
    if (STATE.ideas[i].idea === name) {
      STATE.ideas[i].status = newStatus;
      if (STATE.spotlightIdea && STATE.spotlightIdea.idea === name) {
        STATE.spotlightIdea = STATE.ideas[i];
      }
      break;
    }
  }
  updateTabCounts();
  renderSpotlight();
  renderDates();
  showToast(name + ' → ' + newStatus);

  if (IS_LIVE_API) {
    callApi('updateIdea', { idea: name, status: newStatus, noteAppend: '' }, null, function(err) {
      showToast('Sync failed: ' + (err && err.message ? err.message : 'error'));
    });
  }
}

// --- TAB 2: TO-BUY ---
function renderToBuy() {
  var el = document.getElementById('toBuyList');
  if (STATE.toBuy.length === 0) {
    el.innerHTML = '<div class="empty">🎉 To-Buy list is clear!</div>';
    return;
  }
  var html = [];
  for (var i = 0; i < STATE.toBuy.length; i++) {
    var it = STATE.toBuy[i];
    var encName = encodeURIComponent(it.item);
    var checkedCls = it._checked ? ' checked' : '';
    var sub = [];
    if (it.store) sub.push(it.store);
    if (it.notes) sub.push(it.notes);
    html.push(
      '<div class="card">' +
        '<div class="check-row' + checkedCls + '" onclick="toggleToBuy(\'' + encName + '\')">' +
          '<div class="check-circle">' + (it._checked ? '✓' : '') + '</div>' +
          '<div style="flex:1;min-width:0;">' +
            '<div class="card-head">' +
              '<div class="card-title">' + esc(it.item) + '</div>' +
              (it.priority === 'High' ? '<span class="badge high">High</span>' : '') +
            '</div>' +
            (sub.length ? ('<div class="card-meta">' + esc(sub.join(' · ')) + '</div>') : '') +
          '</div>' +
          '<button class="del-icon-btn" title="Delete" aria-label="Delete" onclick="event.stopPropagation(); deleteToBuyItem(\'' + encName + '\')">✕</button>' +
        '</div>' +
      '</div>'
    );
  }
  el.innerHTML = html.join('');
}

function toggleToBuy(encName) {
  var name = decodeURIComponent(encName);
  var target = null;
  for (var i = 0; i < STATE.toBuy.length; i++) {
    if (STATE.toBuy[i].item === name) {
      STATE.toBuy[i]._checked = !STATE.toBuy[i]._checked;
      target = STATE.toBuy[i];
      break;
    }
  }
  if (!target) return;
  updateTabCounts();
  renderToBuy();
  showToast(target._checked ? ('Bought: ' + name) : ('Restored: ' + name));

  if (IS_LIVE_API) {
    callApi('toggleToBuy', { item: name, markBought: target._checked }, null, function(err) {
      showToast('Sync failed: ' + (err && err.message ? err.message : 'error'));
    });
  }
}

function deleteToBuyItem(encName) {
  var name = decodeURIComponent(encName);
  var idx = -1;
  for (var i = 0; i < STATE.toBuy.length; i++) {
    if (STATE.toBuy[i].item === name) {
      idx = i;
      break;
    }
  }
  if (idx === -1) return;
  var removedItem = STATE.toBuy[idx];

  STATE.toBuy.splice(idx, 1);
  updateTabCounts();
  renderToBuy();

  if (!IS_LIVE_API) {
    showToast('Deleted: ' + name, '↩ Undo', function() {
      STATE.toBuy.splice(idx, 0, removedItem);
      updateTabCounts();
      renderToBuy();
      showToast('Restored: ' + name);
    }, 8000);
    return;
  }

  callApi(
    'deleteToBuy',
    { item: name },
    function(res) {
      var deletedRow = res && res.deletedRow ? res.deletedRow : null;
      showToast('Deleted: ' + name, '↩ Undo', function() {
        if (!deletedRow) return;
        callApi(
          'restoreToBuy',
          { rowValues: deletedRow },
          function() {
            STATE.toBuy.splice(Math.min(idx, STATE.toBuy.length), 0, removedItem);
            updateTabCounts();
            renderToBuy();
            showToast('Restored: ' + name);
          },
          function(err) {
            showToast('Undo failed: ' + (err && err.message ? err.message : 'error'));
          }
        );
      }, 8000);
    },
    function(err) {
      STATE.toBuy.splice(Math.min(idx, STATE.toBuy.length), 0, removedItem);
      updateTabCounts();
      renderToBuy();
      showToast('Delete failed: ' + (err && err.message ? err.message : 'error'));
    }
  );
}

function addNewToBuy() {
  var input = document.getElementById('newBuyItem');
  var storeEl = document.getElementById('newBuyStore');
  var name = input.value.trim();
  var store = storeEl.value;
  if (!name) {
    showToast('Type an item name first');
    return;
  }
  input.value = '';
  var temp = {
    item: name,
    store: store,
    priority: 'Normal',
    addedBy: 'Mini App',
    status: 'Pending',
    notes: '',
    _checked: false
  };
  STATE.toBuy.unshift(temp);
  updateTabCounts();
  renderToBuy();
  showToast('Added: ' + name);

  if (IS_LIVE_API) {
    callApi('addToBuy', { item: name, store: store, priority: 'Normal', notes: '' }, null, function(err) {
      showToast('Add failed: ' + (err && err.message ? err.message : 'error'));
    });
  }
}

// --- TAB 3: KITCHEN INVENTORY ---
function setInvFilter(val, btn) {
  STATE.invFilter = val;
  var btns = document.querySelectorAll('#invPills .pill');
  for (var i = 0; i < btns.length; i++) btns[i].classList.remove('active');
  if (btn) btn.classList.add('active');
  renderInventory();
}

function renderInventory() {
  var q = document.getElementById('invSearch').value.trim();
  var filt = STATE.invFilter;

  var scored = [];
  for (var idx = 0; idx < STATE.inventory.length; idx++) {
    var it = STATE.inventory[idx];
    if (filt === 'LOW' && it.status !== 'Low' && it.status !== 'Out') continue;
    if (filt !== 'LOW' && filt !== 'ALL' && it.location !== filt) continue;
    if (q) {
      var sc = fuzzyMatchScore(q, it.item, it.location + ' ' + it.store + ' ' + it.notes);
      if (sc <= 0) continue;
      scored.push({ item: it, score: sc });
    } else {
      scored.push({ item: it, score: 1 });
    }
  }
  if (q) {
    scored.sort(function(a, b) { return b.score - a.score; });
  }
  var list = scored.map(function(x) { return x.item; });

  var el = document.getElementById('invList');
  if (list.length === 0) {
    el.innerHTML = '<div class="empty">' + (filt === 'LOW' ? '✅ Everything is In Stock!' : 'No matching kitchen items.') + '</div>';
    return;
  }

  var html = [];
  for (var i = 0; i < list.length; i++) {
    var it = list[i];
    var encName = encodeURIComponent(it.item);
    var meta = [];
    if (it.location) meta.push(it.location);
    if (it.packSize) meta.push(it.packSize);
    if (it.store) meta.push(it.store);

    html.push(
      '<div class="card">' +
        '<div class="card-head">' +
          '<div class="card-title">' + esc(it.item) + '</div>' +
        '</div>' +
        '<div class="card-meta">' + esc(meta.join(' · ')) + (it.notes ? (' — ' + esc(it.notes)) : '') + '</div>' +
        '<div class="seg">' +
          '<button class="seg-btn' + (it.status === 'In Stock' ? ' active-ok' : '') + '" onclick="setInvStatus(\'' + encName + '\', \'In Stock\')">In Stock</button>' +
          '<button class="seg-btn' + (it.status === 'Low' ? ' active-warn' : '') + '" onclick="setInvStatus(\'' + encName + '\', \'Low\')">Low</button>' +
          '<button class="seg-btn' + (it.status === 'Out' ? ' active-danger' : '') + '" onclick="setInvStatus(\'' + encName + '\', \'Out\')">Out</button>' +
        '</div>' +
      '</div>'
    );
  }
  el.innerHTML = html.join('');
}

function setInvStatus(encName, newStatus) {
  var name = decodeURIComponent(encName);
  for (var i = 0; i < STATE.inventory.length; i++) {
    if (STATE.inventory[i].item === name) {
      STATE.inventory[i].status = newStatus;
      break;
    }
  }
  updateTabCounts();
  renderInventory();
  showToast(name + ' → ' + newStatus);

  if (IS_LIVE_API) {
    callApi('setInvStatus', { item: name, status: newStatus }, null, function(err) {
      showToast('Sync failed: ' + (err && err.message ? err.message : 'error'));
    });
  }
}

// --- TAB 4: CHORES & CALENDAR ---
function renderChoresAndCal() {
  var chEl = document.getElementById('choresList');
  var cHtml = [];

  if (STATE.chores.length === 0) {
    cHtml.push('<div class="card"><div class="card-meta">🎉 No open chores right now.</div></div>');
  } else {
    for (var i = 0; i < STATE.chores.length; i++) {
      var ch = STATE.chores[i];
      var encTask = encodeURIComponent(ch.task);
      var meta = [];
      if (ch.dueDate) meta.push('Due ' + ch.dueDate);
      if (ch.recurrence && ch.recurrence !== 'One-off') meta.push(ch.recurrence);
      if (ch.assignedTo) meta.push(ch.assignedTo);
      cHtml.push(
        '<div class="card">' +
          '<div class="card-head">' +
            '<div>' +
              '<div class="card-title">' + esc(ch.task) + '</div>' +
              '<div class="card-meta">' + esc(meta.join(' · ')) + (ch.notes ? (' — ' + esc(ch.notes)) : '') + '</div>' +
            '</div>' +
            '<button class="mini-btn chore-mark" onclick="completeChore(\'' + encTask + '\')"><span class="chore-circle"></span>Mark done</button>' +
          '</div>' +
        '</div>'
      );
    }
  }

  if (STATE.recentCompletedChores.length > 0) {
    cHtml.push('<div class="section-label" style="margin-top:12px;">Completed Just Now</div>');
    for (var r = 0; r < STATE.recentCompletedChores.length; r++) {
      var rec = STATE.recentCompletedChores[r];
      var subLabel = rec.rolledTo
        ? ('Rolled to ' + rec.rolledTo + ' (was ' + (rec.prevDueDate || 'no date') + ')')
        : 'Marked Done';
      cHtml.push(
        '<div class="card recent-done">' +
          '<div class="card-head">' +
            '<div>' +
              '<div class="card-title">' + esc(rec.task) + '</div>' +
              '<div class="card-meta">✓ ' + esc(subLabel) + '</div>' +
            '</div>' +
            '<button class="mini-btn" onclick="undoChore(' + r + ')">↩ Undo</button>' +
          '</div>' +
        '</div>'
      );
    }
  }

  chEl.innerHTML = cHtml.join('');

  var calEl = document.getElementById('calList');
  if (STATE.calendar.length === 0) {
    calEl.innerHTML = '<div class="card"><div class="card-meta">No events in the next 14 days.</div></div>';
  } else {
    var eHtml = [];
    for (var j = 0; j < STATE.calendar.length; j++) {
      var ev = STATE.calendar[j];
      eHtml.push(
        '<div class="card">' +
          '<div class="card-head">' +
            '<div class="card-title">' + esc(ev.title) + '</div>' +
            '<span class="badge">' + esc(ev.dateLabel) + '</span>' +
          '</div>' +
          '<div class="card-meta">' + esc(ev.timeLabel) + (ev.location ? (' · ' + esc(ev.location)) : '') + '</div>' +
        '</div>'
      );
    }
    calEl.innerHTML = eHtml.join('');
  }
}

function completeChore(encTask) {
  var task = decodeURIComponent(encTask);
  var origChore = null;
  for (var k = 0; k < STATE.chores.length; k++) {
    if (STATE.chores[k].task === task) {
      origChore = Object.assign({}, STATE.chores[k]);
      break;
    }
  }

  if (!IS_LIVE_API) {
    var previewRec = {
      task: task,
      rolledTo: '',
      prevDueDate: origChore ? (origChore.dueDate || '') : '',
      prevStatus: 'To Do',
      prevNotes: origChore ? (origChore.notes || '') : '',
      choreSnapshot: origChore
    };
    STATE.chores = STATE.chores.filter(function(c) { return c.task !== task; });
    STATE.recentCompletedChores.unshift(previewRec);
    updateTabCounts();
    renderChoresAndCal();
    showToast('Done: ' + task, '↩ Undo', function() { undoChore(0); }, 8000);
    return;
  }

  showToast('Updating ' + task + '...');
  callApi(
    'completeChore',
    { task: task },
    function(res) {
      var rec = {
        task: task,
        rolledTo: (res && res.rolledTo) ? res.rolledTo : '',
        prevDueDate: (res && typeof res.prevDueDate === 'string') ? res.prevDueDate : (origChore ? (origChore.dueDate || '') : ''),
        prevStatus: (res && res.prevStatus) ? res.prevStatus : 'To Do',
        prevNotes: (res && typeof res.prevNotes === 'string') ? res.prevNotes : (origChore ? (origChore.notes || '') : ''),
        choreSnapshot: origChore
      };

      if (rec.rolledTo) {
        for (var i = 0; i < STATE.chores.length; i++) {
          if (STATE.chores[i].task === task) {
            STATE.chores[i].dueDate = rec.rolledTo;
            if (res && res.newNotes) STATE.chores[i].notes = res.newNotes;
            break;
          }
        }
      } else {
        STATE.chores = STATE.chores.filter(function(c) { return c.task !== task; });
      }

      STATE.recentCompletedChores.unshift(rec);
      updateTabCounts();
      renderChoresAndCal();
      var toastLabel = rec.rolledTo ? ('Rolled to ' + rec.rolledTo) : ('Done: ' + task);
      showToast(toastLabel, '↩ Undo', function() { undoChore(0); }, 8000);
    },
    function(err) {
      showToast('Error: ' + (err && err.message ? err.message : 'failed'));
    }
  );
}

function undoChore(recIdx) {
  var rec = STATE.recentCompletedChores[recIdx];
  if (!rec) return;

  function applyLocalRestore() {
    STATE.recentCompletedChores.splice(recIdx, 1);
    var found = false;
    for (var i = 0; i < STATE.chores.length; i++) {
      if (STATE.chores[i].task === rec.task) {
        STATE.chores[i].dueDate = rec.prevDueDate;
        STATE.chores[i].notes = rec.prevNotes;
        found = true;
        break;
      }
    }
    if (!found) {
      var restored = rec.choreSnapshot
        ? Object.assign({}, rec.choreSnapshot, { dueDate: rec.prevDueDate, notes: rec.prevNotes })
        : { task: rec.task, dueDate: rec.prevDueDate, recurrence: 'One-off', assignedTo: '', notes: rec.prevNotes };
      STATE.chores.unshift(restored);
    }
    updateTabCounts();
    renderChoresAndCal();
    showToast('Reverted: ' + rec.task);
  }

  if (!IS_LIVE_API) {
    applyLocalRestore();
    return;
  }

  showToast('Reverting ' + rec.task + '...');
  callApi(
    'undoChore',
    {
      task: rec.task,
      prevDueDate: rec.prevDueDate,
      prevStatus: rec.prevStatus || 'To Do',
      prevNotes: rec.prevNotes
    },
    function() {
      applyLocalRestore();
    },
    function(err) {
      showToast('Undo failed: ' + (err && err.message ? err.message : 'error'));
    }
  );
}

function resolveInitialTab() {
  var valid = { dates: true, buy: true, inv: true, cal: true };
  try {
    var params = new URLSearchParams(window.location.search || '');
    var qTab = (params.get('tab') || '').toLowerCase();
    if (valid[qTab]) return qTab;
  } catch (e) {}
  try {
    var sp = (TG && TG.initDataUnsafe && TG.initDataUnsafe.start_param) ? String(TG.initDataUnsafe.start_param).toLowerCase() : '';
    if (sp.indexOf('tab_') === 0) sp = sp.slice(4);
    if (valid[sp]) return sp;
  } catch (e) {}
  return 'dates';
}

// Boot (accept server-injected pre-auth PIN from Telegram startapp, else remember via localStorage)
var PREAUTH_PIN = '__PREAUTH_PIN__';
if (PREAUTH_PIN && PREAUTH_PIN !== '__PREAUTH_' + 'PIN__') {
  STATE.pin = PREAUTH_PIN;
  try { localStorage.setItem('famowi_pin', PREAUTH_PIN); } catch (e) {}
} else {
  try {
    var savedPin = localStorage.getItem('famowi_pin');
    if (savedPin) STATE.pin = savedPin;
  } catch (e) {}
}
var initialTab = resolveInitialTab();
if (initialTab !== 'dates') {
  switchTab(initialTab);
}
loadAllData();
