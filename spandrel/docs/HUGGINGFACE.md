# Hugging Face models in SILAS

**SILAS downloads and runs Hugging Face models.** Code path: `silas/models/huggingface.py`.

| Need | Default (`models.manifest.json`) | Runs via |
|---|---|---|
| Embeddings (semantic search) | `sentence-transformers/all-MiniLM-L6-v2` (multilingual: `BAAI/bge-m3`) | `HuggingFaceLocalAdapter.embed` |
| Reranking | `cross-encoder/ms-marco-MiniLM-L-6-v2` | `HuggingFaceLocalAdapter.rerank` |
| Chat | `Qwen/Qwen2.5-1.5B-Instruct` (CPU-friendly); 7–8B instruct models on a GPU | `HuggingFaceLocalAdapter.chat/stream` |

## Download once, run offline
```bash
pip install -r requirements-hf.txt
export SILAS_HF_HOME=/models/hf SILAS_HF_TOKEN=...   # token only for gated repos (Llama, Mistral)
python scripts/download_models.py --register          # downloads + registers only complete models
export HF_HUB_OFFLINE=1                               # from now on nothing is fetched at serving time
```
* Repo ids are validated (no path tricks); loading uses `local_files_only=True` and `trust_remote_code=False` (opt-in per provider option).
* `bootstrap_huggingface` registers a model **only if it is fully present in the cache**, so a half-installed node never advertises a model it cannot load.
* Options on the provider: `device` (auto|cpu|cuda|mps), `dtype`, `load_in_4bit`, `batch_size`, `document_prefix` (e5/bge prefixes).
* Loaded models are cached in-process (LRU of 2) so requests do not reload weights.
* Prompting follows each family's template (`models/prompts.py`): system-role folding for Gemma/Mistral, stop tokens, JSON instructions. **Validate each model you adopt** with `POST /models/<id>/integration-test` and `/benchmark` — until then these features are YELLOW/BLACK in the register.
* Hosted alternative: provider kind `huggingface` (router/Inference Endpoints/TGI, OpenAI-compatible). Local servers: `ollama`, `vllm`.
* Data policy: local HF models are `local_only` — they may receive restricted student data. Hosted HF is `external` and is blocked for confidential data by default.

## Sizing guide
1.5B model ≈ 3–6 GB RAM (CPU, ~3–8 tok/s); 7–8B ≈ 16 GB fp16 or ~6 GB with `load_in_4bit` on a GPU. Embedding + reranker models together < 300 MB.

## Live tests (BLK-HF-INFERENCE)
`SILAS_HF_LIVE_TESTS=1 SILAS_HF_CHAT_MODEL=<repo> python -m unittest tests.test_huggingface -v`


## ANA (batch 4)

ANA uses Hugging Face models sparingly and never for computation (see `docs/ANA_MODULE.md`, "How a model is allowed to help").

| Purpose | Model | How to get it |
|---|---|---|
| Question planning, explanation wording, report-summary wording, column descriptions | the chat model in `models.manifest.json -> chat` (default `Qwen/Qwen2.5-1.5B-Instruct`; `Qwen/Qwen2.5-7B-Instruct` on an 8 GB GPU) | `python scripts/download_models.py --only chat` |
| Optional forecaster (ANA014) | `amazon/chronos-t5-small` (larger: `-base`, `-large`) | `pip install chronos-forecasting torch` then `python scripts/download_models.py --only ana_timeseries` |

Run with `HF_HUB_OFFLINE=1` after downloading. Check `GET /api/v1/ana/status` and `GET /api/v1/ana/forecast/models` to see what is available on a node. Task names seen by the model: `nlq-plan`, `explain`, `report-summary`, `column-descriptions`.
