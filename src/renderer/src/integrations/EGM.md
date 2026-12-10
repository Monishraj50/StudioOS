# integrations

## Overview
Top-level integrations client: a single typed facade (`integrationsClient`) that the UI uses to list/save/test third-party integration records, backed by either the real `window.cth` bridge or an in-memory mock.

## Interface
- `IntegrationRecordView`, `TestResult`, `SaveResult`, `IntegrationsClient`, `integrationsClient`, `slugify(label)` [registryClient.ts]

## Invariants
- A secret value flows one way — into `save()`'s `setSecret` call and onward to the encrypted store — and is never read back; `list()` redacts `secretRef` to a `hasSecret: boolean` (explicit SECURITY INVARIANT comment) [registryClient.ts]
- `mockClient.test` fails with `'unknown integration'` if the record is not found, `'integration is disabled'` if `!enabled`, and status 503 `'no secret set'` if the auth type needs a secret and none is set [registryClient.ts:mockClient.test]
- `redact()` strips `secretRef`, computing `hasSecret` from mock-secret membership [registryClient.ts:redact]

## Side Effects
- `window.cth` bridge IPC calls (`integrationsSave`/`integrationsUpsert`/`integrationsSetSecret`) when a live bridge is present [registryClient.ts:integrationsClient.save]
- `mockClient.save`/`remove` mutate module-level `mockRecords`/`mockSecret` in memory [registryClient.ts]

## Verification
- Run: `npm run test:focused`
