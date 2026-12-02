// Checks that the numbers transcribed from the report agree with each other.
// A check that fails must be listed in results.json "inconsistencies"; a listed one must still fail.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const R = JSON.parse(readFileSync(new URL('../data/results.json', import.meta.url)));
const flagged = new Set(R.inconsistencies.map((i) => i.check).filter(Boolean));
const task = (id) => R.tasks.find((t) => t.id === id);
const sum = (a) => a.reduce((x, y) => x + y, 0);

// A printed value "0.9960" stands for anything in [0.99595, 0.99605].
const half = (s) => 0.5 * 10 ** -(s.split('.')[1] || '').length;
const lo = (s) => +s - half(s);
const hi = (s) => Math.min(1, +s + half(s));
const agrees = (value, printed) => Math.abs(value - +printed) <= half(printed) + 1e-9;
const f1 = (p, r) => (2 * p * r) / (p + r);
// F1 rises with both P and R, so the bounds of P and R bound F1.
const f1Fits = (p, r, f) => f1(lo(p), lo(r)) <= hi(f) + 1e-9 && f1(hi(p), hi(r)) >= lo(f) - 1e-9;

function binaryMetrics([[tn, fp], [fn, tp]]) {
  const n = tn + fp + fn + tp;
  const p = tp / (tp + fp), r = tp / (tp + fn), spec = tn / (tn + fp), npv = tn / (tn + fn);
  const acc = (tp + tn) / n;
  const pe = ((tp + fp) * (tp + fn) + (tn + fn) * (tn + fp)) / n ** 2;
  return {
    accuracy: acc, balanced_accuracy: (r + spec) / 2, precision: p, recall: r, f1: f1(p, r),
    f2: (5 * p * r) / (4 * p + r),
    mcc: (tp * tn - fp * fn) / Math.sqrt((tp + fp) * (tp + fn) * (tn + fp) * (tn + fn)),
    kappa: (acc - pe) / (1 - pe), fpr: fp / (fp + tn), fnr: fn / (fn + tp), specificity: spec, npv,
    g_mean: Math.sqrt(r * spec), youden_j: r + spec - 1,
    benign_precision: npv, benign_recall: spec, benign_f1: f1(npv, spec),
  };
}
const matrixMismatches = (m, metrics) =>
  Object.entries(binaryMetrics(m)).filter(([k, v]) => k in metrics && !agrees(v, metrics[k])).map(([k]) => k);

// Runs a named consistency check and enforces the flag rule.
function check(id, ok) {
  if (ok) assert.ok(!flagged.has(id), `${id} passes but is flagged as an inconsistency`);
  else assert.ok(flagged.has(id), `${id} fails and is not flagged in results.json`);
}

test('cleaning and split counts add up', () => {
  const d = R.dataset, s = R.split;
  assert.equal(d.raw_flows - d.duplicates_removed, d.clean_flows);
  assert.equal(sum(Object.values(d.class_counts)), d.clean_flows);
  assert.equal(d.clean_flows - d.class_counts.BENIGN, d.attack_flows);
  assert.equal(s.train + s.validation + s.test, d.clean_flows);
  assert.equal(s.train + s.validation, s.train_plus_validation);
  assert.equal(sum(s.heartbleed_train_validation_test), d.class_counts.Heartbleed);
});

test('binary confusion matrix sums to its stated support', () => {
  const t = task('binary-test');
  for (const m of t.models.filter((m) => m.confusion)) {
    for (const mat of [m.confusion, m.confusion_figure].filter(Boolean)) {
      const rows = mat.rows_actual_cols_predicted;
      assert.deepEqual(rows.map(sum), t.support, `${mat.source_ref} row sums`);
      assert.equal(sum(rows.flat()), t.set_size);
    }
  }
});

test('Table 13 matrix reproduces every Table 12 and 14 metric', () => {
  const rf = task('binary-test').models.find((m) => m.id === 'rf');
  const bad = matrixMismatches(rf.confusion.rows_actual_cols_predicted, rf.metrics);
  check('youden-j', !bad.includes('youden_j'));
  assert.deepEqual(bad.filter((k) => k !== 'youden_j'), []);
  const f1 = binaryMetrics(rf.confusion.rows_actual_cols_predicted).f1;
  assert.ok(f1 >= +rf.metrics.f1_ci95[0] && f1 <= +rf.metrics.f1_ci95[1], 'F1 inside its bootstrap CI');
});

