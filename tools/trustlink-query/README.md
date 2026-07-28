# trustlink-query

A lightweight read-only CLI for querying a live TrustLink contract deployment.
**No secret key required** — every command runs a read-only simulation against
the configured RPC endpoint.

Intended for developers and integrators who need quick answers during development
("does this address have a valid KYC_PASSED claim?") without writing a script.

---

## Setup

```bash
cd tools/trustlink-query
npm install
cp .env.example .env
# Edit .env — set TRUSTLINK_CONTRACT_ID at minimum
```

### `.env` variables

| Variable | Required | Default | Description |
|---|---|---|---|
| `TRUSTLINK_CONTRACT_ID` | **yes** | — | Deployed contract address (`C...`) |
| `NETWORK` | no | `testnet` | `testnet` \| `mainnet` \| `local` |
| `RPC_URL` | no | auto from `NETWORK` | Override the Soroban RPC URL |
| `NETWORK_PASSPHRASE` | no | auto from `NETWORK` | Override the network passphrase |

---

## Commands

### `check-claim` — the most common query

Does an address hold a valid claim of a given type?

```bash
node trustlink-query.mjs check-claim GABC...xyz KYC_PASSED
```

```
🔍  Checking claim…
    Subject    : GABC...xyz
    Claim type : KYC_PASSED
    Contract   : C...
    Network    : testnet

✅  GABC...xyz
    HAS a valid "KYC_PASSED" claim.
```

---

### `get-attestation <id>`

Fetch and display a full attestation record.

```bash
node trustlink-query.mjs get-attestation att_abc123
```

---

### `get-attestation-status <id>`

Quick status check — `Valid`, `Expired`, or `Revoked`.

```bash
node trustlink-query.mjs get-attestation-status att_abc123
```

---

### `list-attestations <subject>`

Paginated list of all attestations held by a subject.

```bash
node trustlink-query.mjs list-attestations GABC...xyz
node trustlink-query.mjs list-attestations GABC...xyz --page 1 --limit 5
```

---

### `has-any-claim <subject> <type1,type2,...>`

OR-logic: true if the subject holds **at least one** of the listed claims.

```bash
node trustlink-query.mjs has-any-claim GABC...xyz KYC_PASSED,AML_CLEARED
```

---

### `has-all-claims <subject> <type1,type2,...>`

AND-logic: true only if the subject holds **every** listed claim.

```bash
node trustlink-query.mjs has-all-claims GABC...xyz KYC_PASSED,ACCREDITED_INVESTOR
```

---

### `whoami`

Print the contract admin, version, and pause state.

```bash
node trustlink-query.mjs whoami
```

---

### `get-stats`

Contract-wide statistics: total attestations, revocations, and active issuers.

```bash
node trustlink-query.mjs get-stats
```

---

### `is-issuer <address>`

Check whether an address is a registered issuer.

```bash
node trustlink-query.mjs is-issuer GISSUER...xyz
```

---

### `list-issuers`

List registered issuer addresses (paginated).

```bash
node trustlink-query.mjs list-issuers
node trustlink-query.mjs list-issuers --page 0 --limit 5
```

---

### `list-claim-types`

List registered claim types and their descriptions.

```bash
node trustlink-query.mjs list-claim-types
```

---

## Global flags

| Flag | Description |
|---|---|
| `--page <n>` | Zero-based page number for paginated commands (default: 0) |
| `--limit <n>` | Page size for paginated commands (default: 10 or 20) |
| `--help` / `-h` | Print the help screen |

---

## Why a separate tool from issuer-cli?

`examples/issuer-cli` is scoped to **issuer write operations** (create/revoke/
bulk-create/templates) and requires an `ISSUER_SECRET`. `trustlink-query` covers
the **read side** — it is safe to run in CI, share with colleagues, or use on any
machine without exposing private keys.

---

## Requirements

- Node.js ≥ 18
- `npm install` (installs `@stellar/stellar-sdk`)
- A deployed TrustLink contract ID
