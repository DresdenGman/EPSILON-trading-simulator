# Request limits

The lab in `apps/lab/` has five request limits. Three count requests in the memory of one runtime instance. Two are budgets shared by all instances through D1.

| Limit | Endpoint | Limit and window | Per client or global | Where the count is stored | When it is exceeded | When the store is unavailable |
|---|---|---|---|---|---|---|
| `evidence-run` | `POST /api/evidence/run` | 6 requests in 60 seconds | Per client, per instance | In memory | `429` with `Retry-After` and "Provider evidence limit reached. Try again shortly." | Does not apply |
| `evidence-publish` | `POST /api/evidence` | 10 requests in 60 seconds | Per client, per instance | In memory | `429` with `Retry-After` and "Publishing limit reached. Try again shortly." | Does not apply |
| `impact-events` | `POST /api/impact/events` | 12 requests in 60 seconds | Per client, per instance | In memory | `429` with `Retry-After` and "Measurement limit reached." | Does not apply |
| Provider budget | `POST /api/evidence/run` | `MASSIVE_CALLS_PER_MINUTE` symbols in a UTC minute. The default is 5, and the value is kept between 1 and 500. | Global | D1, table `provider_rate_windows` | `429` with `Retry-After: 60` and "The shared provider budget is busy. Try again after the next minute, or use synthetic data." | Fails closed: the provider is not called and the caller gets an error, normally `500` with "Provider evidence could not be completed." |
| Impact budget | `POST /api/impact/events` | 120 events in a UTC minute | Global | D1, table `impact_rate_windows` | `429` with `Retry-After: 60` and "Measurement is busy." | Fails closed: no event is stored and the caller gets `503` with `{"recorded":false}` |

A 60-second window starts with the first request of a client. For these limits, `Retry-After` is the number of whole seconds left in that window, at least 1.

The provider budget counts only symbols that the instance does not already have in its cache. A run whose symbols are all cached uses none of it.

## What each limit protects

| Limit | Protects | Code |
|---|---|---|
| `evidence-run` | The provider run, before the request body is read | `apps/lab/app/api/evidence/run/route.ts`, `apps/lab/lib/rate-limit.ts` |
| `evidence-publish` | Artifact verification and D1 writes | `apps/lab/app/api/evidence/route.ts`, `apps/lab/lib/rate-limit.ts` |
| `impact-events` | Usage events, before the request body is read | `apps/lab/app/api/impact/events/route.ts`, `apps/lab/lib/rate-limit.ts` |
| Provider budget | The call allowance of the market-data provider, shared by all callers | `apps/lab/lib/provider-budget.ts` |
| Impact budget | D1 writes of usage events, shared by all callers | `apps/lab/lib/impact.ts` |

## Client key

The in-memory limits identify a client by the `cf-connecting-ip` header, cut to 64 characters. The IP address is used as an in-memory key only and is not written to D1.

## Known gaps

- In-memory counts are per runtime instance. They are not shared, and a new instance starts at zero.
- Requests without `cf-connecting-ip` share the key `anonymous`.
- Above 1,000 keys in one limit, expired entries are removed first. If there are still too many, the oldest entries are removed even if they are still active, so those clients start again at zero.
- `evidence-publish` has no shared limit.
- GET routes have no limit.

## Open decisions

- **Client key:** how to identify a client, including requests without `cf-connecting-ip`.
- **Fail open or fail closed:** whether a request goes through when the store of its limit is unavailable.
