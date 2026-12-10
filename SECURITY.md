# Security policy

## Scope

Public application source and deterministic practice examples on `main`. Hosted campaigns and private accounts are out of public testing scope. This policy does not assert production security certification or a support SLA.

## Responsible testing

Use disposable accounts and databases for authentication, campaign isolation, authorization and recovery tests. Do not access or alter another player's state. Do not perform denial-of-service testing, credential attacks, bulk data collection or destructive actions. Keep tokens, passwords, personal information and private records out of reports, issues, commits and screenshots.

## Reporting a vulnerability

Use GitHub's private vulnerability reporting feature if enabled. Otherwise, use the [portfolio contact pathway](https://authority-engine-app.vercel.app/contact) to request a private reporting channel; do not submit exploit details or secrets through the public contact form or public issues. Provide the affected revision, a minimal safe reproduction with synthetic data, impact and suggested mitigation after a private channel is agreed. Do not publish sensitive details before coordination.

## Verification

Review findings against the exact affected revision. Separate source review, isolated test results, deployment acceptance and independent security assessment. A passing build is not a security certification.
