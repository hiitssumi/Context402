import { describe, expect, it } from "vitest";
import { DEFAULT_HASHSCAN_NETWORK, DEFAULT_MAX_QUOTE_HBAR, DEFAULT_MIRROR_URL, hbarToTinybars, loadConfig, hashscanTransactionUrl } from "../src/config.js";

const env = {
  CONTEXT402_OWNER: "demo.context402.eth",
  HEDERA_ACCOUNT_ID: "0.0.5005",
  HEDERA_PRIVATE_KEY: "der-key",
};

describe("config", () => {
  it("defaults the mirror node, MAX_QUOTE_HBAR to 1 ℏ and HashScan to testnet", () => {
    const config = loadConfig(env);
    expect(config.mirrorUrl).toBe(DEFAULT_MIRROR_URL);
    expect(config.maxQuoteTinybars).toBe(100_000_000n);
    expect(DEFAULT_MAX_QUOTE_HBAR).toBe("1");
    expect(config.hashscanNetwork).toBe(DEFAULT_HASHSCAN_NETWORK);
    expect(hashscanTransactionUrl(config.hashscanNetwork)).toBe("https://hashscan.io/testnet/transaction");
    expect(config.gatewayUrl).toBeUndefined();
  });

  it("takes the HashScan network from the environment", () => {
    expect(loadConfig({ ...env, HASHSCAN_NETWORK: "mainnet" }).hashscanNetwork).toBe("mainnet");
    expect(() => loadConfig({ ...env, HASHSCAN_NETWORK: "test net" })).toThrow(/HASHSCAN_NETWORK/);
  });

  it("parses MAX_QUOTE_HBAR exactly, without floats", () => {
    expect(hbarToTinybars("0.5")).toBe(50_000_000n);
    expect(hbarToTinybars("0.015")).toBe(1_500_000n);
    expect(hbarToTinybars("12")).toBe(1_200_000_000n);
  });

  it("rejects a missing key and a bad ceiling", () => {
    expect(() => loadConfig({ ...env, HEDERA_PRIVATE_KEY: "" })).toThrow(/HEDERA_PRIVATE_KEY/);
    expect(() => hbarToTinybars("0")).toThrow(/greater than 0/);
    expect(() => hbarToTinybars("0.123456789")).toThrow(/at most 8 decimals/);
    expect(() => hbarToTinybars("one")).toThrow(/MAX_QUOTE_HBAR/);
  });
});
