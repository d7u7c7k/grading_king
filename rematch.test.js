// after a game ends, someone leaving must not strand the others in a dead lobby
var WebSocket = require('ws');
var childProcess = require('child_process');

var port = 8793;
var child = childProcess.spawn(process.execPath, ['server.js'], {
  env: Object.assign({}, process.env, { PORT: String(port), TIME_SCALE: '30' }),
  cwd: __dirname,
  stdio: ['ignore', 'pipe', 'inherit']
});

function open(name) {
  return new Promise(function (resolve) {
    var ws = new WebSocket('ws://127.0.0.1:' + port);
    var inbox = [];
    var cursor = 0;
    ws.on('message', function (buf) { inbox.push(JSON.parse(buf.toString())); });
    ws.on('open', function () {
      ws.send(JSON.stringify({ t: 'hello', name: name }));
      resolve({
        ws: ws,
        send: function (msg) { ws.send(JSON.stringify(msg)); },
        next: function (pred) {
          return new Promise(function (res, rej) {
            var start = Date.now();
            var timer = setInterval(function () {
              while (cursor < inbox.length) {
                var msg = inbox[cursor];
                cursor += 1;
                if (pred(msg)) { clearInterval(timer); res(msg); return; }
              }
              if (Date.now() - start > 4000) {
                clearInterval(timer);
                rej(new Error('timeout, last: ' + JSON.stringify(inbox.slice(-3))));
              }
            }, 15);
          });
        }
      });
    });
  });
}

function type(t) { return function (m) { return m.t === t; }; }
function room(m) { return m.t === 'lobby' || m.t === 'end'; }

async function playToEnd(host, guest) {
  host.send({ t: 'start' });
  await host.next(type('start'));
  await guest.next(type('start'));
  await host.next(type('end'));
  await guest.next(type('end'));
}

async function newRoom() {
  var host = await open('host');
  host.send({ t: 'create', title: 'rematch', seconds: 30, max: 3 });
  var lobby = await host.next(type('lobby'));
  var guest = await open('guest');
  guest.send({ t: 'join', code: lobby.room.code });
  await host.next(function (m) { return m.t === 'lobby' && m.room.players.length === 2; });
  await guest.next(type('lobby'));
  return { host: host, guest: guest };
}

child.stdout.once('data', async function () {
  try {
    // the guest leaves from the result screen
    var a = await newRoom();
    await playToEnd(a.host, a.guest);
    a.guest.send({ t: 'leave' });
    var seen = await a.host.next(room);
    if (seen.t !== 'end' || seen.room.players.length !== 1) throw new Error('host got ' + seen.t);
    a.host.send({ t: 'reset' });
    var back = await a.host.next(type('lobby'));
    if (back.room.status !== 'lobby') throw new Error('status ' + back.room.status);
    a.host.send({ t: 'start' });
    await a.host.next(type('start'));

    // the host leaves from the result screen, the guest takes over
    var b = await newRoom();
    await playToEnd(b.host, b.guest);
    b.host.send({ t: 'leave' });
    var took = await b.guest.next(room);
    if (took.t !== 'end' || took.room.hostId !== took.room.you) throw new Error('guest got ' + JSON.stringify(took));
    b.guest.send({ t: 'reset' });
    await b.guest.next(type('lobby'));
    b.guest.send({ t: 'start' });
    await b.guest.next(type('start'));

    console.log('rematch ok');
    child.kill();
    process.exit(0);
  } catch (e) {
    console.error(e);
    child.kill();
    process.exit(1);
  }
});
