import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
const H = (n) => (n ? n.h : 0),
  upd = (n) => {
    n.h = 1 + Math.max(H(n.l), H(n.r));
    return n;
  },
  bf = (n) => H(n.l) - H(n.r);
export default svc({
  id: "SDL-204",
  lab: "SDLAB",
  title: "AVL tree lab: rotation trace (LL, RR, LR, RL), balance factors and height vs plain BST",
  summary:
    "Inserts a key sequence into a self-balancing AVL tree and into an unbalanced binary search tree, recording every rotation and the node that became unbalanced, then reports final heights, balance factors, in-order output and the worst-case lookup depth of each.",
  fields: [f("keys", "json", [10, 20, 30, 40, 50, 25, 5, 4, 3])],
  run(i) {
    need(
      Array.isArray(i.keys) &&
        i.keys.length &&
        i.keys.every(Number.isFinite) &&
        new Set(i.keys).size === i.keys.length &&
        i.keys.length <= 500,
      "unique numeric keys (max 500)",
    );
    const log = [];
    let root = null;
    const rotR = (y) => {
        const x = y.l;
        y.l = x.r;
        x.r = y;
        upd(y);
        upd(x);
        return x;
      },
      rotL = (x) => {
        const y = x.r;
        x.r = y.l;
        y.l = x;
        upd(x);
        upd(y);
        return y;
      };
    const ins = (n, k) => {
      if (!n) return { k, h: 1, l: null, r: null };
      if (k < n.k) n.l = ins(n.l, k);
      else n.r = ins(n.r, k);
      upd(n);
      const b = bf(n);
      if (b > 1 && k < n.l.k) {
        log.push({ insert: k, unbalancedAt: n.k, case: "LL", fix: "right rotation" });
        return rotR(n);
      }
      if (b < -1 && k > n.r.k) {
        log.push({ insert: k, unbalancedAt: n.k, case: "RR", fix: "left rotation" });
        return rotL(n);
      }
      if (b > 1 && k > n.l.k) {
        n.l = rotL(n.l);
        log.push({
          insert: k,
          unbalancedAt: n.k,
          case: "LR",
          fix: "left rotation on child, then right rotation",
        });
        return rotR(n);
      }
      if (b < -1 && k < n.r.k) {
        n.r = rotR(n.r);
        log.push({
          insert: k,
          unbalancedAt: n.k,
          case: "RL",
          fix: "right rotation on child, then left rotation",
        });
        return rotL(n);
      }
      return n;
    };
    for (const k of i.keys) root = ins(root, k);
    let bst = null;
    const bins = (n, k) => {
      if (!n) return { k, l: null, r: null };
      if (k < n.k) n.l = bins(n.l, k);
      else n.r = bins(n.r, k);
      return n;
    };
    for (const k of i.keys) bst = bins(bst, k);
    const bh = (n) => (n ? 1 + Math.max(bh(n.l), bh(n.r)) : 0),
      inord = (n) => (n ? [...inord(n.l), n.k, ...inord(n.r)] : []),
      shape = (n) => (n ? { key: n.k, balance: bf(n), left: shape(n.l), right: shape(n.r) } : null),
      maxBal = (n) => (n ? Math.max(Math.abs(bf(n)), maxBal(n.l), maxBal(n.r)) : 0);
    return {
      avlHeight: H(root),
      plainBstHeight: bh(bst),
      minimumPossibleHeight: Math.ceil(Math.log2(i.keys.length + 1)),
      avlGuarantee: `height <= 1.44 x log2(n+2) = ${(1.4405 * Math.log2(i.keys.length + 2)).toFixed(2)}`,
      rotations: log,
      rotationCount: log.length,
      maxAbsBalanceFactor: maxBal(root),
      inOrder: inord(root),
      tree: shape(root),
      note: "Sorted input degrades a plain BST to a linked list (height = n); the AVL tree stays logarithmic.",
    };
  },
});
