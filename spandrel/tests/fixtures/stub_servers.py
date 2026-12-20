"""TEST DOUBLE - a local HTTP server that speaks the OpenAI, Ollama, Anthropic and Gemini wire protocols.

It exists only so adapters, routing, failover, streaming and the RAG pipeline can be exercised in CI without internet access.
Its "model" is a deterministic text function (see `default_responder`) and is NOT AI; production code never imports this file.
Live-provider verification is tracked separately as BLACK in the feature register.
"""
from __future__ import annotations
import json
import re
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from silas.knowledge.embedding import HashingEmbedder

_EMB = HashingEmbedder(64)


def default_responder(messages: list[dict], model: str = "") -> str:
    text = "\n".join(m["content"] if isinstance(m["content"], str) else json.dumps(m["content"]) for m in messages)
    last = messages[-1]["content"] if isinstance(messages[-1]["content"], str) else ""
    if "JSON" in text and '"ok"' in text:
        return '{"ok": true}'
    if '"supported"' in text:
        return '{"supported": true}'
    if '"questions"' in text:
        return '{"questions": ["How do I apply?", "What are the deadlines?", "Who do I contact?"]}'
    if "Return ONLY a JSON value" in text:
        return '{"title": "Test", "count": 3}'
    if "pong" in last.lower():
        return "pong"
    if "Count from 1 to 5" in last:
        return "1 2 3 4 5"
    if "access code" in last.lower():
        return "7314"
    if "What is the capital city of Kenya" in last:
        return "Nairobi"
    m = re.search(r"\[1\][^\n]*\n(.+?)(?:\n\n|$)", last, re.S)
    if "Institutional sources:" in last and m and "(none found" not in last:
        q = re.search(r"(?i)question: (.*)$", last, re.S)
        qterms = set(re.findall(r"[a-z]{4,}", (q.group(1) if q else "").lower()))
        block = re.search(r"\[1\][^\n]*\n(.*?)(?=\n\n\[2\]|\n\n(?:User q|Q)uestion:)", last, re.S)
        sents = re.split(r"(?<=[.!?])\s+|\n+", (block.group(1) if block else m.group(1)).strip())
        best = max((s for s in sents if len(s) > 20), key=lambda s: len(qterms & set(re.findall(r"[a-z]{4,}", s.lower()))), default=sents[0])
        return f"{best.strip()} [1]"
    if "Institutional sources:" in last:
        return "I could not find that in the institutional sources; please contact the registrar's office."
    if "Updated summary:" in text:
        return "The user asked about fees and exams; SILAS answered from policy documents."
    if "Translate" in text:
        return "Habari, hii ni tafsiri."
    return "Echo: " + last[:120]


class StubState:
    def __init__(self):
        self.responder = default_responder
        self.fail_next = 0
        self.fail_status = 503
        self.delay = 0.0
        self.requests: list[dict] = []
        self.lock = threading.Lock()
        self.models = ["stub-chat", "stub-embed"]


