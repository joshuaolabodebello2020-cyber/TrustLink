#!/usr/bin/env node
/**
 * trustlink-query — read-only CLI for TrustLink contract queries.
 *
 * No secret key required. All commands simulate read-only contract calls
 * against a configurable RPC endpoint and contract ID.
 *
 * Usage:
 *   trustlink-query check-claim  <subject> <claim_type>
 *   trustlink-query get-attestation <attestation_id>
 *   trustlink-query list-attestations <subject> [--page <n>] [--limit <n>]
 *   trustlink-query get-stats
 *   trustlink-query whoami
 *   trustlink-query is-issuer <address>
 *   trustlink-query list-claim-types [--page <n>] [--limit <n>]
 *   trustlink-query get-attestation-status <attestation_id>
 *   trustlink-query list-issuers [--page <n>] [--limit <n>]
 *   trustlink-query has-any-claim <subject> <claim_type1,claim_type2,...>
 *   trustlink-query has-all-claims <subject> <claim_type1,claim_type2,...>
 */

import {
  Account,
  Contract,
  Networks,
  SorobanRpc,
  TransactionBuilder,
  Keypair,
  nativeToScVal,
  scValToNative,
  Address,
  BASE_FEE,
} from "@stellar/stellar-sdk";

// ---------------------------------------------------------------------------
// Configuration (env vars with sensible defaults)
// ---------------------------------------------------------------------------

const NETWORK_PRESETS = {
  testnet: {
    rpcUrl: "https://soroban-testnet.stellar.org",
    passphrase: Networks.TESTNET,
  },
  mainnet: {
    rpcUrl: "https://mainnet.stellar.validationcloud.io/v1/XCSmR1nSS3we7PCXV4oMiA",
    passphrase: Networks.PUBLIC,
  },
  local: {
    rpcUrl: "http://localhost:8000/soroban/rpc",
    passphrase: Networks.STANDALONE,
  },
};

const networkName = (process.env.NETWORK || "testnet").toLowerCase();
const preset = NETWORK_PRESETS[networkName] ?? NETWORK_PRESETS.testnet;

const config = {
  rpcUrl: process.env.RPC_URL || preset.rpcUrl,
  networkPassphrase: process.env.NETWORK_PASSPHRASE || preset.passphrase,
  contractId: process.env.TRUSTLINK_CONTRACT_ID || "",
};

// Dummy source account used for all read simulations — no signing needed.
const DUMMY_SOURCE = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function requireContractId() {
  if (!config.contractId) {
    die("TRUSTLINK_CONTRACT_ID is not set. Export it or add it to .env");
  }
}

function die(msg) {
  console.error(`\n✗ Error: ${msg}\n`);
  process.exit(1);
}

function getFlag(args, flag, defaultValue = null) {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : defaultValue;
}

/**
 * Simulate a read-only contract call and return the decoded native value.
 * Uses a static dummy source account — no keypair or funds required.
 */
async function simulate(method, ...scArgs) {
  requireContractId();
  const server = new SorobanRpc.Server(config.rpcUrl);
  const contract = new Contract(config.contractId);
  const account = new Account(DUMMY_SOURCE, "0");

  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: config.networkPassphrase,
  })
    .addOperation(contract.call(method, ...scArgs))
    .setTimeout(30)
    .build();

  const result = await server.simulateTransaction(tx);

  if (SorobanRpc.Api.isSimulationError(result)) {
    throw new Error(`Contract error: ${result.error}`);
  }

  const retval = result.result?.retval;
  if (!retval) return null;
  return scValToNative(retval);
}

function scAddr(address) {
  return Address.fromString(address).toScVal();
}

function scStr(value) {
  return nativeToScVal(value, { type: "string" });
}

function scU32(value) {
  return nativeToScVal(value, { type: "u32" });
}

function scStrVec(values) {
  return nativeToScVal(values, { type: "array" });
}

function formatTimestamp(ts) {
  if (!ts) return "none";
  const n = typeof ts === "bigint" ? Number(ts) : ts;
  return new Date(n * 1000).toISOString();
}

