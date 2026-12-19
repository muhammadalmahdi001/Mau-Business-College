"""Train and evaluate a model that predicts crop blight.
Run:  python train.py      (needs: vtl env install ml)
"""

import joblib
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import classification_report, confusion_matrix
from sklearn.model_selection import cross_val_score, train_test_split

df = pd.read_csv("data.csv")
X, y = df.drop(columns="blight"), df["blight"]
print(f"{len(df)} rows, {y.mean():.0%} have blight")
X_tr, X_te, y_tr, y_te = train_test_split(
    X, y, test_size=0.25, random_state=0, stratify=y
)

models = {
    "logistic regression": LogisticRegression(max_iter=1000),
    "random forest": RandomForestClassifier(n_estimators=200, random_state=0),
}
best_name, best_score = None, -1
for name, model in models.items():
    score = cross_val_score(model, X_tr, y_tr, cv=5).mean()
    print(f"{name:20s} cross-validated accuracy {score:.3f}")
    if score > best_score:
        best_name, best_score = name, score

model = models[best_name].fit(X_tr, y_tr)
pred = model.predict(X_te)
print(f"\nBest: {best_name}. Held-out test results:")
print(confusion_matrix(y_te, pred))
print(classification_report(y_te, pred, target_names=["healthy", "blight"]))
joblib.dump(model, "model.joblib")
print("Saved model.joblib. Try predict.py")
