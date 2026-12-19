// Small helpers we can test.
exports.mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
exports.median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
exports.histogram = (xs, width) =>
  xs.reduce((h, x) => {
    const k = Math.floor(x / width) * width;
    h[k] = (h[k] || 0) + 1;
    return h;
  }, {});
