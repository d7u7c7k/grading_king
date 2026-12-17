// eight players answering fast must not fall behind
var WebSocket = require('ws');
var childProcess = require('child_process');

var port = 8792;
var child = childProcess.spawn(process.execPath, ['server.js'], {
  env: Object.assign({}, process.env, { PORT: String(port) }),
  cwd: __dirname,
  stdio: ['ignore', 'pipe', 'inherit']
});

function open(name, onMsg) {
  return new Promise(function (resolve) {
    var ws = new WebSocket('ws://127.0.0.1:' + port);
    ws.on('message', function (buf) { onMsg(JSON.parse(buf.toString()), ws); });
    ws.on('open', function () {
      ws.send(JSON.stringify({ t: 'hello', name: name }));
      resolve(ws);
    });
  });
}

function fail(message) {
  console.error(message);
  child.kill();
  process.exit(1);
}

child.stdout.once('data', async function () {
  var each = 20;
  var code = null;
  var joined = 0;
  var ready = 0;
  var started = 0;
  var host = await open('p0', function (m) {
    if (m.t === 'lobby') { code = m.room.code; joined = m.room.players.length; }
    if (m.t === 'start') ready += 1;
    if (m.t === 'scores') {
      var done = m.players.every(function (p) { return p.o + p.x === each; });
      if (done) {
        var ms = Date.now() - started;
        console.log('load ok (' + ms + 'ms)');
        child.kill();
        process.exit(0);
      }
    }
  });
  var wait = function (check) {
    return new Promise(function (res) {
      var timer = setInterval(function () { if (check()) { clearInterval(timer); res(); } }, 10);
    });
  };
  host.send(JSON.stringify({ t: 'create', title: '부하', seconds: 60, max: 8 }));
  await wait(function () { return code; });
  var players = [host];
  for (var i = 1; i < 8; i++) {
    var ws = await open('p' + i, function (m) { if (m.t === 'start') ready += 1; });
    ws.send(JSON.stringify({ t: 'join', code: code }));
    players.push(ws);
  }
  await wait(function () { return joined === 8; });
  host.send(JSON.stringify({ t: 'start' }));
  // answers sent before every socket saw the start would be ignored
  await wait(function () { return ready === 8; });
  started = Date.now();
  setTimeout(function () { fail('load: answers still queued after 1s'); }, 1000);
  players.forEach(function (p) {
    for (var k = 0; k < each; k++) p.send(JSON.stringify({ t: 'answer', ok: true }));
  });
});
