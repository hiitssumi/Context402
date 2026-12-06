import type { EIP1193Provider, Hex } from "viem";
import { describe, expect, it, vi } from "vitest";
import { watchWallet, type Wallet } from "../src/wallet.js";

type Listener = (...args: unknown[]) => void;

/** A minimal EIP-1193 provider whose events a test can fire. */
class FakeProvider {
  readonly listeners = new Map<string, Set<Listener>>();
  readonly requests: string[] = [];

  async request({ method }: { method: string }): Promise<unknown> {
    this.requests.push(method);
    if (method === "personal_sign") return `0x${"00".repeat(65)}`;
    throw new Error(`unexpected request ${method}`);
  }

  on(event: string, listener: Listener) {
    const set = this.listeners.get(event) ?? new Set<Listener>();
    set.add(listener);
    this.listeners.set(event, set);
  }

  removeListener(event: string, listener: Listener) {
    this.listeners.get(event)?.delete(listener);
  }

  emit(event: string, ...args: unknown[]) {
    for (const listener of this.listeners.get(event) ?? []) listener(...args);
  }

  listenerCount() {
    return [...this.listeners.values()].reduce((total, set) => total + set.size, 0);
  }
}

const ADDRESS: Hex = "0x1111111111111111111111111111111111111111";
const OTHER: Hex = "0x2222222222222222222222222222222222222222";

const initial: Wallet = {
  address: ADDRESS,
  chainId: 11155111,
  signer: { address: ADDRESS, signMessage: vi.fn() },
};

const provider = () => new FakeProvider() as unknown as FakeProvider & EIP1193Provider;

describe("watchWallet", () => {
  it("rebuilds the signer when the wallet changes account", async () => {
    const fake = provider();
    const changes: Array<Wallet | null> = [];

    const stop = watchWallet(fake as EIP1193Provider, initial, (next) => changes.push(next));
    fake.emit("accountsChanged", [OTHER]);

    expect(changes).toHaveLength(1);
    expect(changes[0]?.address).toBe(OTHER);
    expect(changes[0]?.signer.address).toBe(OTHER);
    expect(changes[0]?.chainId).toBe(11155111);
    await changes[0]?.signer.signMessage({ message: "hello" });
    expect(fake.requests.at(-1)).toBe("personal_sign");
    stop();
  });

  it("disconnects when the wallet reports no account", () => {
    const fake = provider();
    const changes: Array<Wallet | null> = [];

    const stop = watchWallet(fake as EIP1193Provider, initial, (next) => changes.push(next));
    fake.emit("accountsChanged", []);

    expect(changes).toEqual([null]);
    stop();
  });

  it("updates the chain when the wallet changes network", () => {
    const fake = provider();
    const changes: Array<Wallet | null> = [];

    const stop = watchWallet(fake as EIP1193Provider, initial, (next) => changes.push(next));
    fake.emit("chainChanged", "0x1");

    expect(changes).toHaveLength(1);
    expect(changes[0]?.chainId).toBe(1);
    expect(changes[0]?.address).toBe(ADDRESS);
    expect(changes[0]?.signer.address).toBe(ADDRESS);
    stop();
  });

  it("stops listening after unsubscribe", () => {
    const fake = provider();
    const onChange = vi.fn();

    const stop = watchWallet(fake as EIP1193Provider, initial, onChange);
    expect(fake.listenerCount()).toBe(2);
    stop();

    expect(fake.listenerCount()).toBe(0);
    fake.emit("accountsChanged", [OTHER]);
    fake.emit("chainChanged", "0x1");
    expect(onChange).not.toHaveBeenCalled();
  });
});
