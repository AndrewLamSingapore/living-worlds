# Shared task feedback

This application consumes generated UI files from ORQEVIA. The canonical source
is `clients/pwa/feedback/` in AndrewLamSingapore/orqevia. The local SOURCE.json
records the exact source commit and file digests. Do not maintain a local fork.
Update and test the canonical source, commit it, regenerate with
`scripts/sync_task_feedback.py`, then run `npm run check:feedback` and this
application's existing checks. The verifier detects drift; it does not certify
runtime health or independently authenticate the source pin.

The owning application retains its execution, permissions, storage and domain
results. The UI does not replay actions, infer that work was saved, manufacture
percentages or turn partial output into successful completion. Web styles are
scoped and mobile reflow is supported; the native adapter uses native controls.
Physical devices and actual deployments require separate verification.
