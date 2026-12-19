// Spoken mathematics -> formula source. "x squared plus two x equals five" -> "x^2 + 2x = 5";
// "a over b" -> "a/b"; "square root of sixteen" -> "sqrt(16)". English and Kiswahili number words are understood.
const EN_NUM = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};
const SW_NUM = {
  sifuri: 0,
  moja: 1,
  mbili: 2,
  tatu: 3,
  nne: 4,
  tano: 5,
  sita: 6,
  saba: 7,
  nane: 8,
  tisa: 9,
  kumi: 10,
  ishirini: 20,
  thelathini: 30,
  arobaini: 40,
  hamsini: 50,
  sitini: 60,
  sabini: 70,
  themanini: 80,
  tisini: 90,
};
const SCALE = { hundred: 100, thousand: 1000, million: 1e6, mia: 100, elfu: 1000 };
const isNum = w => w in EN_NUM || w in SW_NUM || /^\d+(\.\d+)?$/.test(w);
const numVal = w => (w in EN_NUM ? EN_NUM[w] : w in SW_NUM ? SW_NUM[w] : Number(w));

// Collapses runs of number words ("twenty five", "one hundred and two", "kumi na tano") into digits.
const canAdd = (cur, v) => {
  const low = cur % 100;
  if (v < 10) return low === 0 || (low >= 20 && low % 10 === 0);
  return low === 0; // teens and tens only start a fresh group of two digits
};
function numbers(words) {
  const out = [];
  let i = 0;
  while (i < words.length) {
    const w = words[i];
    if (!isNum(w) || /^\d/.test(w)) {
      out.push(w);
      i++;
      continue;
    }
    let total = 0,
      cur = 0,
      j = i,
      viaNa = false;
    while (j < words.length) {
      const n = words[j];
      if (n in SCALE && j > i) {
        const sc = SCALE[n];
        if (sc === 100) cur = (cur || 1) * 100;
        else {
          total += (cur || 1) * sc;
          cur = 0;
        }
        j++;
      } else if (
        isNum(n) &&
        !/^\d/.test(n) &&
        (j === i || canAdd(cur, numVal(n)) || (viaNa && cur % 100 === 10 && numVal(n) < 10))
      ) {
        cur += numVal(n);
        viaNa = false;
        j++;
      } else if (
        (n === 'and' || n === 'na') &&
        isNum(words[j + 1] || '') &&
        !/^\d/.test(words[j + 1]) &&
        (canAdd(cur, numVal(words[j + 1])) || (n === 'na' && cur % 100 === 10))
      ) {
        viaNa = n === 'na';
        j++;
      } else break;
    }
    out.push(String(total + cur));
    i = j;
  }
  return out;
}

const PHRASES = [
  ['is less than or equal to', '<='],
  ['less than or equal to', '<='],
  ['is greater than or equal to', '>='],
  ['greater than or equal to', '>='],
  ['is not equal to', '!='],
  ['not equal to', '!='],
  ['is approximately', '~='],
  ['approximately equal to', '~='],
  ['plus or minus', '+-'],
  ['is equal to', '='],
  ['is less than', '<'],
  ['less than', '<'],
  ['is greater than', '>'],
  ['greater than', '>'],
  ['to the power of', '^'],
  ['to the power', '^'],
  ['raised to', '^'],
  ['squared', '^2'],
  ['cubed', '^3'],
  ['square root of', 'sqrt('],
  ['cube root of', 'root(3,'],
  ['the square root of', 'sqrt('],
  ['divided by', '/'],
  ['over', '/'],
  ['times', '*'],
  ['multiplied by', '*'],
  ['minus', '-'],
  ['negative', '-'],
  ['plus', '+'],
  ['equals', '='],
  ['equal to', '='],
  ['pi', 'pi'],
  ['one half', '1/2'],
  ['a half', '1/2'],
  ['one third', '1/3'],
  ['one quarter', '1/4'],
  ['three quarters', '3/4'],
  ['two thirds', '2/3'],
  ['open bracket', '('],
  ['close bracket', ')'],
  ['open parenthesis', '('],
  ['close parenthesis', ')'],
  ['left bracket', '('],
  ['right bracket', ')'],
  ['theta', 'theta'],
  ['alpha', 'alpha'],
  ['beta', 'beta'],
  ['gamma', 'gamma'],
  ['delta', 'delta'],
  ['lambda', 'lambda'],
  ['sigma', 'sigma'],
  ['omega', 'omega'],
  ['degrees', 'deg'],
  ['degree', 'deg'],
  ['infinity', 'infty'],
  ['jumlisha', '+'],
  ['ongeza', '+'],
  ['toa', '-'],
  ['zidisha', '*'],
  ['gawanya', '/'],
  ['sawa na', '='],
  ['mraba', '^2'],
  ['kipeo cha pili', '^2'],
  ['kipeo cha tatu', '^3'],
  ['mzizi wa mraba wa', 'sqrt('],
  ['kubwa kuliko', '>'],
  ['ndogo kuliko', '<'],
];
// Longest phrases first so "less than or equal to" wins over "less than".
const SORTED = PHRASES.slice().sort((a, b) => b[0].split(' ').length - a[0].split(' ').length);
const FILLER = new Set(['the', 'a', 'of', 'is', 'then', 'um', 'uh', 'ya', 'wa']);

