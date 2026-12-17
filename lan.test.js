var lanUrls = require('./lan').lanUrls;

function v4(address, internal) {
  return [{ family: 'IPv4', address: address, internal: !!internal }];
}

var urls = lanUrls({
  loopback: v4('127.0.0.1', true),
  tailscale: v4('100.127.209.88'),
  virtual: v4('192.168.56.1'),
  'vEthernet (WSL)': v4('172.20.0.1'),
  'Wi-Fi': v4('172.16.1.166'),
  v6: [{ family: 'IPv6', address: 'fe80::1', internal: false }],
  unplugged: v4('169.254.10.2')
}, 8800);

var want = ['http://172.16.1.166:8800', 'http://192.168.56.1:8800', 'http://172.20.0.1:8800'];
if (JSON.stringify(urls) !== JSON.stringify(want)) throw new Error(JSON.stringify(urls));
console.log('lan ok');
