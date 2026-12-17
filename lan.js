var VIRTUAL = /vethernet|virtual|vmware|vbox|wsl|tailscale|zerotier|hamachi/i;
var PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;

// Addresses other devices on the same network can open, real adapters first.
function lanUrls(interfaces, port) {
  var real = [];
  var virtual = [];
  Object.keys(interfaces).forEach(function (name) {
    interfaces[name].forEach(function (item) {
      if (item.family !== 'IPv4' || item.internal || !PRIVATE.test(item.address)) return;
      // 192.168.56.x is the VirtualBox host-only range
      var fake = VIRTUAL.test(name) || item.address.indexOf('192.168.56.') === 0;
      (fake ? virtual : real).push('http://' + item.address + ':' + port);
    });
  });
  return real.concat(virtual);
}

module.exports = { lanUrls: lanUrls };