export function spokenToFormula(text) {
  const clean = String(text)
    .toLowerCase()
    .replace(/[,;!?]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';
  let words = clean.split(' ');
  // phrase substitution
  const toks = [];
  for (let i = 0; i < words.length; ) {
    let hit = null;
    for (const [p, sym] of SORTED) {
      const pw = p.split(' ');
      if (pw.every((w, k) => words[i + k] === w)) {
        hit = [pw.length, sym];
        break;
      }
    }
    if (hit) {
      toks.push({ sym: hit[1] });
      i += hit[0];
    } else {
      toks.push({ w: words[i] });
      i++;
    }
  }
  const mid = [];
  let run = [];
  const flush = () => {
    if (run.length) {
      numbers(run).forEach(w => mid.push({ w }));
      run = [];
    }
  };
  for (let ti = 0; ti < toks.length; ti++) {
    const t = toks[ti];
    const nxt = toks[ti + 1]?.w;
    if (t.sym) {
      flush();
      mid.push(t);
    } else if (
      isNum(t.w) ||
      (t.w in SCALE && run.length) ||
      ((t.w === 'and' || t.w === 'na') && run.length && nxt && isNum(nxt))
    )
      run.push(t.w);
    else {
      flush();
      mid.push(t);
    }
  }
  flush();
  // build the string; sqrt( and root(3, open a bracket that closes at the next operator or end
  let out = '';
  let open = 0;
  const parts = [];
  for (const t of mid) {
    if (t.sym) parts.push(t.sym);
    else if (/^[a-z]$/.test(t.w) || /^\d+(\.\d+)?$/.test(t.w)) parts.push(t.w);
    else if (FILLER.has(t.w)) continue;
    else if (/^[a-z]+$/.test(t.w) && ['sin', 'cos', 'tan', 'log', 'ln'].includes(t.w)) parts.push(t.w);
    else if (t.w.length === 1) parts.push(t.w);
    // any other word is not mathematics: drop it
  }
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const next = parts[i + 1];
    if (p === 'sqrt(' || p === 'root(3,') {
      out += p;
      open++;
      continue;
    }
    out += p;
    const isOp = x => x && /^(\+|-|\*|\/|=|<|>|<=|>=|!=|\+-|~=|\^.*)$/.test(x);
    if (open && (!next || (isOp(next) && !/^\^/.test(next)))) {
      out += ')';
      open--;
    }
    if (next && !isOp(next) && !isOp(p) && p !== '(' && next !== ')' && !/^(sqrt\(|root\(3,)$/.test(p)) {
      // two operands side by side: "2 x" stays together, "x y" too; "5 6" would have been merged already
      out += /^\d/.test(p) && /^[a-z(]/.test(next) ? '' : ' ';
    } else if (next && isOp(next) && !/^\^/.test(next)) out += ' ';
    else if (isOp(p) && !/^\^/.test(p) && next) out += ' ';
  }
  while (open-- > 0) out += ')';
  return out.replace(/\s+/g, ' ').replace(/\s+\)/g, ')').trim();
}
