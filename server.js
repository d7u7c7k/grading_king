var http = require('http');
var fs = require('fs');
var path = require('path');
var os = require('os');
var childProcess = require('child_process');
var crypto = require('crypto');
var WebSocket = require('ws');
var qrcode = require('qrcode-generator');
var grading = require('./public/problems');
var makeProblems = grading.makeProblems;
var lanUrls = require('./lan').lanUrls;

var PORT = process.env.PORT || 8800;
var ROOT = path.join(__dirname, 'public');
var TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml'
};
var TIMES = [30, 45, 60, 90];
// tests shorten a game by this factor
var TIME_SCALE = Number(process.env.TIME_SCALE) || 1;
var rooms = new Map();
var clients = new Map();

// shortcut: rooms die with this process, move them out when a restart must keep them

function send(ws, msg) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function codeOf() {
  var alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var code = '';
  var i;
  for (i = 0; i < 4; i++) code += alphabet[crypto.randomInt(alphabet.length)];
  if (rooms.has(code)) return codeOf();
  return code;
}

function cleanTitle(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, 24);
}

function cleanPassword(value) {
  return String(value || '').slice(0, 16);
}

var qrCache = new Map();

function qrSvg(url) {
  if (!url) return '';
  if (qrCache.has(url)) return qrCache.get(url);
  var qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  var svg = qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true });
  qrCache.set(url, svg);
  return svg;
}

function playersView(room) {
  return room.players.map(function (p) {
    return { id: p.id, name: p.name, o: p.o, x: p.x, score: p.score };
  });
}

function roomView(room, you) {
  var addresses = lanUrls(os.networkInterfaces(), PORT);
  return {
    code: room.code,
    title: room.title,
    listed: room.listed,
    hasPassword: room.password !== '',
    max: room.max,
    seconds: room.seconds,
    status: room.status,
    hostId: room.hostId,
    you: you,
    addresses: addresses,
    qr: qrSvg(addresses[0]),
    players: playersView(room)
  };
}

function listMsg() {
  var list = [];
  rooms.forEach(function (room) {
    if (!room.listed || room.status !== 'lobby') return;
    list.push({
      code: room.code,
      title: room.title,
      seconds: room.seconds,
      max: room.max,
      count: room.players.length,
      hasPassword: room.password !== ''
    });
  });
  return { t: 'rooms', rooms: list };
}

function broadcastList() {
  var msg = listMsg();
  clients.forEach(function (client, ws) {
    send(ws, msg);
  });
}

function broadcastRoom(room) {
  room.players.forEach(function (p) {
    send(p.ws, { t: 'lobby', room: roomView(room, p.id) });
  });
}

function broadcastScores(room) {
  var players = playersView(room);
  room.players.forEach(function (p) {
    send(p.ws, {
      t: 'scores',
      players: players,
      yourIndex: p.index,
      you: p.id
    });
  });
}

function broadcastEnd(room) {
  room.players.forEach(function (p) {
    send(p.ws, { t: 'end', room: roomView(room, p.id) });
  });
}

function endRoom(room) {
  if (!room || room.status !== 'playing') return;
  room.status = 'done';
  clearTimeout(room.timer);
  broadcastEnd(room);
}

function leave(ws) {
  var client = clients.get(ws);
  if (!client || !client.roomCode) return;
  var room = rooms.get(client.roomCode);
  client.roomCode = null;
  if (!room) return;
  room.players = room.players.filter(function (p) { return p.ws !== ws; });
  if (!room.players.length) {
    clearTimeout(room.timer);
    rooms.delete(room.code);
  } else {
    if (room.hostId === client.id) room.hostId = room.players[0].id;
    // a lobby screen would be a dead end after a game: stay on the result
    if (room.status === 'playing') broadcastScores(room);
    else if (room.status === 'done') broadcastEnd(room);
    else broadcastRoom(room);
  }
  broadcastList();
}

function playerOf(ws) {
  var client = clients.get(ws);
  if (!client || !client.roomCode) return null;
  var room = rooms.get(client.roomCode);
  if (!room) return null;
  var player = room.players.find(function (p) { return p.ws === ws; });
  if (!player) return null;
  return { client: client, room: room, player: player };
}

