import sys
import joblib
import pandas as pd

model = joblib.load("model.joblib")
row = pd.DataFrame(
    [
        dict(
            rainfall_mm=float(sys.argv[1]),
            temp_c=float(sys.argv[2]),
            humidity=float(sys.argv[3]),
            soil_ph=float(sys.argv[4]),
        )
    ]
)
p = model.predict_proba(row)[0][1]
print(f"Blight risk: {p:.0%}")
