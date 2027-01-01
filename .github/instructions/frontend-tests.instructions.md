---
description: "Use for frontend tests with Vitest and jsdom."
applyTo: "src/NatsManager.Frontend/src/**/*.test.ts"
---
# Frontend tests

- Use Vitest and jsdom. Name tests `*.test.ts`. Run `npm test`, `npm run lint` and `npm run build` from `src/NatsManager.Frontend`.
- Follow `src/screens.test.ts` for rendered Effect UI flows. Set up the document and stub the API before importing the application. Exercise controls through the DOM and assert visible behavior.
- Follow `src/workspace.test.ts` for routing, environment changes, request races and role checks. Reset shared state and restore mocks between tests.
- Keep tests independent of running NATS servers and external identity providers. Use the integration suite for real NATS adapters.
