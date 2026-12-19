# File Preservation Report

Checked 2026-11-08T08:53:49.585Z by `node deployment/scripts/verify-preservation.mjs` against SHA-256 manifests taken from the two uploaded archives (`SHA256_MANIFEST_VBL_ORIGINAL.txt`, `SHA256_MANIFEST_VTL_ORIGINAL.txt`; archive hashes in `SHA256_ORIGINAL_ARCHIVES.txt`).

| Subsystem | Original files | Preserved files | Byte-identical | Missing | Modified | Extra files inside the subsystem |
|---|---|---|---|---|---|---|
| VBL (`vbl/`, from virtual-business-lab-batch57.zip) | 307 | 307 | 307 | 0 | 0 | 0 |
| VTL (`vtl/`, from vtl-batch6.zip) | 535 | 535 | 535 | 0 | 0 | 0 |

**Result: every original file present and byte-identical.**

* Relocation: the contents of each archive were placed at `vbl/` and `vtl/` with their internal structure unchanged (`vbl/backend/vbl/...`, `vtl/core|services|web|tests|docs|scripts`). Both original `README.md` files stay where they were (`vbl/README.md`, `vtl/README.md`). The target-architecture folders `vbl/backend`, `registry`, `contracts`, `samples`, `tools`, `docs` and the feature registries `vbl/feature_registry.csv|json`, `vbl/FEATURE_MATRIX.md`, `vtl/VTL_FEATURE_REGISTER.csv|html|xlsx`, `vtl/package.json` are exactly where the brief placed them.
* **Necessary compatibility modifications to original files: none.** Every integration need was met by configuration (`VTL_BASE_PATH`, `VTL_PORTAL_*`, `VBL_TRUST_PROXY`), the gateway, or new files outside `vbl/` and `vtl/`.
* Files removed: none. Files renamed: none. Feature codes changed: none (see `MASTER_FEATURE_CATALOGUE.csv`: 674 VBL + 402 VTL original codes plus 111 new INT codes, no duplicates).
* Generated root files (new, outside both subsystems): `README.md`, `package.json`, `docker-compose.yml`, `.env.example`, `.gitignore`, `integration/`, `shared/`, `launcher/`, `deployment/`, `tests/`, `documentation/`.
* The original test suites were executed *inside* the integrated tree and the check above was run afterwards: no test run altered either subsystem.
