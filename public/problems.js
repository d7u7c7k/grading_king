(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Grading = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function mulberry32(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // seconds lost per wrong answer in single play; multi takes a point instead
  var PENALTY_SECONDS = 2;
  // points lost per wrong answer in multi play
  var WRONG_POINTS = 3;
  // problem numbers are counted from 0: the 30th problem is index 29
  // three numbers (plus and minus) from the 30th problem
  var THREE_FROM = 29;
  // three numbers that may multiply from the 60th
  var TIMES_FROM = 59;
  // squares from the 80th
  var SQUARE_FROM = 79;

  function nextScore(score, right) {
    return right ? score + 1 : Math.max(0, score - WRONG_POINTS);
  }

  // highest score first; equal scores share a rank
  function rank(players) {
    var ordered = players.slice().sort(function (a, b) { return b.score - a.score; });
    var place = 0;
    return ordered.map(function (p, i) {
      if (i === 0 || p.score !== ordered[i - 1].score) place = i + 1;
      return { id: p.id, name: p.name, score: p.score, rank: place };
    });
  }

  function makeProblems(seed, count) {
    var rng = mulberry32(seed);
    var ops = ['+', '-', '×'];
    var face = { '+': '+', '-': '\u2212', '×': '\u00d7' };
    var list = [];
    var i;
    for (i = 0; i < count; i++) {
      if (i >= SQUARE_FROM && rng() < 0.3) {
        list.push(square(rng));
        continue;
      }
      var op = ops[(rng() * 3) | 0];
      var a;
      var b;
      if (i >= TIMES_FROM) {
        list.push(threeWithTimes(rng));
        continue;
      }
      if (i >= THREE_FROM && op !== '×') {
        list.push(three(rng));
        continue;
      }
      if (op === '+') {
        a = 1 + ((rng() * 20) | 0);
        b = 1 + ((rng() * 20) | 0);
      } else if (op === '-') {
        a = 2 + ((rng() * 18) | 0);
        b = (rng() * (a + 1)) | 0;
      } else {
        a = 2 + ((rng() * 8) | 0);
        b = 2 + ((rng() * 8) | 0);
      }
      var answer = op === '+' ? a + b : op === '-' ? a - b : a * b;
      list.push(finish(rng, a + ' ' + face[op] + ' ' + b, answer));
    }
    return list;
  }

  // a ± b ± c, never dipping below zero on the way
  function three(rng) {
    var total = 1 + ((rng() * 20) | 0);
    var text = String(total);
    var i;
    for (i = 0; i < 2; i++) {
      var minus = rng() < 0.5;
      var n = 1 + ((rng() * 10) | 0);
      if (minus && n > total) minus = false;
      total = minus ? total - n : total + n;
      text += (minus ? ' \u2212 ' : ' + ') + n;
    }
    return finish(rng, text, total);
  }

  function apply(left, op, right) {
    return op === '+' ? left + right : op === '-' ? left - right : left * right;
  }

  // a ? b ? c with ordinary precedence (x before + and -), answer 0 to 200
  function threeWithTimes(rng) {
    var ops = ['+', '-', '\u00d7'];
    var face = { '+': '+', '-': '\u2212', '\u00d7': '\u00d7' };
    var tries;
    for (tries = 0; tries < 60; tries++) {
      var o1 = ops[(rng() * 3) | 0];
      var o2 = ops[(rng() * 3) | 0];
      var chain = o1 === '\u00d7' && o2 === '\u00d7';
      // numbers next to a multiplication stay small
      var small = function (times) { return times ? 2 + ((rng() * (chain ? 4 : 8)) | 0) : 1 + ((rng() * 20) | 0); };
      var a = small(o1 === '\u00d7');
      var b = small(o1 === '\u00d7' || o2 === '\u00d7');
      var c = small(o2 === '\u00d7');
      var mulSecond = o2 === '\u00d7' && o1 !== '\u00d7';
      var partial = mulSecond ? null : apply(a, o1, b);
      var total = mulSecond ? apply(a, o1, b * c) : apply(partial, o2, c);
      // plus/minus only: keep every step above zero like the 30th-59th problems
      var plain = o1 !== '\u00d7' && o2 !== '\u00d7';
      if (total < 0 || total > 200 || (plain && partial < 0)) continue;
      return finish(rng, a + ' ' + face[o1] + ' ' + b + ' ' + face[o2] + ' ' + c, total);
    }
    return finish(rng, '2 \u00d7 3 \u00d7 4', 24);
  }

  // n squared, alone or with a small number added or taken away
  function square(rng) {
    var n = 2 + ((rng() * 11) | 0);
    var sq = n * n;
    if (rng() < 0.5) return finish(rng, n + '\u00b2', sq);
    var b = 1 + ((rng() * Math.min(10, sq - 1)) | 0);
    if (rng() < 0.5) return finish(rng, n + '\u00b2 + ' + b, sq + b);
    return finish(rng, n + '\u00b2 \u2212 ' + b, sq - b);
  }

  // half of the problems show a result that is off by 1 to 3
  function finish(rng, expression, answer) {
    var shown = answer;
    if (rng() < 0.5) {
      var delta = 1 + ((rng() * 3) | 0);
      if (rng() < 0.5) delta = -delta;
      shown = answer + delta;
      if (shown < 0 || shown === answer) shown = answer + 1;
    }
    return { text: expression + ' = ' + shown, ok: shown === answer };
  }

  return { makeProblems: makeProblems, nextScore: nextScore, rank: rank, PENALTY_SECONDS: PENALTY_SECONDS, WRONG_POINTS: WRONG_POINTS };
});