function onMessage(ws, raw) {
  var msg;
  try { msg = JSON.parse(raw); } catch (e) { return; }
  var client = clients.get(ws);
  if (!client || !msg || typeof msg.t !== 'string') return;

  if (msg.t === 'hello') {
    client.name = String(msg.name || '').trim().slice(0, 12);
    var found = playerOf(ws);
    if (found && client.name) {
      found.player.name = client.name;
      broadcastRoom(found.room);
    }
    send(ws, listMsg());
    return;
  }

  if (msg.t === 'list') {
    send(ws, listMsg());
    return;
  }

  if (msg.t === 'create') {
    if (!client.name) return send(ws, { t: 'error', message: '닉네임을 입력해 줘' });
    var title = cleanTitle(msg.title);
    if (!title) return send(ws, { t: 'error', message: '방 제목을 입력해 줘' });
    var seconds = TIMES.indexOf(Number(msg.seconds)) >= 0 ? Number(msg.seconds) : 60;
    var max = Math.min(8, Math.max(2, Number(msg.max) || 4));
    leave(ws);
    var room = {
      code: codeOf(),
      title: title,
      hostId: client.id,
      listed: msg.listed !== false,
      password: cleanPassword(msg.password),
      max: max,
      seconds: seconds,
      status: 'lobby',
      players: [],
      timer: null,
      problems: null,
      startedAt: 0
    };
    var player = { id: client.id, name: client.name, ws: ws, o: 0, x: 0, score: 0, index: 0 };
    room.players.push(player);
    rooms.set(room.code, room);
    client.roomCode = room.code;
    broadcastRoom(room);
    broadcastList();
    return;
  }

  if (msg.t === 'join') {
    if (!client.name) return send(ws, { t: 'error', message: '닉네임을 입력해 줘' });
    var code = String(msg.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    var target = rooms.get(code);
    if (!target) return send(ws, { t: 'error', message: '없는 코드야' });
    if (target.status !== 'lobby') return send(ws, { t: 'error', message: '이미 시작된 방이야' });
    if (target.players.length >= target.max) return send(ws, { t: 'error', message: '방이 가득 찼어' });
    if (target.password && cleanPassword(msg.password) !== target.password) {
      return send(ws, { t: 'error', message: '비밀번호가 달라' });
    }
    if (target.players.some(function (p) { return p.id === client.id; })) return;
    leave(ws);
    target.players.push({ id: client.id, name: client.name, ws: ws, o: 0, x: 0, score: 0, index: 0 });
    client.roomCode = target.code;
    broadcastRoom(target);
    broadcastList();
    return;
  }

  var here = playerOf(ws);
  if (!here) return;

  if (msg.t === 'set') {
    if (here.room.status !== 'lobby' || here.room.hostId !== client.id) return;
    var nextTitle = cleanTitle(msg.title);
    if (!nextTitle) return send(ws, { t: 'error', message: '방 제목을 입력해 줘' });
    var nextMax = Math.min(8, Math.max(2, Number(msg.max) || here.room.max));
    if (nextMax < here.room.players.length) {
      return send(ws, { t: 'error', message: '이미 들어온 사람보다 적게는 못 줄여' });
    }
    here.room.title = nextTitle;
    here.room.seconds = TIMES.indexOf(Number(msg.seconds)) >= 0 ? Number(msg.seconds) : here.room.seconds;
    here.room.max = nextMax;
    here.room.listed = msg.listed !== false;
    here.room.password = cleanPassword(msg.password);
    broadcastRoom(here.room);
    broadcastList();
    return;
  }

  if (msg.t === 'start') {
    if (here.room.status !== 'lobby' || here.room.hostId !== client.id) return;
    var seed = crypto.randomBytes(4).readUInt32BE(0);
    here.room.problems = makeProblems(seed, 400);
    here.room.status = 'playing';
    here.room.startedAt = Date.now();
    here.room.players.forEach(function (p) { p.o = 0; p.x = 0; p.score = 0; p.index = 0; });
    var now = Date.now();
    here.room.players.forEach(function (p) {
      send(p.ws, {
        t: 'start',
        seed: seed,
        count: 400,
        seconds: here.room.seconds,
        startedAt: here.room.startedAt,
        serverNow: now
      });
    });
    clearTimeout(here.room.timer);
    here.room.timer = setTimeout(function () { endRoom(here.room); }, here.room.seconds * 1000 / TIME_SCALE);
    broadcastList();
    return;
  }

  if (msg.t === 'answer') {
    var room = here.room;
    if (room.status !== 'playing') return;
    if (Date.now() > room.startedAt + room.seconds * 1000 / TIME_SCALE) return endRoom(room);
    var problem = room.problems[here.player.index];
    if (!problem) return;
    var right = (msg.ok === true) === problem.ok;
    if (right) here.player.o += 1;
    else here.player.x += 1;
    here.player.score = grading.nextScore(here.player.score, right);
    here.player.index += 1;
    broadcastScores(room);
    return;
  }

  if (msg.t === 'reset') {
    if (here.room.status !== 'done' || here.room.hostId !== client.id) return;
    here.room.status = 'lobby';
    here.room.problems = null;
    here.room.players.forEach(function (p) { p.o = 0; p.x = 0; p.score = 0; p.index = 0; });
    broadcastRoom(here.room);
    broadcastList();
    return;
  }

  if (msg.t === 'leave') leave(ws);
}

var server = http.createServer(function (req, res) {
  var url;
  try {
    url = new URL(req.url, 'http://127.0.0.1');
  } catch (e) {
    res.writeHead(400);
    res.end();
    return;
  }
  var unsafe = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^[/\\]+/, '');
  var rel = path.normalize(unsafe);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    res.writeHead(403);
    res.end();
    return;
  }
  var root = path.resolve(ROOT);
  var file = path.resolve(root, rel);
  if (file !== root && !file.startsWith(root + path.sep)) {
    res.writeHead(403);
    res.end();
    return;
  }
  fs.readFile(file, function (err, data) {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});

var wss = new WebSocket.WebSocketServer({ server: server, maxPayload: 4096 });
// ws re-emits the http server's errors here
wss.on('error', function (err) {
  console.error(err.code === 'EADDRINUSE'
    ? '포트 ' + PORT + '을 이미 쓰고 있어. 서버가 이미 켜져 있는지 확인해 줘.'
    : err.message);
  process.exit(1);
});
wss.on('connection', function (ws) {
  clients.set(ws, { id: crypto.randomBytes(4).toString('hex'), name: '', roomCode: null });
  ws.on('message', function (buf) { onMessage(ws, buf.toString()); });
  ws.on('close', function () {
    leave(ws);
    clients.delete(ws);
  });
});

server.listen(PORT, '0.0.0.0', function () {
  var local = 'http://127.0.0.1:' + PORT;
  console.log('이 PC: ' + local);
  lanUrls(os.networkInterfaces(), PORT).forEach(function (url) {
    console.log('같은 Wi-Fi/LAN: ' + url);
  });
  if (process.argv.indexOf('--open') >= 0 && process.platform === 'win32') {
    childProcess.exec('start "" ' + local);
  }
});