test('Figure 6 matrix is checked against Table 12 and flagged if it disagrees', () => {
  const rf = task('binary-test').models.find((m) => m.id === 'rf');
  const bad = matrixMismatches(rf.confusion_figure.rows_actual_cols_predicted, rf.metrics);
  check(rf.confusion_figure.check, bad.length === 0);
});

test('every F1 follows from its precision and recall', () => {
  for (const t of R.tasks)
    for (const m of t.models) {
      const { precision: p, recall: r, f1 } = m.metrics;
      if (p && r && f1) assert.ok(f1Fits(p, r, f1), `${t.id}/${m.id}`);
      for (const c of m.per_class || []) assert.ok(f1Fits(c.precision, c.recall, c.f1), c.class);
    }
});

test('multi-class supports, macro-F1 and accuracy agree', () => {
  const t = task('multiclass-test'), m = t.models[0], pc = m.per_class;
  assert.equal(pc.length, 15);
  assert.equal(sum(pc.map((c) => c.support)), t.set_size);
  assert.ok(agrees(sum(pc.map((c) => +c.f1)) / pc.length, m.metrics.macro_f1));
  // Accuracy = caught / total; bound it with each class's recall interval.
  const accLo = sum(pc.map((c) => lo(c.recall) * c.support)) / t.set_size;
  const accHi = sum(pc.map((c) => hi(c.recall) * c.support)) / t.set_size;
  assert.ok(accLo <= hi(m.metrics.accuracy) && accHi >= lo(m.metrics.accuracy));
});

test('multi-class test set is the binary test set, or the gap is flagged', () => {
  check('multiclass-split', task('multiclass-test').set_size === R.split.test);
  // Evidence for the flag: each support is 30% of the Table 5 count.
  const counts = R.dataset.class_counts;
  for (const c of task('multiclass-test').models[0].per_class) {
    const n = counts[c.class];
    if (n) assert.ok(Math.abs(c.support - 0.3 * n) < 1, c.class);
  }
});

test('time-ordered F1 is reachable from its recall', () => {
  const { time_ordered_f1: f, time_ordered_recall: r } = R.robustness;
  assert.ok(f1(1, hi(r)) >= lo(f), 'F1 must be reachable with precision <= 1');
  // Lowest precision the printed values allow (backs the note in results.json).
  const pMin = (lo(f) * hi(r)) / (2 * hi(r) - lo(f));
  assert.ok(pMin > 0.93 && pMin < 0.94);
  assert.equal(task('binary-time').models[0].metrics.f1, f);
});

test('cost and alert budget follow from the counts', () => {
  const [[, fp], [fn]] = task('binary-test').models[0].confusion.rows_actual_cols_predicted;
  assert.equal(10 * fn + fp, R.operating_points.default_cost);
  const [n, attacks] = [task('binary-test').set_size, task('binary-test').support[1]];
  for (const b of R.operating_points.alert_budget) assert.ok(agrees((b.top_share * n) / attacks, b.recall));
});

test('cross-validation mean matches the folds', () => {
  const folds = R.tuning.cv_folds.map(Number);
  const mean = sum(folds) / 3;
  assert.ok(agrees(mean, R.tuning.cv_mean));
  // The folds are printed to 4 decimals, so push the extremes apart by half a unit.
  const h = half(R.tuning.cv_folds[0]);
  const wide = [Math.min(...folds) - h, folds[2], Math.max(...folds) + h];
  const sd = (xs, ddof) => { const m = sum(xs) / xs.length; return Math.sqrt(sum(xs.map((x) => (x - m) ** 2)) / (xs.length - ddof)); };
  assert.ok(sd(folds, 0) <= hi(R.tuning.cv_sd) && sd(wide, 0) >= lo(R.tuning.cv_sd), 'population SD fits');
  assert.ok(sd(folds, 1) > hi(R.tuning.cv_sd), 'sample SD would not fit');
});

test('the page carries an exact copy of data/results.json', () => {
  const html = readFileSync(new URL('../docs/index.html', import.meta.url), 'utf8');
  const embedded = html.match(/<script id="results" type="application\/json">([\s\S]*?)<\/script>/);
  assert.ok(embedded, 'embedded results block missing');
  assert.deepEqual(JSON.parse(embedded[1]), R, 'run: node scripts/embed.mjs');
});
