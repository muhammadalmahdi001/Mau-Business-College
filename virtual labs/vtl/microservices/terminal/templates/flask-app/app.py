import os
from flask import Flask, jsonify, render_template, request

app = Flask(__name__)
NOTES = [{"id": 1, "text": "Welcome to Flask"}]


@app.get("/")
def home():
    return render_template("index.html", notes=NOTES)


@app.get("/api/notes")
def list_notes():
    return jsonify(NOTES)


@app.post("/api/notes")
def add_note():
    text = (request.get_json(silent=True) or {}).get("text", "").strip()
    if not text:
        return jsonify(error="text is required"), 400
    note = {"id": len(NOTES) + 1, "text": text}
    NOTES.append(note)
    return jsonify(note), 201


if __name__ == "__main__":
    # $PORT is your own port in the shared lab. 0.0.0.0 lets the Preview panel reach the app.
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 5000)), debug=False)
