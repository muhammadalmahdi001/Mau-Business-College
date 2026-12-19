from app import app


def test_notes_roundtrip():
    c = app.test_client()
    assert c.get("/api/notes").status_code == 200
    r = c.post("/api/notes", json={"text": "hello"})
    assert r.status_code == 201 and r.get_json()["text"] == "hello"
    assert c.post("/api/notes", json={}).status_code == 400
