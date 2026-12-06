import { createWalletClient, custom, type EIP1193Provider, type Hex } from "viem";
import { sepolia } from "viem/chains";
import type { Signer } from "./signing.js";

export interface Wallet {
  address: Hex;
  chainId: number;
  signer: Signer;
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
    signer: {
      address,
      signMessage: ({ message }) => client.signMessage({ account: address, message }),
    },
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
