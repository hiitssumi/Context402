import { createWalletClient, custom, type EIP1193Provider, type Hex } from "viem";
import { sepolia } from "viem/chains";
import type { Signer } from "./signing.js";

export interface Wallet {
  address: Hex;
  chainId: number;
  signer: Signer;
  /** The injected provider, for ENS reads and Owner-signed ENS transactions. */
  provider?: EIP1193Provider;
}

/** The injected EIP-1193 wallet (MetaMask and friends), or null if none is installed. */
export function injectedWallet(): EIP1193Provider | null {
  return (globalThis as { ethereum?: EIP1193Provider }).ethereum ?? null;
}

/** Connects the injected wallet and builds a viem signer over it. */
export async function connectWallet(): Promise<Wallet> {
  const provider = injectedWallet();
  if (!provider) {
    throw new Error("No browser wallet found. Install MetaMask (or another EIP-1193 wallet), then reload.");
  }
  const accounts = (await provider.request({ method: "eth_requestAccounts" })) as Hex[];
  const address = accounts[0];
  if (!address) throw new Error("The wallet returned no account.");
  const chainId = Number((await provider.request({ method: "eth_chainId" })) as Hex);
  const client = createWalletClient({ chain: sepolia, transport: custom(provider) });
  return {
    address,
    chainId,
    provider,
    signer: {
      address,
      signMessage: ({ message }) => client.signMessage({ account: address, message }),
    },
  };
}

/**
 * Watches the injected wallet's `accountsChanged` and `chainChanged` events and rebuilds the
 * signer for the current account and chain (ADR-0017). Emits null when no account remains.
 * Returns an unsubscribe function: call it on disconnect and on unmount.
 */
export function watchWallet(provider: EIP1193Provider, initial: Wallet, onChange: (wallet: Wallet | null) => void): () => void {
  let address: Hex | null = initial.address;
  let chainId = initial.chainId;

  const emit = () => {
    if (!address) return onChange(null);
    const signerAddress = address;
    const client = createWalletClient({ chain: sepolia, transport: custom(provider) });
    onChange({
      address: signerAddress,
      chainId,
      provider,
      signer: {
        address: signerAddress,
        signMessage: ({ message }) => client.signMessage({ account: signerAddress, message }),
      },
    });
  };

  const onAccountsChanged = (accounts: unknown) => {
    address = Array.isArray(accounts) ? ((accounts[0] as Hex | undefined) ?? null) : null;
    emit();
  };

  const onChainChanged = (next: unknown) => {
    chainId = Number(next);
    emit();
  };

  provider.on("accountsChanged", onAccountsChanged);
  provider.on("chainChanged", onChainChanged);
  return () => {
    provider.removeListener("accountsChanged", onAccountsChanged);
    provider.removeListener("chainChanged", onChainChanged);
  };
}

/** Asks the wallet to switch to Sepolia, where the Owners' ENS names live. */
export async function switchToSepolia(): Promise<void> {
  const provider = injectedWallet();
  if (!provider) throw new Error("No browser wallet found.");
  await provider.request({
    method: "wallet_switchEthereumChain",
    params: [{ chainId: `0x${sepolia.id.toString(16)}` }],
  });
}
