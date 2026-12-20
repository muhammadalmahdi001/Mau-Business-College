"""MOD007 Hugging Face integration.  Hub-cache management is pure Python and fully tested here with a synthetic cache.
Actual model download / inference needs `huggingface_hub`, `torch`, `transformers`, `sentence-transformers` and the internet: those
tests are class-skipped when the packages are missing and are tracked as BLACK in the register (run them on the GPU/CPU node)."""
import importlib.util
import os
import tempfile
import unittest
from pathlib import Path

from silas.errors import DependencyMissing, NotFound, ValidationError
from silas.models.base import ChatMessage, ChatRequest, ProviderConfig
from silas.models.huggingface import HuggingFaceHubManager, HuggingFaceLocalAdapter
from silas.models.install import bootstrap_huggingface
from tests.helpers import make_app, make_user

HAS = lambda p: importlib.util.find_spec(p) is not None


def fake_cache(root: Path, repo: str, *, weights=True, config=True, revision="abc123"):
    d = root / "hub" / ("models--" + repo.replace("/", "--"))
    snap = d / "snapshots" / revision
    snap.mkdir(parents=True)
    (d / "refs").mkdir()
    (d / "refs" / "main").write_text(revision)
    if config:
        (snap / "config.json").write_text("{}")
    if weights:
        (snap / "model.safetensors").write_bytes(b"0" * 2048)
    return snap


class HubManagerTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        self.hub = HuggingFaceHubManager(self.root)

    def test_cache_inspection_offline(self):
        fake_cache(self.root, "sentence-transformers/all-MiniLM-L6-v2")
        fake_cache(self.root, "org/partial", weights=False)
        self.assertTrue(self.hub.is_cached("sentence-transformers/all-MiniLM-L6-v2"))
        self.assertFalse(self.hub.is_cached("org/partial"))
        self.assertTrue(self.hub.is_cached("org/partial", require_weights=False))
        self.assertFalse(self.hub.is_cached("org/missing"))
        listing = {m["repo_id"]: m for m in self.hub.list_cached()}
        self.assertEqual(listing["sentence-transformers/all-MiniLM-L6-v2"]["size_bytes"], 2048 + 2)
        self.assertFalse(listing["org/partial"]["complete"])
        self.assertGreater(self.hub.disk_usage_bytes(), 2000)

    def test_require_local_gives_actionable_error_and_rejects_path_tricks(self):
        with self.assertRaises(NotFound) as cm:
            self.hub.require_local("org/not-downloaded")
        self.assertIn("download_models.py", cm.exception.message)
        for bad in ("../../etc/passwd", "/abs/path", "a/b/c", "", ".hidden"):
            with self.assertRaises(ValidationError):
                self.hub.repo_path(bad)

    def test_delete_and_revision_resolution(self):
        fake_cache(self.root, "org/m", revision="r1")
        self.assertEqual(self.hub.resolve_snapshot("org/m").name, "r1")
        self.assertIsNone(self.hub.resolve_snapshot("org/m", "nonexistent"))
        self.assertTrue(self.hub.delete("org/m")); self.assertFalse(self.hub.delete("org/m"))

    @unittest.skipIf(HAS("huggingface_hub"), "huggingface_hub installed - this test covers the missing-dependency path")
    def test_download_without_dependency_reports_exact_install_command(self):
        with self.assertRaises(DependencyMissing) as cm:
            self.hub.download("org/m")
        self.assertEqual(cm.exception.detail["package"], "huggingface_hub>=0.24")


class BootstrapTests(unittest.TestCase):
    def test_bootstrap_registers_only_downloaded_models(self):
        root = Path(tempfile.mkdtemp())
        fake_cache(root, "sentence-transformers/all-MiniLM-L6-v2")
        app = make_app(hf_home=str(root), hf_chat_model="Qwen/Qwen2.5-0.5B-Instruct")
        t = app.settings.default_tenant
        out = bootstrap_huggingface(app, t, reranker_models=[])
        self.assertEqual(len(out["registered"]), 1)
        self.assertEqual(out["skipped"], [{"repo": "Qwen/Qwen2.5-0.5B-Instruct", "reason": "not downloaded"}])
        m = app.model_registry.list_models(t)[0]
        self.assertEqual((m["task"], m["capabilities"]), ("embedding", ["embeddings"]))
        again = bootstrap_huggingface(app, t, reranker_models=[])
        self.assertEqual(again["registered"], [])       # idempotent
        fake_cache(root, "Qwen/Qwen2.5-0.5B-Instruct")
        third = bootstrap_huggingface(app, t, reranker_models=[])
        self.assertEqual(len(third["registered"]), 1)
        prov = app.model_registry.get_provider(out["provider_id"])
        self.assertEqual((prov["kind"], prov["data_policy"]), ("huggingface_local", "local_only"))


