var assert = require('assert');
var makeProblems = require('./public/problems').makeProblems;

var a = makeProblems(123456, 80);
var b = makeProblems(123456, 80);
assert.deepStrictEqual(a, b);
assert.notDeepStrictEqual(a, makeProblems(123457, 80));

var grading = require('./public/problems');
var sawTrue = false;
var sawFalse = false;
var threeTerm = 0;
var lateTimes = 0;
makeProblems(123456, 400).forEach(function (item, i) {
  var m = item.text.match(/^(\d+) ([+\u2212\u00d7]) (\d+)(?: ([+\u2212]) (\d+))? = (-?\d+)$/);
  assert.ok(m, item.text);
  var answer = Number(m[1]);
  [[m[2], m[3]], [m[4], m[5]]].forEach(function (term) {
    if (!term[0]) return;
    var n = Number(term[1]);
    answer = term[0] === '+' ? answer + n : term[0] === '\u2212' ? answer - n : answer * n;
    assert.ok(answer >= 0, item.text);
  });
  // from the 50th problem on: three numbers, except multiplication
  assert.strictEqual(!!m[4], i >= 49 && m[2] !== '\u00d7', i + ': ' + item.text);
  if (m[4]) threeTerm += 1;
  if (i >= 49 && m[2] === '\u00d7') lateTimes += 1;
  var shown = Number(m[6]);
  assert.strictEqual(item.ok, shown === answer, item.text);
  if (item.ok) sawTrue = true;
  else {
    sawFalse = true;
    var gap = Math.abs(shown - answer);
    assert.ok(gap >= 1 && gap <= 3, item.text);
  }
});
assert.ok(sawTrue && sawFalse && threeTerm && lateTimes);

assert.strictEqual(grading.nextScore(0, true), 1);
assert.strictEqual(grading.nextScore(5, false), 2);
assert.strictEqual(grading.nextScore(2, false), 0);
assert.strictEqual(grading.nextScore(0, false), 0);
assert.strictEqual(grading.WRONG_POINTS, 3);
assert.strictEqual(grading.PENALTY_SECONDS, 2);

var ranked = grading.rank([{ id: 'a', score: 2 }, { id: 'b', score: 5 }, { id: 'c', score: 2 }, { id: 'd', score: 0 }]);
assert.deepStrictEqual(ranked.map(function (p) { return p.id + p.rank; }), ['b1', 'a2', 'c2', 'd4']);

console.log('problems ok');
