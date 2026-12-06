# Offline server candidate for PR #11

The three interactive login routes share a strict policy reader. It requires a unique settings row with an explicit boolean and a valid role list. A current approved regional exemption and an explicitly disabled policy retain their usual response. An unavailable or malformed policy yields HTTP 503 with a false operation flag and the reason `otp_policy_unavailable`. The UI can retry. The verified-device check also requires an attributable current record and a successful audit. Device and audit outages return `otp_verifier_unavailable`. Its responses carry `private, no-store`.

The existing send and verify routes use the same authenticated profile and policy before they can create or consume a challenge. Ordinary manual requests still use the established delivery and verification flow. The dry-run response labels the skipped delivery, and its log omits codes. Administrative settings, office assignments and finance policy have their existing implementations.

## Verification

From this directory run `python -B -m unittest -v test_candidate.py` with FastAPI, requests, and a compatible test client in the local environment. Eleven groups exercised the registered routes in process. They covered legitimate exemption, explicit disable, required challenge, missing or malformed policy across all three operations, retry after recovery, active or expired devices, audit/read outages, manual send/verify, and approval checks. Synthetic fixture transport handled all reads, tracked writes, and simulated the mail acknowledgement.

A separate joint test, `python -B test_joint.py`, connects the reviewed React OTP service and routed layout to the registered FastAPI candidate through a private in-process transport adapter. Set `PW_TEST_NODE_MODULES` to the established frontend test dependency directory. It verified ordinary access, service outage and retry, and the complete manual challenge sequence against actual handler responses.

The preserved production reconstruction template represents a 36,700-byte historical capture. Three protected configuration slots reproduced its exact recorded SHA-256. Rendering before or after the scoped source change gave identical candidate bytes. The verifier checks both input and output hashes plus the companion helper. [Pinned hashes](source-receipt.json)

For offline package inspection, run `python -B prepare.py <original-module-or-template> <new-private-output-directory>`. Keep configured artifacts in the authorized private recovery workspace. The two output modules belong together. The original recovery archive stays available for rollback.

## Release status

This is a draft for independent review. The captured server source has not been compared with the current running production process in this task. The exact frozen frontend still requires validation of all seven changed UI and service surfaces, a complete manifest, and a full tested rollback. Production activation requires the owner’s separate approval.
