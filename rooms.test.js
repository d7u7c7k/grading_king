var WebSocket = require('ws');
var childProcess = require('child_process');
var http = require('http');
var lanUrls = require('./lan').lanUrls;
var makeProblems = require('./public/problems').makeProblems;

var port = 8791;
var child = childProcess.spawn(process.execPath, ['server.js'], {
  env: Object.assign({}, process.env, { PORT: String(port) }),
  cwd: __dirname,
  stdio: 'ignore'
});

function get(host, path) {
  return new Promise(function (resolve, reject) {
    http.get({ host: host, port: port, path: path }, function (res) {
      res.resume();
      resolve(res.statusCode);
    }).on('error', reject);
  });
}

function connect(name) {
  return new Promise(function (resolve, reject) {
    var ws = new WebSocket('ws://127.0.0.1:' + port);
    var inbox = [];
    var cursor = 0;
    ws.on('message', function (buf) { inbox.push(JSON.parse(buf.toString())); });
    var settled = false;
    ws.on('open', function () {
      if (settled) return;
      settled = true;
      ws.send(JSON.stringify({ t: 'hello', name: name }));
      resolve({
        ws: ws,
        next: function (pred) {
          return new Promise(function (res, rej) {
            var start = Date.now();
            var timer = setInterval(function () {
              while (cursor < inbox.length) {
                var msg = inbox[cursor];
                cursor += 1;
                if (pred(msg)) {
                  clearInterval(timer);
                  res(msg);
                  return;
                }
              }
              if (Date.now() - start > 3000) {
                clearInterval(timer);
                rej(new Error('timeout ' + JSON.stringify(inbox.slice(-4))));
              }
            }, 20);
          });
        }
      });
    });
    ws.on('error', function () {
      if (!settled) reject(new Error('down'));
    });
  });
}

function connectRetry(name, left) {
  return connect(name).catch(function () {
    if (left <= 0) throw new Error('server did not start');
    return new Promise(function (resolve) {
      setTimeout(function () { resolve(connectRetry(name, left - 1)); }, 80);
    });
  });
}

(async function () {
  var host = await connectRetry('호스트', 20);
  host.ws.send(JSON.stringify({ t: 'create', title: '공개시험', seconds: 30, max: 3, listed: true, password: '비밀' }));
  var lobby = await host.next(function (m) { return m.t === 'lobby'; });
  if (lobby.room.code.length !== 4) throw new Error('code');

  var urls = lanUrls(require('os').networkInterfaces(), port);
  if (JSON.stringify(lobby.room.addresses) !== JSON.stringify(urls)) throw new Error('addresses ' + JSON.stringify(lobby.room.addresses));
  if (urls.length) {
    if (String(lobby.room.qr).indexOf('<svg') !== 0) throw new Error('qr');
    var lanStatus = await get(new URL(urls[0]).hostname, '/');
    if (lanStatus !== 200) throw new Error('lan ' + lanStatus);
  }
  if (await get('127.0.0.1', '//') !== 400) throw new Error('bad url');

  var pub = await connect('손님');
  var list = await pub.next(function (m) {
    return m.t === 'rooms' && m.rooms.some(function (r) { return r.code === lobby.room.code; });
  });
  var row = list.rooms.find(function (r) { return r.code === lobby.room.code; });
  if (!row.hasPassword || row.title !== '공개시험') throw new Error('list ' + JSON.stringify(row));

  pub.ws.send(JSON.stringify({ t: 'join', code: lobby.room.code, password: '틀림' }));
  var err = await pub.next(function (m) { return m.t === 'error'; });
  if (err.message.indexOf('비밀번호') < 0) throw new Error(err.message);

  pub.ws.send(JSON.stringify({ t: 'join', code: lobby.room.code, password: '비밀' }));
  await pub.next(function (m) { return m.t === 'lobby' && m.room.players.length === 2; });

  host.ws.send(JSON.stringify({ t: 'set', title: '비공개시험', seconds: 45, max: 3, listed: false, password: '' }));
  var hidden = await pub.next(function (m) {
    return m.t === 'lobby' && m.room.listed === false && m.room.title === '비공개시험';
  });
  await pub.next(function (m) {
    return m.t === 'rooms' && !m.rooms.some(function (r) { return r.code === lobby.room.code; });
  });

  var ghost = await connect('코드');
  ghost.ws.send(JSON.stringify({ t: 'join', code: hidden.room.code, password: '' }));
  await ghost.next(function (m) { return m.t === 'lobby' && m.room.players.length === 3; });

  host.ws.send(JSON.stringify({ t: 'start' }));
  var start = await pub.next(function (m) { return m.t === 'start'; });
  var problems = makeProblems(start.seed, start.count);
  pub.ws.send(JSON.stringify({ t: 'answer', ok: problems[0].ok }));
  var scores = await pub.next(function (m) { return m.t === 'scores' && m.yourIndex === 1; });
  var me = scores.players.find(function (p) { return p.id === scores.you; });
  if (me.o !== 1 || me.x !== 0 || me.score !== 1) throw new Error('score ' + JSON.stringify(me));
  pub.ws.send(JSON.stringify({ t: 'answer', ok: !problems[1].ok }));
  pub.ws.send(JSON.stringify({ t: 'answer', ok: problems[2].ok }));
  await pub.next(function (m) { return m.t === 'scores' && m.yourIndex === 3; });
  pub.ws.send(JSON.stringify({ t: 'answer', ok: problems[3].ok }));
  pub.ws.send(JSON.stringify({ t: 'answer', ok: problems[4].ok }));
  var four = await pub.next(function (m) { return m.t === 'scores' && m.yourIndex === 5; });
  me = four.players.find(function (p) { return p.id === four.you; });
  if (me.score !== 3) throw new Error('three right ' + JSON.stringify(me));
  pub.ws.send(JSON.stringify({ t: 'answer', ok: !problems[5].ok }));
  var after = await pub.next(function (m) { return m.t === 'scores' && m.yourIndex === 6; });
  me = after.players.find(function (p) { return p.id === after.you; });
  if (me.x !== 2 || me.score !== 0) throw new Error('penalty ' + JSON.stringify(me));

  console.log('rooms ok');
  host.ws.close();
  pub.ws.close();
  ghost.ws.close();
  child.kill();
  process.exit(0);
})().catch(function (e) {
  console.error(e);
  child.kill();
  process.exit(1);
});
