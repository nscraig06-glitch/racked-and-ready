---
name: App Storage client compatibility
description: Why the sidecar-based storage client must be verified beyond signed upload creation.
---
Keep the GCS client compatible with Replit's standard sidecar credential configuration rather than replacing that configuration to satisfy a new client transport.

**Why:** GCS v9 began resolving a Google project ID for bucket-scoped operations; the standard sidecar configuration uses an empty project ID. Signed PUT creation succeeded while photo completion failed. The compatible v7 client passed actual private upload, read, and write checks.

**How to apply:** When upgrading storage dependencies, test finalizing and reading a real uploaded object, not only generating a signed URL. Do not infer storage health from environment-variable presence.
