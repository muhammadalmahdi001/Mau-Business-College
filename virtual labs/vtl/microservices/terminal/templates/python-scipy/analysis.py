"""Compare two classes' exam scores, then fit a learning curve.
Run:  python analysis.py      (needs: vtl env install data-science)
"""

import csv
import numpy as np
from scipy import stats, optimize
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt

with open("scores.csv") as f:
    rows = list(csv.DictReader(f))
a = np.array([float(r["score"]) for r in rows if r["class"] == "A"])
b = np.array([float(r["score"]) for r in rows if r["class"] == "B"])

print(f"Class A: n={len(a)} mean={a.mean():.1f} sd={a.std(ddof=1):.1f}")
print(f"Class B: n={len(b)} mean={b.mean():.1f} sd={b.std(ddof=1):.1f}")
t, p = stats.ttest_ind(a, b, equal_var=False)
print(
    f"Welch t-test: t={t:.2f}, p={p:.4f} ->",
    "different" if p < 0.05 else "no clear difference",
)
u, pu = stats.mannwhitneyu(a, b)
print(f"Mann-Whitney U: U={u:.0f}, p={pu:.4f}")

# Learning curve: score = L - (L - s0) * exp(-k * hours)
hours = np.array([1, 2, 4, 6, 8, 10, 12, 16, 20], dtype=float)
marks = np.array([38, 47, 58, 66, 70, 75, 77, 82, 83], dtype=float)
curve = lambda h, L, s0, k: L - (L - s0) * np.exp(-k * h)
(L, s0, k), _ = optimize.curve_fit(curve, hours, marks, p0=[90, 30, 0.2])
print(f"Fit: ceiling={L:.1f}, start={s0:.1f}, rate={k:.3f}/hour")

plt.figure(figsize=(6, 4))
plt.scatter(hours, marks, label="observed")
xs = np.linspace(0, 22, 100)
plt.plot(xs, curve(xs, L, s0, k), label="fit")
plt.xlabel("study hours")
plt.ylabel("mark")
plt.legend()
plt.tight_layout()
plt.savefig("curve.png", dpi=120)
print("Saved curve.png")
