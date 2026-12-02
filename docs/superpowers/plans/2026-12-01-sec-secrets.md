# SEC-SECRETS Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans or superpowers:subagent-driven-development. Steps use checkbox syntax.

**Goal:** Implement and verify Section 4.2.3 for Campus Event Hub.

**Architecture:** Extend Laravel HTTP middleware and exception hooks, filter Monolog records before serialization and add structured audit at security decision points. Keep production API builds separate from demo modules.

**Tech Stack:** Laravel 13, Monolog 3, MySQL 8.4, Vite 6, Vitest, Gitleaks 8.30.1.

**Spec:** docs/superpowers/specs/2026-12-01-sec-secrets-design.md

## Global Constraints

Use the existing security/ceh-sec-secrets worktree and ceh_sec_secrets_qa MySQL ceh_test. Preserve API contracts, auth controls, signatures issued with valid keys, and deployed Kiosk sessions. Test with synthetic values. Never change production credentials, deployment settings, or database schema.

## Review Focus

Early HTTP responses and exception reporting must preserve correlation. Monolog stack assembly and placeholder processors must not expose raw values. Audit failures and transaction rollback must not produce false successes. Production build verification must inspect every output file. Historical scanner findings require individual classification.

### 1. Trace IDs and safe HTTP responses

- [x] Write and run RED tests in RequestTraceabilityTest and SafeErrorHandlingTest for UUID consistency, existing statuses and headers, preflight and Sanctum, SQL, direct 5xx and production debug.
- [x] Add AssignRequestId global middleware and response finalization. Have BusinessException read the request attribute. Preserve custom validation/render callbacks, add safe fallback in bootstrap/app.php and expose X-Request-Id in CORS.
- [x] Run the new feature tests, followed by the existing Security, auth and step-up tests.

### 2. Sensitive data redaction

- [x] Write and run RED tests in SensitiveDataRedactionTest for formatted output through single, stack and direct channels. Assert security keys, bearer, cookies, query tokens, SQL, exceptions, interpolation, multiline context and nested-depth behavior.
- [x] Add processor, tap and config integration before placeholder replacement. Replace raw exception messages at producer sites with controlled throwable metadata. Cover Laravel emergency fallback separately.
- [x] Run formatter-level tests and feature test for default exception reporting.

### 3. Security audit logging

- [x] Write and run RED tests for successful and rejected login, lockout, denied access, step-up, reset commit/rollback and audit sink failure.
- [x] Add SecurityAuditLog and a daily structured channel. Record allowlisted events in AuthController, StepUpAuthController, authorization handling and AdminUserController at completion points. Reuse the trace ID.
- [x] Run focused security, password lifecycle and authorization regression tests.

### 4. Server secrets and PR scan

- [x] Write and run RED tests for missing/invalid HMAC key and byte-for-byte compatible signatures. Verify dotenv ignore patterns, explicit sample exceptions and scanner behavior with synthetic and placeholder inputs.
- [x] Validate config keys without fallback. Configure pinned PR scanner and document each of the 10 history findings individually. Leave Botkeep workflows untouched.
- [x] Run HMAC, feedback/certificate, kiosk and detection checks.

### 5. Frontend API/demo separation

- [x] Write and run RED build assertions and Admin workflow tests. Server regression verifies the supplied password and forced first-login change.
- [x] Exclude demo modules in API build and keep explicitly configured demo build. Remove the Admin hardcoded password and require user input when creating, with safe form state.
- [x] Run both builds in temporary output paths, scan every API artifact and run all frontend checks.

### 6. Review, evidence and GitHub

- [x] Review full diff independently and verify fixes. Run Composer, Pint, full backend and frontend, Git checks, API artifact scan and Gitleaks.
- [x] Create both requested reports with source lines, security matrix, five diagrams, sample evidence, findings, rollout and contribution table.
- [x] Review the staged paths and record source and evidence in local commits.
- [ ] Push the named branch and open a PR into main when remote credentials and access permit it.
