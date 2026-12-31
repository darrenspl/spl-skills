# config/

Runtime configuration that is NOT secret and IS checked into git.

Examples: feature flag defaults, seed data, environment-specific non-secret
endpoints, prompt templates, rate limit tables.

Anything with a credential in it belongs in `.env` instead, which is ignored
by git. If you are unsure which applies: if leaking the file would matter, it
is a secret.