function printJson(obj) {
  console.log(JSON.stringify(obj, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2));
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

/**
 * check-claim <subject> <claim_type>
 * Returns whether the subject currently holds a valid attestation of that type.
 */
async function cmdCheckClaim(args) {
  const subject = args[0];
  const claimType = args[1];
  if (!subject || !claimType) {
    die("Usage: trustlink-query check-claim <subject> <claim_type>\n  Example: trustlink-query check-claim GABC... KYC_PASSED");
  }

  console.log(`\n🔍  Checking claim…`);
  console.log(`    Subject    : ${subject}`);
  console.log(`    Claim type : ${claimType}`);
  console.log(`    Contract   : ${config.contractId}`);
  console.log(`    Network    : ${networkName}\n`);

  const valid = await simulate("has_valid_claim", scAddr(subject), scStr(claimType));

  if (valid) {
    console.log(`✅  ${subject}\n    HAS a valid "${claimType}" claim.\n`);
  } else {
    console.log(`❌  ${subject}\n    does NOT have a valid "${claimType}" claim.\n`);
  }
  return valid;
}

/**
 * get-attestation <attestation_id>
 * Fetches and pretty-prints a full attestation record.
 */
async function cmdGetAttestation(args) {
  const id = args[0];
  if (!id) {
    die("Usage: trustlink-query get-attestation <attestation_id>");
  }

  console.log(`\n📄  Fetching attestation ${id}…\n`);

  const att = await simulate("get_attestation", scStr(id));
  if (!att) die("Attestation not found.");

  const status = await simulate("get_attestation_status", scStr(id));

  console.log(`  ID          : ${att.id ?? id}`);
  console.log(`  Issuer      : ${att.issuer}`);
  console.log(`  Subject     : ${att.subject}`);
  console.log(`  Claim type  : ${att.claim_type}`);
  console.log(`  Status      : ${status ?? (att.revoked ? "Revoked" : "Active")}`);
  console.log(`  Created     : ${formatTimestamp(att.timestamp)}`);
  console.log(`  Expires     : ${att.expiration ? formatTimestamp(att.expiration) : "never"}`);
  console.log(`  Revoked     : ${att.revoked}`);
  if (att.imported) console.log(`  Imported    : true`);
  if (att.bridged)  console.log(`  Bridged     : true (chain=${att.source_chain ?? "?"}, tx=${att.source_tx ?? "?"})`);
  if (att.metadata) console.log(`  Metadata    : ${att.metadata}`);
  console.log();
}

/**
 * list-attestations <subject> [--page <n>] [--limit <n>]
 * Lists attestations held by a subject (paginated).
 */
async function cmdListAttestations(args) {
  const subject = args[0];
  if (!subject) {
    die("Usage: trustlink-query list-attestations <subject> [--page <n>] [--limit <n>]");
  }

  const page  = parseInt(getFlag(args, "--page",  "0"),  10);
  const limit = parseInt(getFlag(args, "--limit", "10"), 10);

  console.log(`\n📋  Attestations for ${subject}  (page=${page}, limit=${limit})\n`);

  const list = await simulate(
    "get_subject_attestations",
    scAddr(subject),
    scU32(page),
    scU32(limit)
  );

  const items = Array.isArray(list) ? list : [];

  if (items.length === 0) {
    console.log("  (none found)\n");
    return;
  }

  items.forEach((att, i) => {
    const status = att.revoked ? "revoked" : (att.expiration && Number(att.expiration) < Date.now() / 1000 ? "expired" : "active");
    console.log(`  ${page * limit + i + 1}. ${att.id}`);
    console.log(`     Claim   : ${att.claim_type}  [${status}]`);
    console.log(`     Issuer  : ${att.issuer}`);
    console.log(`     Created : ${formatTimestamp(att.timestamp)}`);
    console.log(`     Expires : ${att.expiration ? formatTimestamp(att.expiration) : "never"}`);
    console.log();
  });

  if (items.length === limit) {
    console.log(`  ↳ More results may exist — use --page ${page + 1} to continue.\n`);
  }
}

/**
 * get-stats
 * Prints contract-wide global statistics.
 */
async function cmdGetStats() {
  console.log(`\n📊  Contract global stats\n    ${config.contractId}\n    ${networkName}\n`);

  const stats = await simulate("get_global_stats");
  if (!stats) die("Could not fetch stats.");

  console.log(`  Total attestations : ${stats.total_attestations}`);
  console.log(`  Total revocations  : ${stats.total_revocations}`);
  console.log(`  Active issuers     : ${stats.total_issuers}`);
  console.log();
}

/**
 * whoami
 * Prints the current contract admin address plus basic contract info.
 */
async function cmdWhoami() {
  console.log(`\nℹ️   Contract info\n`);

  const admin = await simulate("get_admin");
  console.log(`  Admin      : ${admin ?? "(not initialized)"}`);

  try {
    const version = await simulate("get_version");
    console.log(`  Version    : ${version}`);
  } catch { /* optional */ }

  try {
    const paused = await simulate("is_paused");
    console.log(`  Paused     : ${paused}`);
  } catch { /* optional */ }

  console.log(`  Contract   : ${config.contractId}`);
  console.log(`  Network    : ${networkName}`);
  console.log(`  RPC        : ${config.rpcUrl}`);
  console.log();
}

/**
 * is-issuer <address>
 * Checks whether an address is a registered issuer.
 */
async function cmdIsIssuer(args) {
  const address = args[0];
  if (!address) {
    die("Usage: trustlink-query is-issuer <address>");
  }

  const result = await simulate("is_issuer", scAddr(address));

  if (result) {
    console.log(`\n✅  ${address} IS a registered issuer.\n`);
  } else {
    console.log(`\n❌  ${address} is NOT a registered issuer.\n`);
  }
}

/**
 * list-claim-types [--page <n>] [--limit <n>]
 * Lists registered claim types.
 */
async function cmdListClaimTypes(args) {
  const page  = parseInt(getFlag(args, "--page",  "0"),  10);
  const limit = parseInt(getFlag(args, "--limit", "20"), 10);

  console.log(`\n🏷️   Registered claim types  (page=${page}, limit=${limit})\n`);

  const list = await simulate("list_claim_types", scU32(page), scU32(limit));
  const items = Array.isArray(list) ? list : [];

  if (items.length === 0) {
    console.log("  (none registered)\n");
    return;
  }

  for (const claimType of items) {
    const ct = typeof claimType === "string" ? claimType : String(claimType);
    let desc = "";
    try {
      desc = await simulate("get_claim_type_description", scStr(ct));
    } catch { /* description is optional */ }
    console.log(`  • ${ct}${desc ? `\n    ${desc}` : ""}`);
  }
  console.log();

  if (items.length === limit) {
    console.log(`  ↳ Use --page ${page + 1} for more.\n`);
  }
}

/**
 * get-attestation-status <attestation_id>
 * Returns just the status (Valid / Expired / Revoked).
 */
async function cmdGetAttestationStatus(args) {
  const id = args[0];
  if (!id) {
    die("Usage: trustlink-query get-attestation-status <attestation_id>");
  }

  const status = await simulate("get_attestation_status", scStr(id));
  const label = status ?? "Unknown";

  const icon = label === "Valid" ? "✅" : label === "Revoked" ? "🚫" : "⏰";
  console.log(`\n${icon}  Attestation ${id}\n    Status: ${label}\n`);
}

/**
 * list-issuers [--page <n>] [--limit <n>]
 * Lists registered issuer addresses.
 */
async function cmdListIssuers(args) {
  const page  = parseInt(getFlag(args, "--page",  "0"),  10);
  const limit = parseInt(getFlag(args, "--limit", "20"), 10);

  console.log(`\n👤  Registered issuers  (page=${page}, limit=${limit})\n`);

  const list = await simulate("get_issuer_list", scU32(page), scU32(limit));
  const items = Array.isArray(list) ? list : [];

  if (items.length === 0) {
    console.log("  (none found)\n");
    return;
  }

  items.forEach((addr, i) => {
    console.log(`  ${page * limit + i + 1}. ${addr}`);
  });
  console.log();

  if (items.length === limit) {
    console.log(`  ↳ Use --page ${page + 1} for more.\n`);
  }
}

/**
 * has-any-claim <subject> <claim_type1,claim_type2,...>
 * Returns true if the subject holds at least one valid claim from the list (OR logic).
 */
async function cmdHasAnyClaim(args) {
  const subject = args[0];
  const typesRaw = args[1];
  if (!subject || !typesRaw) {
    die("Usage: trustlink-query has-any-claim <subject> <claim_type1,claim_type2,...>\n  Example: trustlink-query has-any-claim GABC... KYC_PASSED,AML_CLEARED");
  }

  const claimTypes = typesRaw.split(",").map(s => s.trim()).filter(Boolean);
  if (claimTypes.length === 0) die("Provide at least one claim type.");

  console.log(`\n🔍  has-any-claim (OR logic)`);
  console.log(`    Subject    : ${subject}`);
  console.log(`    Claims     : ${claimTypes.join(", ")}\n`);

  const result = await simulate("has_any_claim", scAddr(subject), scStrVec(claimTypes));

  if (result) {
    console.log(`✅  Subject has at least one valid claim from the list.\n`);
  } else {
    console.log(`❌  Subject has none of the listed claims.\n`);
  }
}

/**
 * has-all-claims <subject> <claim_type1,claim_type2,...>
 * Returns true only if the subject holds every listed claim (AND logic).
 */
async function cmdHasAllClaims(args) {
  const subject = args[0];
  const typesRaw = args[1];
  if (!subject || !typesRaw) {
    die("Usage: trustlink-query has-all-claims <subject> <claim_type1,claim_type2,...>\n  Example: trustlink-query has-all-claims GABC... KYC_PASSED,AML_CLEARED");
  }

  const claimTypes = typesRaw.split(",").map(s => s.trim()).filter(Boolean);
  if (claimTypes.length === 0) die("Provide at least one claim type.");

  console.log(`\n🔍  has-all-claims (AND logic)`);
  console.log(`    Subject    : ${subject}`);
  console.log(`    Claims     : ${claimTypes.join(", ")}\n`);

  const result = await simulate("has_all_claims", scAddr(subject), scStrVec(claimTypes));

  if (result) {
    console.log(`✅  Subject holds ALL listed claims.\n`);
  } else {
    console.log(`❌  Subject is missing at least one of the listed claims.\n`);
  }
}

// ---------------------------------------------------------------------------
// Help
// ---------------------------------------------------------------------------

function showHelp() {
  console.log(`
trustlink-query — read-only TrustLink contract queries (no secret key needed)

USAGE
  trustlink-query <command> [args] [flags]

COMMANDS
  check-claim <subject> <claim_type>
      Does this address hold a valid claim of this type?
      Example: trustlink-query check-claim GABC... KYC_PASSED

  get-attestation <attestation_id>
      Print full details of an attestation record.

  get-attestation-status <attestation_id>
      Print just the status: Valid | Expired | Revoked.

  list-attestations <subject> [--page <n>] [--limit <n>]
      List attestations held by a subject address (paginated).

  has-any-claim <subject> <type1,type2,...>
      True if the subject holds any one of the listed claims (OR logic).
      Example: trustlink-query has-any-claim GABC... KYC_PASSED,AML_CLEARED

  has-all-claims <subject> <type1,type2,...>
      True only if the subject holds every listed claim (AND logic).

  whoami
      Print the contract admin, version, and current network info.

  get-stats
      Print contract-wide statistics (total attestations, revocations, issuers).

  is-issuer <address>
      Check whether an address is a registered issuer.

  list-issuers [--page <n>] [--limit <n>]
      List registered issuer addresses (paginated).

  list-claim-types [--page <n>] [--limit <n>]
      List registered claim types with descriptions (paginated).

ENVIRONMENT VARIABLES
  TRUSTLINK_CONTRACT_ID   (required) Deployed contract address (C...)
  NETWORK                 testnet | mainnet | local  (default: testnet)
  RPC_URL                 Override the RPC endpoint
  NETWORK_PASSPHRASE      Override the network passphrase

SETUP
  cp .env.example .env
  # Edit .env with your contract ID and preferred network
  # Then run any command — no secret key required.

EXAMPLES
  trustlink-query check-claim GABC...          KYC_PASSED
  trustlink-query get-attestation              att_abc123
  trustlink-query list-attestations GABC...    --limit 5
  trustlink-query has-any-claim GABC...        KYC_PASSED,AML_CLEARED
  trustlink-query has-all-claims GABC...       KYC_PASSED,ACCREDITED_INVESTOR
  trustlink-query whoami
  trustlink-query get-stats
  trustlink-query is-issuer GISSUER...
  trustlink-query list-issuers
  trustlink-query list-claim-types
`);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

const argv = process.argv.slice(2);
const command = argv[0];
const rest = argv.slice(1);

// Load .env from the tool directory if present (no dependency needed).
try {
  const { readFileSync } = await import("fs");
  const { resolve, dirname } = await import("path");
  const { fileURLToPath } = await import("url");
  const __dir = dirname(fileURLToPath(import.meta.url));
  const envPath = resolve(__dir, ".env");
  const lines = readFileSync(envPath, "utf8").split("\n");
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (key && !process.env[key]) process.env[key] = val;
  }
  // Re-apply config after .env load.
  config.contractId = process.env.TRUSTLINK_CONTRACT_ID || config.contractId;
  config.rpcUrl = process.env.RPC_URL || config.rpcUrl;
  config.networkPassphrase = process.env.NETWORK_PASSPHRASE || config.networkPassphrase;
} catch { /* .env is optional */ }

async function main() {
  if (!command || command === "--help" || command === "-h" || command === "help") {
    showHelp();
    process.exit(0);
  }

  try {
    switch (command) {
      case "check-claim":            await cmdCheckClaim(rest);           break;
      case "get-attestation":        await cmdGetAttestation(rest);        break;
      case "get-attestation-status": await cmdGetAttestationStatus(rest);  break;
      case "list-attestations":      await cmdListAttestations(rest);      break;
      case "has-any-claim":          await cmdHasAnyClaim(rest);           break;
      case "has-all-claims":         await cmdHasAllClaims(rest);          break;
      case "whoami":                 await cmdWhoami();                     break;
      case "get-stats":              await cmdGetStats();                   break;
      case "is-issuer":              await cmdIsIssuer(rest);              break;
      case "list-issuers":           await cmdListIssuers(rest);           break;
      case "list-claim-types":       await cmdListClaimTypes(rest);        break;
      default:
        console.error(`\n✗ Unknown command: "${command}"\n`);
        showHelp();
        process.exit(1);
    }
  } catch (err) {
    console.error(`\n✗ ${err.message}\n`);
    process.exit(1);
  }
}

main();