class LocalAdapterDependencyBehaviour(unittest.TestCase):
    @unittest.skipIf(HAS("torch") and HAS("transformers"), "ML stack installed")
    def test_missing_ml_stack_is_reported_not_crashed(self):
        root = Path(tempfile.mkdtemp()); fake_cache(root, "org/chat")
        ad = HuggingFaceLocalAdapter(ProviderConfig("hf", "huggingface_local", options={"hf_home": str(root)}))
        h = ad.health()
        self.assertEqual(h["status"], "unhealthy"); self.assertIn("torch", h["error"])
        with self.assertRaises(DependencyMissing):
            ad.chat(ChatRequest([ChatMessage("user", "hi")], model="org/chat"))
        self.assertEqual(ad.list_models()[0]["name"], "org/chat")

    def test_router_skips_unloadable_hf_model_and_reports_no_model(self):
        from silas.errors import NoModelAvailable
        root = Path(tempfile.mkdtemp()); fake_cache(root, "org/chat")
        app = make_app(hf_home=str(root), hf_chat_model="org/chat")
        bootstrap_huggingface(app, app.settings.default_tenant, embedding_models=[], reranker_models=[])
        if HAS("torch") and HAS("transformers"):
            self.skipTest("ML stack installed; fake weights would fail differently")
        with self.assertRaises(NoModelAvailable):
            app.models.chat(make_user(app), [ChatMessage("user", "hello")])


@unittest.skipUnless(HAS("torch") and HAS("transformers") and HAS("sentence_transformers") and os.environ.get("SILAS_HF_LIVE_TESTS") == "1",
                     "BLACK: needs torch/transformers/sentence-transformers, downloaded models and SILAS_HF_LIVE_TESTS=1")
class LiveHuggingFaceTests(unittest.TestCase):
    """Run on the model node after `python scripts/download_models.py`:  SILAS_HF_LIVE_TESTS=1 python -m unittest tests.test_huggingface"""

    def setUp(self):
        self.hub = HuggingFaceHubManager()
        self.cfg = ProviderConfig("hf-live", "huggingface_local", options={"device": os.environ.get("SILAS_HF_DEVICE", "auto")})
        self.ad = HuggingFaceLocalAdapter(self.cfg)

    def test_embeddings_are_normalised_and_similar_texts_are_closer(self):
        repo = os.environ.get("SILAS_HF_EMBEDDING_MODEL", "sentence-transformers/all-MiniLM-L6-v2")
        r = self.ad.embed(["tuition fee payment deadline", "when must school fees be paid", "football match results"], repo)
        dot = lambda a, b: sum(x * y for x, y in zip(a, b))
        self.assertAlmostEqual(dot(r.vectors[0], r.vectors[0]), 1.0, places=3)
        self.assertGreater(dot(r.vectors[0], r.vectors[1]), dot(r.vectors[0], r.vectors[2]))

    def test_chat_and_streaming(self):
        repo = os.environ["SILAS_HF_CHAT_MODEL"]
        req = ChatRequest([ChatMessage("user", "Say hello in one short sentence.")], model=repo, max_tokens=24, temperature=0.0)
        self.assertTrue(self.ad.chat(req).text.strip())
        self.assertTrue("".join(c.delta for c in self.ad.stream(req)).strip())

    def test_reranker_orders_relevant_first(self):
        scores = self.ad.rerank("what is the pass mark", ["The pass mark is 50 percent.", "The cafeteria opens at 7am."])
        self.assertGreater(scores[0], scores[1])


if __name__ == "__main__":
    unittest.main()
