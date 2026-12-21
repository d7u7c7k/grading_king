(function () {
  var SCALE = [1, 0.78, 0.6];
  var CIRCLE = '<svg class="pen" viewBox="0 0 240 80" aria-hidden="true"><ellipse cx="120" cy="40" rx="104" ry="28" transform="rotate(-6 120 40)"></ellipse></svg>';
  var CROSS = '<svg class="pen" viewBox="0 0 240 80" aria-hidden="true"><line x1="36" y1="18" x2="204" y2="62"></line><line class="b" x1="204" y1="18" x2="36" y2="62"></line></svg>';

  var pending = [];
  var state = {
    screen: 'home',
    name: localStorage.getItem('gk-name') || '',
    ws: null,
    rooms: [],
    lobby: null,
    play: null,
    raf: 0
  };

  var nick = document.getElementById('nick');
  nick.value = state.name;

  function toast(message) {
    var el = document.getElementById('toast');
    el.textContent = message;
    el.classList.add('on');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { el.classList.remove('on'); }, 2400);
  }

  function show(id) {
    state.screen = id;
    ['home', 'multi', 'lobby', 'play', 'result'].forEach(function (name) {
      document.getElementById(name).classList.toggle('hidden', name !== id);
    });
    if (id !== 'play') cancelAnimationFrame(state.raf);
    if (id === 'play') document.getElementById('play').focus();
  }

  function saveName() {
    state.name = nick.value.trim().slice(0, 12);
    localStorage.setItem('gk-name', state.name);
    if (state.ws && state.ws.readyState === 1) {
      state.ws.send(JSON.stringify({ t: 'hello', name: state.name }));
    }
  }

  function connect() {
    if (state.ws && state.ws.readyState <= 1) return;
    var proto = location.protocol === 'https:' ? 'wss' : 'ws';
    var ws = new WebSocket(proto + '://' + location.host);
    state.ws = ws;
    ws.onopen = function () {
      ws.send(JSON.stringify({ t: 'hello', name: state.name }));
      pending.splice(0).forEach(function (data) { ws.send(data); });
    };
    ws.onmessage = function (ev) { onMsg(JSON.parse(ev.data)); };
    ws.onclose = function () {
      if (state.screen === 'lobby' || state.screen === 'multi') toast('연결이 끊겼어');
    };
  }

  function send(msg) {
    var data = JSON.stringify(msg);
    if (!state.ws || state.ws.readyState !== 1) {
      pending.push(data);
      connect();
      return;
    }
    state.ws.send(data);
  }

  function onMsg(msg) {
    if (msg.t === 'error') return toast(msg.message);
    if (msg.t === 'rooms') {
      state.rooms = msg.rooms;
      if (state.screen === 'multi') renderRooms();
      return;
    }
    if (msg.t === 'lobby') {
      state.lobby = msg.room;
      state.play = null;
      show('lobby');
      renderLobby();
      return;
    }
    if (msg.t === 'start') return begin(msg, true);
    if (msg.t === 'scores') return applyScores(msg);
    if (msg.t === 'end') {
      state.lobby = msg.room;
      return showResult(msg.room.players, true);
    }
  }

  function renderRooms() {
    var box = document.getElementById('room-list');
    box.replaceChildren();
    if (!state.rooms.length) {
      var empty = document.createElement('p');
      empty.className = 'empty';
      empty.textContent = '열린 공개방이 없다';
      box.appendChild(empty);
      return;
    }
    state.rooms.forEach(function (room) {
      var row = document.createElement('div');
      row.className = 'room';
      var title = document.createElement('strong');
      title.textContent = room.title + '  ' + room.code;
      var meta = document.createElement('span');
      meta.textContent = room.count + '/' + room.max + ' · ' + room.seconds + '초';
      row.appendChild(title);
      row.appendChild(meta);
      var password = null;
      if (room.hasPassword) {
        password = document.createElement('input');
        password.type = 'password';
        password.maxLength = 16;
        password.placeholder = '비밀번호';
        row.appendChild(password);
      }
      var button = document.createElement('button');
      button.className = 'go';
      button.type = 'button';
      button.textContent = '입장';
      button.addEventListener('click', function () {
        saveName();
        send({ t: 'join', code: room.code, password: password ? password.value : '' });
      });
      row.appendChild(button);
      box.appendChild(row);
    });
  }

  function setIfIdle(input, value) {
    if (document.activeElement === input) return;
    if (input.value !== value) input.value = value;
  }

  function renderLobby() {
    var room = state.lobby;
    if (!room) return;
    var host = room.you === room.hostId;
    document.getElementById('lobby-code').textContent = room.code;
    document.getElementById('join-url').textContent = room.addresses.join('\n') || '네트워크에 연결돼 있지 않아';
    document.getElementById('join-qr').innerHTML = room.qr;
    var list = document.getElementById('lobby-players');
    list.replaceChildren();
    room.players.forEach(function (p) {
      var li = document.createElement('li');
      li.textContent = p.name + (p.id === room.hostId ? ' · 방장' : '');
      if (p.id === room.you) li.className = 'you';
      list.appendChild(li);
    });
    setIfIdle(document.getElementById('set-title'), room.title);
    setIfIdle(document.getElementById('set-seconds'), String(room.seconds));
    setIfIdle(document.getElementById('set-max'), String(room.max));
    var listed = document.getElementById('set-listed');
    if (document.activeElement !== listed) listed.checked = room.listed;
    ['set-title', 'set-seconds', 'set-max', 'set-listed', 'set-password'].forEach(function (id) {
      document.getElementById(id).disabled = !host;
    });
    document.getElementById('password-label').classList.toggle('hidden', !host);
    document.getElementById('lock-note').textContent = host
      ? (room.listed ? '리스트에 보인다' : '초대 코드로만 들어온다')
      : (room.hasPassword ? '비밀번호가 있는 방' : '비밀번호 없음');
    document.getElementById('start-btn').classList.toggle('hidden', !host);
  }

  function pushSettings() {
    if (!state.lobby || state.lobby.you !== state.lobby.hostId) return;
    send({
      t: 'set',
      title: document.getElementById('set-title').value,
      seconds: Number(document.getElementById('set-seconds').value),
      max: Number(document.getElementById('set-max').value),
      listed: document.getElementById('set-listed').checked,
      password: document.getElementById('set-password').value
    });
  }

  function now() {
    return Date.now() - (state.play ? state.play.offset : 0);
  }

  function begin(msg, multi) {
    var startedAt = msg.startedAt;
    var offset = msg.serverNow ? Date.now() - msg.serverNow : 0;
    state.play = {
      multi: multi,
      problems: Grading.makeProblems(msg.seed, msg.count),
      index: 0,
      o: 0,
      x: 0,
      score: 0,
      seconds: msg.seconds,
      endsAt: startedAt + msg.seconds * 1000,
      offset: offset,
      over: false,
      you: state.lobby ? state.lobby.you : null,
      players: state.lobby ? state.lobby.players.map(function (p) { return { id: p.id, name: p.name, score: 0 }; }) : []
    };
    state.lobby = null;
    show('play');
    document.getElementById('live-scores').classList.toggle('hidden', !multi);
    clearEffects();
    showTime(state.play.endsAt - now());
    renderHud();
    renderStack(false);
    renderLive();
    cancelAnimationFrame(state.raf);
    state.raf = requestAnimationFrame(tick);
  }

  // whole seconds left, as a number next to the bar
  function showTime(left) {
    var secs = Math.max(0, Math.ceil(left / 1000));
    var el = document.getElementById('time-left');
    if (el.textContent !== String(secs)) el.textContent = String(secs);
    el.parentNode.classList.toggle('low', secs <= 10);
  }

  function tick() {
    if (!state.play || state.screen !== 'play') return;
    var left = state.play.endsAt - now();
    var ratio = Math.max(0, left / (state.play.seconds * 1000));
    document.getElementById('bar-fill').style.transform = 'scaleX(' + ratio + ')';
    showTime(left);
    if (left <= 0) return finishLocal();
    state.raf = requestAnimationFrame(tick);
  }

  function myStanding(players, id) {
    var ranked = Grading.rank(players);
    return ranked.filter(function (p) { return p.id === id; })[0] || { rank: 1, score: 0 };
  }

  function renderHud() {
    var multi = state.play.multi;
    document.getElementById('counts').classList.toggle('hidden', multi);
    document.getElementById('standing').classList.toggle('hidden', !multi);
    if (multi) {
      var me = myStanding(state.play.players, state.play.you);
      document.getElementById('n-rank').textContent = me.rank + '위';
      document.getElementById('n-score').textContent = me.score + '점';
    }
    document.getElementById('n-o').textContent = String(state.play.o);
    document.getElementById('n-x').textContent = String(state.play.x);
  }

  function slots() {
    var stack = document.getElementById('stack');
    var card = Math.max(108, Math.min(156, Math.round((stack.clientHeight || 360) * 0.36)));
    return [0, card + 18, card + 18 + Math.round(card * 0.78) + 14];
  }

  function place(card, i, animate) {
    var shift = slots();
    card.classList.toggle('current', i === 0);
    card.style.height = shift[1] - 18 + 'px';
    card.style.transition = animate ? 'transform .14s ease-out' : 'none';
    card.style.transform = 'translateY(' + shift[i] + 'px) scale(' + SCALE[i] + ')';
  }

  function renderStack(animate) {
    var stack = document.getElementById('stack');
    var cards = [].slice.call(stack.querySelectorAll('.card:not(.ghost)'));
    var i;
    for (i = 0; i < 3; i++) {
      var card = cards[i];
      var fresh = !card;
      if (!card) {
        card = document.createElement('div');
        card.className = 'card';
        stack.appendChild(card);
      }
      var item = state.play.problems[state.play.index + i];
      card.textContent = item ? item.text : '';
      place(card, i, animate && !fresh);
    }
  }

  function grade(sayOk) {
    var play = state.play;
    if (!play || play.over || state.screen !== 'play') return;
    if (now() >= play.endsAt) return finishLocal();
    var item = play.problems[play.index];
    if (!item) return;
    var right = sayOk === item.ok;
    var stack = document.getElementById('stack');
    var top = stack.querySelector('.card:not(.ghost)');
    if (top) {
      var ghost = top.cloneNode(true);
      ghost.classList.add('ghost');
      if (!right) ghost.classList.add('bad');
      ghost.style.transition = 'none';
      ghost.insertAdjacentHTML('beforeend', sayOk ? CIRCLE : CROSS);
      stack.appendChild(ghost);
      ghost.classList.add('off');
      ghost.addEventListener('animationend', function () { ghost.remove(); });
      setTimeout(function () { if (ghost.isConnected) ghost.remove(); }, 240);
      top.remove();
    }
    var before = play.score;
    if (right) play.o += 1;
    else play.x += 1;
    play.score = Grading.nextScore(play.score, right);
    play.index += 1;
    if (!right) {
      if (play.multi) wrong(play.score < before ? '-' + (before - play.score) + '점' : '틀림');
      else wrong('-' + Grading.PENALTY_SECONDS + '초');
    }
    if (play.multi) {
      play.players.forEach(function (p) {
        if (p.id === play.you) p.score = play.score;
      });
      send({ t: 'answer', ok: sayOk });
    }
    renderHud();
    renderStack(true);
    renderLive();
  }

  // restart a css animation that may still be running
  function replay(el, cls) {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  }

  function clearEffects() {
    ['.sheet.play', '#flash', '#penalty', '.hud'].forEach(function (sel) {
      var el = document.querySelector(sel);
      el.classList.remove('shake', 'on', 'hit');
    });
    document.querySelector('.bar').classList.remove('hit');
  }

  // a wrong answer: shake, red flash, a big label, and a buzz on phones
  function wrong(label) {
    var play = state.play;
    if (!play.multi) {
      play.endsAt -= Grading.PENALTY_SECONDS * 1000;
      showTime(play.endsAt - now());
      replay(document.querySelector('.bar'), 'hit');
      replay(document.querySelector('.hud'), 'hit');
    } else {
      replay(document.getElementById('standing'), 'hit');
    }
    replay(document.querySelector('.sheet.play'), 'shake');
    replay(document.getElementById('flash'), 'on');
    var text = document.getElementById('penalty');
    text.textContent = label;
    replay(text, 'on');
    if (navigator.vibrate) navigator.vibrate(160);
  }

  function rankLine(p) {
    var li = document.createElement('li');
    [['place', p.rank + '위'], ['who', p.name], ['pts', p.score + '점']].forEach(function (part) {
      var span = document.createElement('span');
      span.className = part[0];
      span.textContent = part[1];
      li.appendChild(span);
    });
    return li;
  }

  function renderLive() {
    var box = document.getElementById('live-scores');
    box.replaceChildren();
    if (!state.play || !state.play.multi) return;
    Grading.rank(state.play.players).forEach(function (p) {
      var li = rankLine(p);
      if (p.id === state.play.you) li.className = 'you';
      box.appendChild(li);
    });
  }

  function applyScores(msg) {
    if (!state.play) return;
    // an older echo still carries fresh scores for everyone else
    var stale = msg.yourIndex < state.play.index;
    var mine = null;
    msg.players.forEach(function (p) {
      if (p.id === msg.you) mine = p;
    });
    state.play.players = msg.players;
    state.play.you = msg.you;
    if (mine && stale) mine.score = state.play.score;
    else if (mine) {
      state.play.o = mine.o;
      state.play.x = mine.x;
      state.play.score = mine.score;
    }
    if (typeof msg.yourIndex === 'number' && msg.yourIndex > state.play.index) {
      state.play.index = msg.yourIndex;
      renderStack(false);
    }
    renderHud();
    renderLive();
  }

  function finishLocal() {
    if (!state.play || state.play.over) return;
    state.play.over = true;
    cancelAnimationFrame(state.raf);
    if (!state.play.multi) showResult([{ name: '나', o: state.play.o, x: state.play.x, id: 'me' }], false);
  }

  function showResult(players, multi) {
    if (state.play) state.play.over = true;
    cancelAnimationFrame(state.raf);
    document.getElementById('result-counts').classList.toggle('hidden', multi);
    document.getElementById('result-standing').classList.toggle('hidden', !multi);
    if (multi) {
      var me = myStanding(players, state.play && state.play.you);
      document.getElementById('result-rank').textContent = me.rank + '위';
      document.getElementById('result-score').textContent = me.score + '점';
    } else {
      document.getElementById('result-o').textContent = String(players[0].o);
      document.getElementById('result-x').textContent = String(players[0].x);
    }
    document.getElementById('result-title').textContent = multi ? '시간 끝' : '시간 끝';
    var ranking = document.getElementById('ranking');
    ranking.replaceChildren();
    ranking.classList.toggle('hidden', !multi);
    if (multi) {
      Grading.rank(players).forEach(function (p) {
        ranking.appendChild(rankLine(p));
      });
    }
    var host = state.lobby && state.lobby.you === state.lobby.hostId;
    document.getElementById('again-btn').classList.toggle('hidden', multi);
    document.getElementById('rematch-btn').classList.toggle('hidden', !multi || !host);
    show('result');
  }

  function startSingle() {
    var seed = (Math.random() * 0xffffffff) >>> 0;
    begin({ seed: seed, count: 400, seconds: 60, startedAt: Date.now(), serverNow: Date.now() }, false);
  }

  document.getElementById('single-btn').addEventListener('click', startSingle);
  document.getElementById('again-btn').addEventListener('click', startSingle);
  var nickDialog = document.getElementById('nick-dialog');
  var createDialog = document.getElementById('create-dialog');

  function showName() {
    document.getElementById('nick-show').textContent = state.name;
  }

  // enter: true when the dialog is the way into the multi screen
  function askName(enter) {
    nick.value = state.name;
    nickDialog.dataset.enter = enter ? '1' : '';
    nickDialog.showModal();
    nick.select();
  }

  document.getElementById('multi-btn').addEventListener('click', function () { askName(true); });
  document.getElementById('nick-change').addEventListener('click', function () { askName(false); });
  document.getElementById('nick-cancel').addEventListener('click', function () {
    nick.value = state.name;
    nickDialog.close();
  });
  document.getElementById('nick-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    if (!nick.value.trim()) return;
    saveName();
    showName();
    nickDialog.close();
    if (nickDialog.dataset.enter) {
      connect();
      show('multi');
      renderRooms();
    }
  });
  document.getElementById('back-home').addEventListener('click', function () { show('home'); });
  document.getElementById('open-create').addEventListener('click', function () {
    var title = document.getElementById('create-title');
    if (!title.value) title.value = (state.name + '의 방').slice(0, 24);
    createDialog.showModal();
  });
  document.getElementById('create-cancel').addEventListener('click', function () { createDialog.close(); });
  document.getElementById('create-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    createDialog.close();
    connect();
    send({
      t: 'create',
      title: document.getElementById('create-title').value,
      seconds: Number(document.getElementById('create-seconds').value),
      max: Number(document.getElementById('create-max').value),
      listed: document.getElementById('create-listed').checked,
      password: document.getElementById('create-password').value
    });
  });
  document.getElementById('code-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    saveName();
    send({
      t: 'join',
      code: document.getElementById('join-code').value,
      password: document.getElementById('join-password').value
    });
  });
  document.getElementById('settings-form').addEventListener('change', pushSettings);
  document.getElementById('set-title').addEventListener('change', pushSettings);
  document.getElementById('start-btn').addEventListener('click', function () { send({ t: 'start' }); });
  document.getElementById('leave-btn').addEventListener('click', function () {
    send({ t: 'leave' });
    state.lobby = null;
    show('multi');
    renderRooms();
  });
  document.getElementById('quit-btn').addEventListener('click', function () {
    if (state.play && state.play.multi) {
      send({ t: 'leave' });
      state.play = null;
      show('multi');
      return;
    }
    finishLocal();
  });
  document.getElementById('rematch-btn').addEventListener('click', function () { send({ t: 'reset' }); });
  document.getElementById('result-home').addEventListener('click', function () {
    if (state.play && state.play.multi) send({ t: 'leave' });
    state.play = null;
    state.lobby = null;
    show('home');
  });
  document.getElementById('btn-o').addEventListener('click', function () { grade(true); });
  document.getElementById('btn-x').addEventListener('click', function () { grade(false); });

  window.addEventListener('resize', function () {
    if (state.screen === 'play') renderStack(false);
  });
  window.addEventListener('keydown', function (ev) {
    if (state.screen !== 'play' || ev.repeat) return;
    if (ev.code === 'KeyO') grade(true);
    else if (ev.code === 'KeyX') grade(false);
  });
})();
