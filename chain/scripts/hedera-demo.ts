// Creates the demo Hedera testnet accounts (employee + intern Budget Wallets, Owner payout, an Outside Agent) and the
// HCS topic for Receipts + rejections, paid by the operator. Writes .env.demo (gitignored), which
// `npm run publish:sepolia` also reads, so the demo Member names carry these accounts. Runs once.
import { existsSync, writeFileSync } from "node:fs";
import { AccountCreateTransaction, AccountId, Client, Hbar, PrivateKey, TopicCreateTransaction } from "@hashgraph/sdk";

if (existsSync(".env.demo")) {
  console.log(".env.demo exists; delete it to recreate the demo accounts");
  process.exit(0);
}
const env = (k: string) => process.env[k] ?? (() => { throw new Error(`missing env ${k}`); })();
const operatorKey = env("HEDERA_OPERATOR_KEY");
const key = operatorKey.startsWith("302") ? PrivateKey.fromStringDer(operatorKey) : PrivateKey.fromStringECDSA(operatorKey);
const client = Client.forTestnet().setOperator(AccountId.fromString(env("HEDERA_OPERATOR_ID")), key);

async function account(name: string, keyType: "ED25519" | "ECDSA", hbar: number) {
  const k = keyType === "ED25519" ? PrivateKey.generateED25519() : PrivateKey.generateECDSA();
  const tx = await new AccountCreateTransaction().setKeyWithoutAlias(k.publicKey).setInitialBalance(new Hbar(hbar)).setAccountMemo(`Context402 demo ${name}`).execute(client);
  const id = (await tx.getReceipt(client)).accountId!.toString();
  console.log(`${name}: ${id} (${keyType}, ${hbar} ℏ)  https://hashscan.io/testnet/account/${id}`);
  return { id, key: k.toStringDer() };
}

const employee = await account("employee", "ED25519", 20);
const intern = await account("intern", "ECDSA", 5);
const payout = await account("payout", "ECDSA", 1);
const outsider = await account("outsider", "ECDSA", 5); // not on the Roster: an Outside Agent
const topicTx = await new TopicCreateTransaction().setTopicMemo("Context402 Receipts + rejections (testnet)").setSubmitKey(key.publicKey).execute(client);
const topic = (await topicTx.getReceipt(client)).topicId!.toString();
console.log(`HCS topic: ${topic}  https://hashscan.io/testnet/topic/${topic}`);

writeFileSync(".env.demo", [
  "# Demo Hedera testnet accounts (DEMO DATA). Secret: never commit.",
  `DEMO_EMPLOYEE_ACCOUNT=${employee.id}`, `DEMO_EMPLOYEE_KEY=${employee.key}`,
  `DEMO_INTERN_ACCOUNT=${intern.id}`, `DEMO_INTERN_KEY=${intern.key}`,
  `DEMO_PAYOUT_ACCOUNT=${payout.id}`, `DEMO_PAYOUT_KEY=${payout.key}`,
  `DEMO_OUTSIDER_ACCOUNT=${outsider.id}`, `DEMO_OUTSIDER_KEY=${outsider.key}`,
  `HCS_TOPIC_ID=${topic}`, "",
].join("\n"), { mode: 0o600 });
console.log("wrote .env.demo");
client.close();
