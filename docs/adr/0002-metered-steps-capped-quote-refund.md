# Metered Steps with a Capped Quote and Refund

Context402 is modular: a Chunk API and an Inference API sit behind the Gateway, which calls them as tools to fulfil a query, and each can also be bought directly. A query's price is the sum of the Steps it actually took, but x402 `exact` (the only scheme Blocky402 supports) needs a fixed amount before serving. So the buyer pays a Capped Quote upfront, the Gateway meters Steps, and the unused value is refunded on-chain. Internal Gateway→API calls are metered in memory, not paid over x402: paying our own services would be self-payment (not a real cost for Hedera Most Profitable) and would add ~3s of settlement per Step.

## Considered Options

- Fixed formula (freshness × depth × rarity): rejected, arbitrary versus real metering.
- Per-Step x402 payments from the buyer: rejected, too slow and chatty.
- Paying our own APIs on-chain: rejected, self-payment.
