---
description: "Use for TypeScript, Effect UI, Weft and data loading in the NATS Manager frontend."
applyTo: "src/NatsManager.Frontend/**"
---
# Frontend

- Keep domain pages in `src/features/` and reusable components in `src/shared/`. Use the Effect UI page and action types in `src/model.ts` and the Weft setup in `src/night.theme.ts`.
- Use the existing controls in `src/controls.ts` and confirmation handling in `src/shared/confirmation.ts`. Preserve keyboard access, loading and error states, and explicit confirmation for destructive operations.
- Use `ROLES` from `src/features/auth/roles.ts` and the permission helpers in `src/model.ts`. Keep operator actions scoped to the selected environment.
- Read through `get<T>(url)`. Build environment paths with `envApi()` and encode resource identifiers. The full URL identifies a cached read.
- Send writes through `save` and the shared `apiClient` in `src/api/client.ts`. Successful writes invalidate cached reads. Keep the scope checks that prevent late responses from updating a different environment.
- Keep TypeScript strict, use type-only imports for types and narrow unknown values. Use two spaces for indentation.
