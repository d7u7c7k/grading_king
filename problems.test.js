var assert = require('assert');
var makeProblems = require('./public/problems').makeProblems;

var a = makeProblems(123456, 80);
var b = makeProblems(123456, 80);
assert.deepStrictEqual(a, b);
assert.notDeepStrictEqual(a, makeProblems(123457, 80));

var grading = require('./public/problems');
var MINUS = '\u2212';
var TIMES = '\u00d7';
var SQUARE = '\u00b2';

// plain arithmetic with the usual precedence; a square is its own term
function value(expression) {
  var js = expression
    .replace(/(\d+)\u00b2/g, '($1*$1)')
    .replace(/\u2212/g, '-')
    .replace(/\u00d7/g, '*');
  return new Function('return ' + js)();
}

var sawTrue = false;
var sawFalse = false;
var seen = { three: 0, threeTimes: 0, square: 0, twoTimesLate: 0 };

[123456, 1, 2, 3, 99, 4242].forEach(function (seed) {
  makeProblems(seed, 400).forEach(function (item, i) {
    var n = i + 1;
    var m = item.text.match(/^(.+) = (-?\d+)$/);
    assert.ok(m, item.text);
    var expression = m[1];
    assert.ok(/^\d+\u00b2?( [+\u2212\u00d7] \d+\u00b2?){0,2}$/.test(expression), item.text);
    var ops = expression.split(' ').filter(function (t) { return /^[+\u2212\u00d7]$/.test(t); });
    var answer = value(expression);
    var hasSquare = expression.indexOf(SQUARE) >= 0;
    var hasTimes = ops.indexOf(TIMES) >= 0;
    assert.ok(answer >= 0 && answer <= 300, item.text);

    // 30th problem on: three numbers, plus and minus only
    // 60th on: three numbers may multiply too
    // 80th on: squares appear
    assert.strictEqual(hasSquare && n < 80, false, n + ' square too early: ' + item.text);
    if (!hasSquare) {
      if (n < 30) assert.strictEqual(ops.length, 1, n + ': ' + item.text);
      else if (n < 60) {
        if (hasTimes) assert.strictEqual(ops.length, 1, n + ': ' + item.text);
        else assert.strictEqual(ops.length, 2, n + ': ' + item.text);
      } else assert.strictEqual(ops.length, 2, n + ': ' + item.text);
    }
    if (n < 60 && ops.length === 2) assert.strictEqual(hasTimes, false, item.text);
    if (ops.length === 2) seen.three += 1;
    if (ops.length === 2 && hasTimes) seen.threeTimes += 1;
    if (hasSquare) seen.square += 1;
    if (n >= 60 && ops.length === 1 && hasTimes) seen.twoTimesLate += 1;

    // plus/minus chains never dip below zero on the way
    if (!hasTimes && !hasSquare) {
      var running = Number(expression.split(' ')[0]);
      for (var k = 1; k < ops.length * 2; k += 2) {
        var term = Number(expression.split(' ')[k + 1]);
        running = expression.split(' ')[k] === '+' ? running + term : running - term;
        assert.ok(running >= 0, item.text);
      }
    }

    var shown = Number(m[2]);
    assert.strictEqual(item.ok, shown === answer, item.text);
    if (item.ok) sawTrue = true;
    else {
      sawFalse = true;
      var gap = Math.abs(shown - answer);
      assert.ok(gap >= 1 && gap <= 3, item.text);
    }
  });
});
assert.ok(sawTrue && sawFalse);
assert.ok(seen.three && seen.threeTimes && seen.square, JSON.stringify(seen));

assert.strictEqual(grading.nextScore(0, true), 1);
assert.strictEqual(grading.nextScore(5, false), 2);
assert.strictEqual(grading.nextScore(2, false), 0);
assert.strictEqual(grading.nextScore(0, false), 0);
assert.strictEqual(grading.WRONG_POINTS, 3);
assert.strictEqual(grading.PENALTY_SECONDS, 2);

var ranked = grading.rank([{ id: 'a', score: 2 }, { id: 'b', score: 5 }, { id: 'c', score: 2 }, { id: 'd', score: 0 }]);
assert.deepStrictEqual(ranked.map(function (p) { return p.id + p.rank; }), ['b1', 'a2', 'c2', 'd4']);

console.log('problems ok');
