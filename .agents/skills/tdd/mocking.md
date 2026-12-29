# When to Mock

Mock at **system boundaries** only:

- External APIs (payment, email, etc.)
- Databases (sometimes - prefer test DB)
- Time/randomness
- File system (sometimes)

Don't mock:

- Your own classes/modules
- Internal collaborators
- Anything you control

<!-- Maltor customization: language-agnostic real local boundary rule -->
## Prefer Real Local Ephemeral Boundaries

Whenever a boundary runs fast, deterministically, and offline on the local machine, exercise a **real ephemeral instance** instead of a mock:

- **Embedded databases**: real temporary/in-memory database instances with real migrations.
- **Local network transports**: real HTTP/RPC/WebSocket servers bound to `127.0.0.1` on ephemeral port `0`.
- **Filesystem & VCS**: real OS temporary directories and temporary local Git repositories.
- **Subprocess protocols**: deterministic fake protocol executables speaking real stdio/socket wire frames.
- **End-to-end tests**: real frontend talking to real local backend (never network-mocking interceptors in E2E).

Reserve mocks/fakes strictly for external third-party networks, wall-clock timers/backoff, randomness/IDs, and OS error conditions (such as `EACCES` or disk-full) that cannot be triggered reliably on a real filesystem.
<!-- End Maltor customization -->

## Designing for Mockability

At system boundaries, design interfaces that are easy to mock:

**1. Use dependency injection**

Pass external dependencies in rather than creating them internally:

```typescript
// Easy to mock
function processPayment(order, paymentClient) {
  return paymentClient.charge(order.total);
}

// Hard to mock
function processPayment(order) {
  const client = new StripeClient(process.env.STRIPE_KEY);
  return client.charge(order.total);
}
```

**2. Prefer SDK-style interfaces over generic fetchers**

Create specific functions for each external operation instead of one generic function with conditional logic:

```typescript
// GOOD: Each function is independently mockable
const api = {
  getUser: (id) => fetch(`/users/${id}`),
  getOrders: (userId) => fetch(`/users/${userId}/orders`),
  createOrder: (data) => fetch("/orders", { method: "POST", body: data }),
};

// BAD: Mocking requires conditional logic inside the mock
const api = {
  fetch: (endpoint, options) => fetch(endpoint, options),
};
```

The SDK approach means:

- Each mock returns one specific shape
- No conditional logic in test setup
- Easier to see which endpoints a test exercises
- Type safety per endpoint
