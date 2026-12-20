# Testing

```bash
python -m unittest discover -s tests -t . -v      # or: bash scripts/run_tests.sh   (also runs the register audit)
python scripts/verify_register.py                  # register ↔ code ↔ tests consistency
```
* Standard library `unittest`; no network. `tests/fixtures/stub_servers.py` is a **test double** speaking the OpenAI/Ollama/Anthropic/Gemini wire protocols so adapters, routing, failover and streaming run in CI. It is not AI and is never imported by product code.
* `tests/fixtures/office.py` builds genuine DOCX/XLSX/PPTX/PDF bytes for extractor tests.
* Skipped tests are gated on packages we cannot install offline (ML stack, OCR). Run them on the target node: `SILAS_HF_LIVE_TESTS=1 python -m unittest tests.test_huggingface -v`.
* Postgres/pgvector/Redis/Docker are verified with the checklists in `register/BLACK_REGISTER.md`.
* Test names contain feature codes; `verify_register.py` fails when a GREEN/YELLOW feature has no referencing test.