def make_handler(state: StubState):
    class H(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *a):
            pass

        def _body(self):
            n = int(self.headers.get("Content-Length") or 0)
            return json.loads(self.rfile.read(n) or b"{}") if n else {}

        def _send(self, code, obj):
            raw = json.dumps(obj).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def _maybe_fail(self):
            with state.lock:
                if state.fail_next > 0:
                    state.fail_next -= 1
                    self._send(state.fail_status, {"error": "injected failure"})
                    return True
            return False

        def _stream_headers(self, ctype="text/event-stream"):
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Transfer-Encoding", "chunked")
            self.end_headers()

        def _chunk(self, data: str):
            b = data.encode()
            self.wfile.write(f"{len(b):x}\r\n".encode() + b + b"\r\n")
            self.wfile.flush()

        def _end(self):
            self.wfile.write(b"0\r\n\r\n")

        @staticmethod
        def _pieces(text):
            return re.findall(r"\S+\s*", text) or [text]

        def do_GET(self):
            with state.lock:
                state.requests.append({"method": "GET", "path": self.path, "headers": {k.lower(): v for k, v in self.headers.items()}})
            if self.path.endswith("/v1/models"):
                return self._send(200, {"data": [{"id": m, "context_length": 8192} for m in state.models]})
            if self.path.endswith("/api/tags"):
                return self._send(200, {"models": [{"name": m, "size": 1000} for m in state.models]})
            if self.path.endswith("/v1beta/models"):
                return self._send(200, {"models": [{"name": f"models/{m}"} for m in state.models]})
            self._send(404, {"error": "not found"})

        def do_POST(self):
            body = self._body()
            with state.lock:
                state.requests.append({"method": "POST", "path": self.path, "body": body, "headers": {k.lower(): v for k, v in self.headers.items()}})
            if state.delay:
                time.sleep(state.delay)
            if self._maybe_fail():
                return
            p = self.path
            if p.endswith("/chat/completions"):
                text = state.responder(body["messages"], body.get("model", ""))
                usage = {"prompt_tokens": sum(len(str(m["content"])) for m in body["messages"]) // 4, "completion_tokens": max(1, len(text) // 4)}
                if body.get("stream"):
                    self._stream_headers()
                    for piece in self._pieces(text):
                        self._chunk("data: " + json.dumps({"choices": [{"delta": {"content": piece}, "finish_reason": None}]}) + "\n\n")
                    self._chunk("data: " + json.dumps({"choices": [{"delta": {}, "finish_reason": "stop"}]}) + "\n\n")
                    self._chunk("data: " + json.dumps({"choices": [], "usage": usage}) + "\n\n")
                    self._chunk("data: [DONE]\n\n")
                    return self._end()
                return self._send(200, {"model": body.get("model"), "choices": [{"message": {"role": "assistant", "content": text}, "finish_reason": "stop"}], "usage": usage})
            if p.endswith("/embeddings"):
                inp = body["input"] if isinstance(body["input"], list) else [body["input"]]
                return self._send(200, {"model": body.get("model"), "data": [{"index": i, "embedding": _EMB.embed_one(t)} for i, t in enumerate(inp)], "usage": {"prompt_tokens": 5}})
            if p.endswith("/api/chat"):
                text = state.responder(body["messages"], body.get("model", ""))
                if body.get("stream"):
                    self._stream_headers("application/x-ndjson")
                    for piece in self._pieces(text):
                        self._chunk(json.dumps({"message": {"content": piece}, "done": False}) + "\n")
                    self._chunk(json.dumps({"done": True, "done_reason": "stop", "prompt_eval_count": 11, "eval_count": 7}) + "\n")
                    return self._end()
                return self._send(200, {"model": body.get("model"), "message": {"role": "assistant", "content": text}, "done": True, "done_reason": "stop", "prompt_eval_count": 11, "eval_count": 7})
            if p.endswith("/api/embed"):
                inp = body["input"] if isinstance(body["input"], list) else [body["input"]]
                return self._send(200, {"embeddings": [_EMB.embed_one(t) for t in inp], "prompt_eval_count": 3})
            if p.endswith("/messages"):
                msgs = ([{"role": "system", "content": body["system"]}] if body.get("system") else []) + body["messages"]
                text = state.responder(msgs, body.get("model", ""))
                if body.get("stream"):
                    self._stream_headers()
                    self._chunk("event: message_start\ndata: " + json.dumps({"type": "message_start", "message": {"usage": {"input_tokens": 9}}}) + "\n\n")
                    for piece in self._pieces(text):
                        self._chunk("event: content_block_delta\ndata: " + json.dumps({"type": "content_block_delta", "delta": {"type": "text_delta", "text": piece}}) + "\n\n")
                    self._chunk("event: message_delta\ndata: " + json.dumps({"type": "message_delta", "delta": {"stop_reason": "end_turn"}, "usage": {"output_tokens": 5}}) + "\n\n")
                    return self._end()
                return self._send(200, {"model": body.get("model"), "content": [{"type": "text", "text": text}], "stop_reason": "end_turn", "usage": {"input_tokens": 9, "output_tokens": 5}})
            if ":generateContent" in p or ":streamGenerateContent" in p:
                msgs = [{"role": "system", "content": body["systemInstruction"]["parts"][0]["text"]}] if body.get("systemInstruction") else []
                for c in body["contents"]:
                    msgs.append({"role": c["role"], "content": "".join(x.get("text", "") for x in c["parts"])})
                text = state.responder(msgs, "")
                usage = {"promptTokenCount": 8, "candidatesTokenCount": 4}
                if ":streamGenerateContent" in p:
                    self._stream_headers()
                    pieces = self._pieces(text)
                    for i, piece in enumerate(pieces):
                        d = {"candidates": [{"content": {"parts": [{"text": piece}]}}]}
                        if i == len(pieces) - 1:
                            d["candidates"][0]["finishReason"] = "STOP"
                            d["usageMetadata"] = usage
                        self._chunk("data: " + json.dumps(d) + "\n\n")
                    return self._end()
                return self._send(200, {"candidates": [{"content": {"parts": [{"text": text}]}, "finishReason": "STOP"}], "usageMetadata": usage})
            if ":batchEmbedContents" in p:
                return self._send(200, {"embeddings": [{"values": _EMB.embed_one(r["content"]["parts"][0]["text"])} for r in body["requests"]]})
            if p.endswith("/generate"):   # custom institutional gateway protocol
                return self._send(200, {"result": {"output": [{"text": state.responder([{"role": "user", "content": body.get("prompt", "")}])}]}, "usage": {"in": 5, "out": 3}})
            self._send(404, {"error": "not found"})
    return H


class StubServer:
    def __init__(self):
        self.state = StubState()
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(self.state))
        self.port = self.httpd.server_address[1]
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)

    @property
    def url(self):
        return f"http://127.0.0.1:{self.port}"

    def __enter__(self):
        self.thread.start()
        return self

    def __exit__(self, *a):
        self.httpd.shutdown()
        self.httpd.server_close()
