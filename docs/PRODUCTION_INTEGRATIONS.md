# EPSILON production integrations

EPSILON is complete and usable in controlled-synthetic mode without any external account. The integration below is an optional capability upgrade. It does not change the meaning of existing Evidence Artifacts.

This page describes the lab in `apps/lab/`, which has one external integration. The hosted model critic, web search and accounts of the earlier website are not part of it; their code is kept in `archive/website/`.

## Historical daily bars

The lab fetches adjusted daily bars from Massive on the server. Configure it in the deployment environment, never in browser code or a committed `.env` file. `apps/lab/.env.example` lists the same variables.

```bash
MASSIVE_API_KEY=

# Keep false until provider terms, quota and output have been verified
HISTORICAL_DATA_ENABLED=false

# Match the provider plan
MASSIVE_CALLS_PER_MINUTE=5
```

`POST /api/evidence/run` runs a claim on these bars and returns a v3 Evidence Artifact. It answers `503` unless `HISTORICAL_DATA_ENABLED` is exactly `true` and `MASSIVE_API_KEY` is set. It accepts one to five symbols and a range of 30 days to two years, and refuses sealed HVP windows. The limits on calls are in [REQUEST_LIMITS.md](REQUEST_LIMITS.md).

The lab does not redistribute raw bars: there is no public endpoint that returns them. A failed provider request is an error, never a synthetic fallback.

Historical bars are an input source, not an automatic claim of reproducibility. See [Reproduce EPSILON results](REPRODUCIBILITY.md) for what a provider artifact must record.

## Release gate

Before setting `HISTORICAL_DATA_ENABLED=true` on a public deployment:

1. Confirm the provider key is stored only in server-side deployment settings.
2. Confirm the provider's terms permit public use of the results.
3. Verify quota, timeout, rate-limit and failure behavior.
4. Confirm artifacts name the actual data mode and provider.
5. Run `npm run check` and `npm run build` in `apps/lab/`.
6. Check `/status` and `/api/health` on the deployed URL. `/api/health` reports configuration, not a successful fetch.
7. Perform one desktop and one mobile evidence loop through the production domain.
