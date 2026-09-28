# Quickstart

How to swap on-chain with Tycho. This quickstart will help you:

* Fetch real-time market data from Tycho Indexer.
* Simulate swaps between token pairs. This lets you calculate **spot prices** and **output amounts** using Tycho Simulation.
* Encode the best trade for given token pairs.
* Simulate or execute the best trade using Tycho Execution.

{% hint style="success" %}
Want to chat with our docs? Download an LLM-friendly [text file of the full Tycho docs](https://docs.propellerheads.xyz/tycho/llms-full.txt).
{% endhint %}

## Run the Quickstart

Clone the [Tycho repository](https://github.com/propeller-heads/tycho-indexer); here's [the quickstart](https://github.com/propeller-heads/tycho-indexer/blob/main/crates/tycho-simulation/examples/quickstart/main.rs) code.

Run the quickstart with execution using the following commands:

{% tabs %}
{% tab title="Mainnet" %}

```sh
unset HISTFILE # to not save your private key to your bash history
export RPC_URL=https://ethereum.publicnode.com
export PRIVATE_KEY=<your-private-key>
cargo run --release --example quickstart --
```

{% endtab %}

{% tab title="Base" %}

```bash
unset HISTFILE # to not save your private key to your bash history
export RPC_URL=https://base-rpc.publicnode.com
export PRIVATE_KEY=<your-private-key>
cargo run --release --example quickstart -- --chain base
```

{% endtab %}

{% tab title="Unichain" %}

```sh
unset HISTFILE # to not save your private key to your bash history
export RPC_URL=https://unichain-rpc.publicnode.com
export PRIVATE_KEY=<your-private-key>
cargo run --release --example quickstart -- --chain unichain
```

{% endtab %}
{% endtabs %}

If you don't have an RPC URL, here are some public ones for [Ethereum Mainnet](https://ethereumnodes.com/), [Unichain](https://chainlist.org/chain/130), and [Base](https://chainlist.org/chain/8453).

The `PRIVATE_KEY` environment variable is unnecessary if you want to run the quickstart without simulation or execution.

On Arc, pass `--sell-token` explicitly. No default sell token is configured for Arc.

### What it does

The quickstart fetches all protocol states. Then it returns the best amount out (best price) for a given token pair (by default, 10 USDC to WETH).

Additionally, it returns calldata to execute the swap on this pool with the Tycho Router.

You should see an output like this:

```
Looking for pool with best price for 10 USDC -> WETH

==================== Received block 14222319 ====================

The best swap (out of 6 possible pools) is:
Protocol: "uniswap_v3"
Pool address: "0x65081cb48d74a32e9ccfed75164b8c09972dbcf1"
Swap: 10.000000 USDC -> 0.006293 WETH 
Price: 0.000629 WETH per USDC, 1589.052587 USDC per WETH

Signer private key was not provided. Skipping simulation/execution. Set PRIVATE_KEY env variable to perform simulation/execution.
```

If you want to see results for a different token, amount, or chain, or minimum TVL, you can set additional flags:

```bash
export TYCHO_URL=<tycho-api-url-for-chain>
export TYCHO_API_KEY=<tycho-api-key-for-chain>
cargo run --release --example quickstart -- --sell-token "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" --buy-token "0x4200000000000000000000000000000000000006" --tvl-threshold 100 --sell-amount 10 --chain "base"
```

This example would seek the best swap for 10 USDC -> WETH on Base.

The TVL filter means we will only look for snapshot data for pools with TVL greater than the specified threshold, denominated in the chain's native token. See [TVL Filtering](/tycho/for-solvers/indexer/tycho-client#tvl-filtering) for default values per chain.

#### Logs

If you want to see all the Tycho Indexer and Simulation logs, run with `RUST_LOG=info`:

```bash
RUST_LOG=info cargo run --release --example quickstart
```

## How the quickstart works

The quickstart shows you how to:

1. **Set up and load** necessary data, like available tokens.
2. **Connect to the Tycho Indexer** to fetch on-chain protocol data (e.g., Uniswap V2, Balancer V2) and **build a Protocol Stream** that streams updates, like new pools and states, in real-time.
3. **Simulate** swaps on all available pools for a specified pair (e.g., USDC, WETH), and print out the most WETH available for 10 USDC.
4. **Encode** a swap of 10 USDC against the best pool.
5. **Execute** the swap against the Tycho Router.

### 1. Set up

Run Tycho Indexer by setting up the following environment variables:

* TYCHO\_URL (by default `"tycho-beta.propellerheads.xyz"`)
* TYCHO\_API\_KEY key ([get one from @fynd\_portal\_bot](https://t.me/fynd_portal_bot))
* PRIVATE\_KEY if you wish to execute the swap against the Tycho Router

The Indexer stream or the Simulation does not manage tokens; you manage them yourself.

To simplify this, [load\_all\_tokens](/tycho/for-solvers/simulation#step-1-fetch-tokens) gets all current token information from Tycho Indexer RPC for you.

### 2. Connect to Tycho Indexer

The protocol stream connects to Tycho Indexer to fetch the real-time state of protocols.

```rust
let mut protocol_stream = ProtocolStreamBuilder::new(&tycho_url, Chain::Ethereum)
    .exchange::<UniswapV2State>("uniswap_v2", tvl_filter.clone(), None)
    .exchange::<EVMPoolState<PreCachedDB>>(
        "vm:balancer_v2",
        tvl_filter.clone(),
        Some(balancer_pool_filter),
    )
    .auth_key(Some(tycho_api_key.clone()))
    .set_tokens(all_tokens.clone())
    .await
    .build()
    .await
    .expect("Failed building protocol stream");
```

Here, you only subscribe to Uniswap V2 and Balancer V2. To include additional protocols like Uniswap V3, simply add:

```rust
.exchange::<UniswapV3State>("uniswap_v3", tvl_filter.clone(), None)
```

For a full list of supported protocols and which simulation state (like `UniswapV3State`) they use, see [Supported Protocols](/tycho/for-solvers/supported-protocols).

Note: The protocol stream supplies **all** protocol states in the first `BlockUpdate` object. All subsequent `BlockUpdates` contain only new and changed protocol states (i.e., deltas).

### 3. Simulate swap

`get_best_swap` uses Tycho Simulation to simulate swaps and calculate buy amounts. We inspect all **protocols** updated in the current block (i.e., protocols with balance changes).

#### a. Simulating token swaps

```rust
let result = state.get_amount_out(amount_in, &tokens[0], &tokens[1])
```

`result` is a `GetAmountOutResult` containing information on amount out, gas cost, and the protocol's new state. So you could follow your current swap with another.

```rust
let other_result = result.new_state.get_amount_out(other_amount_in, &tokens[0], &tokens[1])
```

By inspecting each of the amount outs, you can then choose the protocol component with the highest amount out.

### 4. Encode a swap

After choosing the best swap, you can use Tycho Execution to encode it.

#### a. Create a solution object

Now you know the best protocol component (i.e., pool), you can put the swap into the expected input format for your encoder.

The `Solution` carries two values that set your slippage protection. `expected_amount_out` is the output your simulation quoted, and `min_amount_out` is the smallest output you will accept. The router receives them as `expectedAmountOut` and `minAmountOut`, the two guardrails that protect your funds from MEV during execution. This quickstart sets `min_amount_out` 0.25% below the quote.

{% hint style="warning" %}
For maximum security, determine the quoted amount from a **third-party source.** The router only requires `minAmountOut` to be non-zero and no greater than `expectedAmountOut`; it sets no lower bound, so your slippage protection is only as good as the `min_amount_out` you compute. A `min_amount_out` derived from a bad quote can sit far below the fair output and leave you exposed.
{% endhint %}

You can now create the Swap and Solution objects. For more info about the `Swap` and `Solution` models, see [here](/tycho/for-solvers/execution/encoding#models).

```rust
let simple_swap =
    Swap::new(component, sell_token.clone(), buy_token.clone(), gas_usage);

// 0.25% below the quote
let min_amount_out = &expected_amount * BigUint::from(9975u64) / BigUint::from(10_000u64);

// Then we create a solution object with the previous swap
let solution = Solution::new(
    user_address.clone(),
    user_address,
    sell_token.address,
    buy_token.address,
    sell_amount,
    expected_amount, // the simulated output
    min_amount_out,  // the smallest acceptable output
    vec![simple_swap],
    )
    .with_user_transfer_type(UserTransferType::TransferFromPermit2);
```

The quickstart's `encode_tycho_router_call` helper reads both router arguments straight off the solution:

```rust
let amount_out = biguint_to_u256(solution.expected_amount_out()); // -> expectedAmountOut
let min_amount_out = biguint_to_u256(solution.min_amount_out());  // -> minAmountOut
```

#### b. Encode solution

```rust
let swap_encoder_registry = SwapEncoderRegistry::new_with_defaults(Chain::Ethereum)
    .expect("Failed to get default SwapEncoderRegistry");
    
let encoder = TychoRouterEncoderBuilder::new()
    .chain(chain)
    .swap_encoder_registry(swap_encoder_registry)
    .build()
    .expect("Failed to build encoder");

let encoded_solution = encoder
    .encode_solutions(vec![solution.clone()])
    .expect("Failed to encode router calldata")[0]
```

### 5. Encode full method calldata

You need to build the full calldata for the router. Tycho handles the swap encoding, but you control the full input to the router method. This quickstart provides helper functions (`encode_tycho_router_call` and `sign_permit`)

Use it as follows:

```rust
let tx = encode_tycho_router_call(
    named_chain.into(),
    encoded_solution.clone(),
    &solution,
    chain.native_token().address,
    signer.clone(),
)
.expect("Failed to encode router call");
```

{% hint style="danger" %}
These functions are only examples intended for use within the quickstart.\
**Do not use them in production.** You must write your own logic to:

* Control parameters like `expectedAmountOut`, `minAmountOut` and `receiver`.
* Sign the permit2 object safely and correctly.

This gives you full control over execution. And it protects you from MEV and slippage risks.
{% endhint %}

### 6. Simulate or execute the best swap

This step allows you to test or perform real transactions based on the best available swap options. It needs the `PRIVATE_KEY` environment variable from [Run the Quickstart](#run-the-quickstart) — the quickstart skips simulation and execution without it. Handle that key securely and never expose it publicly.

```bash
cargo run --release --example quickstart
```

When you provide your private key, the quickstart will check your token balances and display them before showing you options:

```
Your balance: 100.000000 USDC
Your WETH balance: 1.500000 WETH
```

If you don't have enough tokens for the swap, you'll see a warning:

```
Your balance: 5.000000 USDC
⚠️ Warning: Insufficient balance for swap. You have 5.000000 USDC but need 10.000000 USDC
Your WETH balance: 1.500000 WETH
```

You'll then encounter the following prompt:

```
Would you like to simulate or execute this swap?
Please be aware that the market might move while you make your decision, which might lead to a revert if you've set a min amount out or slippage.
Warning: slippage is set to 0.25% during execution by default.

? What would you like to do? ›
❯ Simulate the swap
  Execute the swap
  Skip this swap
```

You have three options:

1. **Simulate the swap:** Tests the swap without executing it on-chain. It simulates an approval (for permit2) and a swap transaction on the node. You'll see something like this:

```
Simulating by performing an approval (for permit2) and a swap transaction...

Simulated Block 21944458:
  Transaction 1: Status: true, Gas Used: 46098
  Transaction 2: Status: true, Gas Used: 182743
```

If status is `false`, the simulation has failed. You can print the full simulation output for detailed failure information.

2. **Execute the swap:** Performs the swap on-chain using your real funds. The process performs an approval (for permit2) and a swap transaction. You'll receive transaction hashes and statuses like this:

```
Executing by performing an approval (for permit2) and a swap transaction...

Approval transaction sent with hash: 0xf2a9217016397b09f5274e225754029ebda31743b4da7dd1441e13971e1f43b0 and status: true

Swap transaction sent with hash: 0x0b26c9965b4ee39b5646ab93070f018c027ac3d0c9d56548a6db4412be7abbc8 and status: true

✅ Swap executed successfully! Exiting the session...

Summary: Swapped 10.000000 USDC → 0.006293 WETH at a price of 0.000629 WETH per USDC
```

After a successful execution, the program will exit. If the transaction fails, the program continues to stream new blocks.

3. **Skip this swap:** Ignores this swap. Then the program resumes listening for blocks.

{% hint style="warning" %}
**Important Note**

Market conditions can change rapidly. Delays in your decision-making can lead to transaction reverts, especially if you've set parameters like minimum amount out or slippage. Always ensure you're comfortable with the potential risks before executing swaps.
{% endhint %}

### Recap

In this quickstart, you explored how to use Tycho to:

1. **Connect to the Tycho Indexer**: Retrieve real-time protocol data filtered by TVL.
2. **Fetch Token and Pool Data**: Load all token details and process protocol updates.
3. **Simulate Token Swaps**: Compute the output amount, gas cost, and updated protocol state for a swap.
4. **Encode a Swap:** Create a solution from the best pool state and retrieve calldata to execute against a Tycho router.
5. **Execute a Swap:** Execute the best trade using the Tycho Router.

### What's next?

* **Integrate with your Solver**: Add Tycho pool liquidity to your solver, using this [guide](/tycho/for-dexs/protocol-integration).
* **Learn more about** [**Tycho Execution**](/tycho/for-solvers/execution) and the datatypes necessary to encode an execution against a Tycho router or executor.
* **Learn more about** [**Tycho Simulation**](/tycho/for-solvers/simulation): Explore custom filters, protocol-specific simulations, and state transitions.
* **Explore** [**Tycho Indexer**](/tycho/for-solvers/indexer): Add or modify the data that Tycho indexes.


# About

Overview of Tycho, its components and how to get started.

<figure><img src="https://1487321251-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FjrIe0oInIEt65tHqWn2w%2Fuploads%2Fgit-blob-c5e2f30c53f2de00ca4fd44e6a5aec21c93e77fd%2FTycho-header.png?alt=media" alt=""><figcaption></figcaption></figure>

## What is Tycho?

Tycho is an open-source interface to on-chain liquidity. Tycho

* **Indexes** DEX protocol state for you with low latency,
* **Simulates** swaps extremely fast with one interface for all DEXs, and
* **Executes** swaps on-chain

## Ending the integration nightmare

<figure><img src="https://1487321251-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FjrIe0oInIEt65tHqWn2w%2Fuploads%2Fgit-blob-557a555083cee9ab2bdae11aa4e1c44a9c8a2f06%2Fimage.png?alt=media" alt=""><figcaption></figcaption></figure>

Integrations are the largest point of friction for both DEXs and Solvers:

* **Solvers** can't scale integrations. So, Solvers spend much of their time on integrations, and new solvers can't catch up and compete.
* **DEXs** need to convince solvers to integrate them to get orderflow and win LPs. But Solvers prioritize DEXs with liquidity. This makes it hard for new DEXs to get the flow their design deserves.

In the end, every solver separately integrates every DEX — leading to massive wasted effort from which no one benefits.

Tycho fixes this:

* DEXs can integrate themselves and don't need to wait for solvers, and
* Solvers can use new DEXs without any additional effort.

Tycho lowers barriers to entry so that both innovative DEXs and Solvers have a chance to win flow.

## Get started

### Solvers — Access more liquidity

Tycho makes it easy to simulate and execute over on-chain liquidity sources — without needing to understand protocol internals, run nodes, or do RPC calls.

To set up, go to the [Tycho Indexer quickstart](https://github.com/propeller-heads/tycho-indexer/tree/main/docs/about/for-solvers/indexer/README.md) and start your liquidity stream.

### DEXs — Get more flow

To integrate your DEX, submit a PR to Tycho Protocol Integrations on [GitHub](https://github.com/propeller-heads/tycho-protocol-sdk).

To get started, check the [Protocol SDK](https://github.com/propeller-heads/tycho-indexer/tree/main/docs/about/for-dexs/protocol-integration/README.md) docs.

Or [contact our team](https://t.me/jaintanay_) so we can help you integrate.

## Components of Tycho

<figure><img src="https://1487321251-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FjrIe0oInIEt65tHqWn2w%2Fuploads%2Fgit-blob-fc96c0d74ac2ef03cc54867a93dd20027901d3a4%2Ftycho.png?alt=media" alt="" width="563"><figcaption></figcaption></figure>

Tycho has three components for solvers:

* **Tycho Indexer**: Infrastructure to parse, store and stream protocol state deltas. It also comes with clients in Python and Rust and a hosted webstream if you don't want to run your version of the Indexer. → [Indexer docs](https://github.com/propeller-heads/tycho-indexer/tree/main/docs/about/for-solvers/indexer/README.md).
* **Tycho Protocol Simulation:** A simulation library with a unified interface to query swaps and prices. Optimized for speed, running on compiled contracts in REVM with in-memory storage. → [Protocol Simulation docs](https://github.com/propeller-heads/tycho-indexer/tree/main/docs/about/for-solvers/simulation.md).
* **Tycho Execution:** Audited and gas-efficient router and DEX executor contracts for safe, simple, and competitive execution of swaps.

And one integration SDK for DEXs:

* **Tycho Protocol Integration:** An SDK for any DEX (or Stable Coin, LRT, etc.) to integrate their liquidity and receive flow from solvers.

## FAQ

<details>

<summary><strong>How does Tycho compare to just parsing logs myself?</strong></summary>

While you can parse logs directly, Tycho provides parsed and structured data, offers a unified interface across protocols, manages reorgs automatically, can handle protocols that don't emit logs, and saves you the infrastructure cost of running a node.

</details>

<details>

<summary><strong>Does this add gas to my swaps?</strong></summary>

No it does not. Tycho contracts make it easy to simulate a DEX correctly for your swaps. But you can still execute the swaps directly with the DEX — as gas efficient as possible.

</details>

<details>

<summary><strong>How do you handle reorgs?</strong></summary>

Reorgs are handled automatically through our delta system. The client maintains the correct state without you having to worry about block reorganizations.

</details>

<details>

<summary><strong>How does latency compare to other solutions?</strong></summary>

Tycho processes updates in under 100ms (plus network latency). While an additional hop compared to running your own nodes, geographically distributed nodes race to provide data, which can be faster than relying on a single node.

</details>

<details>

<summary><strong>Can I still use my own UniV2/V3 implementations?</strong></summary>

Yes! Many teams use Tycho VM for newer/complex protocols while keeping their analytical implementations for simpler pools.

</details>

<details>

<summary><strong>What about UniV4 hooks?</strong></summary>

We aim to support as many hook variants as possible through our VM implementation.

</details>

<details>

<summary><strong>What's the difference between Native and VM implementations?</strong></summary>

Native implementations provide protocol-specific state variables directly, letting you implement your own math and optimizations. VM implementations provide a unified interface through REVM, making integration easier but with less low-level control. Choose based on your needs: Native for maximum control, VM for easier integration.

</details>

<details>

<summary><strong>How reliable is the state data?</strong></summary>

The system handles reorgs automatically, keeps track of TVL changes, and maintains consistency across state updates. The data is synced against on-chain state and continuously validated.

</details>


# Motivation

Tycho indexes on-chain liquidity, with a current focus on token swaps. Future development can include other liquidity provisioning, lending, and derivatives.

### The DeFi Fragmentation Challenge

The rapid innovation in DeFi protocols has created a fragmented ecosystem without standardized interfaces for fundamental operations like swaps, liquidity provisioning, etc.

Tycho aims to provide a standardized interface across those operations.

With a focus on fast local simulations on top of the latest known state of the chain and settlements through tycho-execution.

### Key Challenges in Liquidity Indexing

Before Tycho, you might face the following issues if you want to settle on onchain protocols:

#### Technical Complexity

* Rewrite protocol-specific mathematics in your application programming language to simulate fast locally.
* Develop protocol-specific indexing to supply data for local simulations.
* Watch and filter out user-created token pairs with unusual or malicious behavior.
* Navigate an enormous search space of liquidity sources with effective filtering heuristics.

#### Blockchain-Specific Issues

* Chain reorganizations ("reorgs") that alter transaction history must be handled with care.
* Block propagation delays caused by peer-to-peer network topology and geographic distribution.
* Continuous maintenance of node infrastructure, such as updating client versions (especially during hard forks), updating storage space, etc.

### Push-Based Architecture

#### Problems with Traditional RPC Polling

Traditional indexers rely on node client RPC interfaces, which have significant limitations:

* Data must be requested from nodes, introducing latency and potential for error.
* Multiple requests are often needed to assemble a complete view of the data.
* Complex query contracts may be required for comprehensive data extraction (e.g., to get all Uniswap V3 ticks) whose execution adds additional latency to data retrieval.
* Load-balanced RPC endpoints can expose inconsistent state views during reorgs, making it hard to scale across many node clients.
* May involve maintaining and running multiple instances of modified node clients.

#### The Streaming Solution

Tycho adopts a fundamentally different approach:

* Data is pushed/streamed as a block is processed by the node client.
* Current implementation leverages Substreams as the primary data source.
* Alternative data sources can be integrated if they provide comparable richness.
* State changes are communicated to clients through streaming interfaces.

### User Experience Philosophy

#### Abstraction by Default

* Non-blockchain-native users shouldn't need to understand chain-specific concepts.
* Reorgs and optimistic state changes remain invisible to users by default.
* Users perceive only that state has changed, regardless of underlying mechanism.

#### Optional Transparency

* Advanced users can access detailed information about state changes when needed.
* Granular visibility allows inspection of upcoming state changes.
* Applications can track specific liquidity pair changes for specialized use cases.


# Concepts

Commonly used entities and concepts within Tycho.

This outlines the core entities and components that form the foundation of the Tycho system. Understanding these concepts is essential for working with or on the application effectively.

## Entities

### ProtocolSystem

With ProtocolSystems we usually refer to a DeFi protocol. A group of smart contracts that work collectively provide financial services to users. Each protocol typically contains:

* A single Extractor (see below)
* One or more ProtocolComponents

We model major versions of protocols as distinct entities. For example, Uniswap V2 and Uniswap V3 are separate ProtocolSystems.

**Attributes**:

* **name**: The protocols' identifier
* **protocol\_type**: The category of protocol being indexed, currently pure organisational use.
  * **name**: The identifier of the protocol type
  * **financial\_type**: The specific financial service provided:
    * Swap
    * PSM
    * Debt
    * Leverage
  * **attribute\_schema**: Currently unused; initially intended to validate static and hybrid attributes.
  * **implementation\_type**: Either VM or Custom (native - see below)

### Token

Tokens represent fungible tradeable assets on a blockchain. Users interact with protocols primarily to buy, sell, or provide liquidity for tokens. While ERC20 is the most common standard, Tycho supports other token types as well.

Tycho automatically detects and ingests new tokens when a ProtocolComponent using that token is ingested in the DB. Upon detection, we run test transactions to determine the token's behavior.

**Attributes:**

* **Address**: The blockchain address that uniquely identifies the token
* **Decimals**: Number of decimal places used to represent token values
* **Symbol**: Short human-readable identifier (e.g., ETH, USDC)
* **Tax**: Token transfer tax in basis points, averaged across simulated transfers
* **Gas**: Cost to transfer the token in the blockchain's native compute units
* **Chain**: The blockchain where the token is deployed
* **Quality**: Score from 0-100 indicating token reliability:
  * 100: Standard token with normal behavior
  * 75: Rebase token (supply adjusts automatically)
  * 50: Fee token (charges fees on transfers)
  * 10: Failed initial token analysis
  * 9-5: Failed subsequent analysis after creation
  * 0: Could not extract decimals from on-chain data

### ProtocolComponent

ProtocolComponents represent specific operations that can be executed on token sets within a ProtocolSystem. Examples include liquidity pools in DEXes or lending markets in lending protocols.

A new ProtocolComponent is created whenever a new operation becomes available for a set of tokens such as when a new trading pair is deployed on a DEX.

**Attributes:**

* **id**: A unique identifier for the component
* **protocol\_system**: The parent protocol system
* **protocol\_type\_name**: Subtype classification for filtering components
* **chain**: Blockchain where the component operates
* **tokens**: Addresses of tokens this component works with
* **contract\_addresses**: Smart contracts involved in executing operations (may be empty for native implementations)
* **static\_attributes**: Constant properties known at creation time, including:
  * Attributes used to filter components (e.g. RPC and/or DB queries)
  * Parameters needed to execute operations (fees, factory addresses, pool keys)
* **creation\_tx**: Transaction hash that created this component
* **created\_at**: Timestamp of component creation

Each component also has **dynamic attributes** that change over time and contain state required to simulate operations.

## Indexer

The indexer subsystem processes blockchain data, maintains an up-to-date representation of entities and provides RPC and Websocket endpoints exposing those entities to clients.

### Extractor

An Extractor processes incoming blockchain data, either at the block level or at shorter intervals (e.g. mempool data or partial blocks from builders).

The Extractor:

1. Pushes finalized state changes to permanent storage
2. Stores unfinalized data in system buffers (see ReorgBuffers below)
3. Performs basic validation, such as checking for the existence of related entities and verifying the connectedness of incoming data
4. Aggregates processed changes and broadcasts them to connected clients
5. Handles chain reorganizations by reverting changes in buffers and sending correction messages to clients

### Versioning

Tycho's persistence layer tracks state changes at the transaction level. This granular versioning enables future use cases such as:

* Replay changes transaction by transaction for backtesting
* Historical analysis of protocol behavior

The default storage backend (PostgreSQL) maintains versioned data up to a configurable time horizon. Older changes are pruned to conserve storage space and maintain query performance.

{% hint style="info" %}
While the system supports versioning, alternative persistence implementations aren't required to implement this feature.
{% endhint %}

### Reorg Buffer

ReorgBuffers store unfinalized blockchain state changes that haven't yet reached sufficient confirmation depth.

This approach allows Tycho to:

1. Respond to queries with the latest state by merging buffer data with permanent storage
2. Handle chain reorganizations by rolling back unconfirmed changes
3. Send precise correction messages to clients when previously reported states are invalidated

When a reorganization occurs, the system uses these buffers to calculate exactly what data needs correction, minimizing disruption to connected applications.

### Dynamic Contract Indexing (DCI)

The DCI is an extractor extension designed to dynamically identify and index dependency contracts based on supplied tracing information. The DCI relies on an integrated protocol to provide the information with which it can analyse and detect contracts that require indexing.

On a successful trace, the DCI identifies all external contracts that were called, which storage slots were accessed for those contracts, and potential retriggers for the entry point. A retrigger is any contract storage slot that is flagged for its potential to influence a trace result. If a retrigger slot is updated, the trace is repeated. For all identified contracts, the code and relevant storage is fetched at the current block. Thereafter, updates for those contracts are extracted from the block messages themselves.

## Simulation

The simulation library allows clients to locally compute the outcome of potential operations without executing them on-chain, enabling efficient price discovery and impact analysis.

### Virtual Machine (VM) vs Native (Custom)

Tycho offers two approaches for simulating protocol operations:

**Virtual Machine (VM) Integration**

* Uses the blockchain's VM to execute operations
* Requires a contract that adapts the protocol's interface to Tycho's interface
* Creates a minimal local blockchain view with only the necessary contract state
* **Advantages**:
  * Faster integration of new protocols
  * No need to reimplement complex protocol math
* **Disadvantages:**
  * Significantly slower simulation compared to native implementations

**Native Implementation**

* Reimplements protocol operations directly in Rust code
* Compiles to optimized machine code for the target architecture
* May still access the VM if required, e.g. to simulate Uniswap V4 hooks
* **Advantages**:
  * Much faster simulation performance
  * More efficient for high-volume protocols
* **Disadvantages**:
  * Longer integration time
  * Requires comprehensive understanding of protocol mathematics
  * Must identify and index all relevant state variables

## Execution

### Solution

The Solution represents a complete pathway for moving tokens through one or more protocols to fulfil a trade. It bridges the gap between finding the best trade route and actually executing it on-chain.

Solutions can represent single-hop swaps, sequential multi-hop trades, or split routes where a token amount is distributed across multiple pools. See more about Solutions [here](/tycho/for-solvers/execution/encoding#models).

### Strategy

Strategies define how Solutions are translated into Transactions, offering different tradeoffs between complexity, gas efficiency, and security. They encapsulate the logic for how trades should be executed on-chain.

Tycho currently supports three distinct strategies for executing trades: **Single**, **Sequential**, and **Split**.

<figure><img src="https://1487321251-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FjrIe0oInIEt65tHqWn2w%2Fuploads%2Fgit-blob-e23945f89557e10bd0c1f4f609c9528b2711fdb2%2Fall.svg?alt=media" alt=""><figcaption><p>Diagram representing examples of the multiple types of solutions</p></figcaption></figure>

Before diving into these, it is useful to clarify a few terms:

* **Solution / Trade**: A complete plan to exchange token A for token B. This may involve routing through intermediate tokens, but it is conceptually treated as a single trade.
* **Swap/Hop**: An individual exchange between two tokens. A trade may consist of one or more swaps.

#### Single

The encoder uses the **single** strategy when a Solution has exactly one swap on one pool.

#### Sequential <a href="#sequential" id="sequential"></a>

The encoder uses the **sequential** strategy when your Solution has multiple sequential swaps, and no splits (e.g. A → B → C). Outputs from one are equal to the input to the next swap.

#### Split

With the **Split** strategy, you can encode the most advanced solutions: Trades that involve multiple swaps, where you split amounts either in parallel paths or within stages of a multi-hop route.

For more about split swaps, see [here](/tycho/for-solvers/execution/encoding#split-swaps).


# How to Contribute

Tycho is a community project that helps DEXs and Solvers coordinate.

### What you can contribute

A quick overview, there are three ways to contribute to Tycho:

* **Pick an issue**: Find issues to contribute to in the [Tycho issue tracker](https://github.com/orgs/propeller-heads/projects/2/views/1) – or propose an issue for a new feature.
* **Build an app**: Build an app using Tycho. Use the [specifications in Tycho X](https://github.com/propeller-heads/tycho-x) as an inspiration.

### How to get started

Whichever way you choose to contribute – Tycho maintainers and the community are here to help you. Before you get started:

1. Join [tycho.build](http://tycho.build/) – our telegram group for Tycho builders.
2. Reach out to [Tanay](https://t.me/tanay_j) - so that he can support you and ensure someone else isn't already working on the same project.


# Transparency

Tycho funding and governance.

### Tycho is free and open source

Tycho is, and always will be, free software, open source, and MIT licensed.

**Free hosted indexer**: Today, we host a free indexer for each chain, and we aim to maintain this indefinitely. If this ever changes, you will know at least 3 months ahead of time and have enough time to host your own indexer.

### Indexer Redundancy

We are working with independent third parties to host additional indexers, both free and paid – to add redundancy to our indexer.

### Tycho's Financial Model

Tycho finances development and maintenance through:

* **Grants:** Tycho receives grants from chains, DEXs, and others that benefit from the flow that Tycho brings.
* **Tools built on Tycho**: Useful tooling built on Tycho with a fee model (Coming soon).


# Tycho Fellows

Tycho Fellows are Solvers, Searchers, and Market Makers who work with the Propeller Foundation to bring all DeFi liquidity (across chains, pools, and tokens) to all traders.

## For Solvers & Searchers

#### Benefits as a Tycho Fellow

* **Early Access to DEXs**: Be first to access new DEXs on our development endpoint before they goes live in production.
* **Shape the future of Tycho**: Give input and prioritize new features.

#### Requirements

As a Tycho Fellow, you need to:

* **Integrate new DEXs:** Test and integrate new DEXs as soon as they are live.
* **Settle Volume on Tycho**: Settle more than > 1mio / week on Tycho Router.

If you want to become a Tycho Fellow please contact `@tanay_j` on Telegram.

## For DEXs, Auctions and Chains

Tycho Fellows can connect your DEX to most orderflow in defi.

**For DEXs**: Tycho Fellows integrate with all orderflow auctions and can quickly connect your DEX to most defi orderflow.

**For Auctions**: Tycho Fellows can serve as a competitive and diverse set of solvers in your auction. Get top quotes, competitive solutions, and optimize revenue from day 0.

**For Chains**: Help bring orderflow auctions and their users to your chain with the help of the solvers that power them.

Write us (`@tanay_j` on tg) before you launch and we'll help you start ahead.


# Indexer

Stream real-time onchain liquidity data

<figure><img src="https://1487321251-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FjrIe0oInIEt65tHqWn2w%2Fuploads%2Fgit-blob-6df8d284dba2069263c1eae12908053e6a90f63c%2Findexer.png?alt=media" alt=""><figcaption></figcaption></figure>

Tycho Indexer gives you a low-latency, reorg-aware stream of all attributes you need to simulate swaps over DEX and other onchain liquidity.

### Native and VM indexing

Tycho can track protocols in two ways:

* **For Native Simulation**: Tycho gives structured data that mirrors on-chain states, so you can simulate protocol logic outside the VM (e.g. in your own Rust rewrite of Uni v2 swap function). Useful for example if you solve analytically over the trading curves.
* **Virtual Machine (VM) Compatibility**: Tycho tracks the state of all protocol contracts so you can simulate calls over it with no network overhead (locally on revm). Used by [Protocol Simulation](/tycho/for-solvers/simulation) to simulate key protocol functions (swap, price, derivatives etc.).

Native integrations are more effort, but run faster (\~1-5 microseconds or less per simulation), VM integrations are easier to do but run slower (\~100–1000 microseconds per simulation).

#### What Makes Tycho Unique?

* **Complete Protocol Systems**: Tycho doesn’t just track standalone data; it indexes whole systems, like Uniswap pools or Balancer components, even detecting new elements as they’re created.
* **Detailed Component Data**: For each tracked protocol component, Tycho records not just static values (like fees or token pairs) but also dynamic state changes, ensuring you have all you need to replicate the onchain state.

#### Leveraging Substreams

Tycho Indexer leverages Substreams, a robust and scalable indexing framework by StreamingFast.

While Tycho currently uses Substreams to deliver high-performance indexing, our architecture is designed to be flexible, supporting future integrations with other data sources.

### A Simple Setup

Setting up using Tycho is simple with the [tycho client](/tycho/for-solvers/indexer/tycho-client).

Available as a CLI binary, rust crate, or python package.


# Tycho RPC

Tycho exposes data through two mechanisms, the RPC and the stream. The RPC provides you access to static data, like the state of a component at a given block or extended information about the tokens it has found. For streaming data, we recommend using the [Tycho Client](/tycho/for-solvers/indexer/tycho-client). This guide documents the RPC interfaces.

### Token Information

Tycho stream provides only the token addresses that Protocol Components use. If you require more token information, you can request using [Tycho RPC](/tycho/for-solvers/indexer/tycho-rpc)'s [#v1-tokens](#v1-tokens "mention")endpoint. This service allows filtering by both quality and activity.

#### Quality Token Quality Ratings

The quality rating system helps you quickly assess token's specific properties:

* **100**: Normal ERC-20 Token behavior
* **75**: Rebasing token
* **50**: Fee-on-transfer token
* **10**: Token analysis failed at first detection
* **9-5**: Token analysis kept failing on re-analysis after creation; 5 is the floor
* **0**: Failed to extract attributes, like Decimal or Symbol

{% hint style="info" %}
The Token Quality Analysis was developed to aid Tycho Simulation in filtering out tokens that behave differently from standard ERC-20 Tokens. The analysis is under constant improvement and can provide wrong information.
{% endhint %}

## API Documentation

This section documents Tycho's RPC API. Full swagger docs are available at: <https://tycho-beta.propellerheads.xyz/docs/>

## Health check endpoint

> This endpoint is used to check the health of the service.

```json
{"openapi":"3.0.3","info":{"title":"Tycho-Indexer RPC","version":"0.66.2"},"servers":[{"url":"https://tycho-beta.propellerheads.xyz","description":"PropellerHeads hosted service for Ethereum"},{"url":"https://tycho-base-beta.propellerheads.xyz","description":"PropellerHeads hosted service for Base"},{"url":"https://tycho-unichain-beta.propellerheads.xyz","description":"PropellerHeads hosted service for Unichain"}],"security":[{"apiKey":[]}],"components":{"securitySchemes":{"apiKey":{"type":"apiKey","in":"header","name":"authorization","description":"Use 'sampletoken' as value for testing"}},"schemas":{"Health":{"oneOf":[{"type":"object","required":["status"],"properties":{"status":{"type":"string","enum":["Ready"]}}},{"type":"object","required":["status","message"],"properties":{"message":{"type":"string"},"status":{"type":"string","enum":["Starting"]}}},{"type":"object","required":["status","message"],"properties":{"message":{"type":"string"},"status":{"type":"string","enum":["NotReady"]}}}],"discriminator":{"propertyName":"status"}}}},"paths":{"/v1/health":{"get":{"tags":["rpc"],"summary":"Health check endpoint","description":"This endpoint is used to check the health of the service.","operationId":"health","responses":{"200":{"description":"OK","content":{"application/json":{"schema":{"$ref":"#/components/schemas/Health"}}}}}}}}}
```

## Retrieve protocol components

> This endpoint retrieves components within a specific execution environment, filtered by various\
> criteria.

```json
{"openapi":"3.0.3","info":{"title":"Tycho-Indexer RPC","version":"0.66.2"},"servers":[{"url":"https://tycho-beta.propellerheads.xyz","description":"PropellerHeads hosted service for Ethereum"},{"url":"https://tycho-base-beta.propellerheads.xyz","description":"PropellerHeads hosted service for Base"},{"url":"https://tycho-unichain-beta.propellerheads.xyz","description":"PropellerHeads hosted service for Unichain"}],"security":[{"apiKey":[]}],"components":{"securitySchemes":{"apiKey":{"type":"apiKey","in":"header","name":"authorization","description":"Use 'sampletoken' as value for testing"}},"schemas":{"ProtocolComponentsRequestBody":{"type":"object","required":["protocol_system"],"properties":{"chain":{"$ref":"#/components/schemas/Chain"},"component_ids":{"type":"array","items":{"type":"string"},"description":"Filter by component ids","nullable":true},"pagination":{"$ref":"#/components/schemas/PaginationParams"},"protocol_system":{"type":"string","description":"Filters by protocol, required to correctly apply unconfirmed state from\nReorgBuffers"},"tvl_gt":{"type":"number","format":"double","description":"The minimum TVL of the protocol components to return, denoted in the chain's\nnative token.","nullable":true}},"additionalProperties":false},"Chain":{"type":"string","description":"Currently supported Blockchains","enum":["ethereum","starknet","zksync","arbitrum","base","unichain"]},"PaginationParams":{"type":"object","description":"Pagination parameter","properties":{"page":{"type":"integer","format":"int64","description":"What page to retrieve"},"page_size":{"type":"integer","format":"int64","description":"How many results to return per page"}},"additionalProperties":false},"ProtocolComponentRequestResponse":{"type":"object","description":"Response from Tycho server for a protocol components request.","required":["protocol_components","pagination"],"properties":{"pagination":{"$ref":"#/components/schemas/PaginationResponse"},"protocol_components":{"type":"array","items":{"$ref":"#/components/schemas/ProtocolComponent"}}}},"PaginationResponse":{"type":"object","required":["page","page_size","total"],"properties":{"page":{"type":"integer","format":"int64"},"page_size":{"type":"integer","format":"int64"},"total":{"type":"integer","format":"int64","description":"The total number of items available across all pages of results"}},"additionalProperties":false},"ProtocolComponent":{"type":"object","description":"Represents the static parts of a protocol component.","required":["id","protocol_system","protocol_type_name","chain","tokens","contract_ids","static_attributes","creation_tx","created_at"],"properties":{"chain":{"$ref":"#/components/schemas/Chain"},"change":{"$ref":"#/components/schemas/ChangeType"},"contract_ids":{"type":"array","items":{"type":"string"},"description":"Contract addresses involved in the components operations (may be empty for\nnative implementations)"},"created_at":{"type":"string","format":"date-time","description":"Date time of creation in UTC time"},"creation_tx":{"type":"string","description":"Transaction hash which created this component"},"id":{"type":"string","description":"Unique identifier for this component"},"protocol_system":{"type":"string","description":"Protocol system this component is part of"},"protocol_type_name":{"type":"string","description":"Type of the protocol system"},"static_attributes":{"type":"object","description":"Constant attributes of the component","additionalProperties":{"type":"string"}},"tokens":{"type":"array","items":{"type":"string"},"description":"Token addresses the component operates on"}}},"ChangeType":{"type":"string","enum":["Update","Deletion","Creation","Unspecified"]}}},"paths":{"/v1/protocol_components":{"post":{"tags":["rpc"],"summary":"Retrieve protocol components","description":"This endpoint retrieves components within a specific execution environment, filtered by various\ncriteria.","operationId":"protocol_components","requestBody":{"content":{"application/json":{"schema":{"$ref":"#/components/schemas/ProtocolComponentsRequestBody"}}},"required":true},"responses":{"200":{"description":"OK","content":{"application/json":{"schema":{"$ref":"#/components/schemas/ProtocolComponentRequestResponse"}}}}}}}}}
```

## Retrieve protocol states

> This endpoint retrieves the state of protocols within a specific execution environment.

```json
{"openapi":"3.0.3","info":{"title":"Tycho-Indexer RPC","version":"0.66.2"},"servers":[{"url":"https://tycho-beta.propellerheads.xyz","description":"PropellerHeads hosted service for Ethereum"},{"url":"https://tycho-base-beta.propellerheads.xyz","description":"PropellerHeads hosted service for Base"},{"url":"https://tycho-unichain-beta.propellerheads.xyz","description":"PropellerHeads hosted service for Unichain"}],"security":[{"apiKey":[]}],"components":{"securitySchemes":{"apiKey":{"type":"apiKey","in":"header","name":"authorization","description":"Use 'sampletoken' as value for testing"}},"schemas":{"ProtocolStateRequestBody":{"type":"object","description":"Max page size supported is 100","required":["protocol_system"],"properties":{"chain":{"$ref":"#/components/schemas/Chain"},"include_balances":{"type":"boolean","description":"Whether to include account balances in the response. Defaults to true."},"pagination":{"$ref":"#/components/schemas/PaginationParams"},"protocol_ids":{"type":"array","items":{"type":"string"},"description":"Filters response by protocol components ids","nullable":true},"protocol_system":{"type":"string","description":"Filters by protocol, required to correctly apply unconfirmed state from\nReorgBuffers"},"version":{"$ref":"#/components/schemas/VersionParam"}},"additionalProperties":false},"Chain":{"type":"string","description":"Currently supported Blockchains","enum":["ethereum","starknet","zksync","arbitrum","base","unichain"]},"PaginationParams":{"type":"object","description":"Pagination parameter","properties":{"page":{"type":"integer","format":"int64","description":"What page to retrieve"},"page_size":{"type":"integer","format":"int64","description":"How many results to return per page"}},"additionalProperties":false},"VersionParam":{"type":"object","description":"The version of the requested state, given as either a timestamp or a block.\n\nIf block is provided, the state at that exact block is returned. Will error if the block\nhas not been processed yet. If timestamp is provided, the state at the latest block before\nthat timestamp is returned.\nDefaults to the current time.","properties":{"block":{"allOf":[{"$ref":"#/components/schemas/BlockParam"}],"nullable":true},"timestamp":{"type":"string","format":"date-time","nullable":true}},"additionalProperties":false},"BlockParam":{"type":"object","properties":{"chain":{"allOf":[{"$ref":"#/components/schemas/Chain"}],"nullable":true},"hash":{"type":"string","nullable":true},"number":{"type":"integer","format":"int64","nullable":true}},"additionalProperties":false},"ProtocolStateRequestResponse":{"type":"object","required":["states","pagination"],"properties":{"pagination":{"$ref":"#/components/schemas/PaginationResponse"},"states":{"type":"array","items":{"$ref":"#/components/schemas/ResponseProtocolState"}}}},"PaginationResponse":{"type":"object","required":["page","page_size","total"],"properties":{"page":{"type":"integer","format":"int64"},"page_size":{"type":"integer","format":"int64"},"total":{"type":"integer","format":"int64","description":"The total number of items available across all pages of results"}},"additionalProperties":false},"ResponseProtocolState":{"type":"object","description":"Protocol State struct for the response from Tycho server for a protocol state request.","required":["component_id","attributes","balances"],"properties":{"attributes":{"type":"object","description":"Attributes of the component. If an attribute's value is a `bigint`,\nit will be encoded as a big endian signed hex string.","additionalProperties":{"type":"string"}},"balances":{"type":"object","description":"Sum aggregated balances of the component","additionalProperties":{"type":"string"}},"component_id":{"type":"string","description":"Component id this state belongs to"}}}}},"paths":{"/v1/protocol_state":{"post":{"tags":["rpc"],"summary":"Retrieve protocol states","description":"This endpoint retrieves the state of protocols within a specific execution environment.","operationId":"protocol_state","requestBody":{"content":{"application/json":{"schema":{"$ref":"#/components/schemas/ProtocolStateRequestBody"}}},"required":true},"responses":{"200":{"description":"OK","content":{"application/json":{"schema":{"$ref":"#/components/schemas/ProtocolStateRequestResponse"}}}}}}}}}
```

## Retrieve protocol systems

> This endpoint retrieves the protocol systems available in the indexer.

```json
{"openapi":"3.0.3","info":{"title":"Tycho-Indexer RPC","version":"0.66.2"},"servers":[{"url":"https://tycho-beta.propellerheads.xyz","description":"PropellerHeads hosted service for Ethereum"},{"url":"https://tycho-base-beta.propellerheads.xyz","description":"PropellerHeads hosted service for Base"},{"url":"https://tycho-unichain-beta.propellerheads.xyz","description":"PropellerHeads hosted service for Unichain"}],"security":[{"apiKey":[]}],"components":{"securitySchemes":{"apiKey":{"type":"apiKey","in":"header","name":"authorization","description":"Use 'sampletoken' as value for testing"}},"schemas":{"ProtocolSystemsRequestBody":{"type":"object","properties":{"chain":{"$ref":"#/components/schemas/Chain"},"pagination":{"$ref":"#/components/schemas/PaginationParams"}},"additionalProperties":false},"Chain":{"type":"string","description":"Currently supported Blockchains","enum":["ethereum","starknet","zksync","arbitrum","base","unichain"]},"PaginationParams":{"type":"object","description":"Pagination parameter","properties":{"page":{"type":"integer","format":"int64","description":"What page to retrieve"},"page_size":{"type":"integer","format":"int64","description":"How many results to return per page"}},"additionalProperties":false},"ProtocolSystemsRequestResponse":{"type":"object","required":["protocol_systems","pagination"],"properties":{"pagination":{"$ref":"#/components/schemas/PaginationResponse"},"protocol_systems":{"type":"array","items":{"type":"string"},"description":"List of currently supported protocol systems"}}},"PaginationResponse":{"type":"object","required":["page","page_size","total"],"properties":{"page":{"type":"integer","format":"int64"},"page_size":{"type":"integer","format":"int64"},"total":{"type":"integer","format":"int64","description":"The total number of items available across all pages of results"}},"additionalProperties":false}}},"paths":{"/v1/protocol_systems":{"post":{"tags":["rpc"],"summary":"Retrieve protocol systems","description":"This endpoint retrieves the protocol systems available in the indexer.","operationId":"protocol_systems","requestBody":{"content":{"application/json":{"schema":{"$ref":"#/components/schemas/ProtocolSystemsRequestBody"}}},"required":true},"responses":{"200":{"description":"OK","content":{"application/json":{"schema":{"$ref":"#/components/schemas/ProtocolSystemsRequestResponse"}}}}}}}}}
```

## Retrieve tokens

> This endpoint retrieves tokens for a specific execution environment, filtered by various\
> criteria. The tokens are returned in a paginated format.

```json
{"openapi":"3.0.3","info":{"title":"Tycho-Indexer RPC","version":"0.66.2"},"servers":[{"url":"https://tycho-beta.propellerheads.xyz","description":"PropellerHeads hosted service for Ethereum"},{"url":"https://tycho-base-beta.propellerheads.xyz","description":"PropellerHeads hosted service for Base"},{"url":"https://tycho-unichain-beta.propellerheads.xyz","description":"PropellerHeads hosted service for Unichain"}],"security":[{"apiKey":[]}],"components":{"securitySchemes":{"apiKey":{"type":"apiKey","in":"header","name":"authorization","description":"Use 'sampletoken' as value for testing"}},"schemas":{"TokensRequestBody":{"type":"object","properties":{"chain":{"$ref":"#/components/schemas/Chain"},"min_quality":{"type":"integer","format":"int32","description":"Quality is between 0-100, where:\n- 100: Normal ERC-20 Token behavior\n- 75: Rebasing token\n- 50: Fee-on-transfer token\n- 10: Token analysis failed at first detection\n- 5: Token analysis failed multiple times (after creation)\n- 0: Failed to extract attributes, like Decimal or Symbol","nullable":true},"pagination":{"$ref":"#/components/schemas/PaginationParams"},"token_addresses":{"type":"array","items":{"type":"string"},"description":"Filters tokens by addresses","nullable":true},"traded_n_days_ago":{"type":"integer","format":"int64","description":"Filters tokens by recent trade activity","nullable":true,"minimum":0}},"additionalProperties":false},"Chain":{"type":"string","description":"Currently supported Blockchains","enum":["ethereum","starknet","zksync","arbitrum","base","unichain"]},"PaginationParams":{"type":"object","description":"Pagination parameter","properties":{"page":{"type":"integer","format":"int64","description":"What page to retrieve"},"page_size":{"type":"integer","format":"int64","description":"How many results to return per page"}},"additionalProperties":false},"TokensRequestResponse":{"type":"object","description":"Response from Tycho server for a tokens request.","required":["tokens","pagination"],"properties":{"pagination":{"$ref":"#/components/schemas/PaginationResponse"},"tokens":{"type":"array","items":{"$ref":"#/components/schemas/ResponseToken"}}}},"PaginationResponse":{"type":"object","required":["page","page_size","total"],"properties":{"page":{"type":"integer","format":"int64"},"page_size":{"type":"integer","format":"int64"},"total":{"type":"integer","format":"int64","description":"The total number of items available across all pages of results"}},"additionalProperties":false},"ResponseToken":{"type":"object","description":"Token struct for the response from Tycho server for a tokens request.","required":["chain","address","symbol","decimals","tax","gas","quality"],"properties":{"address":{"type":"string","description":"The address of this token as hex encoded string"},"chain":{"$ref":"#/components/schemas/Chain"},"decimals":{"type":"integer","format":"int32","description":"The number of decimals used to represent token values","minimum":0},"gas":{"type":"array","items":{"type":"integer","format":"int64","nullable":true,"minimum":0},"description":"Gas usage of the token, currently is always a single averaged value"},"quality":{"type":"integer","format":"int32","description":"Quality is between 0-100, where:\n- 100: Normal ERC-20 Token behavior\n- 75: Rebasing token\n- 50: Fee-on-transfer token\n- 10: Token analysis failed at first detection\n- 5: Token analysis failed multiple times (after creation)\n- 0: Failed to extract attributes, like Decimal or Symbol","minimum":0},"symbol":{"type":"string","description":"A shorthand symbol for this token (not unique)"},"tax":{"type":"integer","format":"int64","description":"The tax this token charges on transfers in basis points","minimum":0}}}}},"paths":{"/v1/tokens":{"post":{"tags":["rpc"],"summary":"Retrieve tokens","description":"This endpoint retrieves tokens for a specific execution environment, filtered by various\ncriteria. The tokens are returned in a paginated format.","operationId":"tokens","requestBody":{"content":{"application/json":{"schema":{"$ref":"#/components/schemas/TokensRequestBody"}}},"required":true},"responses":{"200":{"description":"OK","content":{"application/json":{"schema":{"$ref":"#/components/schemas/TokensRequestResponse"}}}}}}}}}
```

## Retrieve contract states

> This endpoint retrieves the state of contracts within a specific execution environment. If no\
> contract ids are given, all contracts are returned. Note that \`protocol\_system\` is not a filter;\
> it's a way to specify the protocol system associated with the contracts requested and is used to\
> ensure that the correct extractor's block status is used when querying the database. If omitted,\
> the block status will be determined by a random extractor, which could be risky if the extractor\
> is out of sync. Filtering by protocol system is not currently supported on this endpoint and\
> should be done client side.

```json
{"openapi":"3.0.3","info":{"title":"Tycho-Indexer RPC","version":"0.66.2"},"servers":[{"url":"https://tycho-beta.propellerheads.xyz","description":"PropellerHeads hosted service for Ethereum"},{"url":"https://tycho-base-beta.propellerheads.xyz","description":"PropellerHeads hosted service for Base"},{"url":"https://tycho-unichain-beta.propellerheads.xyz","description":"PropellerHeads hosted service for Unichain"}],"security":[{"apiKey":[]}],"components":{"securitySchemes":{"apiKey":{"type":"apiKey","in":"header","name":"authorization","description":"Use 'sampletoken' as value for testing"}},"schemas":{"StateRequestBody":{"type":"object","description":"Maximum page size for this endpoint is 100","properties":{"chain":{"$ref":"#/components/schemas/Chain"},"contract_ids":{"type":"array","items":{"type":"string"},"description":"Filters response by contract addresses","nullable":true},"pagination":{"$ref":"#/components/schemas/PaginationParams"},"protocol_system":{"type":"string","description":"Does not filter response, only required to correctly apply unconfirmed state\nfrom ReorgBuffers"},"version":{"$ref":"#/components/schemas/VersionParam"}},"additionalProperties":false},"Chain":{"type":"string","description":"Currently supported Blockchains","enum":["ethereum","starknet","zksync","arbitrum","base","unichain"]},"PaginationParams":{"type":"object","description":"Pagination parameter","properties":{"page":{"type":"integer","format":"int64","description":"What page to retrieve"},"page_size":{"type":"integer","format":"int64","description":"How many results to return per page"}},"additionalProperties":false},"VersionParam":{"type":"object","description":"The version of the requested state, given as either a timestamp or a block.\n\nIf block is provided, the state at that exact block is returned. Will error if the block\nhas not been processed yet. If timestamp is provided, the state at the latest block before\nthat timestamp is returned.\nDefaults to the current time.","properties":{"block":{"allOf":[{"$ref":"#/components/schemas/BlockParam"}],"nullable":true},"timestamp":{"type":"string","format":"date-time","nullable":true}},"additionalProperties":false},"BlockParam":{"type":"object","properties":{"chain":{"allOf":[{"$ref":"#/components/schemas/Chain"}],"nullable":true},"hash":{"type":"string","nullable":true},"number":{"type":"integer","format":"int64","nullable":true}},"additionalProperties":false},"StateRequestResponse":{"type":"object","description":"Response from Tycho server for a contract state request.","required":["accounts","pagination"],"properties":{"accounts":{"type":"array","items":{"$ref":"#/components/schemas/ResponseAccount"}},"pagination":{"$ref":"#/components/schemas/PaginationResponse"}}},"ResponseAccount":{"type":"object","description":"Account struct for the response from Tycho server for a contract state request.\n\nCode is serialized as a hex string instead of a list of bytes.","required":["chain","address","title","slots","native_balance","token_balances","code","code_hash","balance_modify_tx","code_modify_tx"],"properties":{"address":{"type":"string","description":"The address of the account as hex encoded string"},"balance_modify_tx":{"type":"string","description":"Transaction hash which last modified native balance"},"chain":{"$ref":"#/components/schemas/Chain"},"code":{"type":"string","description":"The accounts code as hex encoded string"},"code_hash":{"type":"string","description":"The hash of above code"},"code_modify_tx":{"type":"string","description":"Transaction hash which last modified code"},"creation_tx":{"type":"string","description":"Transaction hash which created the account","nullable":true},"native_balance":{"type":"string","description":"The balance of the account in the native token"},"slots":{"type":"object","description":"Contract storage map of hex encoded string values","additionalProperties":{"type":"string"}},"title":{"type":"string","description":"The title of the account usualy specifying its function within the protocol"},"token_balances":{"type":"object","description":"Balances of this account in other tokens (only tokens balance that are\nrelevant to the protocol are returned here)","additionalProperties":{"type":"string"}}}},"PaginationResponse":{"type":"object","required":["page","page_size","total"],"properties":{"page":{"type":"integer","format":"int64"},"page_size":{"type":"integer","format":"int64"},"total":{"type":"integer","format":"int64","description":"The total number of items available across all pages of results"}},"additionalProperties":false}}},"paths":{"/v1/contract_state":{"post":{"tags":["rpc"],"summary":"Retrieve contract states","description":"This endpoint retrieves the state of contracts within a specific execution environment. If no\ncontract ids are given, all contracts are returned. Note that `protocol_system` is not a filter;\nit's a way to specify the protocol system associated with the contracts requested and is used to\nensure that the correct extractor's block status is used when querying the database. If omitted,\nthe block status will be determined by a random extractor, which could be risky if the extractor\nis out of sync. Filtering by protocol system is not currently supported on this endpoint and\nshould be done client side.","operationId":"contract_state","requestBody":{"content":{"application/json":{"schema":{"$ref":"#/components/schemas/StateRequestBody"}}},"required":true},"responses":{"200":{"description":"OK","content":{"application/json":{"schema":{"$ref":"#/components/schemas/StateRequestResponse"}}}}}}}}}
```


# Tycho Client

Tycho Client helps you consume data from Tycho Indexer. It's the recommended way to connect to the Indexer data stream, whether you're using our [hosted endpoint](/tycho/for-solvers/hosted-endpoints) or running your own instance.

In this guide, you'll learn more about the Tycho Client and the streamed data models.

{% hint style="success" %}
If you are developing in Rust and is using Tycho to simulate DeFi Protocol's behavior, we recommend checking out our [Simulation](/tycho/for-solvers/simulation) package - this tool extends Tycho Client's data streaming functionality with powerful simulation capabilities.
{% endhint %}

{% hint style="info" %}
**✨ New: Sub-Second Latency with Partial Blocks**

Tycho now provides early support for partial blocks on Base, enabling sub-second latency by streaming pre-confirmation updates. Enable via `--partial-blocks` (CLI), `partial_blocks=True` (Python), or `.enable_partial_blocks()` (Rust). See [Streaming Options](#streaming-options) below for details.
{% endhint %}

### Key Features

* **Real-Time Streaming**: Get low-latency updates to stay in sync with the latest protocol changes. Discover new pools as they’re created.
* **TVL Filtering**: Receive updates only for pools exceeding a specified TVL threshold (denominated in the Chain's Native Token).
* **Support for multiple protocols and chains**

### Available Clients

The client is written in Rust and available as:

* [Rust Client](/tycho/for-solvers/indexer/tycho-client/rust-client)
* [Binary / CLI](/tycho/for-solvers/indexer/tycho-client/binary-cli)
* [Python Client](/tycho/for-solvers/indexer/tycho-client/python-client)

Follow one of the guides above to learn how to set up the client appropriate for you.

We welcome community contributions to expand language support. See our contribution guidelines [How to Contribute](/tycho/about/how-to-contribute).

***

## Authentication

Interacting with the hosted Tycho Indexer requires a personalized API Key.

1. **Get a base key**: Message [@fynd\_portal\_bot](https://t.me/fynd_portal_bot) on Telegram to receive a Tycho Fynd key. This gives you access to [Tycho Fynd endpoints](/tycho/for-solvers/hosted-endpoints#tycho-fynd).
2. **Need full Tycho Indexer access?** Once you have a base key, DM `@tanay_j` on Telegram to request an upgrade.

***

## Usage

Tycho Client provides a stream of protocol components, snapshots, their state changes, and associated tokens. For simplicity, we will use Tycho Client Binary as a reference, but the parameters described below are also available for our Rust and Python versions.

{% hint style="info" %}
Note: *While Tycho takes **chain** as a parameter, it is designed to support streaming from a single chain. If you want to consume data from multiple chains you will need to use more than one client connection.*
{% endhint %}

### Component Filtering

You can request individual pools or use a minimum TVL threshold to filter the components. If you choose minimum TVL tracking, Tycho-client will automatically add snapshots for any components that exceed the TVL threshold, e.g., because more liquidity was provided. It will also notify you and remove any components that fall below the TVL threshold. Note that the TVL values are estimates intended solely for filtering the most relevant components.

#### TVL Filtering <a href="#tvl-filtering" id="tvl-filtering"></a>

{% hint style="info" %}
Tycho indexes all the components in a Protocol. TVL filtering is highly encouraged to speed up data transfer and processing times by reducing the number of returned components.
{% endhint %}

**TVL is measured in the chain's native currency.** Since native tokens have different USD values, the CLI default (`--min-tvl`) is chain-dependent:

| Chain                                                           | Native Token | Default `--min-tvl` (\~$20K USD) |
| --------------------------------------------------------------- | ------------ | -------------------------------- |
| Ethereum, Arbitrum, Base, Unichain, Robinhood, Starknet, ZkSync | ETH          | 10                               |
| Polygon                                                         | POL          | 200,000                          |
| Plasma                                                          | XPL          | 200,000                          |
| BSC                                                             | BNB          | 32                               |

You can filter by TVL in 2 ways:

1. **Set an exact TVL boundary**:

```bash
tycho-client --min-tvl 100 --exchange uniswap_v2
```

This will stream updates for all components whose TVL exceeds the minimum threshold set. Note: if a pool fluctuates in TVL close to this boundary, the client will emit a message to add/remove that pool every time it crosses that boundary. To mitigate this, please use the ranged tv boundary described below.

2. **Set a ranged TVL boundary (recommended)**:

```bash
tycho-client --remove-tvl-threshold 95 --add-tvl-threshold 100 --exchange uniswap_v3
```

This will stream state updates for all components whose TVL exceeds the `add-tvl-threshold`. It will continue to track already added components if they drop below the `add-tvl-threshold`, only emitting a message to remove them if they drop below `remove-tvl-threshold`.

#### Streaming Options <a href="#streaming-options" id="streaming-options"></a>

Tycho Client supports several options to customize the data stream. These are available as CLI flags, Rust builder methods, and Python parameters. Refer to each client's documentation for usage details.

| Option                  | Description                                        | When to use                    |
| ----------------------- | -------------------------------------------------- | ------------------------------ |
| **Partial blocks**      | Stream pre-confirmation blocks                     | For lower stream latency       |
| **No state**            | Stream only component metadata and tokens          | For lower stream latency       |
| **Include TVL**         | Attach approximate TVL estimates to each component | For getting components TVL     |
| **No TLS**              | Use unencrypted transports (http/ws)               | For local self-hosted indexers |
| **Disable compression** | Turn off stream message compression                | *Debugging Only*               |

{% hint style="info" %}
**Note:** `disable compression` and `no tls` are not intended to be used with the [hosted](/tycho/for-solvers/hosted-endpoints) Tycho Indexer endpoints.
{% endhint %}

<details>

<summary><strong>Details:</strong> <strong>Partial Blocks</strong></summary>

Some chains, such as [Base](https://docs.base.org/building-with-base/differences/flashblocks), support *flash blocks* - pre-confirmation updates that contain parts of a future block before its construction is finished. When `partial blocks` is enabled, Tycho streams these incremental updates as they arrive, giving you sub-block latency. On chains without flash block support, enabling this flag is unsupported.

{% hint style="warning" %}
Block hashes in partial block messages are **unstable** — they change between partial updates and will differ from the final block hash. Do not use them as persistent identifiers or cache keys. See the [Substreams documentation](https://docs.substreams.dev/reference-material/chain-support/flashblocks#developing-for-partial-blocks) for details.
{% endhint %}

</details>

<details>

<summary><strong>Details: No State</strong></summary>

By default, the first sync message includes full component snapshots, and every subsequent block includes state deltas (reserves, balances, contract storage). If you only need to discover which components exist and which tokens they involve, such as to build a pool registry or monitor new deployments, you can disable state monitoring with `no state`. This significantly reduces message sizes, startup time, and processing overhead, as both snapshots and per-block state updates are omitted entirely.

</details>

<details>

<summary><strong>Details: Include TVL</strong></summary>

When enabled, each message includes an approximate TVL estimate for every tracked component. This is useful for building dashboards or for ranking pools by liquidity. Note that enabling this option increases startup latency: for each snapshot request, the client makes additional RPC calls to fetch token prices and compute TVL for all tracked components. This overhead scales with the number of components you're tracking.

</details>

***

## Understanding Tycho Client Messages

Tycho emits data in an easy-to-read JSON format. Get granular updates on each block:

* **Snapshots** for complete component (or pool) states,
* **Deltas** for specific updates, and
* **Removal notices** for components that no longer match your filtration criteria.
* **Extractor status** for keeping track of the sync status of each extractor.

<details>

<summary>Block message example</summary>

```json
{
  "state_msgs": {
    "uniswap_v2": {
      "header": {
        "hash": "0x063a4837d7689df84c3b106be6ee1a31a65afb7122f9847bf566a3f97fdd6dd7",
        "number": 21926578,
        "parent_hash": "0xef792af9f9cc6036a4b7d8fb66879162e5b6edd30a6d4f1eec817be91bc950b1",
        "revert": false
      },
      "snapshots": {
        "states": {
          "0x21b8065d10f73ee2e260e5b47d3344d3ced7596e": {
            "state": {
              "component_id": "0x21b8065d10f73ee2e260e5b47d3344d3ced7596e",
              "attributes": {
                "reserve0": "0x019cd10cabe7a7916b2963a5",
                "reserve1": "0x064e2eb1ad62df7d3620"
              },
              "balances": {
                "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2": "0x064e2eb1ad62df7d3620",
                "0x66a0f676479cee1d7373f3dc2e2952778bff5bd6": "0x019cd10cabe7a7916b2963a5"
              }
            },
            "component": {
              "id": "0x21b8065d10f73ee2e260e5b47d3344d3ced7596e",
              "protocol_system": "uniswap_v2",
              "protocol_type_name": "uniswap_v2_pool",
              "chain": "ethereum",
              "tokens": [
                "0x66a0f676479cee1d7373f3dc2e2952778bff5bd6",
                "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2"
              ],
              "contract_ids": [],
              "static_attributes": {
                "pool_address": "0x21b8065d10f73ee2e260e5b47d3344d3ced7596e",
                "fee": "0x1e"
              },
              "change": "Creation",
              "creation_tx": "0xdd4b8bb7d2965ff7aa72e1c588fa0b57a69c83cad511fff0ae8356617c5e6fa3",
              "created_at": "2020-12-22T17:13:12"
            }
          },
          "0xa43fe16908251ee70ef74718545e4fe6c5ccec9f": {
            "state": {
              "component_id": "0xa43fe16908251ee70ef74718545e4fe6c5ccec9f",
              "attributes": {
                "reserve1": "0x01a43a590836b94fa2ba",
                "reserve0": "0x1d9b4fe1831a31d214d18686b4"
              },
              "balances": {
                "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2": "0x01a43a590836b94fa2ba",
                "0x6982508145454ce325ddbe47a25d4ec3d2311933": "0x1d9b4fe1831a31d214d18686b4"
              }
            },
            "component": {
              "id": "0xa43fe16908251ee70ef74718545e4fe6c5ccec9f",
              "protocol_system": "uniswap_v2",
              "protocol_type_name": "uniswap_v2_pool",
              "chain": "ethereum",
              "tokens": [
                "0x6982508145454ce325ddbe47a25d4ec3d2311933",
                "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2"
              ],
              "contract_ids": [],
              "static_attributes": {
                "pool_address": "0xa43fe16908251ee70ef74718545e4fe6c5ccec9f",
                "fee": "0x1e"
              },
              "change": "Creation",
              "creation_tx": "0x273894b35d8c30d32e1ffa22ee6aa320cc9f55f2adbba0583594ed47c031f6f6",
              "created_at": "2023-04-14T17:21:11"
            }
          }
        },
        "vm_storage": {}
      },
      "deltas": {
        "extractor": "uniswap_v2",
        "chain": "ethereum",
        "block": {
          "number": 21926578,
          "hash": "0x063a4837d7689df84c3b106be6ee1a31a65afb7122f9847bf566a3f97fdd6dd7",
          "parent_hash": "0xef792af9f9cc6036a4b7d8fb66879162e5b6edd30a6d4f1eec817be91bc950b1",
          "chain": "ethereum",
          "ts": "2025-02-25T23:18:59"
        },
        "finalized_block_height": 21926513,
        "revert": false,
        "new_tokens": {},
        "account_updates": {},
        "state_updates": {},
        "new_protocol_components": {},
        "deleted_protocol_components": {},
        "component_balances": {},
        "component_tvl": {}
      },
      "removed_components": {}
    }
  },
  "sync_states": {
    "uniswap_v2": {
      "status": "ready",
      "hash": "0x063a4837d7689df84c3b106be6ee1a31a65afb7122f9847bf566a3f97fdd6dd7",
      "number": 21926578,
      "parent_hash": "0xef792af9f9cc6036a4b7d8fb66879162e5b6edd30a6d4f1eec817be91bc950b1",
      "revert": false
    }
  }
}
```

</details>

Each message includes block details to help you stay on track with the latest block data.

**FeedMessage**

The main outer message type. It contains both the individual SynchronizerState (one per extractor) and the StateSyncMessage (also one per extractor). Each extractor is supposed to emit one message per block (even if no changes happened in that block) and metadata about the extractor's block synchronization state. The latter allows consumers to handle delayed extractors gracefully.

**SynchronizerState** (`sync_states`**`)`**

This struct contains metadata about the extractor's block synchronization state. It allows consumers to handle delayed extractors gracefully. Extractors can have any of the following states:

* `Ready`: the extractor is in sync with the expected block
* `Advanced`: the extractor is ahead of the expected block
* `Delayed`: the extractor has fallen behind on recent blocks but is still active and trying to catch up
* `Stale`: the extractor has made no progress for a significant amount of time and is flagged to be deactivated
* `Ended`: the synchronizer has ended, usually due to a termination or an error

**StateSyncMessage** (`state_msgs` )

This struct, as the name states, serves to synchronize the state of any consumer to be up-to-date with the blockchain.

The attributes of this struct include the header (block information), snapshots, deltas, and removed components.

* *Snapshots* are provided for any components that have NOT been observed yet by the client. A snapshot contains the entire state at the header.
* *Deltas* contain state updates observed after or at the snapshot. Any components mentioned in the snapshots and deltas within the same StateSynchronization message must have the deltas applied to their snapshot to arrive at a correct state for the current header.
* *Removed components* is a map of components that should be removed by consumers. Any components mentioned here will not appear in any further messages/updates.

**Snapshots**

Snapshots are simple messages that contain the complete state of a component (ComponentWithState) along with the related contract data (ResponseAccount). Contract data is only emitted for protocols that require vm simulations, it is omitted for protocols implemented natively (like UniswapV2 - see the list of [Supported Protocols](/tycho/for-solvers/supported-protocols)and how they're implemented).

Snapshots are only emitted **once** per protocol, upon the client's startup. All the state is updated later via deltas from the next block onwards.

{% hint style="info" %}
**Note**: for related tokens, only their addresses are emitted with the component snapshots. If you require more token information, you can request using [Tycho RPC](/tycho/for-solvers/indexer/tycho-rpc)'s [Tycho RPC](/tycho/for-solvers/indexer/tycho-rpc#v1-tokens)endpoint
{% endhint %}

**ComponentWithState**

Tycho differentiates between *component* and *component state*.

The *component* itself is static: it describes, for example, which tokens are involved or how much fees are charged (if this value is static).

The *component state* is dynamic: it contains attributes that can change at any block, such as reserves, balances, etc.

**ResponseAccount**

This contains all contract data needed to perform simulations. This includes the contract address, code, storage slots, native balance, account balances, etc.

**Deltas**

Deltas contain only targeted changes to the component state. They are designed to be lightweight and always contain absolute new values. They will never contain delta values so that clients have an easy time updating their internal state.

Deltas include the following few special attributes:

* `state_updates`: Includes attribute changes, given as a component to state key-value mapping, with keys being strings and values being bytes. The attributes provided are protocol-specific. Tycho occasionally makes use of reserved attributes, see [here](https://docs.propellerheads.xyz/integrations/indexing/reserved-attributes) for more details.
* `account_updates`: Includes contract storage changes given as a contract storage key-value mapping for each involved contract address. Here, both keys and values are bytes.
* `new_protocol_components`: Components that were created on this block. Must not necessarily pass the tvl filter to appear here.
* `deleted_protocol_components`: Any components mentioned here have been removed from the protocol and are not available anymore.
* `new_tokens`: Token metadata of all newly created components.
* `component_balances`: Balances changes are emitted for every tracked protocol component.
* `component_tvl`: If there was a balance change in a tracked component, the new tvl for the component is emitted.
* `account_balances`: For protocols that need the balance (both native and ERC-20) of accounts tracked for the simulation package (like BalancerV3 which needs the Vault balances), the updated balances are emitted.

Note: exact byte encoding might differ depending on the protocol, but as a general guideline integers are big-endian encoded.


# Binary / CLI

Tycho Client CLI installation documentation

## When to use the binary client

The binary client is recommended for 2 situations:

* For a quick setup, to consume data from Tycho Indexer direct on a terminal
* To consume data from Tycho Indexer on apps developed in languages where there isn't a native tycho client available (e.g: any languages apart from Rust and Python). For the supported languages, please check the [Rust Client](/tycho/for-solvers/indexer/tycho-client/rust-client)or [Python Client](/tycho/for-solvers/indexer/tycho-client/python-client)docs.

## Installing Tycho-client

This guide provides two methods to install Tycho Client:

1. Install with Cargo (recommended for most users)
2. Download pre-built binaries from GitHub Releases

### Method 1: Install with Cargo

#### Prerequisites

* Cargo
* Rust 1.84.0 or later

```
cargo install tycho-client
```

### Method 2: Download from GitHub Releases

**Step 1: Download the pre-built binary**

For a simple, setup-free start, download the latest `tycho-client` binary release that matches your OS/architecture on [GitHub](https://github.com/propeller-heads/tycho-indexer/releases).

{% hint style="info" %}

> 💡 **Tip**: Choose the latest release unless you need a specific version.
> {% endhint %}

**Step 2: Extract the binary from the tar.gz**

Open a terminal and navigate to the directory where the file was downloaded. Run the following command to extract the contents:

```bash
tar -xvzf tycho-client-aarch64-apple-darwin-{version}.tar.gz
```

**Step 3: Link the binary to a directory in your system's PATH (recommended):**

```bash
// Ensure the binary is executable:
sudo chmod +x tycho-client
// Create symlink
sudo ln -s $(pwd)/tycho-client /usr/local/bin/tycho-client
```

<details>

<summary>Additional info on adding to PATH</summary>

NOTE: This command requires `/usr/local/bin` to be included in the system's `PATH.` While this is typically the case, there may be exceptions.

If `/usr/local/bin` is not in your `PATH`, you can either:

1. Add it to your `PATH` by exporting it:

```bash
export PATH"/usr/local/bin:$PATH"
```

2. Or create a symlink in any of the following directories (if they are in your `PATH`):

```
/bin
/sbin
/usr/bin
/usr/sbin
/usr/local/bin
/usr/local/sbin
```

</details>

**Step 4: Verify Installation**

```bash
tycho-client --version
tycho-client 0.54.0 # should match the latest version published on GitHub
```

You should see the Tycho Client version displayed. If you need more guidance, contact us via [Telegram](https://t.me/c/2288091950/1)

***

## Using Tycho Client

### Running the client

#### Step 1: Setting up API Key

If you're connecting to our hosted service, please follow our [Tycho Client](/tycho/for-solvers/indexer/tycho-client#authentication) to get an API Key. Once you have a key, export it using an environment variable

```bash
export TYCHO_AUTH_TOKEN={your_token}
```

or use the command line flag

```bash
tycho-client --auth-key {your_token}
```

#### **Step 2: Consume data from Tycho Indexer**

Now, you're all set up!

Before consuming the data, you first need to choose which protocols you want to track. You can find a list of [Supported Protocols](/tycho/for-solvers/supported-protocols) here.\
For example, to track the Uniswap V2 and V3 pools on Mainnet, with a minimum value locked of 100 ETH, run:

```bash
tycho-client --exchange uniswap_v2 --exchange uniswap_v3 --min-tvl 100 --tycho-url 
tycho-beta.propellerheads.xyz
```

Or skip secure connections entirely with `--no-tls` for local setups.

### Debugging

Since all messages are sent directly to stdout in a single line, logs are saved to a file: `./logs/dev_logs.log`. You can configure the directory with the `--log-folder` option.

### Configuring the client

For more details on using the CLI and its parameters, run:

```bash
tycho-client --help
```

For extended explanation on how each parameter works, check our [Tycho Client](/tycho/for-solvers/indexer/tycho-client#usage)guide.


# Rust Client

The rust crate provides a flexible library for developers to integrate Tycho’s real-time data into any Rust application.

{% hint style="info" %}
Tycho offers another packaged called Tycho Simulation, which uses Tycho Client to handle data streams and also implements simulations, allowing you to leverage the full power of Tycho. If your goal is to simulate the protocol's behavior, please check our [Simulation](/tycho/for-solvers/simulation) guide.
{% endhint %}

## Setup Guide

To use Tycho Client in Rust, add the following crates to your `Cargo.toml`:

```toml
[dependencies]
tycho-client = "x.y.z"
tycho-common = "x.y.z"
```

{% hint style="info" %}
**Note:** Replace `x.y.z` with the latest version from [crates.io](https://crates.io/crates/tycho-client).
{% endhint %}

**Step 2: Use Tycho-client**

From there it is easy to add a Tycho stream to your rust program like so:

```rust
// Import required dependencies
use tracing_subscriber::EnvFilter;
use tycho_client::{feed::component_tracker::ComponentFilter, stream::TychoStreamBuilder};
use tycho_common::dto::Chain;

/// Example of using the Tycho client to subscribe to exchange data streams
///
/// This example demonstrates how to:
/// 1. Initialize a connection to the Tycho service
/// 2. Set up filters for specific exchanges and pools
/// 3. Receive and process real-time updates
#[tokio::main]
async fn main() {
    // Initialize the tracing subscriber with environment-based filter configuration
    // Set RUST_LOG environment variable (e.g., RUST_LOG=info) to control logging level
    tracing_subscriber::fmt()
        .with_env_filter(EnvFilter::from_default_env())
        .init();

    // Create a new Tycho stream for Ethereum blockchain
    // The first returned value is a JoinHandle that we're ignoring here (_)
    let (_, mut receiver) =
        TychoStreamBuilder::new("tycho-beta.propellerheads.xyz", Chain::Ethereum)
            // Set authentication key
            // In production, use environment variable: std::env::var("TYCHO_AUTH_KEY").expect("...")
            .auth_key(Some("your-api-key".into()))
            // Subscribe to Uniswap V2 pools with TVL above 1000 ETH and remove the ones below 900 ETH
            .exchange("uniswap_v2", ComponentFilter::with_tvl_range(900.0, 1000.0))
            // Subscribe to specific Uniswap V3 pools by their pool IDs (contract addresses)
            .exchange(
                "uniswap_v3",
                ComponentFilter::Ids(vec![
                    // Include only these 2 UniswapV3 pools.
                    "0xCBCdF9626bC03E24f779434178A73a0B4bad62eD".to_string(), // USDC/WETH 0.3% pool
                    "0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640".to_string(), // USDC/WETH 0.05% pool
                ]),
            )
            // Build the stream client
            .build()
            .await
            .expect("Failed to build tycho stream");

    // Process incoming messages in an infinite loop
    // NOTE: This will continue until the channel is closed or the program is terminated
    while let Some(msg) = receiver.recv().await {
        // Print each received message to stdout
        println!("{:?}", msg);
    }
}
```

You can also use the client to interact with Tycho RPC for fetching static information. For example, you can fetch tokens (available at [Tycho RPC](/tycho/for-solvers/indexer/tycho-rpc#v1-tokens) endpoint) with the following:

```rust
use tycho_client::rpc::{AllTokensParams, HttpRPCClient, HttpRPCClientOptions, RPCClient};
use tycho_common::dto::Chain;

let options = HttpRPCClientOptions::new().with_auth_key(Some("my_auth_token".to_string()));
let client = HttpRPCClient::new("https://insert_tycho_url", options).unwrap();

let params = AllTokensParams::new(Chain::Ethereum, 4) // chain and request concurrency
    .with_min_quality(51)      // min token quality to filter for certain token types
    .with_traded_n_days_ago(30) // number of days since last traded
    .with_chunk_size(1000);     // pagination chunk size

let tokens = client
    .get_all_tokens(params)
    .await
    .unwrap();
    
/// Token quality is between 0-100, where:
///  - 100: Normal token
///  - 75: Rebase token
///  - 50: Fee token
///  - 10: Token analysis failed at creation
///  - 9-5: Token analysis kept failing on re-analysis after creation; 5 is the floor.
///  - 0: Failed to extract decimals onchain
```


# Python Client

A python package is available to ease integration into python-based projects. To install locally:

## Setup Guide

#### Prerequisites

* Git
* Rust 1.84.0 or later
* Python 3.9 or above

#### Install the package

```bash
pip install git+https://github.com/propeller-heads/tycho-indexer.git#subdirectory=crates/tycho-client-py
```

## Understanding and using the Python Client

The Python client is a Python wrapper around our [Rust Client](/tycho/for-solvers/indexer/tycho-client/rust-client) that enables interaction with the Tycho Indexer. It provides two main functionalities:

* **Streaming Client**: Python wrapper around [Rust Client](/tycho/for-solvers/indexer/tycho-client/rust-client) for real-time data streaming
* **RPC Client**: Pure Python implementation for querying [Tycho RPC](/tycho/for-solvers/indexer/tycho-rpc) data

### Streaming Implementation

The `TychoStream` class:

1. Locates the Rust binary (`tycho-client-cli`)
2. Spawns the binary as a subprocess
3. Configures it with parameters like URL, authentication, exchanges, and filters
4. Implements an async iterator pattern that:
   * Reads JSON output from the binary's stdout
   * Parses messages into Pydantic models
   * Handles errors and process termination

Here's one example on how to use it:

```python
import asyncio
from tycho_indexer_client import Chain, TychoStream
from decimal import Decimal

async def main():
    stream = TychoStream(
        tycho_url="localhost:8888",
        auth_token="secret_token",
        exchanges=["uniswap_v2"],
        min_tvl=Decimal(100),
        blockchain=Chain.ethereum,
    )

    await stream.start()

    async for message in stream:
        print(message)

asyncio.run(main())
```

### RPC Client Implementation

The `TychoRPCClient` class:

* Makes HTTP requests to the Tycho RPC server
* Serializes Python objects to JSON
* Deserializes JSON responses to typed Pydantic models
* Handles blockchain-specific data types like `HexBytes`

Here's one example on how to use it to fetch tokens information (available at [Tycho RPC](/tycho/for-solvers/indexer/tycho-rpc#v1-tokens) endpoint):

```python
from tycho_indexer_client import (
    TychoRPCClient,
    TokensParams,
    Chain,
    PaginationParams
)

client = TychoRPCClient("http://0.0.0.0:4242", chain=Chain.ethereum)

all_tokens = []
page = 0

while True:
    tokens = client.get_tokens(
        TokensParams(
            min_quality=51,
            traded_n_days_ago=30,
            pagination=PaginationParams(page=page, page_size=1000),
        )
    )
    
    if not tokens:
        break
    
    all_tokens.extend(tokens)
    page += 1
```


# Simulation

Simulate interactions with any protocol.

<figure><img src="https://1487321251-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FjrIe0oInIEt65tHqWn2w%2Fuploads%2Fgit-blob-c21ab708c24826713c3f13359f04649a155ba063%2Fimage.png?alt=media" alt=""><figcaption></figcaption></figure>

Tycho Simulation is a Rust crate that provides powerful tools for **interacting with protocol states**, **calculating spot prices**, and **simulating token swaps**.

The crate lives at [`crates/tycho-simulation`](https://github.com/propeller-heads/tycho-indexer/tree/main/crates/tycho-simulation/README.md) inside the [Tycho monorepo](https://github.com/propeller-heads/tycho-indexer).

{% hint style="info" %}
**✨ New: Sub-Second Latency with Partial Blocks**

Tycho now provides early support for partial blocks on Base, enabling sub-second latency by streaming pre-confirmation updates. Enable this feature with `.enable_partial_blocks()` on your `ProtocolStreamBuilder`.
{% endhint %}

## Installation

The `tycho-simulation` package is available on [crates.io](https://crates.io/crates/tycho-simulation).

Add it to your project's `Cargo.toml`:

```toml
tycho-simulation = "x.y.z"
```

{% hint style="info" %}
**Note:** Replace `x.y.z` with the latest version number from [crates.io](https://crates.io/crates/tycho-simulation). Using the latest release ensures you have the most up-to-date features and bug fixes.
{% endhint %}

## Main Interface

All protocols implement the `ProtocolSim` trait (see definition [here](https://github.com/propeller-heads/tycho-indexer/blob/main/crates/tycho-common/src/simulation/protocol_sim.rs)). It has the main methods:

#### Spot price

`spot_price` returns the pool's current marginal price.

```rust
fn spot_price(&self, base: &Token, quote: &Token) -> Result<f64, SimulationError>;
```

#### Get amount out

`get_amount_out` simulates token swaps.

```rust
fn get_amount_out(
    &self,
    amount_in: BigUint,
    token_in: &Token,
    token_out: &Token,
) -> Result<GetAmountOutResult, SimulationError>;
```

You receive a `GetAmountOutResult` , which is defined as follows:

```rust
pub struct GetAmountOutResult {
    pub amount: BigUint, // token_out amount you receive
    pub gas: BigUint, // gas cost
    pub new_state: Box<dyn ProtocolSim>, // state of the protocol after the swap
}
```

`new state` allows you to, for example, simulate consecutive swaps in the same protocol.

Please refer to the [in-code documentation](https://github.com/propeller-heads/tycho-indexer/blob/main/crates/tycho-common/src/simulation/protocol_sim.rs) of the `ProtocolSim` trait and its methods for more in-depth information.

#### Fee

`fee` returns the fee of the protocol as a ratio.\
For example if the fee is 1%, the value returned would be 0.01.

{% hint style="info" %}
If the fee is dynamic, it returns the minimal fee.
{% endhint %}

```rust
fn fee(&self) -> f64;
```

#### Get limits

`get_limits` returns a tuple containing the maximum amount in and out that can be traded between two tokens.

{% hint style="info" %}
If there are no hard limits to the swap (for example for Uniswap V2), the returned amount will be a "soft" limit, meaning that the actual amount traded could be higher but it's advised to not exceed it.
{% endhint %}

```rust
fn get_limits(
        &self,
        sell_token: Bytes,
        buy_token: Bytes,
    ) -> Result<(BigUint, BigUint), SimulationError>;
```

#### Query pool swap

`query_pool_swap` returns the swap volume that achieves a price goal on the pool, together with the pool's state after that swap.

```rust
fn query_pool_swap(&self, params: &QueryPoolSwapParams) -> Result<PoolSwap, SimulationError>;
```

The `SwapConstraint` you pass in `QueryPoolSwapParams` sets the goal:

* `SwapConstraint::TradeLimitPrice` — maximise the trade while keeping `amount_out / amount_in` at or above a limit price.
* `SwapConstraint::PoolTargetPrice` — move the pool's marginal price down to a target price.

Both variants take a `tolerance` fraction that loosens the search, and optional `min_amount_in` / `max_amount_in` bounds. Prices use `token_out` (numerator) per `token_in` (denominator), net of all fees.

`Price` represents a price as a rational fraction (numerator / denominator).

```rust
pub struct Price {
    pub numerator: BigUint,
    pub denominator: BigUint,
}
```

`PoolSwap` holds the resulting trade, read through its accessors:

```rust
pool_swap.amount_in();     // &BigUint — token_in sold to the pool
pool_swap.amount_out();    // &BigUint — token_out bought from the pool
pool_swap.new_state();     // &dyn ProtocolSim — the pool after the swap
pool_swap.price_points();  // &Option<Vec<PricePoint>>
```

`price_points` are the points on the price curve the search passed through. Reuse them as bounds for subsequent searches on the same pool.

{% hint style="info" %}
Not every protocol implements `query_pool_swap`. Those that don't return a `SimulationError`.
{% endhint %}

Please refer to the [in-code documentation](https://github.com/propeller-heads/tycho-indexer/blob/main/crates/tycho-common/src/simulation/protocol_sim.rs) of the `ProtocolSim` trait and its methods for more in-depth information.

## Streaming Protocol States

To maintain up-to-date states of the protocols you wish to simulate over, you can use a Tycho Indexer stream. Such a stream can be set up in 2 easy steps:

#### Step 1: Fetch tokens

Collect token metadata up front and pass it to the stream builder in step 2. This token set is used to decode startup snapshots and initialize protocol states correctly. To simplify this, a util function called `load_all_tokens` is supplied and can be used as follows:

```rust
use tycho_simulation::utils::load_all_tokens;
use tycho_common::models::Chain;

let all_tokens = load_all_tokens(
            "tycho-beta.propellerheads.xyz",  // tycho url
            false,                            // no_tls (this flag disables tls)
            Some("your-api-token"),           // auth key
            true,                             // compression
            Chain::Ethereum,                  // chain
            None,                             // min quality (defaults to 100: ERC20-like tokens only) 
            None,                             // days since last trade (has chain specific defaults)
        ).await;
```

#### Step 2: Create a stream

You can use the [ProtocolStreamBuilder](https://github.com/propeller-heads/tycho-indexer/blob/main/crates/tycho-simulation/src/evm/stream.rs) to easily set up and manage multiple protocols within one stream. An example of creating such a stream with Uniswap V2 and Balancer V2 protocols is as follows:

```rust
use tycho_simulation::evm::{
    engine_db::tycho_db::PreCachedDB,
    protocol::{uniswap_v2::state::UniswapV2State, vm::state::EVMPoolState},
    stream::ProtocolStreamBuilder,
};
use tycho_common::models::Chain;
use tycho_client::feed::component_tracker::ComponentFilter;

let tvl_filter = ComponentFilter::with_tvl_range(9, 10); // filter buffer of 9-10ETH
let mut protocol_stream = ProtocolStreamBuilder::new("tycho-beta.propellerheads.xyz", Chain::Ethereum)
    .exchange::<UniswapV2State>("uniswap_v2", tvl_filter.clone(), None)
    // add other protocols here
    .auth_key(Some("your-api-token"))
    .skip_state_decode_failures(true) // skips the pool instead of panicking if it errors on decode
    .set_tokens(all_tokens.clone())
    .await
    .build()
    .await
    .expect("Failed building protocol stream");
```

`set_tokens(...)` does **not** act as an ongoing stream filter. New snapshots/components streamed later include the token metadata required for decoding.

Some protocols, such as Balancer V2 and Curve, require a pool filter to be defined to filter out unsupported pools. If a protocol needs a pool filter and the user does not provide one, a warning will be raised during the stream setup process.

`ProtocolStreamBuilder` applies a curated blocklist of pools that are known to break simulation (for example, rebasing-token and insolvent pools) by default, so the stream excludes them automatically. To exclude additional components, pass their IDs to `blocklist_components(...)`.

The stream created emits `Update` messages which consist of:

* `block number_or_timestamp`- the block this update message refers to
* `new_pairs`- new components witnessed (either recently created or newly meeting filter criteria)
* `removed_pairs`- components no longer tracked (either deleted due to a reorg or no longer meeting filter criteria)
* `states`- the updated `ProtocolSim` states for all components modified in this block

The first message received will contain states for all protocol components registered to. Thereafter, further block updates will only contain data for updated or new components.

If you want to restrict processing to specific tokens (for example USDC/WETH only), apply that filter in your own consumer logic when reading `new_pairs` and `states`.

> Note: For efficiency, `ProtocolSim` states contain simulation-critical data only. Reference data such as protocol names and token information is provided in the `ProtocolComponent` objects within the `new_pairs` field. Consider maintaining a store of these components if you need this metadata.

For a full list of supported protocols and the simulation state implementations they use, see [Supported Protocols](/tycho/for-solvers/supported-protocols).

{% hint style="info" %}
`ProtocolStreamBuilder` supports the same [streaming options](https://docs.propellerheads.xyz/tycho/for-solvers/indexer/tycho-client#streaming-options) as the Tycho Client, with one difference: TVL estimates are **always included** in the simulation package and cannot be disabled.
{% endhint %}

### Partial Blocks (Flashblocks)

Some chains, such as [Base](https://docs.base.org/building-with-base/differences/flashblocks), support *flash blocks* — pre-confirmation updates that contain parts of a future block before its construction is finished. Enable this on your stream to receive sub-block latency updates as they arrive. On chains without flash block support, enabling this flag is unsupported.

```rust
let mut protocol_stream = ProtocolStreamBuilder::new("tycho-beta.propellerheads.xyz", Chain::Base)
    // ... other builder options ...
    .enable_partial_blocks()
    .await
    .build()
    .await
    .expect("Failed building protocol stream");
```

{% hint style="warning" %}
Block hashes in partial block messages are **unstable** — they change between partial updates and will differ from the final block hash. Do not use them as persistent identifiers or cache keys. See the [Substreams documentation](https://docs.substreams.dev/reference-material/chain-support/flashblocks#developing-for-partial-blocks) for details.
{% endhint %}

<details>

<summary>Example: Consuming the Stream and Simulating</summary>

This simplified example shows how to process the stream created above and run simulations on the updated pools. Since the first message of the stream contains all pools, this means the first iteration of the loop will simulate on everything.

In this example we choose 2 tokens: a buy and a sell token, and simulate only on pools that contain those tokens.

<pre class="language-rust"><code class="lang-rust"> // SIMULATION PARAMS
 // Set sell and buy tokens to USDC and USDT respectively
 // Token::new(address, symbol, decimals, tax, gas, chain, quality)
 let sell_token = Token::new(&#x26;Bytes::from_str("0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48").unwrap(), "USDC", 6, 0, &#x26;[Some(10_000)], Chain::Ethereum, 100);
 let buy_token = Token::new(&#x26;Bytes::from_str("0xdac17f958d2ee523a2206206994597c13d831ec7").unwrap(), "USDT", 6, 0, &#x26;[Some(10_000)], Chain::Ethereum, 100);
 let sell_amount = BigUint::from(1000000000u64); // 1000 USDC

// PERSIST DATA BETWEEN BLOCKS
// track all witnessed ProtocolComponents from the stream
let mut all_pools = HashMap::new();
// track all amount_outs for each pool simulated
let mut amount_out = HashMap::new()

<strong>// loop through stream messages
</strong><strong>while let Some(stream_message) = protocol_stream.next().await {
</strong>     let message = match stream_message {
        Ok(msg) => msg,
        Err(err) => {
            eprintln!("Error receiving message: {err}");
            break; // Exit loop on stream error
        }
    };
    
    // Store any new protocol components we haven't seen before
    for (id, comp) in message.new_pairs.iter() {
        all_pools
            .entry(id.clone())
            .or_insert_with(|| comp.clone());
    }
    
    // Simulate swaps on any updated pools that contain our token pair
    for (id, state) in message.states.iter() {
        if let Some(component) = all_pools.get(id) {
            // Skip if this pool doesn't contain both of our tokens
            let tokens = &#x26;component.tokens;
            if !tokens.contains(&#x26;sell_token) || !tokens.contains(&#x26;buy_token) {
                continue;
            }
            
            // Calculate the amount out for our swap
            match state.get_amount_out(sell_amount.clone(), &#x26;sell_token, &#x26;buy_token) {
                Ok(result) => {
                    amounts_out.insert(id.clone(), result.amount);
                },
                Err(err) => {
                    eprintln!("Error calculating amount out for pool {id}: {err}");
                }
            }
        }
    }
}
</code></pre>

</details>

## Example Use Case: Token Price Printer

You can find an example of a **price printer** [here](https://github.com/propeller-heads/tycho-indexer/tree/main/crates/tycho-simulation/examples/README.md).

Clone the repo, then run:

```bash
export RPC_URL=<your-eth-rpc-url>
cargo run --release --example price_printer -- --tvl-threshold 1000
```

{% hint style="info" %}
You'll need an RPC to fetch some static protocol info. You can use any RPC provider – e.g. set one up with [Infura](https://www.infura.io/).
{% endhint %}

You will see a UI where you can select any pool, press enter, and simulate different trade amounts on the pool.

The program prints logs automatically to a file in the `logs` directory in the repo.

<figure><img src="https://1487321251-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FjrIe0oInIEt65tHqWn2w%2Fuploads%2Fgit-blob-3335bf95da9f334a1f2fafde3b57ac2dc7d99931%2FCLIGIF2_compressed.gif?alt=media" alt=""><figcaption></figcaption></figure>


# Execution

Execute swaps through any protocol.

<figure><img src="https://1487321251-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FjrIe0oInIEt65tHqWn2w%2Fuploads%2Fgit-blob-d0d5d2088202e77aa24cc8b8649e1a974a0ce6d7%2Fimage.png?alt=media" alt=""><figcaption></figcaption></figure>

Tycho Execution provides tools for **encoding and executing swaps** against Tycho Router and protocol executors. It is divided into two main components:

* **Encoding**: A Rust crate that encodes swaps and generates calldata for execution.
* **Executing**: Solidity contracts for executing trades on-chain.

The source code for **Tycho Execution** lives at [`crates/tycho-execution`](https://github.com/propeller-heads/tycho-indexer/tree/main/crates/tycho-execution/README.md) inside the [Tycho monorepo](https://github.com/propeller-heads/tycho-indexer). For a practical example of its usage, please refer to our [Quickstart](/tycho).

## Token transfers

You can transfer tokens in one of three ways with Tycho Execution:

* Permit2
* Standard ERC20 Approvals
* Using Vault funds

See how to change between these options when encoding [here](/tycho/for-solvers/execution/encoding#models).

### Permit2

Tycho Execution supports **Permit2** for token approvals. Before executing a swap via our router, you must approve the **Permit2 contract** for the specified token and amount. This ensures the router has the necessary permissions to execute trades on your behalf.

Permit2 handling is **not** part of the encoding step. You are responsible for creating and signing the permit yourself. The `Permit2` utility struct is publicly exported from the encoding crate, so you can use it to build the `PermitSingle` and obtain the data needed for signing.

For more details on Permit2 and how to use it, see the [**Permit2 official documentation**](https://docs.uniswap.org/contracts/permit2/overview).

### **Standard ERC20 Approvals**

Tycho also supports traditional ERC20 approvals. In this model, you explicitly call `approve` on the token contract to grant the router permission to transfer tokens on your behalf. This is widely supported and may be preferred in environments where Permit2 is not yet available.

### Using the Vault

The TychoRouterV3 includes a built-in vault ([ERC6909](https://eips.ethereum.org/EIPS/eip-6909)) that lets you deposit, hold, and withdraw tokens directly in the router contract. The vault tracks per-user balances, so your tokens are only accessible by you.

The router draws from your deposited balance instead of performing a `transferFrom` on your wallet. This saves gas (no approval or external transfer needed) and lets you use fees, proceeds from previous trades, or pre-positioned liquidity directly.

Fees earned through the fee-taking system are automatically credited to the fee receiver's vault balance, making them immediately available for future swaps or withdrawals.

More on the Vault [here](/tycho/for-solvers/execution/vault).

## Security and Audits

The Tycho Router V2 and V3 have been audited by [Maximilian Krüger](https://snd.github.io/). Past audits are [here](https://github.com/propeller-heads/tycho-indexer/tree/main/crates/tycho-execution/docs/audits/README.md).

### Security Checklist

Follow this checklist when using TychoRouterV3. It covers essential security requirements but is not exhaustive.

* **Always set `expectedAmountOut` and `minAmountOut`** on TychoRouterV3's `swap...` functions. `expectedAmountOut` is your quoted output; `minAmountOut` is the amount below which the swap reverts.
  * Example: if you expect 1000 USDC and accept 5% slippage, set `expectedAmountOut` to `1000 * 10**6` and `minAmountOut` to `950 * 10**6`.
  * `minAmountOut` must be non-zero and no greater than `expectedAmountOut` — see [Slippage bounds](/tycho/for-solvers/execution/encoding#slippage-bounds).
  * The router sets no lower bound, so a `minAmountOut` far below your quote still passes: a faulty swap sequence, slippage or an attack can then leave you with far less than you quoted.
* **Verify the price data behind `minAmountOut`** against at least one other independent price source. A `minAmountOut` derived from a bad quote can sit far below the fair output, so the guardrail fails to protect you and the losses can be large.
* **Never approve infinite allowances**, including those for Permit2.
* **Set Permit2 allowance and deadline as low as is practical.**

If you discover potential security issues or have suggestions for improvements, please reach out through our official channels.


# Encoding

The first step to executing a trade on-chain is encoding.

Our Rust [crate](https://github.com/propeller-heads/tycho-indexer/tree/main/crates/tycho-execution/src/README.md) converts your trades into calldata that the Tycho contracts can execute.

See this [Quickstart](https://docs.propellerheads.xyz/tycho/for-solvers/execution/pages/3c4AMsI85u084fqG3nxA#id-4.-encode-a-swap) section for an example of how to encode your trade.

## Models

These are the models used as input and output of the encoding crate.

{% tabs %}
{% tab title="Solution" %}
The `Solution` struct defines your order and how it should be filled. This is the input to the encoding module.

<table><thead><tr><th width="210" align="center">Attribute</th><th width="210" align="center">Type</th><th width="280">Description</th></tr></thead><tbody><tr><td align="center"><strong>sender</strong></td><td align="center"><code>Bytes</code></td><td>Address of the sender of the token in</td></tr><tr><td align="center"><strong>receiver</strong></td><td align="center"><code>Bytes</code></td><td>Address that receives the output token. If set to the TychoRouterV3 address, the output is credited to the <strong>sender's</strong> <a href="/tycho/for-solvers/execution/vault#crediting-output-to-the-vault">vault balance</a> instead of being transferred out.</td></tr><tr><td align="center"><strong>token_in</strong></td><td align="center"><code>Bytes</code></td><td>The input token</td></tr><tr><td align="center"><strong>amount_in</strong></td><td align="center"><code>BigUint</code></td><td>Amount of the input token</td></tr><tr><td align="center"><strong>token_out</strong></td><td align="center"><code>Bytes</code></td><td>The output token</td></tr><tr><td align="center"><strong>expected_amount_out</strong></td><td align="center"><code>BigUint</code></td><td>The output amount your simulation quoted. The router receives it as <code>expectedAmountOut</code>. Encoding fails if it is zero</td></tr><tr><td align="center"><strong>min_amount_out</strong></td><td align="center"><code>BigUint</code></td><td>The smallest output you accept. The router receives it as <code>minAmountOut</code> and reverts below it. Compute it off-chain from your slippage tolerance, e.g. <code>expected_amount_out * 0.9975</code> for 0.25%</td></tr><tr><td align="center"><strong>swaps</strong></td><td align="center"><code>Vec&#x3C;Swap></code></td><td>List of swaps to fulfil the solution</td></tr><tr><td align="center"><strong>user_transfer_type</strong></td><td align="center"><code>UserTransferType</code></td><td>How the input token enters the router — see the <strong>UserTransferType</strong> tab</td></tr></tbody></table>

#### Output amounts <a href="#output-amounts" id="output-amounts"></a>

The router takes two output guardrails, and the solution supplies both:

<table><thead><tr><th width="300">Solution</th><th width="240">Router argument</th></tr></thead><tbody><tr><td><code>expected_amount_out()</code></td><td><code>expectedAmountOut</code></td></tr><tr><td><code>min_amount_out()</code></td><td><code>minAmountOut</code></td></tr></tbody></table>

Both are absolute amounts, so refreshing a quote means updating both — apply your slippage tolerance to the new quote and set `min_amount_out` to the result. The router caps `minAmountOut` at `expectedAmountOut` (see [Slippage bounds](#slippage-bounds)), so it rejects a floor above the quote.
{% endtab %}

{% tab title="UserTransferType" %}
Specifies how user funds (the input token) enter the router:

<table><thead><tr><th width="210.01953125" align="center">Variant</th><th>Description</th></tr></thead><tbody><tr><td align="center"><strong>TransferFromPermit2</strong></td><td>Use Permit2 for token transfer. You must approve the Permit2 contract and sign the permit externally.</td></tr><tr><td align="center"><strong>TransferFrom</strong> <em>(default)</em></td><td>Use standard ERC-20 approve + transferFrom. You must approve the TychoRouterV3 to spend your tokens.</td></tr><tr><td align="center"><strong>UseVaultsFunds</strong></td><td>No transfer is performed. Uses tokens already deposited in the TychoRouterV3 vault.</td></tr></tbody></table>
{% endtab %}

{% tab title="Swap" %}
A solution consists of one or more swaps. Each swap represents an operation on a single pool.

The `Swap` struct has the following attributes:

<table><thead><tr><th width="210" align="center">Attribute</th><th width="210" align="center">Type</th><th width="280">Description</th></tr></thead><tbody><tr><td align="center"><strong>component</strong></td><td align="center"><code>ProtocolComponent</code></td><td>Protocol component from <code>tycho-common</code></td></tr><tr><td align="center"><strong>token_in</strong></td><td align="center"><code>Token</code></td><td>The token you provide to the pool</td></tr><tr><td align="center"><strong>token_out</strong></td><td align="center"><code>Token</code></td><td>The token you expect from the pool</td></tr><tr><td align="center"><strong>split</strong></td><td align="center"><code>f64</code></td><td>Fraction of the input amount to route through this swap, as a decimal between 0 and 1 (e.g. <code>0.5</code> = 50%)</td></tr><tr><td align="center"><strong>user_data</strong></td><td align="center"><code>Option&#x3C;Bytes></code></td><td>Optional user data to be passed to encoding</td></tr><tr><td align="center"><strong>protocol_state</strong></td><td align="center"><code>Option&#x3C;Arc&#x3C;dyn ProtocolSim>></code></td><td>Optional protocol state used to perform the swap</td></tr><tr><td align="center"><strong>estimated_amount_in</strong></td><td align="center"><code>Option&#x3C;BigUint></code></td><td>Optional estimated amount in for this swap. Necessary for RFQ protocols — used to request the quote.</td></tr><tr><td align="center"><strong>estimated_gas</strong></td><td align="center"><code>BigUint</code></td><td>Per-swap gas estimate from simulation</td></tr></tbody></table>

#### Split Swaps

Solutions can split one or more token hops across multiple pools. The output of one swap is divided into parts, each used as input for subsequent swaps:

<figure><img src="https://1487321251-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FjrIe0oInIEt65tHqWn2w%2Fuploads%2Fgit-blob-15984bf9504bc8875a4dd229d367665841383e9b%2Fsplits.svg?alt=media" alt=""><figcaption><p>Diagram representing examples of split swaps</p></figcaption></figure>

By combining splits, you can build complex trade paths.

We validate split swaps. A split swap is valid if:

1. The output token is reachable from the input token through the swap path
2. No tokens are unconnected
3. Each split amount is smaller than 1 (100%) and at least 0 (0%)
4. For each set of splits, set the split for the last swap to 0. This tells the router to send all tokens not assigned to the previous splits in the set (i.e., the remainder) to this pool.
5. The sum of all non-remainder splits for each token is smaller than 1 (100%)

{% hint style="info" %}
**Split fractions are applied to the balance seen so far.** The router processes swaps sequentially. A non-zero `split` takes a fraction of the total amount produced for that token *up to that point in the swap array* — not the final total. A `split` of 0 consumes whatever remains. If more of the same token is produced by a later swap, it will not be included in any earlier split's calculation.
{% endhint %}

<details>

<summary>Example Solution</summary>

The following diagram shows a swap from ETH to DAI through USDC. The first swap wraps ETH to WETH on the `native_wrapper` component. The solution then splits between three (WETH, USDC) pools and finally swaps from USDC to DAI on one pool.

<figure><img src="https://1487321251-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FjrIe0oInIEt65tHqWn2w%2Fuploads%2Fgit-blob-51efa40add66e906dc7dcc1a4cf911911a2cc2a5%2Fsplit.svg?alt=media" alt=""><figcaption><p>Diagram of an example solution</p></figcaption></figure>

The `Solution` object for the given scenario would look as follows:

<pre class="language-rust"><code class="lang-rust">swap_wrap = Swap::new(native_wrapper, eth_token, weth_token.clone(), gas_wrap);
    // split defaults to 0 — wraps the full ETH amount
swap_a = Swap::new(pool_a, weth_token.clone(), usdc_token.clone(), gas_a)
    .with_split(0.3); // 30% of WETH amount
swap_b = Swap::new(pool_b, weth_token.clone(), usdc_token.clone(), gas_b)
    .with_split(0.3); // 30% of WETH amount
swap_c = Swap::new(pool_c, weth_token.clone(), usdc_token.clone(), gas_c);
    // split defaults to 0 — pool receives the remaining 40%
swap_d = Swap::new(pool_d, usdc_token, dai_token, gas_d);
    // split defaults to 0 — pool receives all USDC

<strong>let solution = Solution::new(
</strong>    user_address.clone(),
    user_address,
    eth_address,       // token_in
    dai_address,       // token_out
    sell_amount,       // amount_in
    amount_out,        // quoted output, becomes expectedAmountOut
    min_amount_out,    // 0.25% below the quote, becomes minAmountOut
    vec![swap_wrap, swap_a, swap_b, swap_c, swap_d],
);
</code></pre>

The 4th argument to `Swap::new` is the per-swap `estimated_gas` (a `BigUint`). Splits are configured via `.with_split(...)` on the builder.

</details>

### Swap Group <a href="#swap-group" id="swap-group"></a>

Protocols like Uniswap V4 eliminate token transfers between consecutive swaps through flash accounting. If your solution contains sequential (non-split) swaps on such protocols, the encoder compresses them into a single **swap group**, requiring only **one call to the executor**.

<figure><img src="https://1487321251-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FjrIe0oInIEt65tHqWn2w%2Fuploads%2Fgit-blob-b739bf0e20bee42a2d1e0b9dd8afb05d39b86658%2Fboth.svg?alt=media" alt=""><figcaption><p>Diagram representing swap groups</p></figcaption></figure>

In the example above, the encoder will compress three consecutive swaps into the following swap group to call the Executor:

```rust
SwapGroup {
input_token: weth_address,
output_token: dai_address,
protocol_system: "uniswap_v4",
swaps: vec![weth_wbtc_swap, wbtc_usdc_swap, usdc_dai_swap],
split: 0,
}
```

A solution contains multiple swap groups when it uses different protocols.
{% endtab %}

{% tab title="Encoded Solution" %}
Encoding produces an `EncodedSolution` with these attributes:

<table><thead><tr><th width="210" align="center">Attribute</th><th width="210" align="center">Type</th><th width="280">Description</th></tr></thead><tbody><tr><td align="center"><strong>swaps</strong></td><td align="center"><code>Vec&#x3C;u8></code></td><td>The encoded calldata for the swaps</td></tr><tr><td align="center"><strong>interacting_with</strong></td><td align="center"><code>Bytes</code></td><td>The address of the contract to be called (e.g. the Tycho Router or an Executor)</td></tr><tr><td align="center"><strong>function_signature</strong></td><td align="center"><code>String</code></td><td>Full signature of the router method to call, e.g. <code>splitSwapUsingVault(uint256,address,...)</code>. It reflects both the swap strategy and the funding mode</td></tr><tr><td align="center"><strong>n_tokens</strong></td><td align="center"><code>usize</code></td><td>The number of tokens in the trade (relevant for split swaps only)</td></tr><tr><td align="center"><strong>estimated_gas</strong></td><td align="center"><code>BigUint</code></td><td>Estimated gas usage for the encoded solution</td></tr></tbody></table>
{% endtab %}
{% endtabs %}

## **Encoder**

**TychoRouterEncoder** prepares calldata for execution via the **Tycho Router** contract. It supports multi-hop and split swaps.

### Builder

Builder options:

* `swap_encoder_registry` — Registry of protocol-specific `SwapEncoder`s used during encoding. Use `new_with_defaults` for built-in support, or add custom encoders for protocols you've implemented locally.
* `router_address` — Router address for execution. Defaults to the deployed address for the given chain ( see [Tycho addresses](/tycho/for-solvers/execution/contract-addresses)).

#### **Builder Example Usage**

```rust
let swap_encoder_registry = SwapEncoderRegistry::new_with_defaults(Chain::Ethereum)
.expect("Failed to get default SwapEncoderRegistry");

let encoder = TychoRouterEncoderBuilder::new()
.chain(Chain::Ethereum)
.swap_encoder_registry(swap_encoder_registry)
.build()
.expect("Failed to build encoder");
```

### Swap Encoders

Each protocol needs its own `SwapEncoder` to define how the protocol encodes swaps into calldata.

The `SwapEncoderRegistry` manages these encoders. Use `SwapEncoderRegistry::new_with_defaults(chain)` to get a registry pre-populated with all built-in encoders. If you need to supply custom executor addresses, use `SwapEncoderRegistry::new(chain).add_default_encoders(Some(addresses_json))` instead.

If you need to add custom protocol support, register your own encoder implementation:

```rust
registry.register_encoder("my_protocol", Box::new(MyCustomEncoder));
```

### Encode

Convert solutions into calldata:

```rust
let encoded_solutions = encoder.encode_solutions(solutions);
```

This returns a `Vec<EncodedSolution>` containing only the encoded swaps. It does **not** build the full calldata. You must encode the full method call yourself. If you use Permit2, you must handle permit creation and signing yourself using the public `Permit2` utility (see [Token transfers](/tycho/for-solvers/execution#permit2)).

The full method call includes the following parameters, which act as **execution guardrails:**

* `amountIn` and `tokenIn` — the amount and token you transfer into the TychoRouterV3. For native ETH, use `0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE`. The router reverts if the token is `address(0)` or the amount is zero.
* `expectedAmountOut` — your quoted output amount, taken from `solution.expected_amount_out()`. The router measures positive slippage against it and caps `minAmountOut` at it (see [Slippage bounds](#slippage-bounds)). It must be greater than zero.
* `minAmountOut` and `tokenOut` — the smallest output you are willing to accept once fees are deducted, taken from `solution.min_amount_out()`. The same native ETH address rule applies. For maximum security, derive the underlying quote from a **third-party source**.
* `receiver` — who receives the final output. Set this to the TychoRouterV3 address to credit output tokens to the vault.
* `nTokens` — *(split swaps only)* the number of distinct tokens in the split routing graph.
* `clientFeeParams` — controls fee-taking and client contribution (see [Client Fee Signature](#client-fee-signature)). Pass all-zero values if you don't need fees.

The `ClientFeeParams` struct is defined as:

<table><thead><tr><th width="210">Field</th><th width="490">Description</th></tr></thead><tbody><tr><td><code>clientFeeBps</code></td><td>Client fee as a <code>uint32</code> in fee units, where <code>100_000_000</code> = 100% (see <a href="#fee-units">Fee units</a>). Set to <code>0</code> to take no fee</td></tr><tr><td><code>clientFeeReceiver</code></td><td>Address that identifies the client and receives the client fee (credited to their vault balance). The router resolves negotiated fee rates and positive-slippage exemptions against it, so a signed receiver is worth passing even with <code>clientFeeBps</code> set to <code>0</code></td></tr><tr><td><code>maxClientContribution</code></td><td>Maximum amount the client is willing to pay out of pocket if slippage causes the output to fall below <code>minAmountOut</code>. If the shortfall exceeds this value, the transaction reverts. Set to <code>0</code> if the client should not subsidize</td></tr><tr><td><code>deadline</code></td><td>Unix timestamp after which the signature is no longer valid</td></tr><tr><td><code>clientSignature</code></td><td>EIP-712 signature over the fee fields <strong>and</strong> the full swap intent, signed by <code>clientFeeReceiver</code>: a 65-byte ECDSA signature when that address is an EOA, or an ERC-1271 signature of any length when it is a contract</td></tr></tbody></table>

#### Fee units <a href="#fee-units" id="fee-units"></a>

`clientFeeBps` and the router's own fee rates use an 8-decimal fee unit rather than plain basis points, which lets the router charge sub-BPS rates:

| Rate             | Fee units     |
| ---------------- | ------------- |
| 100%             | `100_000_000` |
| 1%               | `1_000_000`   |
| 1 BPS (0.01%)    | `10_000`      |
| 0.1 BPS (0.001%) | `1_000`       |

The FeeCalculator exposes both values: `MAX_BPS` (`100_000_000`) and `MAX_BPS_SQUARED` (`MAX_BPS²`, the combined denominator when the router charges a fee on another fee).

The `tycho-execution` crate provides a `ClientFeeParams` Rust struct that mirrors this. Callers are responsible for constructing and signing it — the encoder does not use it internally. Call `.into_abi_params()` to convert it to the ABI-encodable tuple for calldata construction.

```rust
// No fee, no client identity
let params = ClientFeeParams::default().into_abi_params();

// No fee, but identify the client — the router applies any rate negotiated for
// `client_fee_receiver` instead of looking one up by `tx.origin`
let params = ClientFeeParams::new_without_fee(receiver, signature, deadline).into_abi_params();

// With a 1 BPS fee (10_000 fee units)
let params = ClientFeeParams::new(receiver, signature, deadline, 10_000u32)
    .with_max_client_contribution(max_contribution)
    .into_abi_params();
```

These **execution guardrails** protect against MEV exploits. Setting them correctly gives you full control over swap security.

Refer to the [quickstart](/tycho) for an example of converting an `EncodedSolution` into full calldata. Tailor the example to your use case. See the `TychoRouterV3` contract functions for reference.

#### Slippage bounds <a href="#slippage-bounds" id="slippage-bounds"></a>

`minAmountOut` must be non-zero and no greater than `expectedAmountOut`:

```
0  <  minAmountOut  <=  expectedAmountOut
```

The router reverts with `TychoRouter__InvalidMinAmountOut` for a zero `minAmountOut` or one above `expectedAmountOut`. There is no lower cap on how far below the quote you may set it, so compute a real floor from your slippage tolerance — a `minAmountOut` set too low exposes the swap to MEV attacks. Pass the amount your simulation returned as `expectedAmountOut`.

{% hint style="info" %}
The router may capture output above `expectedAmountOut` as positive slippage, so it does not guarantee that surplus beyond your quote reaches the receiver. Amounts between `minAmountOut` and `expectedAmountOut` always do.
{% endhint %}

#### Native Tokens <a href="#native-tokens" id="native-tokens"></a>

ETH and WETH are separate tokens in a solution, and the encoder does not convert between them for you. Wherever your route goes from one to the other, add a swap on the `native_wrapper` protocol. The Tycho stream injects a `native_wrapper` component only when the chain has a wrapper contract, so you route through it like through any other pool and a dedicated WETH executor runs the swap.

Arc has native USDC and a routable ERC-20 USDC interface at `0x3600000000000000000000000000000000000000`. They share one balance, Arc has no wrapper, and routes must use the ERC-20 address directly rather than a `native_wrapper` component. See [Arc's stablecoin-native model](https://docs.arc.network/arc/concepts/stablecoin-native-model).

Your swaps must connect `token_in` to `token_out`, so a missing wrap swap is rejected at validation.

#### Client Fee Signature <a href="#client-fee-signature" id="client-fee-signature"></a>

Only required when charging a fee or allowing a client contribution. The `clientFeeReceiver` must sign using EIP-712 — this prevents third parties from spoofing fee configurations. The signature covers the fee parameters **and** the full swap intent:

```solidity
ClientFee(uint32 clientFeeBps, address clientFeeReceiver, uint256 maxClientContribution,
          uint256 deadline, uint256 amountIn, address tokenIn, address tokenOut,
          uint256 expectedAmountOut, uint256 minAmountOut, address receiver, bytes swaps)
```

`swaps` is the encoded swap graph — the same bytes you pass to the router. EIP-712 requires dynamic types to be hashed, so pass `keccak256(swaps)` when you build the struct hash.

The signature covers every field above, which means it only validates for a swap with identical input parameters. Re-encoding the route or changing any amount invalidates it, so sign after you encode rather than before.

To confirm you are signing the right struct, compare your typehash against the router's public `CLIENT_FEE_TYPEHASH` constant.

The EIP-712 domain is:

```solidity
EIP712Domain(string name, string version, uint256 chainId, address verifyingContract)
```

with `name = "TychoRouter"`, `version = "1"`, and `verifyingContract` set to the TychoRouterV3 contract address.

The `clientFeeReceiver` can be an EOA or a contract. The router first recovers the signature with ECDSA and accepts it when it recovers to `clientFeeReceiver`. Otherwise it staticcalls `isValidSignature(digest, clientSignature)` on the receiver and accepts the fee when that call returns the [ERC-1271](https://eips.ethereum.org/EIPS/eip-1271) magic value. A contract receiver therefore decides for itself what counts as a valid signature — a Safe, for example, checks owner signatures — and `clientSignature` carries no length constraint in that case. ECDSA runs first, so an EOA that carries delegated code (EIP-7702) keeps signing with its own key.

{% hint style="info" %}
**Contract signatures are revocable.** A `clientSignature` that a contract accepts in one block may fail in the next if the contract's validation state changes, for example after an owner rotation.
{% endhint %}

{% hint style="warning" %}
**Replay attack risk.** The signature contains no nonce. Once a signed `ClientFeeParams` appears on-chain, anyone who sees it can reuse it for a swap with identical input parameters — same `amountIn`, tokens, `expectedAmountOut`, `minAmountOut`, `receiver`, and encoded route — until `deadline` expires. If `maxClientContribution > 0`, the swap's `receiver` can repeatedly replay the transaction — each replay debits the client's vault balance by up to `maxClientContribution` — until the balance is exhausted or the deadline passes.

To minimise exposure:

* Set `deadline` as close to the current block timestamp as practical (e.g., a few minutes ahead).
* Set `maxClientContribution` as low as the intended use case allows.
  {% endhint %}

<details>

<summary>Sign fee parameters example</summary>

Example of signing the fee parameters in Rust using `alloy`:

```rust
use alloy::primitives::{keccak256, Address, B256, U256};
use alloy::signers::{local::PrivateKeySigner, SignerSync};
use alloy::sol_types::SolValue;

/// Swap parameters the signature is bound to. These must be byte-identical to
/// the arguments you pass to the router method.
struct SwapIntent {
    amount_in: U256,
    token_in: Address,
    token_out: Address,
    expected_amount_out: U256,
    min_amount_out: U256,
    receiver: Address,
    /// The encoded swap graph — `encoded_solution.swaps()`
    swaps: Vec<u8>,
}

fn sign_client_fee(
    chain_id: u64,
    router_address: Address,
    client_fee_bps: u32,
    client_fee_receiver: Address,
    max_client_contribution: U256,
    deadline: U256,
    intent: &SwapIntent,
    signer: &PrivateKeySigner,
) -> Vec<u8> {
    // Must match CLIENT_FEE_TYPEHASH in TychoRouterV3.sol
    let type_hash: B256 = keccak256(
        b"ClientFee(uint32 clientFeeBps,address clientFeeReceiver,\
          uint256 maxClientContribution,uint256 deadline,\
          uint256 amountIn,address tokenIn,address tokenOut,\
          uint256 expectedAmountOut,uint256 minAmountOut,address receiver,bytes swaps)",
    );

    // EIP-712 domain separator
    let domain_type_hash: B256 = keccak256(
        b"EIP712Domain(string name,string version,uint256 chainId,\
          address verifyingContract)",
    );
    let domain_separator: B256 = keccak256(
        (
            domain_type_hash,
            keccak256(b"TychoRouter"),
            keccak256(b"1"),
            U256::from(chain_id),
            router_address,
        )
            .abi_encode(),
    );

    // Struct hash — dynamic `bytes swaps` is hashed, per EIP-712
    let struct_hash: B256 = keccak256(
        (
            type_hash,
            U256::from(client_fee_bps),
            client_fee_receiver,
            max_client_contribution,
            deadline,
            intent.amount_in,
            intent.token_in,
            intent.token_out,
            intent.expected_amount_out,
            intent.min_amount_out,
            intent.receiver,
            keccak256(&intent.swaps),
        )
            .abi_encode(),
    );

    // EIP-712 digest: keccak256("\x19\x01" ++ domainSeparator ++ structHash)
    let mut data = [0u8; 66];
    data[0] = 0x19;
    data[1] = 0x01;
    data[2..34].copy_from_slice(domain_separator.as_ref());
    data[34..66].copy_from_slice(struct_hash.as_ref());
    let digest: B256 = keccak256(data);

    signer
        .sign_hash_sync(&digest)
        .expect("signing failed")
        .as_bytes()
        .to_vec()
}
```

Pass the returned 65-byte signature as the `clientSignature` field in `ClientFeeParams`. A contract receiver supplies its own ERC-1271 signature instead, of any length.

</details>

## Run as a Binary

The encoding crate ships a `tycho-encode` CLI that lets you encode swaps without writing Rust. Install it with:

```bash
cargo install --path crates/tycho-execution
tycho-encode --version  # verify the install succeeded
```

Pass a JSON-serialised `Solution` via stdin and specify the encoder as a subcommand:

* `tycho-router` — encodes using `TychoRouterEncoder`

The CLI accepts the same options as the [builder](#builder).

<details>

<summary><strong>Example</strong></summary>

Encodes a swap from DAI to WETH using Uniswap V2 on Ethereum:

```bash
echo '{
  "sender": "0x1234567890123456789012345678901234567890",
  "receiver": "0x1234567890123456789012345678901234567890",
  "token_in": "0x6B175474E89094C44Da98b954EedeAC495271d0F",
  "amount_in": "1000000000000000000",
  "token_out": "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2",
  "expected_amount_out": "380000000000000",
  "min_amount_out": "379050000000000",
  "user_transfer_type": "TransferFrom",
  "swaps": [
    {
      "component": {
        "id": "0xA478c2975Ab1Ea89e8196811F51A7B7Ade33eB11",
        "protocol_system": "uniswap_v2",
        "protocol_type_name": "uniswap_v2_pool",
        "chain": "ethereum",
        "tokens": [
          "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2",
          "0x6B175474E89094C44Da98b954EedeAC495271d0F"
        ],
        "contract_addresses": [],
        "static_attributes": {
          "factory": "0x5c69bee701ef814a2b6a3edd4b1652cb9cc5aa6f"
        },
        "change": "Update",
        "creation_tx": "0x0000000000000000000000000000000000000000000000000000000000000000",
        "created_at": "2024-01-01T00:00:00"
      },
      "token_in": {
        "address": "0x6B175474E89094C44Da98b954EedeAC495271d0F",
        "symbol": "DAI",
        "decimals": 18,
        "tax": 0,
        "gas": [60000],
        "chain": "ethereum",
        "quality": 100
      },
      "token_out": {
        "address": "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2",
        "symbol": "WETH",
        "decimals": 18,
        "tax": 0,
        "gas": [60000],
        "chain": "ethereum",
        "quality": 100
      },
      "split": 0.0,
      "estimated_gas": [120000]
    }
  ]
}' | tycho-encode --chain ethereum tycho-router
```

</details>


# Executing

Once you have calldata from [Encoding](/tycho/for-solvers/execution/encoding), you can execute your trade via the Tycho Router.

## Tycho Router

Send the encoded calldata to the TychoRouterV3 [contract](https://github.com/propeller-heads/tycho-indexer/blob/main/crates/tycho-execution/contracts/src/TychoRouterV3.sol) (see contract addresses [here](/tycho/for-solvers/execution/contract-addresses)). Preparation depends on the `user_transfer_type` in your `Solution`:

* `TransferFrom`: Call `approve()` on your input token to allow the TychoRouterV3 to spend it.
* `TransferFromPermit2`: Approve the Permit2 contract - use the `Permit2` utility from the encoding crate to build and sign the `PermitSingle`. You must handle the permit; the encoder does not.
* `UseVaultsFunds`: No approval needed — the router draws from your vault balance. Deposit sufficient funds into the vault before swapping.

For an example of how to execute trades using the Tycho Router, refer to the [Quickstart](https://docs.propellerheads.xyz/tycho/for-solvers/execution/pages/3c4AMsI85u084fqG3nxA#id-5.-simulate-or-execute-the-best-swap).

### Fee Taking

The TychoRouterV3 supports a dual fee system:

* **Client fees**: Construct a `ClientFeeParams` with your `client_fee_bps`, `client_fee_receiver`, and signature, and pass it when calling the router. Fees are credited to the receiver's vault balance.
* **Router fees**: Configured on-chain by Propeller Heads. These are mandatory and cannot be bypassed through encoding. The router can charge a fee on the output amount and/or a percentage of the client fee. Currently set to 0.1 bps (0.001%) on the swap output and 20% share of the client fee (the integrator keeps 80%).

All fee rates — yours and the router's — use 8-decimal fee units where `100_000_000` = 100%. See [Fee units](/tycho/for-solvers/execution/encoding#fee-units).

Fees apply to the output your swap actually produced, never to your quote. When the router captures positive slippage, it subtracts that surplus first and charges fees on what remains. If the fees would exceed the output altogether, the swap reverts with `TychoRouter__FeesExceedOutput`.

Positive slippage capture is a single on-chain switch on the FeeCalculator, and Propeller Heads can exempt individual client addresses from it. An exempt client's swaps keep the whole surplus above `expectedAmountOut`. The router resolves which client applies the same way it resolves fee rates: from `clientFeeReceiver` when you pass a signed one, otherwise from `tx.origin`.

#### Custom router fee rates

Propeller Heads can configure a custom router fee rate for specific client addresses. If your address has a negotiated rate, the router applies it automatically — no extra configuration required on your end.

When you call the router without a `clientFeeReceiver` (i.e., passing all-zero `ClientFeeParams`), the router looks up custom fee rates using `tx.origin`. This means your negotiated rate applies to any transaction you originate, even when no client signature is present. When a `clientFeeReceiver` is provided, the signed address takes precedence over `tx.origin` for the fee lookup.

### Client Contribution (Slippage Subsidy)

If the swap output falls below `minAmountOut`, the router covers the shortfall from the client's vault balance, up to `max_client_contribution`. Beyond that, the transaction reverts with `TychoRouter__NegativeSlippage`. This lets clients absorb minor slippage without a separate transaction — but set `max_client_contribution` conservatively, as a high value can expose you to MEV attacks.

A contribution requires a signed `ClientFeeParams`: the router rejects a non-zero `maxClientContribution` when `clientFeeReceiver` is the zero address.

The contribution comes out of the client's own vault balance, so `clientFeeReceiver` has to be an address that can both hold a balance and sign. Either an EOA or a contract qualifies: the router recovers an ECDSA signature first and falls back to an [ERC-1271](https://eips.ethereum.org/EIPS/eip-1271) check, so a Safe can act as the client. Deposit the contribution into that address's vault balance before the swap — see [Client Fee Signature](/tycho/for-solvers/execution/encoding#client-fee-signature).


# Contract Addresses

PropellerHeads designates every chain marked **active** below as a Designated Router deployment for Fynd License 1.0. Every Fynd settlement must target the active TychoRouterV3 for its chain. The router's FeeCalculator is a mandatory dependency. A route must use the listed executor for every protocol operation that it performs.

The [machine-readable deployment registry](https://raw.githubusercontent.com/propeller-heads/tycho/main/crates/tycho-execution/config/deployment_registry.json) contains the same active router, FeeCalculator, and executor addresses, together with effective dates, scheduled successors, and superseded deployments. GitHub preserves the [registry version history](https://github.com/propeller-heads/tycho/commits/main/crates/tycho-execution/config/deployment_registry.json). Send legal and continuity notices to <legal@propellerheads.xyz>.

Protocol-specific routes may also depend on constructor or integration addresses recorded in [executor\_deployments.json](https://github.com/propeller-heads/tycho/blob/c3966fdc030989ed7d1b0bbaf8a9aa6fee67edab/crates/tycho-execution/config/executor_deployments.json) and [protocol\_specific\_addresses.json](https://github.com/propeller-heads/tycho/blob/c3966fdc030989ed7d1b0bbaf8a9aa6fee67edab/crates/tycho-execution/config/protocol_specific_addresses.json). Each active deployment pins these files through its `dependency_snapshot`. Those dependencies apply only when the route uses the corresponding protocol.

## Current designation

| Network   | Status | Effective date   | Migration deadline |
| --------- | ------ | ---------------- | ------------------ |
| Ethereum  | Active | 1 September 2026 | None               |
| Base      | Active | 1 September 2026 | None               |
| Unichain  | Active | 1 September 2026 | None               |
| Arbitrum  | Active | 1 September 2026 | None               |
| BSC       | Active | 1 September 2026 | None               |
| Polygon   | Active | 1 September 2026 | None               |
| Plasma    | Active | 1 September 2026 | None               |
| Robinhood | Active | 1 September 2026 | None               |

## Scheduled successors

No chain currently has a scheduled successor. The registry keeps the current deployment active throughout a notice period and records a complete successor snapshot separately. At the successor's effective timestamp, the successor becomes the Designated Router and its migration deadline expires.

For notices published on or after 22 September 2026, PropellerHeads provides at least 30 days' notice. A shorter period requires the registry to identify a material security risk and state the reason. Any change to a router, FeeCalculator, executor set, or pinned protocol-specific dependency counts as a successor change.

## Migration history

Commit [`91b7f151`](https://github.com/propeller-heads/tycho/commit/91b7f1511facc4ea5808f9e82a9078583fd839c9) introduced the deployment that took effect on 1 August 2026. Commit [`8cfd100c`](https://github.com/propeller-heads/tycho/commit/8cfd100c1da5b6e367417c281859496f189a9388) introduced the deployment that superseded it on 1 September 2026 across all eight chains. These deployments predate the notice policy. The machine-readable registry records both address sets. Structured registry history starts on 1 August 2026; the Router V2 tables below and Git history preserve earlier deployments.

## Ethereum

<table data-full-width="false"><thead><tr><th>Contract</th><th width="484">Address</th></tr></thead><tbody><tr><td><a href="https://github.com/propeller-heads/tycho/blob/3eb6a5d43541403874963b712bb5941da0bdf16b/crates/tycho-execution/contracts/src/TychoRouterV3.sol">TychoRouterV3</a></td><td><a href="https://etherscan.io/address/0x1644D2477f809cc2C71bCCFd6Dc9497E3F83210d">0x1644D2477f809cc2C71bCCFd6Dc9497E3F83210d</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/3eb6a5d43541403874963b712bb5941da0bdf16b/crates/tycho-execution/contracts/src/FeeCalculator.sol">FeeCalculator</a></td><td><a href="https://etherscan.io/address/0x2930cB02F8293A684981EF7fB63C160329C410f1">0x2930cB02F8293A684981EF7fB63C160329C410f1</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/UniswapV2Executor.sol">UniswapV2Executor</a></td><td><a href="https://etherscan.io/address/0x0017c84f2B3414514B67Bfc9a63830c8E0E690d0">0x0017c84f2B3414514B67Bfc9a63830c8E0E690d0</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/UniswapV2Executor.sol">SushiswapV2Executor</a></td><td><a href="https://etherscan.io/address/0x0017c84f2B3414514B67Bfc9a63830c8E0E690d0">0x0017c84f2B3414514B67Bfc9a63830c8E0E690d0</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/UniswapV2Executor.sol">PancakeswapV2Executor</a></td><td><a href="https://etherscan.io/address/0xFb89Ca30E5Ff1863237dD24aAF2189bD1cA6CC0D">0xFb89Ca30E5Ff1863237dD24aAF2189bD1cA6CC0D</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/UniswapV3Executor.sol">UniswapV3Executor</a></td><td><a href="https://etherscan.io/address/0x667cB014F2b3C470b53089d984c3CCA840d23052">0x667cB014F2b3C470b53089d984c3CCA840d23052</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/UniswapV3Executor.sol">PancakeswapV3Executor</a></td><td><a href="https://etherscan.io/address/0x667cB014F2b3C470b53089d984c3CCA840d23052">0x667cB014F2b3C470b53089d984c3CCA840d23052</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/UniswapV4Executor.sol">UniswapV4Executor</a></td><td><a href="https://etherscan.io/address/0xD2798b649E965E5d33FD7D36C87b1fD6709d0B04">0xD2798b649E965E5d33FD7D36C87b1fD6709d0B04</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/BalancerV2Executor.sol">BalancerV2Executor</a></td><td><a href="https://etherscan.io/address/0x38e6Dca40C5c96Ca4F5e3F7583571E723F11836f">0x38e6Dca40C5c96Ca4F5e3F7583571E723F11836f</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/BalancerV3Executor.sol">BalancerV3Executor</a></td><td><a href="https://etherscan.io/address/0xf9AE8127E35612DA9d750058fCf61f326E00cA10">0xf9AE8127E35612DA9d750058fCf61f326E00cA10</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/EkuboExecutor.sol">EkuboV2Executor</a></td><td><a href="https://etherscan.io/address/0xfee95e97db5FdFcde672B9A06F4be87032Dd7689">0xfee95e97db5FdFcde672B9A06F4be87032Dd7689</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/EkuboV3Executor.sol">EkuboV3Executor</a></td><td><a href="https://etherscan.io/address/0xD58B803DBE049903f3C1aDaacc2D82e9e514647C">0xD58B803DBE049903f3C1aDaacc2D82e9e514647C</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/CurveExecutor.sol">CurveExecutor</a></td><td><a href="https://etherscan.io/address/0xF7561795536Ede0f4122BeD2Cc9328511E1f7135">0xF7561795536Ede0f4122BeD2Cc9328511E1f7135</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/MaverickV2Executor.sol">MaverickV2Executor</a></td><td><a href="https://etherscan.io/address/0xeCD7D651C0D5E477018c0949a01a46350461c8ED">0xeCD7D651C0D5E477018c0949a01a46350461c8ED</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/BebopExecutor.sol">BebopExecutor</a></td><td><a href="https://etherscan.io/address/0x69eae6eb2C924567912fBC435b915663c9D3D11e">0x69eae6eb2C924567912fBC435b915663c9D3D11e</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/HashflowExecutor.sol">HashflowExecutor</a></td><td><a href="https://etherscan.io/address/0x67336209a32e14F52Ea3466A2064C49885CD5A0b">0x67336209a32e14F52Ea3466A2064C49885CD5A0b</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/FluidV1Executor.sol">FluidV1Executor</a></td><td><a href="https://etherscan.io/address/0xAB081CBB3c88219A030928Ece277feAd99cAB742">0xAB081CBB3c88219A030928Ece277feAd99cAB742</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/RocketpoolExecutor.sol">RocketpoolExecutor</a></td><td><a href="https://etherscan.io/address/0xDa551e2AA856101ea172F0F6eFE25bF27DfdF9e0">0xDa551e2AA856101ea172F0F6eFE25bF27DfdF9e0</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/ERC4626Executor.sol">ERC4626Executor</a></td><td><a href="https://etherscan.io/address/0xeE2452ce461EA71e15F06aF8055FFAAd4B7B90ae">0xeE2452ce461EA71e15F06aF8055FFAAd4B7B90ae</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/39c73600a1a4dd3a83b3c2d91c746a2df8f1679d/crates/tycho-execution/contracts/src/executors/NativeWrapExecutor.sol">NativeWrapExecutor</a></td><td><a href="https://etherscan.io/address/0x8FD892DD5F8E153fe15cc3A7567E18ed6f7b1E0A">0x8FD892DD5F8E153fe15cc3A7567E18ed6f7b1E0A</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/39c73600a1a4dd3a83b3c2d91c746a2df8f1679d/crates/tycho-execution/contracts/src/executors/LiquoriceExecutor.sol">LiquoriceExecutor</a></td><td><a href="https://etherscan.io/address/0x81c7febeed3fd67a5fdcf892d43489091caeb186">0x81c7febeed3fd67a5fdcf892d43489091caeb186</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/39c73600a1a4dd3a83b3c2d91c746a2df8f1679d/crates/tycho-execution/contracts/src/executors/FermiSwapExecutor.sol">FermiSwapExecutor</a></td><td><a href="https://etherscan.io/address/0xe2c352232127AfC9803e7eD79F129E458B20925e">0xe2c352232127AfC9803e7eD79F129E458B20925e</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/39c73600a1a4dd3a83b3c2d91c746a2df8f1679d/crates/tycho-execution/contracts/src/executors/BopAMMExecutor.sol">BopAMMExecutor</a></td><td><a href="https://etherscan.io/address/0x63A1ffF3A4b6e93D5687f7B340Ff51bA3a88901C">0x63A1ffF3A4b6e93D5687f7B340Ff51bA3a88901C</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/382818fc89655ebf5f3b673a35937c1395f5d0e3/crates/tycho-execution/contracts/src/executors/RingSwapV2Executor.sol">RingSwapV2Executor</a></td><td><a href="https://etherscan.io/address/0x08BA9E85c8944098DEAacE0E164b7EC379A7e810">0x08BA9E85c8944098DEAacE0E164b7EC379A7e810</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/382818fc89655ebf5f3b673a35937c1395f5d0e3/crates/tycho-execution/contracts/src/executors/PropAMMExecutor.sol">PropAMMExecutor</a></td><td><a href="https://etherscan.io/address/0xc196f22d69d41A2B1DbF6ef8d28C09bc2CA4E4fa">0xc196f22d69d41A2B1DbF6ef8d28C09bc2CA4E4fa</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/382818fc89655ebf5f3b673a35937c1395f5d0e3/crates/tycho-execution/contracts/src/executors/LiquidityPartyExecutor.sol">LiquidityPartyExecutor</a></td><td><a href="https://etherscan.io/address/0x95cA663A10736A748981139F3071cdb21BAAC954">0x95cA663A10736A748981139F3071cdb21BAAC954</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/229c83437b06f02bd3e5ad5649b6b719e7ded0bc/crates/tycho-execution/contracts/src/executors/SkyExecutor.sol">SkyExecutor</a></td><td><a href="https://etherscan.io/address/0x03AD6010948Ac034c0BbF7E449217798B4504E1D">0x03AD6010948Ac034c0BbF7E449217798B4504E1D</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/c3966fdc030989ed7d1b0bbaf8a9aa6fee67edab/crates/tycho-execution/contracts/src/executors/NativeExecutor.sol">NativeExecutor</a></td><td><a href="https://etherscan.io/address/0x4bC907e3e487F1C7b5C5414D1ac828bc0eCdA522">0x4bC907e3e487F1C7b5C5414D1ac828bc0eCdA522</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/c3966fdc030989ed7d1b0bbaf8a9aa6fee67edab/crates/tycho-execution/contracts/src/executors/LidoV4Executor.sol">LidoV4Executor</a></td><td><a href="https://etherscan.io/address/0xbf33aa159aF2d96f4A10937B83Da8409264A760f">0xbf33aa159aF2d96f4A10937B83Da8409264A760f</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/c3966fdc030989ed7d1b0bbaf8a9aa6fee67edab/crates/tycho-execution/contracts/src/executors/EtherfiExecutor.sol">EtherfiExecutor</a></td><td><a href="https://etherscan.io/address/0xA96354Bb15c3914d33332C6b898f801BabE7B814">0xA96354Bb15c3914d33332C6b898f801BabE7B814</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/c3966fdc030989ed7d1b0bbaf8a9aa6fee67edab/crates/tycho-execution/contracts/src/executors/FallbackExecutor.sol">FallbackExecutor</a></td><td><a href="https://etherscan.io/address/0x355d1D7bd40330c235e1132de8D2314b956584c9">0x355d1D7bd40330c235e1132de8D2314b956584c9</a></td></tr></tbody></table>

## Base

<table data-full-width="false"><thead><tr><th>Contract</th><th width="484">Address</th></tr></thead><tbody><tr><td><a href="https://github.com/propeller-heads/tycho/blob/3eb6a5d43541403874963b712bb5941da0bdf16b/crates/tycho-execution/contracts/src/TychoRouterV3.sol">TychoRouterV3</a></td><td><a href="https://basescan.org/address/0xAbA5B53b03eAfaD1C5fc8BD5Fc765fC85Bb3de67">0xAbA5B53b03eAfaD1C5fc8BD5Fc765fC85Bb3de67</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/3eb6a5d43541403874963b712bb5941da0bdf16b/crates/tycho-execution/contracts/src/FeeCalculator.sol">FeeCalculator</a></td><td><a href="https://basescan.org/address/0x4C95D7678Be1668FCa8205f0d076B5E872B715e1">0x4C95D7678Be1668FCa8205f0d076B5E872B715e1</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/UniswapV2Executor.sol">UniswapV2Executor</a></td><td><a href="https://basescan.org/address/0x321C00604355DD20A2CB472D44fe8f37d821A82c">0x321C00604355DD20A2CB472D44fe8f37d821A82c</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/UniswapV2Executor.sol">SushiswapV2Executor</a></td><td><a href="https://basescan.org/address/0x321C00604355DD20A2CB472D44fe8f37d821A82c">0x321C00604355DD20A2CB472D44fe8f37d821A82c</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/UniswapV3Executor.sol">UniswapV3Executor</a></td><td><a href="https://basescan.org/address/0xBf9B925b6f5F6a5919F70e62D56403948F27F882">0xBf9B925b6f5F6a5919F70e62D56403948F27F882</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/UniswapV3Executor.sol">PancakeswapV3Executor</a></td><td><a href="https://basescan.org/address/0xBf9B925b6f5F6a5919F70e62D56403948F27F882">0xBf9B925b6f5F6a5919F70e62D56403948F27F882</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/UniswapV4Executor.sol">UniswapV4Executor</a></td><td><a href="https://basescan.org/address/0x78db9684220541601E9215bB16b219e5DF6cF0fb">0x78db9684220541601E9215bB16b219e5DF6cF0fb</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/BebopExecutor.sol">BebopExecutor</a></td><td><a href="https://basescan.org/address/0xF35839C54A33FE88867ACB3deac9dB3AdB9bFA78">0xF35839C54A33FE88867ACB3deac9dB3AdB9bFA78</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/SlipstreamsExecutor.sol">AerodromeSlipstreamsExecutor</a></td><td><a href="https://basescan.org/address/0xE12eb9FcD93c7ffabfEd66B20D4B0dF02b44F6B3">0xE12eb9FcD93c7ffabfEd66B20D4B0dF02b44F6B3</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/39c73600a1a4dd3a83b3c2d91c746a2df8f1679d/crates/tycho-execution/contracts/src/executors/NativeWrapExecutor.sol">NativeWrapExecutor</a></td><td><a href="https://basescan.org/address/0x68AF9cDcc2e177e9D75c60f132b8DC52EAF1adBf">0x68AF9cDcc2e177e9D75c60f132b8DC52EAF1adBf</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/39c73600a1a4dd3a83b3c2d91c746a2df8f1679d/crates/tycho-execution/contracts/src/executors/AerodromeV1Executor.sol">AerodromeV1Executor</a></td><td><a href="https://basescan.org/address/0x76eeB7E737FDf441E0437F7051b4e0b84808c10a">0x76eeB7E737FDf441E0437F7051b4e0b84808c10a</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/39c73600a1a4dd3a83b3c2d91c746a2df8f1679d/crates/tycho-execution/contracts/src/executors/LunarBaseExecutor.sol">LunarBaseExecutor</a></td><td><a href="https://basescan.org/address/0xf435299a20c1405c957C3F407cc3E9b9df76ee7b">0xf435299a20c1405c957C3F407cc3E9b9df76ee7b</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/22b4871b7e6cd1c26f84b27c5f1813d39e98a478/crates/tycho-execution/contracts/src/executors/MetricExecutor.sol">MetricExecutor</a></td><td><a href="https://basescan.org/address/0x08b9228A2Ab320Fa5335322961ed60DA2e7cfFc2">0x08b9228A2Ab320Fa5335322961ed60DA2e7cfFc2</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/c3966fdc030989ed7d1b0bbaf8a9aa6fee67edab/crates/tycho-execution/contracts/src/executors/NativeExecutor.sol">NativeExecutor</a></td><td><a href="https://basescan.org/address/0x4Ee002261A676D351705934c1bE26667d3f027bc">0x4Ee002261A676D351705934c1bE26667d3f027bc</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/c3966fdc030989ed7d1b0bbaf8a9aa6fee67edab/crates/tycho-execution/contracts/src/executors/FallbackExecutor.sol">FallbackExecutor</a></td><td><a href="https://basescan.org/address/0x08f22285d13533d68aA8bE5949536322DB3538De">0x08f22285d13533d68aA8bE5949536322DB3538De</a></td></tr></tbody></table>

## Unichain

<table data-full-width="false"><thead><tr><th width="287.796875">Contract</th><th>Address</th></tr></thead><tbody><tr><td><a href="https://github.com/propeller-heads/tycho/blob/3eb6a5d43541403874963b712bb5941da0bdf16b/crates/tycho-execution/contracts/src/TychoRouterV3.sol">TychoRouterV3</a></td><td><a href="https://uniscan.xyz/address/0xCba5574597Ad00EA250Fd106DAB4Fc7461949635">0xCba5574597Ad00EA250Fd106DAB4Fc7461949635</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/3eb6a5d43541403874963b712bb5941da0bdf16b/crates/tycho-execution/contracts/src/FeeCalculator.sol">FeeCalculator</a></td><td><a href="https://uniscan.xyz/address/0x3A20AdED2BAcfAB637DfDA86543Eb8E832402417">0x3A20AdED2BAcfAB637DfDA86543Eb8E832402417</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/UniswapV2Executor.sol">UniswapV2Executor</a></td><td><a href="https://uniscan.xyz/address/0x55345739FCB5c5393f9BE32864439754649A204A">0x55345739FCB5c5393f9BE32864439754649A204A</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/UniswapV3Executor.sol">UniswapV3Executor</a></td><td><a href="https://uniscan.xyz/address/0x0847Ec6467499a6F31FDd06B7dEB766649B2739B">0x0847Ec6467499a6F31FDd06B7dEB766649B2739B</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/UniswapV4Executor.sol">UniswapV4Executor</a></td><td><a href="https://uniscan.xyz/address/0x3AE67e7DCFa6c5aB36DA9dE3B67B7496956E0874">0x3AE67e7DCFa6c5aB36DA9dE3B67B7496956E0874</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/SlipstreamsExecutor.sol">VelodromeSlipstreamsExecutor</a></td><td><a href="https://uniscan.xyz/address/0xd9Ee40C6895De968b41b96253970B48Fe852e5eF">0xd9Ee40C6895De968b41b96253970B48Fe852e5eF</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-indexer/blob/8316186d33d07af5be422888ca491ff168a675cd/crates/tycho-execution/contracts/src/executors/CurveExecutor.sol">CurveExecutor</a></td><td><a href="https://uniscan.xyz/address/0x685733eDB7654e540aB537eabC28b554646b69d0">0x685733eDB7654e540aB537eabC28b554646b69d0</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/39c73600a1a4dd3a83b3c2d91c746a2df8f1679d/crates/tycho-execution/contracts/src/executors/NativeWrapExecutor.sol">NativeWrapExecutor</a></td><td><a href="https://uniscan.xyz/address/0x32Ed490Fb53cc66C3cBDdC74aB8B7088F11d6289">0x32Ed490Fb53cc66C3cBDdC74aB8B7088F11d6289</a></td></tr></tbody></table>

## Arbitrum

<table data-full-width="false"><thead><tr><th>Contract</th><th width="484">Address</th></tr></thead><tbody><tr><td><a href="https://github.com/propeller-heads/tycho/blob/3eb6a5d43541403874963b712bb5941da0bdf16b/crates/tycho-execution/contracts/src/TychoRouterV3.sol">TychoRouterV3</a></td><td><a href="https://arbiscan.io/address/0x924F147c50eA59f5180a26031A8b65B2aA1e81Cd">0x924F147c50eA59f5180a26031A8b65B2aA1e81Cd</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/3eb6a5d43541403874963b712bb5941da0bdf16b/crates/tycho-execution/contracts/src/FeeCalculator.sol">FeeCalculator</a></td><td><a href="https://arbiscan.io/address/0x9ca59BD78aAB97Db9692E43684b12072e910F0b7">0x9ca59BD78aAB97Db9692E43684b12072e910F0b7</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/4a6b84751d1808eb6356aef7aefee053a4de275e/crates/tycho-execution/contracts/src/executors/UniswapV2Executor.sol">UniswapV2Executor</a></td><td><a href="https://arbiscan.io/address/0xd0a1f74d4d77834feca0efa01ca6e0161dbf1f57">0xd0a1f74d4d77834feca0efa01ca6e0161dbf1f57</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/4a6b84751d1808eb6356aef7aefee053a4de275e/crates/tycho-execution/contracts/src/executors/UniswapV3Executor.sol">UniswapV3Executor</a></td><td><a href="https://arbiscan.io/address/0xCaAac0C6193E3e2e3E8E94bAf6367F75BaE591C9">0xCaAac0C6193E3e2e3E8E94bAf6367F75BaE591C9</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/4a6b84751d1808eb6356aef7aefee053a4de275e/crates/tycho-execution/contracts/src/executors/UniswapV3Executor.sol">PancakeswapV3Executor</a></td><td><a href="https://arbiscan.io/address/0xCaAac0C6193E3e2e3E8E94bAf6367F75BaE591C9">0xCaAac0C6193E3e2e3E8E94bAf6367F75BaE591C9</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/4a6b84751d1808eb6356aef7aefee053a4de275e/crates/tycho-execution/contracts/src/executors/UniswapV4Executor.sol">UniswapV4Executor</a></td><td><a href="https://arbiscan.io/address/0xdb696336F7A5F9048252664A3475C194dAe0e62f">0xdb696336F7A5F9048252664A3475C194dAe0e62f</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/39c73600a1a4dd3a83b3c2d91c746a2df8f1679d/crates/tycho-execution/contracts/src/executors/NativeWrapExecutor.sol">NativeWrapExecutor</a></td><td><a href="https://arbiscan.io/address/0x117ABa0Cc2fC158318cC5640A3F8da0C426cD4ab">0x117ABa0Cc2fC158318cC5640A3F8da0C426cD4ab</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/c3966fdc030989ed7d1b0bbaf8a9aa6fee67edab/crates/tycho-execution/contracts/src/executors/NativeExecutor.sol">NativeExecutor</a></td><td><a href="https://arbiscan.io/address/0x73ab9F8741a4EF6cB44fc095BFc767B5E458E125">0x73ab9F8741a4EF6cB44fc095BFc767B5E458E125</a></td></tr></tbody></table>

## BSC

<table data-full-width="false"><thead><tr><th>Contract</th><th width="484">Address</th></tr></thead><tbody><tr><td><a href="https://github.com/propeller-heads/tycho/blob/3eb6a5d43541403874963b712bb5941da0bdf16b/crates/tycho-execution/contracts/src/TychoRouterV3.sol">TychoRouterV3</a></td><td><a href="https://bscscan.com/address/0x7f3D12BBaFb8955E51B3ab9588b34c8ad95BDA4e">0x7f3D12BBaFb8955E51B3ab9588b34c8ad95BDA4e</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/3eb6a5d43541403874963b712bb5941da0bdf16b/crates/tycho-execution/contracts/src/FeeCalculator.sol">FeeCalculator</a></td><td><a href="https://bscscan.com/address/0x6C62645e52d40A700F8219f18CD92CE8a668C8Ea">0x6C62645e52d40A700F8219f18CD92CE8a668C8Ea</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/39c73600a1a4dd3a83b3c2d91c746a2df8f1679d/crates/tycho-execution/contracts/src/executors/UniswapV2Executor.sol">UniswapV2Executor</a></td><td><a href="https://bscscan.com/address/0x450B4a643553912C9aF98dc8b9dB2eF989Fb1444">0x450B4a643553912C9aF98dc8b9dB2eF989Fb1444</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/39c73600a1a4dd3a83b3c2d91c746a2df8f1679d/crates/tycho-execution/contracts/src/executors/UniswapV2Executor.sol">PancakeswapV2Executor</a></td><td><a href="https://bscscan.com/address/0x0ECbE4a09eff3F4d054723720f60b55EE52bD99E">0x0ECbE4a09eff3F4d054723720f60b55EE52bD99E</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/39c73600a1a4dd3a83b3c2d91c746a2df8f1679d/crates/tycho-execution/contracts/src/executors/UniswapV3Executor.sol">UniswapV3Executor</a></td><td><a href="https://bscscan.com/address/0x067fBaf88ee89DC2A4368c6DfF7237FF84522577">0x067fBaf88ee89DC2A4368c6DfF7237FF84522577</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/39c73600a1a4dd3a83b3c2d91c746a2df8f1679d/crates/tycho-execution/contracts/src/executors/UniswapV3Executor.sol">PancakeswapV3Executor</a></td><td><a href="https://bscscan.com/address/0x067fBaf88ee89DC2A4368c6DfF7237FF84522577">0x067fBaf88ee89DC2A4368c6DfF7237FF84522577</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/39c73600a1a4dd3a83b3c2d91c746a2df8f1679d/crates/tycho-execution/contracts/src/executors/UniswapV4Executor.sol">UniswapV4Executor</a></td><td><a href="https://bscscan.com/address/0x925A1aE9494ec8d92C2900dCdd6ca9Ee621E10ed">0x925A1aE9494ec8d92C2900dCdd6ca9Ee621E10ed</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/39c73600a1a4dd3a83b3c2d91c746a2df8f1679d/crates/tycho-execution/contracts/src/executors/NativeWrapExecutor.sol">NativeWrapExecutor</a></td><td><a href="https://bscscan.com/address/0x8c41B3842D767Bb07818E9E82fB62964910a82Ef">0x8c41B3842D767Bb07818E9E82fB62964910a82Ef</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/c3966fdc030989ed7d1b0bbaf8a9aa6fee67edab/crates/tycho-execution/contracts/src/executors/NativeExecutor.sol">NativeExecutor</a></td><td><a href="https://bscscan.com/address/0x19e8F03Be0159Af8c04A9553f82eb1f17C2e8451">0x19e8F03Be0159Af8c04A9553f82eb1f17C2e8451</a></td></tr></tbody></table>

## Polygon

<table data-full-width="false"><thead><tr><th>Contract</th><th width="484">Address</th></tr></thead><tbody><tr><td><a href="https://github.com/propeller-heads/tycho/blob/3eb6a5d43541403874963b712bb5941da0bdf16b/crates/tycho-execution/contracts/src/TychoRouterV3.sol">TychoRouterV3</a></td><td><a href="https://polygonscan.com/address/0xbd4e6011F03355C2A377Fd9Af939322A7d0A1bC1">0xbd4e6011F03355C2A377Fd9Af939322A7d0A1bC1</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/3eb6a5d43541403874963b712bb5941da0bdf16b/crates/tycho-execution/contracts/src/FeeCalculator.sol">FeeCalculator</a></td><td><a href="https://polygonscan.com/address/0x3970230EAAC99d1C1880C04fcEc069E61dA823dC">0x3970230EAAC99d1C1880C04fcEc069E61dA823dC</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/4a6b84751d1808eb6356aef7aefee053a4de275e/crates/tycho-execution/contracts/src/executors/UniswapV2Executor.sol">UniswapV2Executor</a></td><td><a href="https://polygonscan.com/address/0xb9f140F4f8d674c453b3Ee00646189452a74E10c">0xb9f140F4f8d674c453b3Ee00646189452a74E10c</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/4a6b84751d1808eb6356aef7aefee053a4de275e/crates/tycho-execution/contracts/src/executors/UniswapV2Executor.sol">QuickswapV2Executor</a></td><td><a href="https://polygonscan.com/address/0xb9f140F4f8d674c453b3Ee00646189452a74E10c">0xb9f140F4f8d674c453b3Ee00646189452a74E10c</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/4a6b84751d1808eb6356aef7aefee053a4de275e/crates/tycho-execution/contracts/src/executors/UniswapV3Executor.sol">UniswapV3Executor</a></td><td><a href="https://polygonscan.com/address/0x4C409a96DE96E06f061cE55B15Cd318D3Dd2239c">0x4C409a96DE96E06f061cE55B15Cd318D3Dd2239c</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/4a6b84751d1808eb6356aef7aefee053a4de275e/crates/tycho-execution/contracts/src/executors/UniswapV3Executor.sol">RamsesV3Executor</a></td><td><a href="https://polygonscan.com/address/0x4C409a96DE96E06f061cE55B15Cd318D3Dd2239c">0x4C409a96DE96E06f061cE55B15Cd318D3Dd2239c</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/4a6b84751d1808eb6356aef7aefee053a4de275e/crates/tycho-execution/contracts/src/executors/UniswapV4Executor.sol">UniswapV4Executor</a></td><td><a href="https://polygonscan.com/address/0x32bB33AfB193e16df121cdc2D87c44f015D325DA">0x32bB33AfB193e16df121cdc2D87c44f015D325DA</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/39c73600a1a4dd3a83b3c2d91c746a2df8f1679d/crates/tycho-execution/contracts/src/executors/NativeWrapExecutor.sol">NativeWrapExecutor</a></td><td><a href="https://polygonscan.com/address/0xc8f2a896D6d98B325889CE9c998F62779d17FeE3">0xc8f2a896D6d98B325889CE9c998F62779d17FeE3</a></td></tr></tbody></table>

## Plasma

<table data-full-width="false"><thead><tr><th>Contract</th><th width="484">Address</th></tr></thead><tbody><tr><td><a href="https://github.com/propeller-heads/tycho/blob/3eb6a5d43541403874963b712bb5941da0bdf16b/crates/tycho-execution/contracts/src/TychoRouterV3.sol">TychoRouterV3</a></td><td><a href="https://plasmascan.to/address/0x0953c7E23B44259e5e5630e9b97C31D7278C4c85">0x0953c7E23B44259e5e5630e9b97C31D7278C4c85</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/3eb6a5d43541403874963b712bb5941da0bdf16b/crates/tycho-execution/contracts/src/FeeCalculator.sol">FeeCalculator</a></td><td><a href="https://plasmascan.to/address/0x8b9918adcb59234fb9f3e7594cf972e3edbb93f1">0x8b9918adcb59234fb9f3e7594cf972e3edbb93f1</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/0f38ba15f3d13bc16f6b8bfb2f684985efebc0ac/crates/tycho-execution/contracts/src/executors/UniswapV3Executor.sol">UniswapV3Executor</a></td><td><a href="https://plasmascan.to/address/0xA6D43EFEc7870ac6e27c81232C2B5E11b17d40d4">0xA6D43EFEc7870ac6e27c81232C2B5E11b17d40d4</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/0f38ba15f3d13bc16f6b8bfb2f684985efebc0ac/crates/tycho-execution/contracts/src/executors/FluidV1Executor.sol">FluidV1Executor</a></td><td><a href="https://plasmascan.to/address/0x5020a5012cDC3545d2E98B6fb3EA4b9dc90552a6">0x5020a5012cDC3545d2E98B6fb3EA4b9dc90552a6</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/0f38ba15f3d13bc16f6b8bfb2f684985efebc0ac/crates/tycho-execution/contracts/src/executors/CurveExecutor.sol">CurveExecutor</a></td><td><a href="https://plasmascan.to/address/0xC015Bc2f482b6CF31D6C30e663a57417A6761949">0xC015Bc2f482b6CF31D6C30e663a57417A6761949</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/0f38ba15f3d13bc16f6b8bfb2f684985efebc0ac/crates/tycho-execution/contracts/src/executors/NativeWrapExecutor.sol">NativeWrapExecutor</a></td><td><a href="https://plasmascan.to/address/0x1D9220eA65cA79997C532ba8fbC79b1c463Bd505">0x1D9220eA65cA79997C532ba8fbC79b1c463Bd505</a></td></tr></tbody></table>

## Robinhood

<table data-full-width="false"><thead><tr><th>Contract</th><th width="484">Address</th></tr></thead><tbody><tr><td><a href="https://github.com/propeller-heads/tycho/blob/3eb6a5d43541403874963b712bb5941da0bdf16b/crates/tycho-execution/contracts/src/TychoRouterV3.sol">TychoRouterV3</a></td><td><a href="https://robinhoodchain.blockscout.com/address/0x09215a470bD585E59EB3F4B612fBD2678131fF9e">0x09215a470bD585E59EB3F4B612fBD2678131fF9e</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/3eb6a5d43541403874963b712bb5941da0bdf16b/crates/tycho-execution/contracts/src/FeeCalculator.sol">FeeCalculator</a></td><td><a href="https://robinhoodchain.blockscout.com/address/0x0Dd35E98aa40B4b75A8Aa4950Fd761B23De12854">0x0Dd35E98aa40B4b75A8Aa4950Fd761B23De12854</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/3eb6a5d43541403874963b712bb5941da0bdf16b/crates/tycho-execution/contracts/src/executors/UniswapV2Executor.sol">UniswapV2Executor</a></td><td><a href="https://robinhoodchain.blockscout.com/address/0x81aFB56E21AB0744330ACf400E2A65e6B64D495E">0x81aFB56E21AB0744330ACf400E2A65e6B64D495E</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/3eb6a5d43541403874963b712bb5941da0bdf16b/crates/tycho-execution/contracts/src/executors/UniswapV3Executor.sol">UniswapV3Executor</a></td><td><a href="https://robinhoodchain.blockscout.com/address/0x33E8602FeDD1215CB04c865C66648DbA5b81fb75">0x33E8602FeDD1215CB04c865C66648DbA5b81fb75</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/3eb6a5d43541403874963b712bb5941da0bdf16b/crates/tycho-execution/contracts/src/executors/UniswapV3Executor.sol">SushiswapV3Executor</a></td><td><a href="https://robinhoodchain.blockscout.com/address/0x33E8602FeDD1215CB04c865C66648DbA5b81fb75">0x33E8602FeDD1215CB04c865C66648DbA5b81fb75</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/3eb6a5d43541403874963b712bb5941da0bdf16b/crates/tycho-execution/contracts/src/executors/UniswapV3Executor.sol">RobinswapV3Executor</a></td><td><a href="https://robinhoodchain.blockscout.com/address/0x33E8602FeDD1215CB04c865C66648DbA5b81fb75">0x33E8602FeDD1215CB04c865C66648DbA5b81fb75</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/3eb6a5d43541403874963b712bb5941da0bdf16b/crates/tycho-execution/contracts/src/executors/UniswapV3Executor.sol">RamsesV3Executor</a></td><td><a href="https://robinhoodchain.blockscout.com/address/0x33E8602FeDD1215CB04c865C66648DbA5b81fb75">0x33E8602FeDD1215CB04c865C66648DbA5b81fb75</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/3eb6a5d43541403874963b712bb5941da0bdf16b/crates/tycho-execution/contracts/src/executors/UniswapV4Executor.sol">UniswapV4Executor</a></td><td><a href="https://robinhoodchain.blockscout.com/address/0xe781c1869c9D8E60dDfcD8F8fb5213Ed8Ad07366">0xe781c1869c9D8E60dDfcD8F8fb5213Ed8Ad07366</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/bc2d4db197edb210e30b63c9cb1f102d65ba419c/crates/tycho-execution/contracts/src/executors/ekubo_v3/EkuboV3RobinhoodExecutor.sol">EkuboV3RobinhoodExecutor</a></td><td><a href="https://robinhoodchain.blockscout.com/address/0x9F2CDF2615e4BFe38A51e23e3206dD4aE83bc48F">0x9F2CDF2615e4BFe38A51e23e3206dD4aE83bc48F</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/3eb6a5d43541403874963b712bb5941da0bdf16b/crates/tycho-execution/contracts/src/executors/NativeWrapExecutor.sol">NativeWrapExecutor</a></td><td><a href="https://robinhoodchain.blockscout.com/address/0x6EAd915f443eB0f8758BE58aFE7eF2dF1e2B927F">0x6EAd915f443eB0f8758BE58aFE7eF2dF1e2B927F</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/22b4871b7e6cd1c26f84b27c5f1813d39e98a478/crates/tycho-execution/contracts/src/executors/MetricExecutor.sol">MetricExecutor</a></td><td><a href="https://robinhoodchain.blockscout.com/address/0x8C18318338915839199271e7f006BEeAdBa2Dd0E">0x8C18318338915839199271e7f006BEeAdBa2Dd0E</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho/blob/c3966fdc030989ed7d1b0bbaf8a9aa6fee67edab/crates/tycho-execution/contracts/src/executors/NativeExecutor.sol">NativeExecutor</a></td><td><a href="https://robinhoodchain.blockscout.com/address/0x3E3F6eb0f1e98Aa300dbECdF0dBC7d5E6870812D">0x3E3F6eb0f1e98Aa300dbECdF0dBC7d5E6870812D</a></td></tr></tbody></table>

## Router V2

### Ethereum

<table data-full-width="false"><thead><tr><th>Contract</th><th width="484">Address</th></tr></thead><tbody><tr><td><a href="https://github.com/propeller-heads/tycho-execution-old/blob/d6ee85e8da4434451c41b1de3c176d9ad686564c/foundry/src/TychoRouter.sol">TychoRouter</a></td><td><a href="https://etherscan.io/address/0xfD0b31d2E955fA55e3fa641Fe90e08b677188d35">0xfD0b31d2E955fA55e3fa641Fe90e08b677188d35</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-execution-old/blob/d6ee85e8da4434451c41b1de3c176d9ad686564c/foundry/src/executors/UniswapV2Executor.sol">UniswapV2Executor</a></td><td><a href="https://etherscan.io/address/0xaE04CA7E9Ed79cBD988f6c536CE11C621166f41B">0xaE04CA7E9Ed79cBD988f6c536CE11C621166f41B</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-execution-old/blob/d6ee85e8da4434451c41b1de3c176d9ad686564c/foundry/src/executors/UniswapV2Executor.sol">SushiswapV2Executor</a></td><td><a href="https://etherscan.io/address/0x2017ad7035D781C14699C8E44ed62d3083723A18">0x2017ad7035D781C14699C8E44ed62d3083723A18</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-execution-old/blob/d6ee85e8da4434451c41b1de3c176d9ad686564c/foundry/src/executors/UniswapV2Executor.sol">PancakeswapV2Executor</a></td><td><a href="https://etherscan.io/address/0xC9db3FEB380E4fd9af239e2595ECdEcE3b5c34A4">0xC9db3FEB380E4fd9af239e2595ECdEcE3b5c34A4</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-execution-old/blob/d6ee85e8da4434451c41b1de3c176d9ad686564c/foundry/src/executors/UniswapV3Executor.sol">UniswapV3Executor</a></td><td><a href="https://etherscan.io/address/0xbab7124C9662B15C6b9AF0b1f329907dD55a24FC">0xbab7124C9662B15C6b9AF0b1f329907dD55a24FC</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-execution-old/blob/71730ac266b127e7d5d5842dff35a61aaa6d4d23/foundry/src/executors/UniswapV3Executor.sol">PancakeswapV3Executor</a></td><td><a href="https://etherscan.io/address/0x9D32e9F569B22Ae8d8C6f788037C1CD53632A059">0x9D32e9F569B22Ae8d8C6f788037C1CD53632A059</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-execution-old/blob/71730ac266b127e7d5d5842dff35a61aaa6d4d23/foundry/src/executors/UniswapV4Executor.sol">UniswapV4Executor</a></td><td><a href="https://etherscan.io/address/0xe49b916032c734cd89cdfe80a868805c738a6ceb">0xe49b916032c734cd89cdfe80a868805c738a6ceb</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-execution-old/blob/d6ee85e8da4434451c41b1de3c176d9ad686564c/foundry/src/executors/BalancerV2Executor.sol">BalancerV2Executor</a></td><td><a href="https://etherscan.io/address/0xB5b8dc3F0a1Be99685a0DEd015Af93bFBB55C411">0xB5b8dc3F0a1Be99685a0DEd015Af93bFBB55C411</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-execution-old/blob/266e30d1aa49f3ad04dddeb6a3bb047ed4db90e9/foundry/src/executors/BalancerV3Executor.sol">BalancerV3Executor</a></td><td><a href="https://etherscan.io/address/0xec5cE4bF6FbcB7bB0148652c92a4AEC8c1d474Ec">0xec5cE4bF6FbcB7bB0148652c92a4AEC8c1d474Ec</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-execution-old/blob/3fe9906e5babb4a31af45c1d48fda3a096802fe8/foundry/src/executors/EkuboExecutor.sol">EkuboExecutor</a></td><td><a href="https://etherscan.io/address/0x263DD7AD20983b5E0392bf1F09C4493500EDb333">0x263DD7AD20983b5E0392bf1F09C4493500EDb333</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-execution-old/blob/dd71ffb9bc38d72537be8edd317fd53d00b05ada/foundry/src/executors/EkuboV3Executor.sol">EkuboV3Executor</a></td><td><a href="https://etherscan.io/address/0xa13138A3Ae9311B345405512AC4040ccdEEBF258">0xa13138A3Ae9311B345405512AC4040ccdEEBF258</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-execution-old/blob/6c8daf81615c0799a7b6a129c93d7a4490205f71/foundry/src/executors/CurveExecutor.sol">CurveExecutor</a></td><td><a href="https://etherscan.io/address/0xc8031d1457D19D5F0e074f74960bAF2010beA795">0xc8031d1457D19D5F0e074f74960bAF2010beA795</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-execution-old/blob/d6ee85e8da4434451c41b1de3c176d9ad686564c/foundry/src/executors/MaverickV2Executor.sol">MaverickExecutor</a></td><td><a href="https://etherscan.io/address/0xF35e3F5F205769B41508A18787b62A21bC80200B">0xF35e3F5F205769B41508A18787b62A21bC80200B</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-execution-old/blob/6d88d0a1444da2e3d951b11257c322c62c3dd6f5/foundry/src/executors/BebopExecutor.sol">BebopExecutor</a></td><td><a href="https://etherscan.io/address/0xFE42BFb115eD9671011cA52BDD23A52A2e077a7c">0xFE42BFb115eD9671011cA52BDD23A52A2e077a7c</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-execution-old/blob/3f03671128e73629c7abc25a7bdeee9fcd8f1d63/foundry/src/executors/HashflowExecutor.sol">HashflowExecutor</a></td><td><a href="https://etherscan.io/address/0x19e49Db786c87F4e46B10aFb21c0C06d34270f98">0x19e49Db786c87F4e46B10aFb21c0C06d34270f98</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-execution-old/blob/71730ac266b127e7d5d5842dff35a61aaa6d4d23/foundry/src/executors/FluidV1Executor.sol">FluidV1Executor</a></td><td><a href="https://etherscan.io/address/0x7191A6a3006ea020C73aCD7068295B9B3767a3Bb">0x7191A6a3006ea020C73aCD7068295B9B3767a3Bb</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-execution-old/blob/445e9da568d8ded0eaf737c83daa8d4c8b82f140/foundry/src/executors/RocketpoolExecutor.sol">RocketpoolExecutor</a></td><td><a href="https://etherscan.io/address/0x2605605cbbCfEC01D15704db1a47a0aC48d1f729">0x2605605cbbCfEC01D15704db1a47a0aC48d1f729</a></td></tr></tbody></table>

### Base

<table data-full-width="false"><thead><tr><th>Contract</th><th width="484">Address</th></tr></thead><tbody><tr><td><a href="https://github.com/propeller-heads/tycho-execution-old/blob/d6ee85e8da4434451c41b1de3c176d9ad686564c/foundry/src/TychoRouter.sol">TychoRouter</a></td><td><a href="https://basescan.org/address/0xea3207778e39EB02D72C9D3c4Eac7E224ac5d369">0xea3207778e39EB02D72C9D3c4Eac7E224ac5d369</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-execution-old/blob/d6ee85e8da4434451c41b1de3c176d9ad686564c/foundry/src/executors/UniswapV2Executor.sol">UniswapV2Executor</a></td><td><a href="https://basescan.org/address/0xF744EBfaA580cF3fFc25aD046E92BD8B770a0700">0xF744EBfaA580cF3fFc25aD046E92BD8B770a0700</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-execution-old/blob/d6ee85e8da4434451c41b1de3c176d9ad686564c/foundry/src/executors/UniswapV3Executor.sol">UniswapV3Executor</a></td><td><a href="https://basescan.org/address/0x647bffbf8bd72bf6341ecba8b0279e090313a40d">0x647bffbf8bd72bf6341ecba8b0279e090313a40d</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-execution-old/blob/71730ac266b127e7d5d5842dff35a61aaa6d4d23/foundry/src/executors/UniswapV3Executor.sol">PancakeswapV3Executor</a></td><td><a href="https://basescan.org/address/0x21A97f2Aa8D9AE7144BfD080266Ee87cC2369656">0x21A97f2Aa8D9AE7144BfD080266Ee87cC2369656</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-execution-old/blob/82891881fe323c7f90056cc7164e70f8d44387d4/foundry/src/executors/UniswapV4Executor.sol">UniswapV4Executor</a></td><td><a href="https://basescan.org/address/0x8a3520889fE0bbF9E1F4a9724C27d8D6Ed9f0e29">0x8a3520889fE0bbF9E1F4a9724C27d8D6Ed9f0e29</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-execution-old/blob/6d88d0a1444da2e3d951b11257c322c62c3dd6f5/foundry/src/executors/BebopExecutor.sol">BebopExecutor</a></td><td><a href="https://basescan.org/address/0x489A3f531dA3873D6585BF3f8E0dEE48CAC6F7BC">0x489A3f531dA3873D6585BF3f8E0dEE48CAC6F7BC</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-execution-old/blob/71730ac266b127e7d5d5842dff35a61aaa6d4d23/foundry/src/executors/SlipstreamsExecutor.sol">SlipstreamsExecutor</a></td><td><a href="https://basescan.org/address/0x772f58A21a1E64c5677cDf16630205264caD2b6A">0x772f58A21a1E64c5677cDf16630205264caD2b6A</a></td></tr></tbody></table>

### Unichain

<table data-full-width="false"><thead><tr><th width="287.796875">Contract</th><th>Address</th></tr></thead><tbody><tr><td><a href="https://github.com/propeller-heads/tycho-execution-old/blob/d6ee85e8da4434451c41b1de3c176d9ad686564c/foundry/src/TychoRouter.sol">TychoRouter</a></td><td><a href="https://uniscan.xyz/address/0xFfA5ec2e444e4285108e4a17b82dA495c178427B">0xFfA5ec2e444e4285108e4a17b82dA495c178427B</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-execution-old/blob/d6ee85e8da4434451c41b1de3c176d9ad686564c/foundry/src/executors/UniswapV2Executor.sol">UniswapV2Executor</a></td><td><a href="https://uniscan.xyz/address/0x00C1b81e3C8f6347E69e2DDb90454798A6Be975E">0x00C1b81e3C8f6347E69e2DDb90454798A6Be975E</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-execution-old/blob/cefe7b1cfde149a59397a3a23ddc2033c69fce02/foundry/src/executors/UniswapV4Executor.sol">UniswapV3Executor</a></td><td><a href="https://uniscan.xyz/address/0xD26A838A41af3d4815DfD745a080B2062c4124d1">0xD26A838A41af3d4815DfD745a080B2062c4124d1</a></td></tr><tr><td><a href="https://github.com/propeller-heads/tycho-execution-old/blob/82891881fe323c7f90056cc7164e70f8d44387d4/foundry/src/executors/UniswapV4Executor.sol">UniswapV4Executor</a></td><td><a href="https://uniscan.xyz/address/0x052a40Ab2875437e0fF7f68976954AD62aB1f235">0x052a40Ab2875437e0fF7f68976954AD62aB1f235</a></td></tr></tbody></table>


# Execution Venues

How to integrate Tycho in different execution venues.

## Cow Protocol

To solve orders on [CoW Protocol](https://docs.cow.fi/cow-protocol/tutorials/solvers), you'll need to prepare your solution following specific formatting requirements.

First, initialize the encoder:

```rust
let swap_encoder_registry = SwapEncoderRegistry::new_with_defaults(Chain::Ethereum)
    .expect("Failed to get default SwapEncoderRegistry");

let encoder = TychoRouterEncoderBuilder::new()
    .chain(Chain::Ethereum)
    .swap_encoder_registry(swap_encoder_registry)
    .build()
    .expect("Failed to build encoder");
```

When solving for CoW Protocol, you need to return a [Solution object](https://docs.cow.fi/cow-protocol/reference/core/auctions/schema#solutions-output) that contains a list of interactions to be executed in sequence.

To solve with the Tycho Router you only need one custom interaction where:

1. `callData` is the full encoded method calldata using the encoded solution returned from `encoder.encode_solutions(...)`
2. `allowances` is a list with one entry where the allowance for the token in and amount in is set for spender to be the Tycho Router. This is necessary for the `transferFrom` to work.

## Uniswap X

To help you fill Uniswap X orders using Tycho, we provide an example [`UniswapXFiller`](https://github.com/propeller-heads/tycho-indexer/blob/main/crates/tycho-execution/contracts/src/uniswap_x/UniswapXFiller.sol) contract. This contract is a starting point — you should adapt it to fit your use case.

The example contract:

* Inherits from `IReactorCallback` and implements `execute` and `reactorCallback`
* Calls the `TychoRouterV3` from `reactorCallback` to execute swaps
* Uses standard token approvals to allow `TychoRouterV3` to pull funds; you can replace this with Permit2 easily (you need to change the encoding accordingly though).
* Approves the UniswapX Reactor contract to transfer tokens out after execution
* Only supports solving one order at a time; you can extend it to support batching by implementing `executeBatch` and updating `reactorCallback`
* Can safely hold tokens. The Uniswap X Reactor only transfers out the required amount. If your solution is more efficient, any surplus stays in the filler contract

See how to encode the `callbackData` for `TychoRouterV3` [here](https://github.com/propeller-heads/tycho-indexer/tree/main/crates/tycho-execution/examples/uniswapx-encoding-example/README.md).

<details>

<summary>How to deploy the Uniswap X Filler</summary>

The current [script](https://github.com/propeller-heads/tycho-indexer/blob/main/crates/tycho-execution/contracts/scripts/deploy-uniswap-x-filler.js) deploys a Uniswap X filler and verifies it in the corresponding blockchain explorer.

Make sure to run `unset HISTFILE` in your terminal before setting the private key. This will prevent the private key from being stored in the shell history.

1. Set the following environment variables:

```
export RPC_URL=<chain-rpc-url>
export PRIVATE_KEY=<deploy-wallet-private-key>
export BLOCKCHAIN_EXPLORER_API_KEY=<blockchain-explorer-api-key>
```

2. Confirm that the variables `tychoRouter`, `uniswapXReactor` and `nativeToken` are correctly set in the script. Make sure that the Uniswap X Reactor address matches the reactor you are targeting.
3. Run `npx hardhat run scripts/deploy-uniswap-x-filler.js --network NETWORK`.

</details>

For more on filling Uniswap X orders, see their [docs](https://docs.uniswap.org/contracts/uniswapx/guides/mainnet/createfiller) and [examples](https://github.com/marktoda/uniswapx-artemis).

## Other competition venues

For other venues, like 1inch Fusion, please contact us.


# Vault

The TychoRouterV3 includes an integrated [vault](https://github.com/propeller-heads/tycho-indexer/blob/main/crates/tycho-execution/contracts/src/Vault.sol) built on the [ERC6909](https://eips.ethereum.org/EIPS/eip-6909) multi-token standard. This replaces the "direct transfer" pattern from V2, where tokens sent to the router risked being lost.

## How It Works

The vault uses dual storage:

* Transient storage tracks balance changes ("deltas") during a swap. Credits are recorded when tokens arrive at the router; debits when they leave. This is cheap (\~100 gas per operation) and automatically clears at the end of each transaction.
* Persistent storage (ERC6909 balances) holds final user balances across transactions. These are updated only after a swap is fully validated.

At the end of every swap, `_finalizeBalances` validates the transient state before committing:

* For wallet-funded swaps: all deltas must net to zero.
* For vault-funded swaps: at most one negative delta is allowed (the input token), which is burned from the user's vault balance.

This catches encoding errors and balance mismatches before any persistent state changes.

## Depositing and Withdrawing

```solidity
// Deposit ERC-20 tokens 
router.deposit(tokenAddress, amount);

// Deposit native ETH (use ETH_ADDRESS, not address(0))
router.deposit{value: amount}(0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE, amount);

// Withdraw 
router.withdraw(tokenAddress, amount);
```

Tokens in the vault can be used for swaps by setting `user_transfer_type: UseVaultsFunds` in the [Solution](/tycho/for-solvers/execution/encoding#models). They can be withdrawn at any time.

## Crediting Output to the Vault

By default, output tokens are sent to the receiver address after a swap. If you set the receiver to the TychoRouterV3 address, the output tokens are credited to the caller's vault balance instead of transferred out.

This works with all swap types — single, sequential, and split — and with both wallet-funded and vault-funded swaps.

This enables vault rebalancing: converting one token to another without tokens leaving the contract. For example, a solver holding WETH in the vault can convert it to USDC in a single transaction, with both the debit and credit happening within the vault.

It also supports cyclical arbitrage, where you route through multiple pools and end up with more of the starting token, all settled within the vault.

## Why a Vault?

The vault serves three purposes:

1. Gas savings. Keep tokens in the contract to avoid repeated approvals and transfer costs across swaps.
2. In-contract rebalancing. Convert between tokens without ERC-20 transfers or approvals — input and output settle entirely within the router.
3. Fee accounting. Fees are credited with a storage write rather than an ERC-20 transfer, saving gas at fee-taking time.

## Security Guarantees

* Vault balances are scoped per user. Only the owner can use their funds (via `msg.sender` or signature checks). This is enforced at the contract level and cannot be overridden through encoding.
* Output tokens credited to the vault always go to `msg.sender`, not to the receiver parameter. This prevents a malicious encoder from redirecting output into another user's vault.
* Tokens sent to the router without calling `deposit()` are considered lost. The vault does not credit balances from raw transfers.


# Migration Guide

This guide covers the breaking changes between Router versions from the perspective of users who consume the Rust encoding library or interact with the TychoRouterV3 contracts. Migrating from V2 means working through both sections in order.

## V2 to V3

{% hint style="info" %}
To keep using Router V2, please encode your swap with `tycho-execution<=0.165.1` . All higher versions support only Router V3.
{% endhint %}

### Encoding Changes

#### Solution Struct

**Renamed fields:**

<table><thead><tr><th width="210">V2</th><th width="210">V3</th><th width="280">Notes</th></tr></thead><tbody><tr><td><code>given_token</code></td><td><code>token_in</code></td><td>The input token</td></tr><tr><td><code>given_amount</code></td><td><code>amount_in</code></td><td>Amount of the input token</td></tr><tr><td><code>checked_token</code></td><td><code>token_out</code></td><td>The output token</td></tr><tr><td><code>checked_amount</code></td><td><code>min_amount_out</code></td><td>Minimum acceptable output amount</td></tr></tbody></table>

**Removed fields:**

<table><thead><tr><th width="280">Field</th><th width="420">Replacement</th></tr></thead><tbody><tr><td><code>native_action: Option&#x3C;NativeAction></code></td><td>Add a swap on the <code>native_wrapper</code> protocol instead (see <a href="/tycho/for-solvers/execution/encoding#native-tokens">Native Tokens</a>).</td></tr><tr><td><code>exact_out: bool</code></td><td>Only exact-in was ever supported. Removed for simplicity.</td></tr></tbody></table>

**New fields:**

<table><thead><tr><th width="210">Field</th><th width="210">Type</th><th width="280">Description</th></tr></thead><tbody><tr><td><code>user_transfer_type</code></td><td><code>UserTransferType</code></td><td>How user funds enter the router. Moved here from the encoder builder.</td></tr></tbody></table>

**Private fields with getters/setters:**

`Solution` fields are now private — use the constructor and builder methods instead of direct field access:

```rust
// V2
let solution = Solution {
sender: addr,
receiver: addr,
given_token: token_a,
given_amount: amount,
checked_token: token_b,
checked_amount: min_amount_out,
swaps: vec![swap],
exact_out: false,
native_action: Some(NativeAction::Wrap),
};

// V3
let solution = Solution::new(
addr,        // sender
addr,        // receiver
token_a,     // token_in
token_b,     // token_out
amount,           // amount_in
min_amount_out,   // min_amount_out
vec![swap],       // swaps
)
.with_user_transfer_type(UserTransferType::TransferFrom);
```

#### UserTransferType Moved to Solution

`UserTransferType` has moved from the encoder builder to each `Solution`, so solutions in the same batch can use different funding methods.

```rust
// V2
let encoder = TychoRouterEncoderBuilder::new()
.chain(chain)
.user_transfer_type(UserTransferType::TransferFrom)  // set here
.swap_encoder_registry(registry)
.build() ?;

// V3
let encoder = TychoRouterEncoderBuilder::new()
.chain(chain)
.swap_encoder_registry(registry)
.build() ?;

let solution = Solution::new(/* ... */)
.with_user_transfer_type(UserTransferType::TransferFrom);  // set here
```

The `UserTransferType::None` variant has been renamed to `UserTransferType::UseVaultsFunds`, reflecting the new vault-based architecture.

#### Swap Struct

**Builder methods renamed** (added `with_` prefix for consistency):

| V2                             | V3                                  |
| ------------------------------ | ----------------------------------- |
| `.split(0.5)`                  | `.with_split(0.5)`                  |
| `.user_data(data)`             | `.with_user_data(data)`             |
| `.protocol_state(state)`       | `.with_protocol_state(state)`       |
| `.estimated_amount_in(amount)` | `.with_estimated_amount_in(amount)` |

**Getter methods renamed** (dropped `get_` prefix):

| V2                           | V3                       |
| ---------------------------- | ------------------------ |
| `.get_split()`               | `.split()`               |
| `.get_user_data()`           | `.user_data()`           |
| `.get_protocol_state()`      | `.protocol_state()`      |
| `.get_estimated_amount_in()` | `.estimated_amount_in()` |

**`token_in` / `token_out` are now `Token`, not `Bytes`:**

In V2 these fields were `Bytes` (raw addresses). In V3 they are `tycho_common::models::token::Token`, carrying decimals, symbol, and tax/gas metadata alongside the address. Wrap a raw address with the `default_token(addr)` test helper (available under `#[cfg(any(test, feature = "test-utils"))]`) when full token metadata isn't needed.

```rust
// V2
let swap = Swap::new(component, token_in_bytes, token_out_bytes);

// V3
let swap = Swap::new(component, token_in_token, token_out_token, estimated_gas);
```

**New required parameter on `Swap::new`:**

The constructor now takes a per-swap simulation gas estimate as its 4th argument. The new field is exposed via `.estimated_gas() -> &BigUint`.

#### EncodedSolution Struct

Fields are now private with getter methods, matching the pattern used elsewhere:

```rust
// V2
let swaps = encoded_solution.swaps;
let sig = encoded_solution.function_signature;

// V3
let swaps = encoded_solution.swaps();
let sig = encoded_solution.function_signature();
```

The `function_signature` field now reflects both the swap strategy and the funding mode. For example, `splitSwapUsingVault(...)` for a split swap using vault funds.

**Removed `permit` field:**

The `permit: Option<PermitSingle>` field has been removed from `EncodedSolution`. The encoder no longer creates or returns Permit2 data. If you use `TransferFromPermit2`, you must handle permit creation and signing yourself.

The `Permit2` utility struct has been made public, so you can use it directly.

**New `estimated_gas` field:**

`EncodedSolution` now exposes a `estimated_gas: BigUint` (via `.estimated_gas()`), derived from each swap's `estimated_gas` and some overheads (from the router and token transfers). Users can use this as minimum estimated gas for this solution.

#### Wrapping and Unwrapping

V2 used a `NativeAction` enum on the `Solution` with `Wrap` and `Unwrap` variants. The router had dedicated wrap/unwrap flags.

**V3 removes this entirely.** Instead, a WETH executor handles wrapping and unwrapping as regular swap steps. Include a swap on the `native_wrapper` protocol wherever the route crosses between ETH and WETH — the Tycho stream injects that component only on chains with a wrapper contract, and you route through it like any other pool.

Arc has no wrapper: native USDC and ERC-20 USDC at `0x3600000000000000000000000000000000000000` share one balance. Route through that ERC-20 address directly; do not add a `native_wrapper` step. See [Arc's stablecoin-native model](https://docs.arc.network/arc/concepts/stablecoin-native-model).

```rust
// V2
let solution = Solution {
given_token: eth_address,
checked_token: dai_address,
native_action: Some(NativeAction::Wrap),
swaps: vec![weth_to_dai_swap],
..
};

// V3 — the wrap is a regular swap step
let solution = Solution::new(
sender,
receiver,
eth_address,   // token_in is ETH
dai_address,   // token_out is DAI
amount,
min_amount_out,
vec![eth_to_weth_wrap_swap, weth_to_dai_swap],
);
```

The same applies mid-path (e.g., if one swap outputs ETH and the next expects WETH) and at the end of a path. See more in [Native Tokens](/tycho/for-solvers/execution/encoding#native-tokens).

#### Encoder Builder

**Removed options:**

| V2 option                  | Notes                             |
| -------------------------- | --------------------------------- |
| `.user_transfer_type(...)` | Moved to `Solution`.              |
| `.swapper_pk(...)`         | Removed. Sign Permit2 externally. |
| `.historical_trade()`      | Removed. No longer needed.        |

The V3 builder only requires `chain` and `swap_encoder_registry`:

```rust
// V3
let encoder = TychoRouterEncoderBuilder::new()
.chain(Chain::Ethereum)
.swap_encoder_registry(registry)
.build() ?;
```

#### Transaction and encode\_full\_calldata Removed

The `Transaction` struct and `encode_full_calldata` method have been removed entirely. In V2, `encode_full_calldata` was already deprecated. V3 only supports `encode_solutions`, which returns `EncodedSolution` objects.

You are responsible for constructing the full method call, including execution-critical parameters like `min_amount_out`, `receiver`, and fee configuration.

#### SwapEncoderRegistry

`SwapEncoderRegistry::new` now requires a `Chain` parameter:

```rust
// V2
let registry = SwapEncoderRegistry::new()
.add_default_encoders(executors_addresses)?;

// V3
let registry = SwapEncoderRegistry::new_with_defaults(Chain::Ethereum)?;
```

### Execution Changes

#### Router Function Signatures

The TychoRouterV3 methods now include a `ClientFeeParams` struct in their signatures:

```solidity
struct ClientFeeParams {
    uint16 clientFeeBps;
    address clientFeeReceiver;
    uint256 maxClientContribution;
    uint256 deadline;
    bytes clientSignature;
}
```

When constructing calldata yourself (recommended), encode this struct as part of the function arguments. Even if you are not charging fees, you must pass this parameter with zero values.

A `ClientFeeParams` Rust struct matching this Solidity struct is available in `tycho-execution`. Clients are responsible for constructing and signing it — the encoder does not use it internally. Call `.into_abi_params()` to convert it to the ABI-encodable tuple:

```rust
// No fee (zero values)
let client_fee_params = ClientFeeParams::default().into_abi_params();

// With a fee
let client_fee_params = ClientFeeParams {
    client_fee_bps: 50,
    client_fee_receiver: fee_receiver_bytes,
    ..ClientFeeParams::default()
}.into_abi_params();
```

#### Vault Integration

The TychoRouterV3 now includes an ERC6909 vault. Key changes:

* **`UseVaultsFunds`** replaces the old `None` transfer type. Tokens deposited in the vault are tracked per-user and can be used for swaps or withdrawn.
* Deposit tokens via `router.deposit(token, amount)` before swapping with vault funds.
* Fees (both client and router fees) are credited to the receiver's vault balance rather than transferred immediately.

For more see [Vault](/tycho/for-solvers/execution/vault).

#### No More Wrap/Unwrap Flags

The router no longer accepts `wrap` or `unwrap` boolean flags. If your calldata construction includes these parameters, remove them. The WETH executor handles wrapping and unwrapping as part of the swap path. See [Encoding](/tycho/for-solvers/execution/encoding#native-tokens).

#### Native ETH Address

When constructing the outer function arguments (`tokenIn` / `tokenOut`), native ETH must be represented as `0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE` — not `address(0)`. The router reverts on `address(0)`.

The `ROUTER_ETH_ADDRESS` constant is exported from the `tycho-execution` crate for this purpose.

#### Method Variants

Each swap strategy (single, sequential, split) gains a third variant — `UsingVault` — alongside the existing standard and Permit2 variants:

| V2                       | V3                          |
| ------------------------ | --------------------------- |
| `singleSwap(...)`        | `singleSwap(...)`           |
| `singleSwapPermit2(...)` | `singleSwapPermit2(...)`    |
| —                        | `singleSwapUsingVault(...)` |

`sequentialSwap` and `splitSwap` follow the same pattern. Use `EncodedSolution.function_signature` to determine which variant to call.

## V3 to V3.1

{% hint style="info" %}
Router V3.0 stays available on the `tycho-execution` releases that precede this change. Pin your dependency to the last of those releases to keep using it. All later versions target V3.1.
{% endhint %}

### Encoding Changes

#### Solution Struct

**New field:** `min_amount_out` keeps its meaning, and the quote behind it joins the struct.

<table><thead><tr><th width="210">Field</th><th width="210">Type</th><th width="280">Description</th></tr></thead><tbody><tr><td><code>expected_amount_out</code></td><td><code>BigUint</code></td><td>The output amount your simulation quoted. Becomes the router's <code>expectedAmountOut</code>. Must be non-zero — <code>validate_solution</code> now rejects zero</td></tr></tbody></table>

`Solution::new` takes both amounts, quote first, growing from 7 arguments to 8:

```rust
// V3.0
Solution::new(sender, receiver, token_in, token_out, amount_in, min_amount_out, vec![swap]);

// V3.1
Solution::new(
    sender, receiver, token_in, token_out, amount_in, expected_amount_out, min_amount_out,
    vec![swap],
);
```

The new field brings a getter, `.expected_amount_out() -> &BigUint`, and `.min_amount_out()` is unchanged. The builders for both amounts are gone: `Solution::new` requires them, so pass them there instead of `.with_min_amount_out(amount)`. The same applies to the other required fields — `.with_sender`, `.with_receiver`, `.with_token_in`, `.with_amount_in`, and `.with_token_out` are removed. `.with_swaps` and `.with_user_transfer_type` remain.

The `tycho-encode` CLI's JSON input gains the matching key: keep `min_amount_out` and add `expected_amount_out`.

#### ClientFeeParams Struct

`client_fee_bps` widens from `u16` to `u32` and switches from basis points to the 8-decimal fee unit the router's own rates already used. `ClientFeeParams::new` and `into_abi_params` follow suit.

| Rate             | Fee units     |
| ---------------- | ------------- |
| 100%             | `100_000_000` |
| 1%               | `1_000_000`   |
| 1 BPS (0.01%)    | `10_000`      |
| 0.1 BPS (0.001%) | `1_000`       |

Multiply your existing basis-point rates by `10_000`.

### Execution Changes

#### Contract Name

The Solidity contract is now `TychoRouterV3`, in `contracts/src/TychoRouterV3.sol`. Update any artifact path, `forge inspect` target, or import that referred to `TychoRouter`. The EIP-712 domain name stays `"TychoRouter"` — do not change it when rebuilding the domain separator, or your client fee signatures will fail verification.

#### Router Function Signatures

Every swap method gains an `expectedAmountOut` parameter directly before `minAmountOut`, so all nine selectors change:

```solidity
// V3.0
singleSwap(amountIn, tokenIn, tokenOut, minAmountOut, receiver, clientFeeParams, swapData)

// V3.1
singleSwap(amountIn, tokenIn, tokenOut, expectedAmountOut, minAmountOut, receiver, clientFeeParams, swapData)
```

`sequentialSwap`, `splitSwap`, and their `Permit2` and `UsingVault` variants take it in the same position. `splitSwap` keeps `nTokens` between `minAmountOut` and `receiver`.

#### Client Fee Signature

The `ClientFee` typehash gains `expectedAmountOut` and widens `clientFeeBps`, so every V3.0 signature fails verification against V3.1:

```solidity
// V3.0
ClientFee(uint16 clientFeeBps, address clientFeeReceiver, uint256 maxClientContribution,
          uint256 deadline, uint256 amountIn, address tokenIn, address tokenOut,
          uint256 minAmountOut, address receiver, bytes swaps)

// V3.1
ClientFee(uint32 clientFeeBps, address clientFeeReceiver, uint256 maxClientContribution,
          uint256 deadline, uint256 amountIn, address tokenIn, address tokenOut,
          uint256 expectedAmountOut, uint256 minAmountOut, address receiver, bytes swaps)
```

The EIP-712 domain is unchanged. As in V3.0, the signature binds the whole swap, so encode first, then sign. See [Client Fee Signature](/tycho/for-solvers/execution/encoding#client-fee-signature) for a full example.

V3.1 also widens who may sign. V3.0 called `ECDSA.recover` and compared the result to `clientFeeReceiver`, so only an EOA could act as the client. V3.1 tries ECDSA first and falls back to an [ERC-1271](https://eips.ethereum.org/EIPS/eip-1271) `isValidSignature` staticcall on the receiver, so a contract — a Safe, for example — can now be the client, and its `clientSignature` carries no length constraint. Because ECDSA runs first, an EOA holding delegated code (EIP-7702) keeps signing with its own key. Nothing changes for existing EOA clients beyond the typehash above.

#### Fee Calculation

Fees are now charged on the swap output minus any positive slippage the router captured, rather than on the full output. To check whether the router is capturing surplus at all, call `getPositiveSlippageEnabled()` on the FeeCalculator.

The FeeCalculator interface changes:

| V3.0                                                                           | V3.1                                                                   |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| `calculateFee(amountIn, client, clientFeeBps)` → `(amountOut, FeeRecipient[])` | `calculateFee(FeeInput)` → `FeeRecipient[]`, always `[router, client]` |
| `getEffectiveRouterFeeOnOutput(client)`                                        | Removed — read `getAllClientFees(start, count)`                        |
| `getEffectiveRouterFeeOnOutputScaled(client)`                                  | Removed                                                                |
| `getEffectiveRouterFeeOnClientFee(client)`                                     | Removed                                                                |
| `MAX_FEE_BPS`, `MAX_FEE_BPS_SQUARED`                                           | `MAX_BPS`, `MAX_BPS_SQUARED` — same values                             |
| —                                                                              | `mustOutputThroughRouter(clientFeeBps, client)` → `bool`               |
| —                                                                              | `getPositiveSlippageEnabled()` → `bool`                                |

`calculateFee` no longer returns the post-fee amount — subtract the recipients' amounts yourself. It takes a struct instead of loose arguments:

```solidity
struct FeeInput {
    uint256 actualAmountOut;
    uint256 expectedAmountOut;
    uint256 amountIn;
    address tokenIn;
    address tokenOut;
    uint32 clientFeeBps;
    address client;
}
```

#### Revert Reasons

| Error                                                               | Cause                                                                                                                            |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `TychoRouter__InvalidMinAmountOut(minAmountOut, expectedAmountOut)` | `minAmountOut` zero, or above `expectedAmountOut` — see [Slippage bounds](/tycho/for-solvers/execution/encoding#slippage-bounds) |
| `TychoRouter__AmountOutZero()`                                      | `expectedAmountOut` is zero                                                                                                      |
| `TychoRouter__FeesExceedOutput(totalFees, actualAmountOut)`         | Calculated fees exceed the swap output                                                                                           |

`TychoRouter__UndefinedMinAmountOut` is removed — the first two errors replace it.


# Hosted Endpoints

Tycho Indexer's hosted endpoints

## Tycho Indexer

<table><thead><tr><th width="244">Chain</th><th>URL</th></tr></thead><tbody><tr><td>Ethereum (Mainnet)</td><td>tycho-beta.propellerheads.xyz</td></tr><tr><td>Base Mainnet (supports Flashblocks)</td><td>tycho-base-beta.propellerheads.xyz</td></tr><tr><td>Unichain Mainnet</td><td>tycho-unichain-beta.propellerheads.xyz</td></tr><tr><td>Arbitrum Mainnet</td><td>tycho-arbitrum-beta.propellerheads.xyz</td></tr><tr><td>Polygon Mainnet</td><td>tycho-polygon-beta.propellerheads.xyz</td></tr><tr><td>BSC Mainnet</td><td>tycho-bsc-beta.propellerheads.xyz</td></tr><tr><td>Robinhood Chain Mainnet</td><td>tycho-robinhood-beta.propellerheads.xyz</td></tr></tbody></table>

### Tycho Fynd

Tycho Fynd endpoints are dedicated instances for Fynd users. They enforce stricter data filtering restrictions to support higher load.

<table><thead><tr><th width="244">Chain</th><th>URL</th></tr></thead><tbody><tr><td>Ethereum (Mainnet)</td><td>tycho-fynd-ethereum.propellerheads.xyz</td></tr><tr><td>Base Mainnet</td><td>tycho-fynd-base.propellerheads.xyz</td></tr><tr><td>Unichain Mainnet</td><td>tycho-fynd-unichain.propellerheads.xyz</td></tr><tr><td>Arbitrum Mainnet</td><td>tycho-fynd-arbitrum.propellerheads.xyz</td></tr><tr><td>Polygon Mainnet</td><td>tycho-fynd-polygon.propellerheads.xyz</td></tr></tbody></table>

{% hint style="info" %}
For API Documentation, Tycho Indexer includes Swagger docs, available at /docs/ path.

Example, for Mainnet: <https://tycho-beta.propellerheads.xyz/docs/>
{% endhint %}

{% hint style="info" %}
We're constantly adding new protocols. To see the current protocol systems for a specific endpoint, use the [Retrieve protocol systems](/tycho/for-solvers/indexer/tycho-rpc#v1-protocol_systems) endpoint.
{% endhint %}

## Plans

Each API key is assigned a plan that determines rate limits and endpoint access.

### Rate Limits

| Plan       | Requests/sec | Burst      | Max WebSocket Connections | Allowed Endpoints         |
| ---------- | ------------ | ---------- | ------------------------- | ------------------------- |
| basic      | 50           | 300/s (6x) | 2                         | Tycho Indexer, Tycho Fynd |
| fynd-basic | 50           | 300/s (6x) | 2                         | Tycho Fynd only           |

{% hint style="info" %}
Don't have a key yet? Get a base-tier key from [@fynd\_portal\_bot](https://t.me/fynd_portal_bot) on Telegram.

Need higher limits or full Tycho Indexer access? DM `@tanay_j` on Telegram to request an upgrade.
{% endhint %}

### Data Restrictions

Endpoints enforce data filtering restrictions on API queries. When a restriction is active, requests that do not include the required parameter values are rejected.

#### Tycho Indexer

<table><thead><tr><th width="280">Restriction</th><th>Value</th></tr></thead><tbody><tr><td>Max version age</td><td>10 minutes</td></tr><tr><td>Protocol systems</td><td>All available</td></tr><tr><td><code>tvl_gt</code></td><td>No restriction</td></tr><tr><td><code>min_quality</code></td><td>No restriction</td></tr><tr><td><code>traded_n_days_ago</code></td><td>No restriction</td></tr></tbody></table>

#### Tycho Fynd

All Fynd endpoints share the same filtering restrictions:

<table><thead><tr><th width="280">Restriction</th><th>Value</th></tr></thead><tbody><tr><td>Max version age</td><td>10 minutes</td></tr><tr><td><code>tvl_gt</code></td><td>Chain-dependent. See <a href="/tycho/for-solvers/indexer/tycho-client#tvl-filtering">TVL Filtering</a> for values per chain.</td></tr><tr><td><code>min_quality</code></td><td>100</td></tr><tr><td><code>traded_n_days_ago</code></td><td>3</td></tr></tbody></table>

The available protocol systems vary by chain:

<table><thead><tr><th width="244">Chain</th><th>Protocol Systems</th></tr></thead><tbody><tr><td>Ethereum (Mainnet)</td><td><code>uniswap_v2</code>, <code>uniswap_v3</code>, <code>uniswap_v4</code>, <code>sushiswap_v2</code>, <code>pancakeswap_v2</code>, <code>pancakeswap_v3</code>, <code>ekubo_v2</code>, <code>ekubo_v3</code>, <code>fluid_v1</code></td></tr><tr><td>Base Mainnet</td><td><code>uniswap_v2</code>, <code>uniswap_v3</code>, <code>uniswap_v4</code>, <code>pancakeswap_v3</code>, <code>aerodrome_v1</code>, <code>aerodrome_slipstreams</code>, <code>lunarbase</code></td></tr><tr><td>Unichain Mainnet</td><td><code>uniswap_v2</code>, <code>uniswap_v3</code>, <code>uniswap_v4</code>, <code>velodrome_slipstreams</code></td></tr><tr><td>Arbitrum Mainnet</td><td><code>uniswap_v2</code>, <code>uniswap_v3</code>, <code>uniswap_v4</code>, <code>pancakeswap_v3</code></td></tr><tr><td>Polygon Mainnet</td><td><code>uniswap_v2</code>, <code>uniswap_v3</code>, <code>uniswap_v4</code>, <code>quickswap_v2</code></td></tr></tbody></table>

## Metrics

{% embed url="<http://tycho.live>" %}


# Self-Hosted EVM Chain

Run the Tycho Indexer on an EVM chain with no hosted Substreams endpoint

## Overview

Tycho indexes a chain by streaming blocks from a [Substreams](https://substreams.streamingfast.io/) endpoint. For most chains you point the indexer at a hosted StreamingFast or Pinax endpoint and never run any Firehose infrastructure yourself — see [Hosted Endpoints](/tycho/for-solvers/hosted-endpoints).

Some EVM chains have no hosted Substreams endpoint. To index one of those, run your own Firehose + Substreams stack next to the indexer. The `substreams-endpoint` Docker Compose profile does exactly that: it spins up a single-container Firehose that polls blocks from an EVM JSON-RPC node and serves them over the same gRPC interface the indexer expects.

Choose self-hosted when **no hosted Substreams endpoint exists for your chain**. If a hosted endpoint exists, prefer it — it needs no extra infrastructure.

{% hint style="warning" %}
The RPC poller produces **base blocks** (no contract storage — VM protocols and DCI do not work). Read [Limitations](#limitations) first.
{% endhint %}

## Limitations

### Base block model — VM protocols and DCI do not work

The poller reads blocks over plain JSON-RPC, which exposes logs and receipts but not storage writes or internal calls. It therefore produces [base blocks](https://docs.substreams.dev/reference-material/chain-support/chains-and-endpoints#evm-extended-vs-base-block-model) — the protobuf fields for storage and call data arrive empty. Hosted endpoints backed by instrumented nodes serve **extended** blocks that carry all of it.

To overcome it, run your own instrumented node: a [Firehose-patched build](https://github.com/streamingfast/go-ethereum/releases) of the chain's execution client (available for geth, op-geth, BNB, Polygon, Arbitrum) under `fireeth start reader-node`, in place of the poller — see the [Firehose EVM node setup guide](https://firehose.streamingfast.io/firehose/overview/chains/ethereum).

### Single machine — meant for dev/test usage

This limitation comes from the compose profile, not Firehose: it starts every Firehose component in one container against one RPC endpoint — no high availability, no failover. For production, replace the profile with a distributed topology following the [Firehose deployment and scaling guide](https://firehose.streamingfast.io/firehose/overview/distributed-deployment).

## Prerequisites

* [Docker](https://docs.docker.com/get-docker/) and Docker Compose.
* The `tycho-indexer` image, built locally. From the repo root, build it and tag it to match `TYCHO_IMAGE`:

  ```bash
  docker build -f docker/tycho-indexer.Dockerfile -t tycho-indexer:local .
  ```
* An EVM JSON-RPC endpoint for your chain. The poller fetches every block from it, so prefer a low-latency node — RPC latency directly caps the fetch rate.
* A compiled Substreams package (`.spkg`) for **each protocol you want to index, built for your chain**. A chain Tycho has never indexed has no ready-made package, so you build one — see [Building a Substreams package for your chain](#building-a-substreams-package). Place each `.spkg` under `docker/substreams/`; the compose file mounts that directory into the indexer at `/opt/tycho-indexer/substreams/`.

## Configuration

Configure the stack through `docker/.env`. The compose file reads it for both the indexer and the Firehose service.

### Environment variable reference

<table><thead><tr><th width="220">Variable</th><th width="120">Service</th><th width="90">Required</th><th width="180">Default</th><th>Purpose</th></tr></thead><tbody><tr><td><code>RPC_URL</code></td><td>poller + indexer</td><td>Yes</td><td>—</td><td>EVM JSON-RPC endpoint. The poller fetches blocks from it; the indexer reads token metadata from it.</td></tr><tr><td><code>SUBSTREAMS_ENDPOINT</code></td><td>indexer</td><td>Yes</td><td><code>https://mainnet.eth.streamingfast.io:443</code></td><td>Substreams tier1 gRPC. Self-hosted: <code>http://substreams-endpoint:10016</code>.</td></tr><tr><td><code>TYCHO_IMAGE</code></td><td>indexer</td><td>Yes</td><td>—</td><td>tycho-indexer image tag.</td></tr><tr><td><code>START_BLOCK</code></td><td>poller</td><td>No</td><td><code>0</code></td><td>First block the poller fetches.</td></tr><tr><td><code>CHAIN_NAME</code></td><td>poller</td><td>No</td><td><code>mainnet</code></td><td>Chain name the Firehose advertises (<code>--advertise-chain-name</code>).</td></tr><tr><td><code>CHAINS</code></td><td>indexer</td><td>No</td><td><code>ethereum</code></td><td>Active chain to index. The indexer uses only the first value (multichain is not yet supported). Name a built-in chain, or a custom chain you declare in <code>chains.yaml</code> (see below).</td></tr><tr><td><code>RETENTION_HORIZON</code></td><td>indexer</td><td>No</td><td><code>2000-01-01T00:00:00</code></td><td>Earliest version history the indexer keeps. Use a <strong>future</strong> date to keep no historical state (recommended) — see <a href="#retention-horizon">the note below</a>. The <code>2000-01-01</code> default keeps all history and fails a from-scratch historical backfill.</td></tr><tr><td><code>EXTRACTORS_CONFIG</code></td><td>indexer</td><td>No</td><td><code>/opt/tycho-indexer/extractors.yaml</code></td><td>Path to the extractors config inside the container.</td></tr><tr><td><code>TYCHO_CHAINS_CONFIG</code></td><td>indexer + consumers</td><td>No</td><td><code>/opt/tycho-indexer/chains.yaml</code></td><td>Path to the custom-chains config. The indexer and every consumer (tycho-simulation, tycho-client, tycho-execution) read the same variable. Only needed for a non-built-in chain.</td></tr><tr><td><code>SUBSTREAMS_API_TOKEN</code></td><td>indexer</td><td>No</td><td><code>readme</code></td><td>Auth token for a hosted Substreams endpoint; unused self-hosted.</td></tr><tr><td><code>TRACE_RPC_URL</code></td><td>indexer</td><td>For DCI</td><td><code>readme</code> (placeholder)</td><td>Trace-capable RPC for dynamic contract indexing.</td></tr><tr><td><code>OTLP_EXPORTER_ENDPOINT</code></td><td>indexer</td><td>No</td><td>empty (disabled)</td><td>OpenTelemetry collector. Set <code>http://lgtm:4317</code> with the <code>observability</code> profile.</td></tr><tr><td><code>AUTH_API_KEY</code></td><td>indexer</td><td>No</td><td><code>local-dev-key</code></td><td>Tycho RPC API key.</td></tr><tr><td><code>RUST_LOG</code></td><td>indexer</td><td>No</td><td><code>info</code></td><td>Log level.</td></tr></tbody></table>

A self-hosted `docker/.env` for the Tempo chain looks like this:

```bash
TYCHO_IMAGE=tycho-indexer:local

RPC_URL=https://rpc.tempo.xyz
TRACE_RPC_URL=https://rpc.tempo.xyz
CHAIN_NAME=tempo
START_BLOCK=6455886

# Self-hosted Firehose, reachable by its docker service name
SUBSTREAMS_ENDPOINT=http://substreams-endpoint:10016

# Custom chain — defined in chains.yaml (see below)
CHAINS=tempo

# Keep no historical state (recommended); the 2000-01-01 default keeps all history and breaks a from-scratch backfill (see "Retention horizon")
RETENTION_HORIZON=2100-01-01T00:00:00
SUBSTREAMS_API_TOKEN=local
```

### Writing your extractors.yaml

Edit [`crates/tycho-indexer/extractors.yaml`](https://github.com/propeller-heads/tycho/blob/main/crates/tycho-indexer/extractors.yaml) — the compose file mounts it into the container at `/opt/tycho-indexer/extractors.yaml`. Each entry under `extractors:` configures one protocol:

{% hint style="warning" %}
The indexer builds **every** entry in this file at startup and fails if any referenced `.spkg` is missing. The shipped file lists Ethereum protocols whose packages are not in `docker/substreams/`. Replace them with only the extractors for the chain and protocols you are indexing, each pointing at a `.spkg` you have placed under `docker/substreams/`.
{% endhint %}

```yaml
extractors:
  uniswap_v3:
    name: "uniswap_v3"
    chain: "tempo"
    implementation_type: "Custom"
    sync_batch_size: 1000
    start_block: 6455886
    protocol_types:
      - name: "uniswap_v3_pool"
        financial_type: "Swap"
    spkg: "substreams/tempo-uniswap-v3-v0.1.0.spkg"
    module_name: "map_protocol_changes"
```

<table><thead><tr><th width="220">Field</th><th>Purpose</th></tr></thead><tbody><tr><td><code>name</code></td><td>Unique extractor name; also the protocol system name exposed over the RPC.</td></tr><tr><td><code>chain</code></td><td>Chain this extractor runs on — a built-in chain name, or a custom chain defined in <code>chains.yaml</code> (see below). The indexer rejects an unknown chain name at startup.</td></tr><tr><td><code>implementation_type</code></td><td><code>Custom</code> for natively integrated protocols — the Substreams emits protocol attributes and the pool maths are implemented natively in tycho-simulation. <code>Vm</code> for protocols whose full contract state is indexed and whose logic runs in a local VM inside tycho-simulation. The indexer stores this as metadata; downstream consumers (e.g. tycho-simulation) act on it.</td></tr><tr><td><code>sync_batch_size</code></td><td>How many blocks the indexer buffers before flushing them to Postgres in a single write, during the initial catch-up sync. Substreams delivers messages as a continuous stream — this only tunes DB write batching while syncing.</td></tr><tr><td><code>start_block</code></td><td>Block at which the protocol was deployed; the indexer starts streaming here.</td></tr><tr><td><code>spkg</code></td><td>Path to the compiled <code>.spkg</code>, relative to <code>/opt/tycho-indexer/</code> (i.e. under <code>docker/substreams/</code>).</td></tr><tr><td><code>module_name</code></td><td>Substreams output module to consume (e.g. <code>map_protocol_changes</code>).</td></tr><tr><td><code>protocol_types</code></td><td>Protocol component types this extractor produces, each with a <code>name</code> and a <code>financial_type</code> (<code>Swap</code>, <code>Psm</code>, <code>Debt</code>, or <code>Leverage</code>).</td></tr></tbody></table>

### Declaring a custom chain

Built-in chains (`ethereum`, `base`, `unichain`, …) need no extra config. To index a chain Tycho does not know, define it in a separate `chains.yaml` file. Copy [`crates/tycho-indexer/chains.example.yaml`](https://github.com/propeller-heads/tycho/blob/main/crates/tycho-indexer/chains.example.yaml) to `crates/tycho-indexer/chains.yaml` and edit it — the compose file mounts it into the container at `/opt/tycho-indexer/chains.yaml`, and the indexer reads it via `TYCHO_CHAINS_CONFIG` (the `--chain-config` flag). Each extractor's `chain:` field and `CHAINS` resolve against these entries; the indexer fails fast at startup if an extractor references a chain that is neither built-in nor defined here.

```yaml
chains:
  - name: tempo                       # the value used as `chain:` on extractors and in CHAINS
    chain_id: 12345                   # EVM chain id
    block_time_secs: 1
    native:                           # native gas token
      address: "0x0000000000000000000000000000000000000000"
      symbol: "ETH"
      decimals: 18
    wrapped_native:                   # wrapped native token (e.g. WETH)
      address: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2" # Ethereum WETH; replace with your chain's wrapper
      symbol: "WETH"
      decimals: 18
    default_tvl_thresholds:           # TVL gates (in native token units) for component tracking
      low: 1000
      medium: 10000
```

<table><thead><tr><th width="220">Field</th><th>Purpose</th></tr></thead><tbody><tr><td><code>name</code></td><td>Chain identifier; reference it from an extractor's <code>chain:</code> field and from <code>CHAINS</code>.</td></tr><tr><td><code>chain_id</code></td><td>EVM chain id.</td></tr><tr><td><code>block_time_secs</code></td><td>Average block time in seconds.</td></tr><tr><td><code>native</code></td><td>Native gas token: <code>address</code>, <code>symbol</code>, <code>decimals</code>.</td></tr><tr><td><code>wrapped_native</code></td><td>Wrapped native token (e.g. WETH): <code>address</code>, <code>symbol</code>, <code>decimals</code>. Use the wrapper deployed on your chain. If <code>wrapped_native.address</code> equals <code>native.address</code>, Tycho treats the chain as having no wrapper and injects no <code>native_wrapper</code> component.</td></tr><tr><td><code>default_tvl_thresholds</code></td><td>Liquidity gates in <strong>native-token units</strong> (e.g. ETH), read by downstream consumers (solvers, tycho-simulation) to decide which components to track — not by the indexer. Size <code>low</code>/<code>medium</code> to the USD floor you want at the native token's price; the Ethereum defaults target roughly $20k / $200k.</td></tr></tbody></table>

### Building a Substreams package

Tycho ships the Substreams module sources in [`protocols/substreams/`](https://github.com/propeller-heads/tycho/tree/main/protocols/substreams). Each directory holds one WASM module plus a manifest per chain and fork that reuses it — for example `ethereum-uniswap-v2/` also carries the PancakeSwap manifests and the Arbitrum, BSC, Base, and Unichain variants. The WASM logic is chain-agnostic; each manifest pins the chain-specific factory address and start block. A chain Tycho has never indexed has no prebuilt `.spkg`, so you build one — from a logs-only module such as `ethereum-uniswap-v2` or `ethereum-uniswap-v3-logs-only` (see [Limitations](#limitations)).

To index a Uniswap-V2-style DEX on a new chain, reuse the `ethereum-uniswap-v2` module and add a manifest for your chain:

1. Copy an existing manifest, e.g. `protocols/substreams/ethereum-uniswap-v2/ethereum-uniswap-v2.yaml`, to `<chain>-<dex>.yaml` in the same directory.
2. Edit the copy: set the package `name`/`version`, set every module's `initialBlock` to the DEX factory's deployment block, and set the `params` line to `factory_address=<your factory>&protocol_type_name=<your pool type>`.
3. Build the WASM and pack the package (some protocols build with `--profile substreams` instead of `--release` — check that protocol's `Makefile` or `README`):

   ```bash
   cd protocols/substreams/ethereum-uniswap-v2
   cargo build --target wasm32-unknown-unknown --release
   substreams pack <chain>-<dex>.yaml
   ```
4. Copy the resulting `.spkg` into `docker/substreams/`, then point your extractor's `spkg:` field at it.

{% hint style="info" %}
`substreams pack` may warn that `network` is not set. This is harmless for the self-hosted stack — the Firehose advertises the chain through `CHAIN_NAME`, not the package.
{% endhint %}

## Running the stack

Start everything — Postgres, the self-hosted Firehose, and the indexer — with the `substreams-endpoint` profile:

```bash
cd docker
docker compose --profile substreams-endpoint up
```

On a cold start the poller begins at `START_BLOCK` and streams forward. The indexer only commits a block once it sits behind the finality horizon, so expect a delay before committed state appears — on a fresh chain the first cold start takes a while to reach the deployment block of your protocols.

### Retention horizon

{% hint style="danger" %}
Set `RETENTION_HORIZON` to a **future** date (the example uses `2100-01-01T00:00:00`) so the indexer keeps no historical state — only the current state of every component. This is the simplest setup and sidesteps a partition crash during backfill.

The `2000-01-01T00:00:00` default keeps the full version history. When you then backfill a chain from a deployment block more than about a month old, the indexer crashes on the first historical state update it writes:

```
duplicate key value violates unique constraint "component_balance_default_unique_pk"
```

pg\_partman partitions the `component_balance`, `protocol_state`, and `contract_storage` tables by day on `valid_to`, keeping a one-month retention window. A superseded historical version carries a `valid_to` older than any existing partition, so it lands in the default partition and violates its uniqueness constraint. A future `RETENTION_HORIZON` drops those old versions before they are written. Use a recent date instead only if you genuinely need a short window of version history.
{% endhint %}

### Resuming after a restart

Both halves of the stack resume on their own:

* The poller auto-detects the highest stored one-block file under `/data/storage/one-blocks/` and resumes from there, so it skips already-fetched blocks.
* The indexer resumes from the cursor stored in its Postgres database.

`docker compose --profile substreams-endpoint down` followed by `up` **without `-v`** preserves both the Firehose data volume and the database, so the stack picks up where it left off. Passing `-v` deletes the volumes and forces a full cold start.

{% hint style="warning" %}
When you switch the chain you index (change `CHAIN_NAME`, `START_BLOCK`, or `CHAINS`), bring the stack down **with `-v`** first:

```bash
docker compose --profile substreams-endpoint down -v
```

The Firehose data volume is chain-specific. Reusing it for a different chain makes the Firehose advertise a first-streamable block from the previous chain, and the indexer fails with `initial block N smaller than first streamable block M`.
{% endhint %}

### Connecting to a hosted endpoint instead

To use a hosted Substreams endpoint rather than the self-hosted Firehose, omit the profile and set the endpoint and token:

```bash
cd docker
# in .env:
#   SUBSTREAMS_ENDPOINT=https://<hosted-endpoint>:443
#   SUBSTREAMS_API_TOKEN=<your-token>
docker compose up
```

Without `--profile substreams-endpoint`, the `substreams-endpoint` service never starts and the indexer streams straight from the hosted endpoint.

## Consuming the custom chain

The indexer serves your custom chain over RPC and WebSocket, but a consumer (tycho-simulation, tycho-client, tycho-execution) resolves a chain name against its own copy of the chain config. Point it at the same `chains.yaml` through the `TYCHO_CHAINS_CONFIG` environment variable — the same variable the indexer uses:

```bash
export TYCHO_CHAINS_CONFIG=crates/tycho-indexer/chains.yaml
```

With the variable set, a chain name like `tempo` resolves to its full config on first use. Leave it unset and the consumer resolves only built-in chains and rejects the custom name. When the variable points at a missing or malformed file, the stream builder rejects it at startup and returns a set-up error naming the config — the consumer never starts against a half-configured chain.

## Monitoring sync progress

Follow the logs to watch the stack catch up:

```bash
docker compose --profile substreams-endpoint logs -f
```

Signals to watch, in the order blocks flow through the stack:

* **Poller** — block-fetch rate. A healthy poller logs a steady stream of fetched blocks; a stalled or slow rate points at the RPC.
* **Merger** — bundles one-block files into merged-block segments.
* **Substreams tier2** — produces the state segments tier1 serves to the indexer.
* **tycho-indexer** — the committed block height climbs as finalized blocks reach the database.

Both services expose TCP healthchecks you can probe:

<table><thead><tr><th width="320">Endpoint</th><th width="120">Port</th><th>Service</th></tr></thead><tbody><tr><td>Firehose / Substreams tier1 gRPC</td><td><code>10016</code></td><td><code>substreams-endpoint</code></td></tr><tr><td>Tycho RPC</td><td><code>4242</code></td><td><code>tycho-indexer</code></td></tr></tbody></table>

For dashboards, logs, and traces, enable the `observability` profile alongside `substreams-endpoint` and set `OTLP_EXPORTER_ENDPOINT=http://lgtm:4317`. See [Observability](https://github.com/propeller-heads/tycho-indexer/tree/main/docs/OBSERVABILITY.md).

## Troubleshooting

* **Cold start takes a long time.** `START_BLOCK` is the Firehose poller's start block (where it begins fetching from the RPC), separate from each extractor's `start_block`. A fresh chain must fetch and merge every block from `START_BLOCK` before your protocols' deployment blocks appear. Set `START_BLOCK` at or just below your earliest protocol `start_block` so the poller skips irrelevant history.

## Performance tuning

* **`--interval-between-fetch`** (poller) — delay between RPC fetches. The compose file sets `0ms` (no delay) for maximum throughput. Raise it to throttle a rate-limited RPC.
* **RPC latency** — the poller fetches blocks sequentially, so round-trip latency directly bounds the fetch rate. A nearby, low-latency node is the single biggest lever on cold-start speed.
* **Chain block time vs fetch rate** — once caught up, the poller only needs to keep pace with the chain's block time. Cold start is fetch-bound; steady state is block-time-bound.
* **`--substreams-state-bundle-size`** (tier1/tier2) — number of blocks per state segment, `1000` by default. Larger bundles cut per-segment overhead at the cost of coarser caching granularity.


# Supported Protocols

Currently, Tycho supports the following protocols:

<table data-full-width="true"><thead><tr><th width="204.7578125">Protocol</th><th width="251.88671875">Integration Type</th><th width="156.2734375">Simulation Time</th><th width="148.26953125">Chains</th><th width="261.26953125">Partial Support Notes</th></tr></thead><tbody><tr><td><code>uniswap_v2</code></td><td>Native (<code>UniswapV2State</code>)</td><td>1 μs (0.001 ms)</td><td>Ethereum, Base, Unichain, Arbitrum, Polygon, BSC, Robinhood</td><td></td></tr><tr><td><code>uniswap_v3</code></td><td>Native (<code>UniswapV3State</code>)</td><td>20 μs (0.02 ms)</td><td>Ethereum, Base, Unichain, Arbitrum, Polygon, BSC, Robinhood</td><td></td></tr><tr><td><code>uniswap_v4</code></td><td>Native (<code>UniswapV4State</code>)</td><td>3 μs (0.003 ms)</td><td>Ethereum, Base, Unichain, Arbitrum, Polygon, BSC, Robinhood</td><td>Only core uniswap V4 pools are supported on this native implementation.</td></tr><tr><td><code>uniswap_v4_hooks</code></td><td>Hybrid (<code>UniswapV4State</code>)<br>[DCI indexed]</td><td>1 ms</td><td>Ethereum</td><td>All composable hooks are supported.<br><strong>Angstrom</strong>: see more details <a href="#angstrom-uniswap-v4-hook">below</a>.<br><em>recommended</em>: set a high startup timeout on the stream builder: <code>.startup_timeout(Duration::from_secs(120))</code></td></tr><tr><td><code>vm:balancer_v2</code></td><td>VM (<code>EVMPoolState</code>)<br>[DCI indexed]</td><td>0.5 ms</td><td>Ethereum</td><td>A few pools are currently unsupported. Use <code>balancer_v2_pool_filter</code></td></tr><tr><td><code>vm:curve</code></td><td>Hybrid (<code>CurveState</code>)<br>[DCI indexed]</td><td>30 μs (0.03 ms)</td><td>Ethereum</td><td>Pools with rate-bearing or rebasing coins are unsupported. Use <code>curve_filter</code>.<br>NOTE: curve requires a node RPC to fetch some code at startup. Please set the <code>RPC_URL</code> env var.</td></tr><tr><td><code>sushiswap_v2</code></td><td>Native (<code>UniswapV2State</code>)</td><td>1 μs (0.001 ms)</td><td>Ethereum</td><td></td></tr><tr><td><code>pancakeswap_v2</code></td><td>Native (<code>PancakeswapV2State</code>)</td><td>1 μs (0.001 ms)</td><td>Ethereum, BSC</td><td></td></tr><tr><td><code>pancakeswap_v3</code></td><td>Native (<code>UniswapV3State</code>)</td><td>20 μs (0.02 ms)</td><td>Ethereum, Base, Arbitrum, BSC</td><td></td></tr><tr><td><code>sushiswap_v3</code></td><td>Native (<code>UniswapV3State</code>)</td><td>20 μs (0.02 ms)</td><td>Robinhood</td><td></td></tr><tr><td><code>robinswap_v3</code></td><td>Native (<code>UniswapV3State</code>)</td><td>20 μs (0.02 ms)</td><td>Robinhood</td><td></td></tr><tr><td><code>ramses_v3</code></td><td>Native (<code>RamsesV3State</code>)</td><td>-</td><td>Robinhood</td><td></td></tr><tr><td><code>quickswap_v2</code></td><td>Native (<code>UniswapV2State</code>)</td><td>3 μs (0.003 ms)</td><td>Polygon</td><td></td></tr><tr><td><code>ekubo_v2</code></td><td>Native (<code>EkuboState</code>)</td><td>1.5 μs (0.0015 ms)</td><td>Ethereum</td><td></td></tr><tr><td><code>ekubo_v3</code></td><td>Native (<code>EkuboV3State</code>)</td><td>9μs</td><td>Ethereum, Robinhood</td><td>Some extensions are unsupported. Use <code>ekubo_v3_extension_filter</code>. It also drops SignedExclusiveSwap pools, which need a per-swap signature passed to the encoder as <code>user_data</code>. If you can supply that signature, use <code>ekubo_v3_extension_filter_with_signed_exclusive_swap</code> instead to keep those pools.</td></tr><tr><td><code>vm:maverick_v2</code></td><td>VM (<code>EVMPoolState</code>)</td><td>-</td><td>Ethereum</td><td></td></tr><tr><td><code>aerodrome_v1</code></td><td>Native (<code>AerodromeV1State</code>)</td><td>3 μs (0.003 ms)</td><td>Base</td><td></td></tr><tr><td><code>aerodrome_slipstreams</code></td><td><p>Native</p><p>(<code>AerodromeSlipstreamsState</code>)</p></td><td>-</td><td>Base</td><td>Dynamic-fee pools untouched so far in the execution block quote the worse of the initial and dynamic fee, so the output is never over-quoted. If your submission path lands the swap first in the block, opt in per registration: <code>exchange_with_decoder_context</code> with <code>DecoderContext::new().assume_first_in_block(true)</code>.</td></tr><tr><td><code>velodrome_slipstreams</code></td><td><p>Native</p><p>(<code>VelodromeSlipstreamsState</code>)</p></td><td>-</td><td>Unichain</td><td></td></tr><tr><td><code>up_v3</code></td><td>Native (<code>AerodromeSlipstreamsState</code>)</td><td>-</td><td>Robinhood</td><td></td></tr><tr><td><code>lunarbase</code></td><td>Native (<code>LunarBaseState</code>)</td><td>7 μs (0.007 ms)</td><td>Base</td><td></td></tr><tr><td><code>rocketpool</code></td><td>Native (<code>RocketpoolState</code>)</td><td>-</td><td>Ethereum</td><td>Note: the DepositPool was recently updated to v1.4. This new version is supported by tycho_simulation <a href="https://github.com/propeller-heads/tycho-simulation/releases/tag/0.248.0">> v0.248.0</a> and above.</td></tr><tr><td><code>fluid_v1</code></td><td>Native (<code>FluidV1</code>)<br>[DCI indexed]</td><td>-</td><td>Ethereum</td><td>Note: paused pools are still indexed. To filter them out use <code>fluid_v1_paused_pools_filter</code>.</td></tr><tr><td><code>erc4626</code></td><td>Native (<code>ERC4626State</code>)<br>[DCI indexed]</td><td>-</td><td>Ethereum</td><td>A few vaults are unsupported. Use <code>erc4626_filter</code></td></tr></tbody></table>

For RFQ protocols that fetch prices from market makers via WebSocket or API, see [Request for Quote Protocols](/tycho/for-solvers/request-for-quote-protocols).

{% hint style="info" %}
**Live tracker & Upcoming protocols**

* Currently supported protocols and Tycho status: <http://tycho.live/>
* [List of upcoming protocols](https://docs.google.com/spreadsheets/d/1vDl57BthpeJ9WDqmCVXFdLLvmsm-_SwhSjVzobXJZ04/edit?usp=sharing)
  {% endhint %}

{% hint style="info" %}
**Register code snippet**

{% code expandable="true" %}

```rust
fn register_exchanges(
    mut builder: ProtocolStreamBuilder,
    chain: &Chain,
    tvl_filter: ComponentFilter,
) -> ProtocolStreamBuilder {
    match chain {
        Chain::Ethereum => {
            builder = builder
                .exchange::<UniswapV2State>("uniswap_v2", tvl_filter.clone(), None)
                .exchange::<UniswapV3State>("uniswap_v3", tvl_filter.clone(), None)
                .exchange::<UniswapV4State>("uniswap_v4", tvl_filter.clone(), None)
                .exchange::<UniswapV4State>("uniswap_v4_hooks", tvl_filter.clone(), None)
                .exchange::<UniswapV2State>("sushiswap_v2", tvl_filter.clone(), None)
                .exchange::<PancakeswapV2State>("pancakeswap_v2", tvl_filter.clone(), None)
                .exchange::<UniswapV3State>("pancakeswap_v3", tvl_filter.clone(), None)
                .exchange::<EVMPoolState<PreCachedDB>>("vm:balancer_v2", tvl_filter.clone(), Some(balancer_v2_pool_filter))
                .exchange::<EkuboState>("ekubo_v2", tvl_filter.clone(), None)
                .exchange::<EkuboV3State>("ekubo_v3", tvl_filter.clone(), Some(ekubo_v3_extension_filter))
                .exchange::<CurveState>("vm:curve", tvl_filter.clone(), Some(curve_filter))
                .exchange::<EVMPoolState<PreCachedDB>>("vm:maverick_v2", tvl_filter.clone(), None)
                .exchange::<FluidV1>("fluid_v1", tvl_filter.clone(), Some(fluid_v1_paused_pools_filter))
                .exchange::<ERC4626State>("erc4626", tvl_filter.clone(), Some(erc4626_filter))
                .exchange::<RocketpoolState>("rocketpool", tvl_filter.clone(), None)
        }
        Chain::Base => {
            builder = builder
                .exchange::<UniswapV2State>("uniswap_v2", tvl_filter.clone(), None)
                .exchange::<UniswapV3State>("uniswap_v3", tvl_filter.clone(), None)
                .exchange::<UniswapV4State>("uniswap_v4", tvl_filter.clone(), None)
                .exchange::<UniswapV3State>("pancakeswap_v3", tvl_filter.clone(), None)
                .exchange::<AerodromeV1State>("aerodrome_v1", tvl_filter.clone(), None)
                .exchange::<AerodromeSlipstreamsState>("aerodrome_slipstreams", tvl_filter.clone(), None)
                .exchange::<LunarBaseState>("lunarbase", tvl_filter.clone(), None)
        }
        Chain::Unichain => {
            builder = builder
                .exchange::<UniswapV2State>("uniswap_v2", tvl_filter.clone(), None)
                .exchange::<UniswapV3State>("uniswap_v3", tvl_filter.clone(), None)
                .exchange::<UniswapV4State>("uniswap_v4", tvl_filter.clone(), None)
                .exchange::<VelodromeSlipstreamsState>("velodrome_slipstreams", tvl_filter.clone(), None)
        }
        Chain::Bsc => {
            builder = builder
                .exchange::<UniswapV2State>("uniswap_v2", tvl_filter.clone(), None)
                .exchange::<UniswapV3State>("uniswap_v3", tvl_filter.clone(), None)
                .exchange::<UniswapV4State>("uniswap_v4", tvl_filter.clone(), None)
                .exchange::<PancakeswapV2State>("pancakeswap_v2", tvl_filter.clone(), None)
                .exchange::<UniswapV3State>("pancakeswap_v3", tvl_filter.clone(), None)
        }
        Chain::Polygon => {
            builder = builder
                .exchange::<UniswapV2State>("uniswap_v2", tvl_filter.clone(), None)
                .exchange::<UniswapV2State>("quickswap_v2", tvl_filter.clone(), None)
                .exchange::<UniswapV3State>("uniswap_v3", tvl_filter.clone(), None)
                .exchange::<UniswapV4State>("uniswap_v4", tvl_filter.clone(), None)
        }
        Chain::Robinhood => {
            builder = builder
                .exchange::<UniswapV2State>("uniswap_v2", tvl_filter.clone(), None)
                .exchange::<UniswapV3State>("uniswap_v3", tvl_filter.clone(), None)
                .exchange::<UniswapV4State>("uniswap_v4", tvl_filter.clone(), None)
                .exchange::<UniswapV3State>("sushiswap_v3", tvl_filter.clone(), None)
                .exchange::<UniswapV3State>("robinswap_v3", tvl_filter.clone(), None)
                .exchange::<RamsesV3State>("ramses_v3", tvl_filter.clone(), None)
                .exchange::<AerodromeSlipstreamsState>("up_v3", tvl_filter.clone(), None)
                .exchange::<EkuboV3State>("ekubo_v3", tvl_filter.clone(), Some(ekubo_v3_extension_filter))
        }
        _ => {}
    }
    builder
}
```

{% endcode %}
{% endhint %}

### Integration Types

There are three types of protocol integrations:

* **Native** protocols have been implemented using an analytical approach and are ported to Rust - faster simulation.
* **VM** protocols execute the VM bytecode locally - this is easier to integrate the more complex protocols, however has slower simulation times than a native implementation.
  * Some VM protocols are **DCI indexed**. DCI is our Dynamic Contract Indexer and provides more flexibility on indexing restraints. Note - these protocols tend to serve a lot of data and experience occasional streaming delays.
* **Hybrid** uses a combination of the two - native for general protocol logic portable to Rust, and VM for the more complex or pool-specific logic.

Interested in adding a protocol? Refer to the [Tycho Simulation for DEXs](/tycho/for-dexs/protocol-integration) documentation for implementation guidelines.

### Protocol-Specific Details

While most protocols work out of the box, some require additional configuration or have specific considerations you should be aware of.

#### Angstrom (Uniswap V4 Hook) <a href="#angstrom-uniswap-v4-hook" id="angstrom-uniswap-v4-hook"></a>

Angstrom locks its pools at the start of every block. A swap that trades against one in the same block must carry a pool unlock [attestation](https://docs.angstrom.xyz/l1/core-mechanisms/pool-unlock#2-user-initiated-off-chain-signature-unlock), which Tycho fetches from Angstrom's API, as its hook data. If the transaction lands after the attested blocks have passed, the attestation no longer unlocks the pool.

**Required configuration**:

* Set the `ANGSTROM_API_KEY` environment variable (request one from the Angstrom team directly)
* Set `ANGSTROM_BLOCKS_IN_FUTURE` environment variable (if you want to override the [default value](https://github.com/propeller-heads/tycho-indexer/blob/main/crates/tycho-execution/src/encoding/evm/constants.rs) of 10 blocks). **Important trade-off**: The more blocks you fetch, the more calldata will be sent to the Tycho Router, making execution more gas expensive.

If `ANGSTROM_API_KEY` is not set, `ProtocolStreamBuilder` excludes Angstrom pools from `uniswap_v4_hooks` by default (unless you pass your own filter function), since routes over these pools would fail at encoding without attestations.

**Attestations are prefetched**, so encoding an Angstrom swap makes no API call. A background thread refreshes the attestation window twice per block and encoding reads the result from a process-wide cache. The thread starts when you build a `SwapEncoderRegistry` for Ethereum with `ANGSTROM_API_KEY` set, and it reads all three environment variables once, at that point.

Two consequences for your setup:

* **Build the encoder once at startup and reuse it.** Encoding still works if you build a new encoder per quote, but the first Angstrom swap it encodes waits for the first fetch to finish.
* **Watch your logs for `Angstrom attestation cache is cold or stale`.** When the cached window is more than one block old, encoding fetches a fresh one inline and logs that warning. Encoding then pays the API round trip, so a steady stream of these means the background refresh is failing — the refresh logs its own error alongside them.


# Request for Quote Protocols

Request for Quote (RFQ) protocols work differently from on-chain protocols. Instead of reading pool data from the chain, they fetch prices from off-chain market makers via WebSocket or API.

You ask for a quote for a specific trade size, and they return a price. Quotes can be:

* **Indicative** — estimated prices used for simulation.
* **Binding** — firm prices, valid for a short time, used at execution.

Tycho supports streaming, simulating, and executing RFQ quotes as part of multi-protocol swaps.

Currently, Tycho supports the following RFQ protocols:

| Protocol    | Simulation Time | Credentials            |
| ----------- | --------------- | ---------------------- |
| `bebop`     | 0.5 µs          | Required               |
| `hashflow`  | 0.4 µs          | Required               |
| `liquorice` | 0.4 µs          | Required               |
| `metric`    | -               | None (public endpoint) |

## Quickstart

The RFQ quickstart is similar to the other protocols [quickstart](/tycho).

See the code [here](https://github.com/propeller-heads/tycho-indexer/tree/main/crates/tycho-simulation/examples/rfq_quickstart/README.md). As of now, [Bebop](https://docs.bebop.xyz/bebop/bebop-api-pmm-rfq/pmm-rfq-api-intro), [Hashflow](https://docs.hashflow.com/hashflow/taker/getting-started-api-v3), [Liquorice](https://liquorice.tech/) and Metric are the only supported providers.

You need to set up the API credentials of the desired RFQs to access live pricing data and quoting, as well as your private key if you wish to execute against the Tycho Router:

```bash
unset HISTFILE # to not save your credentials to your shell history
export BEBOP_KEY=<your-bebop-api-key>
export HASHFLOW_USER=<your-hashflow-api-username>
export HASHFLOW_KEY=<your-hashflow-api-key>
export LIQUORICE_USER=<your-liquorice-api-username>
export LIQUORICE_KEY=<your-liquorice-api-key>
export PRIVATE_KEY=<your-wallet-private-key>
```

Metric needs no credentials: the client defaults to Metric's public endpoint. Override it with `METRIC_API_URL`, and set `METRIC_SECRET_KEY` only if your endpoint requires one. The example registers Metric under the `--run-pamm-protocols` flag, which is on by default, so it runs even without any authenticated RFQ credentials.

Then run the example:

```rust
cargo run --release --example rfq_quickstart
```

{% hint style="info" %}
You’ll need to request credentials directly from RFQ providers.
{% endhint %}

### What it does

The quickstart:

* Connects to the RFQ stream and fetches live price updates.
* Simulates the best available amount out for a given pair (default: 10 USDC → WETH on mainnet).
* Encodes the swap and prepares calldata to execute it via the Tycho Router.

If you want to see results for a different token, amount, minimum TVL, or chain, you can set additional flags:

```bash
cargo run --release --example rfq_quickstart -- --sell-token "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" --buy-token "0x4200000000000000000000000000000000000006" --sell-amount 10 --tvl-threshold 1000 --chain "base"
```

This example would seek the best swap for 10 USDC -> WETH on Base.

### Set up

You’ll need to configure:

* Tycho URL (by default `"tycho-beta.propellerheads.xyz"`)
* Tycho API key
* RFQ API keys (Have a look at `src/rfq/constants.rs` to see the authentication variables that are expected)
* Private key if you wish to execute the swap against the Tycho Router

To get token information from Tycho Indexer RPC please use [load\_all\_tokens](/tycho/for-solvers/simulation#step-1-fetch-tokens).

### RFQClient

Each RFQ protocol will have its own client. The client can **stream live prices updates** and **request binding quotes**.

Example setup for Bebop:

```rust
let bebop_client = BebopClientBuilder::new(chain, bebop_key)
    .tokens(rfq_tokens)
    .quote_tokens(quote_tokens)
    .tvl_threshold(cli.tvl_threshold)
    .build()
    .expect("Failed to create RFQ clients");
```

**TVL threshold** is specified in USD, as most RFQ quotes are USD-denominated. This setting filters out token pairs with low liquidity on the RFQ side, helping avoid thin or illiquid quotes.

**Quote tokens:** You can optionally specify quote tokens when configuring the RFQ client to define which tokens the client should consider “approved” for TVL normalization purposes. The client uses this approved quote token list exclusively for TVL filtering and does not use it for quote requests or trade execution.

You should specify USD-priced stablecoins (e.g., USDC, USDT, DAI) as quote tokens, since currently-supported RFQ providers quote most of their currently supported liquidity in USD stablecoins. This ensures the client calculates TVL accurately when comparing pairs with different quote tokens. For instance, if you receive price levels for an ETH/WBTC pair where WBTC is the quote token, the client will look up the WBTC price in one of your approved quote tokens (USD stablecoins) to properly calculate the TVL in dollar terms. If you don’t explicitly set quote tokens, the client uses chain-specific defaults.

**Note:** Some RFQ providers may support tokens that Tycho does not. Because execution happens through the Tycho Router, it’s important to ensure that all tokens used in RFQ quotes are also supported by Tycho.

### Stream: Real-Time Price Updates

The `RFQStreamBuilder` handles registration of multiple RFQ clients and merges their message streams. It merges updates from one or more RFQ clients and decodes them into `Update` messages:

```rust
let rfq_stream_builder = RFQStreamBuilder::new()
    .add_client::<BebopState>("bebop", Box::new(bebop_client))
    .set_tokens(all_tokens.clone())
    .await;
```

* Use `add_client()` for each RFQ provider.
* Streams that return errors are removed automatically.

RFQ streams are **timestamped**, not block-based. Each update provides the full known state from the provider at that moment (not just deltas). The `removed_pairs` field indicates any pairs that disappeared since the last update. The `new_pairs` field contains all the currently available pairs.

### Simulation

You can simulate a swap against an RFQ state using:

```rust
state.get_amount_out(amount_in, &sell_token, &buy_token)
```

This returns an indicative output amount, which you can use to decide if this swap is worth including.

### Encoding

After choosing the best swap, you can use Tycho Execution to encode it. This is very similar to the encoding done in the general [quickstart](https://docs.propellerheads.xyz/tycho/for-solvers/pages/3c4AMsI85u084fqG3nxA#id-4.-encode-a-swap).

#### Create a solution object

The key parameters are the quoted **expected amount out** and the **min amount out** you accept below it. The router uses both as guardrails, protecting you against slippage and MEV. The quickstart sets the min amount out 0.25% below the quote.

{% hint style="warning" %}
For maximum security, you should determine the quoted amount from a **third-party source.**
{% endhint %}

Build the Swap and Solution:

<pre class="language-rust"><code class="lang-rust">let swap =
    Swap::new(component, sell_token.clone(), buy_token.clone(), gas_usage)
        .with_protocol_state(state)
        .with_estimated_amount_in(sell_amount.clone());

// 0.25% below the quote
let min_amount_out = &#x26;expected_amount * BigUint::from(9975u64) / BigUint::from(10_000u64);

<strong>let solution = Solution::new(
</strong>    user_address.clone(),
    user_address,
    sell_token.address,
    buy_token.address,
    sell_amount,
    expected_amount, // the quoted output
    min_amount_out,  // the smallest acceptable output
    vec![simple_swap],
    )
    .with_user_transfer_type(UserTransferType::TransferFromPermit2);
</code></pre>

When working with RFQs, two fields are **required** in Swap:

* `protocol_state`: This is needed to enable the runtime generation of a binding quote at encoding time—for example:

  ```rust
  state.request_binding_quote(&GetAmountOutParams { ... }).await
  ```
* `estimated_amount_in` : This represents the estimaed input amount for the quote request. It’s especially important when the swap path is complex (e.g., involving multiple hops), where the actual input amount may differ slightly because of slippage. We recommend setting `estimated_amount_in` a bit higher than your expected value. Many RFQs enforce that execution can only occur for amounts **less than or equal to** the quoted base amount—so setting it conservatively helps avoid dropping funds. If the actual required input exceeds your estimate, any leftover tokens will remain in the Tycho Router.

This mechanism also makes RFQs composable with other on-chain swaps. That enables hybrid routing strategies, such as a path like **Uniswap → RFQ → Curve**, seamlessly combining RFQ-based and traditional on-chain routes.

{% hint style="warning" %}
After encoding, quotes are valid for only 1–3 seconds. Execution must follow immediately, otherwise the transaction will revert.
{% endhint %}

#### Encode solution

```rust
let swap_encoder_registry = SwapEncoderRegistry::new_with_defaults(Chain::Ethereum)
    .expect("Failed to get default SwapEncoderRegistry");
    
let encoder = TychoRouterEncoderBuilder::new()
    .chain(chain)
    .swap_encoder_registry(swap_encoder_registry)
    .build()
    .expect("Failed to build encoder");

let encoded_solution = encoder
    .encode_solutions(vec![solution.clone()])
    .expect("Failed to encode router calldata")[0]
```

#### Encode full method calldata

You need to build the full calldata for the router. Tycho handles the swap encoding, but you control the full input to the router method. This quickstart provides helper functions (`encode_tycho_router_call` and `sign_permit`)

Use it as follows:

```rust
let tx = encode_tycho_router_call(
    named_chain.into(),
    encoded_solution.clone(),
    &solution,
    chain.native_token().address,
    signer.clone(),
)
.expect("Failed to encode router call");
```

{% hint style="danger" %}
These functions are only examples intended for use within the quickstart. **Do not use them in production.** You must write your own logic to:

* Control parameters like `expectedAmountOut`, `minAmountOut` and `receiver`
* Sign the permit2 object safely and correctly.

This gives you full control over execution. And it protects you from MEV and slippage risks.
{% endhint %}

### Execution

This step allows you to test or perform real transactions based on the best available swap options. It needs the `PRIVATE_KEY` environment variable from [Quickstart](#quickstart). Handle that key securely and never expose it publicly.

```bash
cargo run --release --example rfq_quickstart
```

Once the best swap is found you can:

1. **Simulate the swap:** Tests the swap without executing it on-chain. It simulates an approval (for permit2) and a swap transaction on the node. If the status is `false`, the simulation has failed. You can print the full simulation output for detailed failure information.
2. **Execute the swap:** Performs the swap on-chain using your real funds. The process performs an approval (for permit2) and a swap transaction. You'll receive transaction hashes and statuses. After a successful execution, the program will exit. If the transaction fails, the program continues to stream new price updates.
3. **Skip this swap:** Ignores this swap. Then the program resumes listening for price updates.

{% hint style="warning" %}
**Important Note**

Market conditions can change rapidly. Delays in your decision-making can lead to transaction reverts, especially if you've set parameters like minimum amount out or slippage. Always ensure you're comfortable with the potential risks before executing swaps.
{% endhint %}

{% hint style="info" %}
Because the RFQ will only let you swap up to the amount of tokens specified in the quote, when the RFQ swap happens after another protocol in a sequential swap, if positive slippage occurs during the preceding swap, any additional input tokens beyond the permitted quote amount will remain in the Tycho Router and not be sent to the RFQ protocol.
{% endhint %}

## pAMM Price Level Stream

Besides the RFQ clients above, Tycho Simulation consumes [Titan Builder's pAMM price level stream](https://docs.titanbuilder.xyz/propamms/takers#pamm-price-level): a WebSocket of complete per-pair quote snapshots for a subset of the pAMMs Titan serves. It only serves Ethereum Mainnet.

`PriceLevelStreamBuilder` turns those snapshots into the same `Update` messages the protocol stream emits, so you consume it like any other stream:

```rust
use tycho_simulation::price_level_stream::stream::PriceLevelStreamBuilder;

let price_level_stream = PriceLevelStreamBuilder::new()
    .with_known_pamms()       // serve the venues Tycho has measured
    .auto_detect(true)        // also serve any other venue Titan streams
    .with_tokens(all_tokens.clone())
    .build();
```

Quotes target the block currently being built, so the stream marks every update partial and supersedes the previous one for the pairs it contains. The stream never terminates — run it in its own task alongside your protocol stream.

Components arrive as `fallback:{pamm}`, where `{pamm}` is the venue name for a known venue or its address for an auto-detected one: `tycho-execution` routes those swaps through `TychoFallbackRouter`, which retries a reverted pAMM swap on the fallback pool named in the swap's `user_data`. `without_fallback_router()` keeps every venue on the direct `pricelevelstream:{pamm}` path, where a stale quote reverts the route.


# Protocol Integration

The [Tycho monorepo](https://github.com/propeller-heads/tycho-indexer) contains everything you need to integrate liquidity layer protocols (DEXs, Staking, Lending, etc.) into Tycho.

## Integration Process

To integrate with Tycho, you need three components:

1. **Indexing**: You must provide the protocol state/data needed for simulation and execution.
2. **Simulation:** You have to implement the protocol's logic for simulations.
3. **Execution**: You have to define how to encode and execute swaps against your protocol.

We provide a comprehensive [testing](/tycho/for-dexs/protocol-integration/3.-testing) suite to ensure you can integrate indexing, simulation, and execution correctly. A passing test suite is essential for an integration to be considered complete.

### Indexing

You will need a [substreams](https://substreams.streamingfast.io/) package that emits a specified set of messages. If your protocol already has a [substreams package](https://github.com/messari/substreams), you can adjust it to emit the required messages.

It's important to note that simulation happens entirely off-chain. This means everything you need during simulation must be explicitly indexed.

### Simulation

Tycho offers two integration modes:

* **VM Integration:** You need to implement an adapter interface in a language that compiles to VM bytecode. This SDK provides a Solidity interface ([**read more here**](/tycho/for-dexs/protocol-integration/simulation/ethereum-solidity)**).** Simulations run in an empty VM loaded only with the indexed contracts, storage and token balances.
* **Native Rust Integration:** You need to implement a Rust trait that defines the protocol logic. You must index values used in this logic as state attributes.

### Execution

To enable swap execution, implement:

1. **SwapEncoder**: This is a Rust struct that formats input/output tokens, pool addresses, and other parameters correctly for the `Executor` contract.
2. **Executor**: This is a Solidity contract that handles the execution of swaps over your protocol's liquidity pools.

## Integration Criteria

Tycho supports many protocol designs. However, certain architectures present indexing challenges.

Before you integrate, consider these unsupported designs:

* Protocols where any operation that Tycho should support requires off-chain data, such as signed prices.


# Indexing

Our indexing integrations require a Substreams SPKG to transform raw blockchain data into structured data streams. These packages enable our indexing integrations to track protocol state changes with low latency.

### What is Substreams?

Substreams is a new indexing technology that uses Rust modules to process blockchain data. An SPKG file contains the Rust modules, protobuf definitions, and a manifest, and runs on the Substreams server.

Learn more:

* [Quick explanation](https://thegraph.com/docs/en/substreams/introduction/)
* [SPKGs](https://docs.substreams.dev/reference-material/substreams-components/packages)
* [Full documentation](https://docs.substreams.dev/)

## **Integration Modes**

### VM Integration

VM integrations primarily track contract storage associated with the protocol’s behavior. Most integrations will likely use the VM method due to its relative simplicity, so this guide focuses on VM-based integrations.

It's important to know that simulations run in an empty VM, which is only loaded with the indexed contracts and storage. If your protocol calls external contracts during any simulation (swaps, price calculations, etc.), those contracts also have to be indexed. There are 2 approaches that can be used to index external contracts:

* Direct indexing on the substream package. This is where you index the external contract the same way you would index your own protocol's contract. A key limitation in Substreams to keep in mind is that you must witness a contract’s creation to access its full storage and index it.
* Using the DCI (Dynamic Contract Indexer). To be used if your protocol calls external contracts whose creation event cannot be witnessed within the Substreams package - for example: oracles deployed long before the protocol's initial block, or when which contract is called can be changed during the protocol's lifetime. Use of the DCI introduces indexing latency and should only be used if necessary.

### Native Integration

Native integrations follow a similar approach, with one main difference: Instead of emitting changes in contract storage slots, they should emit values for all created and updated attributes relevant to the protocol’s behavior.

## Understanding the Data Model

The Tycho Indexer ingests all data versioned by block and transaction. This approach maintains a low-latency feed. And it correctly handles chains that undergo reorgs. Here are the key requirements for the data emitted:

1. Each state change must include the transaction that caused it.
2. Each transaction must be paired with its corresponding block.
3. All changes must be absolute values (final state), not deltas.

Details of the data model that encodes these changes, transactions, and blocks in messages are available [here](https://github.com/propeller-heads/tycho-indexer/blob/main/proto/tycho/evm/v1/common.proto). These models facilitate communication between Substreams and the Tycho Indexer, and within Substreams modules. Tycho Indexer expects to receive a `BlockChanges` output from your Substreams package.

You must aggregate changes at the transaction level. Emitting `BlockChanges` with duplicate transactions in the `changes` attributes is an error.

### Data Encoding

To ensure compatibility across blockchains, many data types are encoded as variable-length bytes. This flexible approach requires an informal interface so that consuming applications can interpret these bytes consistently:

* **Integers:** When encoding integers, particularly those representing balances, always use unsigned big-endian format. Multiple points within the system reference balances, so they must be consistently decoded along their entire journey.
* **Strings**: Use UTF-8 encoding for any string data stored as bytes.
* **Attributes:** Attribute encoding is variable and depends on specific use cases. But whenever possible, follow the encoding standards above for integers and strings.

### Reserved Attributes

We reserve some attribute names for specific functions in our simulation process. Use these names only for their intended purposes. [See list of reserved attributes](#reserved-attributes).

## Changes of interest

Tycho Protocol Integrations should communicate the following changes:

1. **New Protocol Components**: Signify any newly added protocol components. For example, pools, pairs, or markets – anything that indicates you can execute a new operation using the protocol.
2. **ERC20 Balances**: For any contracts involved with the protocol, you should report balance changes in terms of absolute balances.
3. **Protocol State Changes**: For VM integrations, this typically involves reporting contract storage changes for all contracts whose state is accessible during a swap operation (except token contracts).

For a hands-on integration guide, see the following pages:

{% content-ref url="/pages/P4g9NfoIuVGSEuv3nSQQ" %}
[1. Setup](/tycho/for-dexs/protocol-integration/indexing/1.-setup)
{% endcontent-ref %}

{% content-ref url="/pages/Z0lmE3Cto70RxRGawQxE" %}
[2. Implementation](/tycho/for-dexs/protocol-integration/indexing/2.-implementation)
{% endcontent-ref %}

{% content-ref url="/pages/4yTxdhS737ITsSOTN4RL" %}
[Testing](/tycho/for-dexs/protocol-integration/3.-testing)
{% endcontent-ref %}


# 1. Setup

### Install Rust

Install [Rust](https://www.rust-lang.org/tools/install). You can do so with the following command:

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
```

### Install Substreams

You can do so with any of the following:

#### Using Homebrew:

```bash
brew install streamingfast/tap/substreams
```

#### Using precompiled binaries

```bash
# Use correct binary for your platform
LINK=$(curl -s https://api.github.com/repos/streamingfast/substreams/releases/latest | awk '/download.url.*linux/ {print $2}' | sed 's/"//g')
curl -L  $LINK  | tar zxf -
```

#### Compiling from source:

```bash
git clone https://github.com/streamingfast/substreams
cd substreams
go install -v ./cmd/substreams
```

### Install Buf

#### Using Homebrew:

```bash
brew install bufbuild/buf/buf
```

For other installation methods, see the [official buf website](https://buf.build/docs/installation/#__tabbed_1_1)\\

### Fork the monorepo

1. Start by making a fork of the [Tycho monorepo](https://github.com/propeller-heads/tycho-indexer) repository
2. Clone the fork you just created
3. Make sure everything compiles fine

   ```bash
   cd protocols/substreams
   cargo check --all
   ```


# 2. Implementation

## 1. Understanding the protocol

Before integrating, ensure you understand the protocol’s structure and behavior. Here are the key areas:

1. **Contracts and their roles**: Identify the protocol's contracts and their specific roles. Understand how the contracts impact the behavior of the component you want to integrate.
2. **Conditions for state changes**: Determine which conditions trigger state changes – like price updates – in the protocol. For example, oracle updates or particular method calls.
3. **Component addition and removal**: Check how the protocol adds and removes components. Many protocols use a factory contract to deploy new components. Or they provide new components directly through specific method calls.

Once you understand the protocol's mechanics, you can proceed with implementation.

## 2. Choosing a template

These two templates outline all necessary steps for implementation:

* Use[`ethereum-template-factory`](https://github.com/propeller-heads/tycho-indexer/tree/main/protocols/substreams/ethereum-template-factory/README.md) when the protocol deploys one contract per pool (e.g., UniswapV2, UniswapV3).
* Use[`ethereum-template-singleton`](https://github.com/propeller-heads/tycho-indexer/tree/main/protocols/substreams/ethereum-template-singleton/README.md)when the protocol uses a fixed set of contracts (e.g., UniswapV4).

Find support in the [tycho.build](https://t.me/+B4CNQwv7dgIyYTJl) group if you don't know which template to choose.

After choosing a template:

1. Create a new directory for your integration: copy the template and rename all the references to `ethereum-template-[factory|singleton]` to `[CHAIN]-[PROTOCOL_SYSTEM]`(use lowercase letters):

   ```bash
   cp -r ./protocols/substreams/ethereum-template-factory ./protocols/substreams/[CHAIN]-[PROTOCOL_SYSTEM]
   ```
2. Generate the required protobuf code by running:

   ```bash
   substreams protogen substreams.yaml --exclude-paths="google"
   ```
3. Register the new package within the workspace by adding it to the members list in `protocols/substreams/Cargo.toml`.
4. Add any protocol-specific ABIs under `[CHAIN]-[PROTOCOL-SYSTEM]/abi/`
5. Your project should compile and it should run with substreams:

   ```bash
   cd [CHAIN]-[PROTOCOL-SYSTEM]
   cargo build --release --target wasm32-unknown-unknown
   substreams gui substreams.yaml map_protocol_changes
   ```

## 3. Implementation

If you use a template, you must implement at least **three key sections** to ensure proper functionality:

{% hint style="info" %}
The templates include **TO-DO** comments at lines that probably require your attention. Each function is also documented with explanations and hints for when modifications may be necessary.
{% endhint %}

1. **Identify new `ProtocolComponents` and metadata**

   Extract relevant protocol components and attach all metadata (attributes) necessary to encode swaps (or other actions) or to filter components. For example: pool identifier, pool keys, swap fees, pool\_type, or other relevant static properties.\
   Some[ attribute names are reserved](/tycho/for-dexs/protocol-integration/indexing/reserved-attributes)**.** They are not always needed but must be respected for compatibility.
2. **Emit balances for`ProtocolComponents`**\
   Tycho tracks **TVL per component.** So you must emit a **BalanceChange** whenever an event impacts a component's associated balances. *Absolute balances are expected here.* Protocols often only identify balance deltas - to handle these effectively please see '[handling relative balances](/tycho/for-dexs/protocol-integration/indexing/common-problems-and-patterns/normalizing-relative-erc20-balances)'.
3. **Track relevant storage slot changes (VM implementations only)**\
   For **factory-like protocols:** the template covers this automatically if the `ProtocolComponent.id` matches the contract address.\
   For **singleton contracts:** you must collect the changes for contracts that you need tracked. To do this effectively, please see '[tracking of contract storage](/tycho/for-dexs/protocol-integration/indexing/common-problems-and-patterns/tracking-contract-storage)'.

Some protocols may require additional customisation based on their specific architecture. See [Common Patterns & Problems](/tycho/for-dexs/protocol-integration/indexing/common-problems-and-patterns) for how to handle these cases.

## 4. Testing

To test indexing only, follow the instructions for the[ full test suite](/tycho/for-dexs/protocol-integration/3.-testing), but set [skip\_simulations](https://docs.propellerheads.xyz/tycho/for-dexs/protocol-integration/indexing/pages/4yTxdhS737ITsSOTN4RL#id-4.-skip_simulation) to true. This will limit the test run to evaluating only the substreams package's indexing behavior, without running simulations.


# Common Patterns & Problems

Some protocol design choices follow a common pattern. Instructions on how to handle these cases are provided. Such cases include:

* [Factory contracts](#factory-contracts)
* [Tracking contract storage](#tracking-contract-storage) \[VM implementations]
* [Using the Dynamic Contract Indexer (DCI)](#using-the-dynamic-contract-indexer-dci)
* [Using relative component balances](#using-relative-balances)
* [Vaults/singleton contracts](#vaults-singleton-contracts)
* [Persisting data between modules](#persisting-data-between-modules)

### Factory contracts

A common protocol design is to use factories to deploy components. In this case it is recommended to detect the creation of these components and store their contract addresses (an potentially other metadata) to track them for use later in the module. See [Tracking Components.](/tycho/for-dexs/protocol-integration/indexing/common-problems-and-patterns/tracking-components)

### Tracking contract storage

For VM implementations it is essential that the contract code and storage of all involved contracts are tracked. **If these contracts are known, static, and their creation event is observable by the substreams package** (occurs after the start block of the package), they can be indexed by the substream package with some helpful utils: see [Tracking Contract Storage](/tycho/for-dexs/protocol-integration/indexing/common-problems-and-patterns/tracking-contract-storage).

If these contracts need to be dynamically determined or their creation event is not observable, instead see [Using the Dynamic Contract Indexer](#using-the-dynamic-contract-indexer-dci) below:

### Using the Dynamic Contract Indexer (DCI)

For contracts that cannot be statically determined at time of integration or their creation events are not observable by the substreams package, Dynamic Contract Indexer (DCI) support is provided. Keep in mind using this feature adds indexing latency and should be avoided if possible.

The DCI allows you to specify external contract call information, which it will use to trace and identify all contract dependencies. It then automates the indexing of those identified contracts and their relevant storage slots. See[ Dynamic Contract Indexer](/tycho/for-dexs/protocol-integration/indexing/common-problems-and-patterns/dynamic-contract-indexing-dci).

### Using relative component balances

For some protocols, absolute component balances are not easily obtainable. Instead, balance deltas/changes are observed. Since absolute balances are expected by Tycho, it is recommended to use a balance store to track current balances and apply deltas as the occur. See [Normalizing relative ERC20 Balances](/tycho/for-dexs/protocol-integration/indexing/common-problems-and-patterns/normalizing-relative-erc20-balances).

### Vaults/Singleton contracts

For protocols that store balances in an a-typical way (not on dedicated pool contracts), a special approach to balance tracking must be used. See[ Tracking Contract Balances](/tycho/for-dexs/protocol-integration/indexing/common-problems-and-patterns/tracking-contract-balances).

When a contract change is indexed, consumers of the indexed data typically trigger recalculating prices on all pools marked as associated with that contract (the contract is listed in the `ProtocolComponent`'s contracts field). In the case where multiple components are linked to a single contract, such as a vault, this may cause excessive and unnecessary simulations on components that are unaffected by a specific change on the linked contract. In this case it is recommended to use 'manual update' triggers. See [Reserved Attributes](/tycho/for-dexs/protocol-integration/indexing/reserved-attributes#manual_updates) for more details.

### Persisting data between modules

It is often the case where data needs to be persisted between modules in your substream package. This may be because components and their metadata (such as their tokens, or pool type) are needed when handling state changes downstream, or could be because the protocol reports relative changes instead of absolute values and the relative changes must be compounded to reach an absolute value. For this, substream [Stores](https://docs.substreams.dev/reference-material/substreams-components/modules/types#store-modules) and [Custom Protobuf Models](/tycho/for-dexs/protocol-integration/indexing/common-problems-and-patterns/custom-protobuf-models) are recommended.


# Tracking Components

{% hint style="info" %}
Note: this implementation pattern is, by default, used in the [ethereum-template-factory](https://github.com/propeller-heads/tycho-indexer/tree/main/protocols/substreams/ethereum-template-factory/README.md) template.
{% endhint %}

If protocols use factories to deploy components, a common pattern used during indexing is to detect the creation of these new components and store their contract addresses to track them downstream. Later, you might need to emit balance and state changes based on the current set of tracked components.

### Implementation Steps

1. Implement logic to identify newly created components. A recommended approach is to create a `factory.rs` module to facilitate the detection of newly deployed components.
2. Use the logic/helper module from step 1 in a map handler that consumes `substreams_ethereum::pb::eth::v2::Block` models and outputs a message containing all available information about the component at the time of creation, along with the transaction that deployed it. The recommended output model for this initial handler is [BlockTransactionProtocolComponents](https://github.com/propeller-heads/tycho-indexer/blob/main/proto/tycho/evm/v1/utils.proto).\
   Note that a single transaction may create multiple components. In such cases, `TransactionProtocolComponents.components` should list all newly created `ProtocolComponents`.
3. After emitting, store the protocol components in a `Store`. This you will use later in the module to detect relevant balance changes and to determine whether a contract is relevant for tracking.

{% hint style="danger" %}
Emitting state or balance changes for components not previously registered/stored is considered an error.
{% endhint %}


# Tracking Contract Storage

{% hint style="info" %}
This implementation pattern is, by default, used in both the [ethereum-template-factory](https://github.com/propeller-heads/tycho-indexer/tree/main/protocols/substreams/ethereum-template-factory/README.md) and the [ethereum-template-singleton](https://github.com/propeller-heads/tycho-indexer/tree/main/protocols/substreams/ethereum-template-singleton/README.md) templates.
{% endhint %}

In VM implementations, accurately identifying and extracting relevant contract changes is essential.

The `tycho_substreams::contract::extract_contract_changes` helper function simplifies this process significantly.

{% hint style="warning" %}
Note: These contract helper functions require the extended block model from substreams for your target chain.
{% endhint %}

### Factory protocols

In factory-based protocols, each contract typically corresponds to a unique component, allowing its hex-encoded address to serve as the component ID, provided there is a one-to-one relationship between contracts and components.

The example below shows how to use a component store to define a predicate. This predicate filters for contract addresses of interest:

```rust
use tycho_substreams::contract::extract_contract_changes;

// all changes on this block, aggregated by transaction
let mut transaction_changes: HashMap<_, TransactionChanges> = HashMap::new();

extract_contract_changes(
    &block,
    |addr| {
        components_store
            .get_last(format!("pool:{0}", hex::encode(addr)))
            .is_some()
    },
    &mut transaction_changes,
);
```

### Other protocols

For protocols where contracts aren't necessarily pools themselves, you'll need to identify specific contracts to track. These addresses can be:

1. Hard-coded (for single-chain implementations)
2. Configured via parameters in your [substreams.yaml](https://github.com/propeller-heads/tycho-indexer/blob/main/protocols/substreams/ethereum-template-singleton/substreams.yaml) file (for chain-agnostic implementations)
3. Read from the storage of a known contract (hardcoded or configured)

Here's how to extract changes for specific addresses using configuration parameters:

```yaml
// substreams.yaml
...

networks:
  mainnet:
    params:
      map_protocol_changes: "vault_address=0000,swap_helper_address=0000"

...
```

<pre class="language-rust"><code class="lang-rust"><strong>// map_protocol_changes
</strong><strong>use tycho_substreams::contract::extract_contract_changes;
</strong>
// all changes on this block, aggregated by transaction
let mut transaction_changes: HashMap&#x3C;_, TransactionChanges> = HashMap::new();

// *params* is a module input var
let config: DeploymentConfig = serde_qs::from_str(params.as_str())?;
extract_contract_changes_builder(
    &#x26;block,
    |addr| {
        addr == config.vault_address
        || addr == config.swap_helper_address
    },
    &#x26;mut transaction_changes,
);
</code></pre>


# Dynamic Contract Indexing (DCI)

Substreams relies on witnessing contract creations to provide a contract's entire storage. Unless the system witnesses the creation and identifies at that point that the contract is relevant to the protocol, it cannot be indexed or used in simulations.

The Dynamic Contract Indexing (DCI) system is a Tycho feature that addresses this limitation by dynamically identifying and indexing dependency contracts - such as oracles and price feeds - whose creation events are not observable. This may be because:

* the contracts were created long before the protocol's first indexed block (`startBlock` on the substreams configuration file)
* the dependency is updatable and which contracts are called may change during the protocol's lifetime. For example: a protocol switches oracle provider.

Using predefined tracing information (known as entry points), Tycho's DCI assumes responsibility for these edge cases, with Substreams supplying only the core subset of the data for simulation.

### Understanding Entry Points

DCI relies on the substreams package to supply tracing information for it to analyse and detect dependency contracts. It is important to understand the protocol being integrated and know where it might make external calls during simulations (swaps, price etc). These external calls need to be able to be defined fully by the combination of 'Entry Points' and 'Tracing Parameters'. See [limitations](#motivation-1) below for more information on what is not covered by the current DCI implementation.

When an entry point is traced, all subsequent calls to other external contracts are automatically traced. Only the initial entry point needs to be supplied.

#### Entry Point

An entry point defines an external call in very simple terms:

* **address** of the contract called
* **signature** of the function called on that contract

#### Tracing Parameters

This defines how the entry point should be analysed and provides extra data needed for that analysis. Currently only one approach is supported:

* **RPC Trace**

  This uses an RPC to simulate the defined external call (entry point) using sample call data. The sample data/parameters that can be defined for this trace include: **caller** and **call data**.\
  Any new contracts detected by these traces are fetched at the current block—both code and relevant storage—using an RPC as well. Once the contract is known, further updates are extracted by the DCI from the substream message's block storage\_changes (see implementation step 2 below).\
  Note: This approach may cause a temporary indexing delay whenever a new trace is conducted: ie. when new entry points or new tracing parameters are added. The delay depends on the complexity/depth of the trace.

### Retracing

A retrace of an entry point occurs in one of two situations:

1. New trace parameters are added to the entry point.
2. A retrigger is triggered. Retriggers are storage slots automatically flagged by the DCI for their potential to influence a trace result. Every time one those identified storage slots are updated, the trace is redone.

### Implementation Steps <a href="#motivation" id="motivation"></a>

To use the DCI system, you will need to extend your substream package to emit the following:

#### 1. Data to perform a trace <a href="#motivation" id="motivation"></a>

For successful tracing we need to define:\
\- An '**Entry Point'** for each call made to an external contract during a simulation action (swap, price calculation, etc.).\
\- **Tracing parameters** for the entry point. For every entry point defined, at least 1 set of tracing parameters must be supplied.\
\
It is vital that every component that uses an entry point is explicitly linked to that entry point.\
\
Some useful helper functions are provided to facilitate building the entry point messages:

* To create a new entry point, use: `tycho_substreams::entrypoint::create_entrypoint`. Add the returned entry point and entry point parameter messages to the `TransactionChangesBuilder` using `add_entrypoint` and `add_entrypoint_params` respectively. They should be added to the transaction builder for the transaction the linked component was created.

  ```rust
  use tycho_substreams::entrypoint::create_entrypoint;

  // defined example trace data
  let trace_data = TraceData::Rpc(RpcTraceData{
      caller: None, // None means a default caller will be used
      calldata: "0xabcd123400000000000012345678901234567890", // 0xabcd1234 - function selector, 00000000000012345678901234567890 - input address
  });

  let entrypoint, entrypoint_params = create_entrypoint(
      target: target_address,
      signature: "getFees(fromAddress)",
      component_id: "pool_id",
      trace_data,
  )

  // use the TransactionChangesBuilder for the tx where component [pool_id] was created
  builder.add_entrypoint(&entrypoint);
  builder.add_entrypoint_params(&entrypoint_params);
  ```

#### **2. All contract changes that occurred on the current block** <a href="#motivation" id="motivation"></a>

The `tycho_substreams::block_storage::get_block_storage_changes` helper function simplifies this process by collecting all relevant changes for you. These changes need to be added to the `storage_changes` field of the final `BlockChanges` message emitted by the substream package.

```rust
use tycho_substreams::block_storage::get_block_storage_changes;

let block_storage_changes = get_block_storage_changes(&block);

...

Ok(BlockChanges {
    block: Some((&block).into()),
    ...
    storage_changes: block_storage_changes,
})
```

This will be used by the DCI to extract and index contract storage updates for all contracts it identifies.

### Limitations <a href="#motivation" id="motivation"></a>

DCI is currently limited to only support cases that can be covered by explicitly defined example trace parameters (i,e callers and call data). This means it cannot cover:

* Arbitrary call data: the automatic generation of call data, or fuzzing, is not supported. For example, external calls that take swap amounts as input - example amounts will not be auto generated and must be explicitly supplied as a Tracing Parameter.
* External signatures: calls that require externally created signatures (like Permit2 signatures). DCI cannot automatically generate valid cryptographic signatures and therefore can only support cases where a valid signature can be defined as a Tracing Parameter.
* Call data from external sources: input parameters that need to be fetched or derived from a separate trace are not supported. Only call data available within the Substreams package context can be processed.

### Frequently Asked Questions <a href="#motivation" id="motivation"></a>

**Q: Is it okay to redefine the same entry point multiple times?**\
A: *Yes. Tycho will deduplicate entry points, allowing you to add the same entry point for every new component without needing to track which ones already exist. Using storage on a substreams module affects the performance of the module so should be avoided where possible.*


# Uniswap V4 Hooks DCI

Complete Indexing Solution for All Uniswap V4 Hooks

***

## Introduction

#### What is the Hooks DCI? <a href="#what-is-the-hooks-dci" id="what-is-the-hooks-dci"></a>

The **Hooks DCI (Dynamic Contract Indexer)** is Tycho's specialized indexing plugin for **all Uniswap V4 hooks**. It extends the standard DCI with capabilities designed specifically for hooks, including automatic balance tracking, sophisticated entrypoint generation, and optional external metadata collection.

The Hooks DCI is required for indexing **all** Uniswap V4 hooks. It provides a complete solution with sensible defaults that work out-of-the-box for most hooks, and optional extension points for hooks with advanced requirements.

In this document, we break down UniswapV4 pools into different categories, describe the challenges to index each one, and provide a guide on how to index pools that need custom integration to be indexed by Tycho.

#### Hook Types: <a href="#hook-types-internal-vs-external-liquidity" id="hook-types-internal-vs-external-liquidity"></a>

Before diving into the solution, we need to understand the different categories that differentiate hooks Indexing:

**1. Composable vs Non-Composable**

* **Composable Hooks**: Work with empty `hookData` in swaps
* **Non-Composable Hooks**: Require custom `hookData` for before or after swap hooks

**2. Internal vs External Liquidity**

* **Internal Liquidity**: Tokens accounting in PoolManager as ERC6909 claims
* **External Liquidity**: Tokens in external contracts, outside UniswapV4's Pool Manager.

We define deeper these categories further on the [#hook-classification](#hook-classification "mention") section

{% hint style="warning" %}
Currently, Tycho only supports Composable Hooks. Non-composable support is coming soon.
{% endhint %}

**Why Hooks DCI Exists**

The standard DCI works well for self-contained protocols, but Uniswap V4 hooks require some extra steps for correct indexing. For Tycho to index all the state necessary for simulating each hook, it needs to have well-defined Entrypoints that cover all the possible Hook execution paths. This was achieved by adding:

* **V4-specific entrypoint generation** with custom swap encoding and state overrides, aiming to cover all the paths that a hook might take
* **Flexible metadata collection** supporting both internal (automatic) and external (custom) liquidity sources
* **Registry-based extension system** for hooks with specialized requirements
* **State-aware processing** to optimize performance and handle failures gracefully

On [#background--concepts](#background--concepts "mention") section below, we provide detailed explanations of hook types and architecture.

### Background & Concepts <a href="#background--concepts" id="background--concepts"></a>

#### Uniswap V4 Hooks Primer <a href="#uniswap-v4-hooks-primer" id="uniswap-v4-hooks-primer"></a>

Uniswap V4 introduces **hooks** - smart contracts that can execute custom logic at specific points in the pool lifecycle. Hooks enable powerful features like:

* Dynamic fees based on market conditions
* Custom oracle integrations
* Liquidity management strategies
* Integration with external DeFi protocols

Each hook address encodes **permissions** in its bytes, indicating which lifecycle events it handles:

```
Bit 7: beforeSwap
Bit 6: afterSwap
Bit 5: beforeAddLiquidity
Bit 4: afterAddLiquidity
...
```

The Hooks DCI only processes hooks with **swap permissions** (beforeSwap and/or afterSwap), as these are the ones that manage liquidity and affect swap behavior.

#### Hook Classification <a href="#hook-classification" id="hook-classification"></a>

Understanding hook types helps determine what (if anything) you need to implement for your hook.

**1. Composable vs Non-Composable Hooks**

**1.1 - Composable Hooks (Currently Supported)**

Composable hooks do NOT require custom calldata (`hookData`) to be passed during swaps. They work with empty or default `hookData`.

```solidity
// Composable hook - works with empty hookData
function beforeSwap(
    address sender,
    PoolKey calldata key,
    IPoolManager.SwapParams calldata params,
    bytes calldata hookData  // Can be empty: 0x
) external returns (bytes4, BeforeSwapDelta, uint24);
```

**Examples**:

* Dynamic fee hooks (calculate fees from pool state)
* Oracle integration hooks (read from external oracles, no user input needed)
* Internal liquidity management hooks
* [Eulerswap's](https://docs.euler.finance/) external liquidity hooks

**1.2 - Non-Composable Hooks (Future Support)**

{% hint style="warning" %}
⚠️ **Not Currently Supported**: Non-composable hooks REQUIRE specific calldata to be passed in `hookData` for each swap. Support for these hooks is planned for a future release.
{% endhint %}

```solidity
// Non-composable hook - requires meaningful hookData
function beforeSwap(
    address sender,
    PoolKey calldata key,
    IPoolManager.SwapParams calldata params,
    bytes calldata hookData  // MUST contain routing info, signatures, etc.
) external returns (bytes4, BeforeSwapDelta, uint24) {
    // Decode hookData for routing decisions, user signatures, etc.
    (address router, bytes memory signature) = abi.decode(hookData, (address, bytes));
    // ...
}
```

**Examples** (not yet supported):

* Hooks requiring user signatures per swap
* Intent-based routing hooks
* Hooks with swap-specific configuration

**2. Internal vs External Liquidity (Primary Classification)**

This is the **key distinction** that determines what you, as a hook integrator, need to implement.

**2.1 - Internal Liquidity Hooks**

✅ **No Custom Implementation Required -** Composable Internal liquidity hooks are automatically indexed by Tycho.

```
┌─────────────────────────┐
│  Uniswap V4 Hook        │
│  (Logic & Coordination) │
└──────────┬──────────────┘
           │ Uses internal accounting
           ↓
┌─────────────────────────┐
│  PoolManager            │
│  - ERC6909 claims       │
│  - token0 balance: 1000 │
│  - token1 balance: 2000 │
└─────────────────────────┘
```

**Characteristics**:

* All liquidity tracked in PoolManager as [ERC6909 claims](https://docs.uniswap.org/contracts/v4/concepts/erc6909)
* Balances automatically extracted from blockchain state
* No external calls needed for Metadata (Pool balances and Limits)
* Works with default orchestrator out-of-the-box

**How It Works**:

1. Hooks DCI extracts pool balances from `BlockChanges.balance_changes`
2. Default orchestrator's `enrich_metadata_from_block_balances()` builds metadata from the pool internal balance
3. Entrypoint generator creates state overrides for PoolManager ERC6909 only
4. Everything works automatically - **no custom code needed**

**Examples**:

* Dynamic fee hooks using PoolManager liquidity
* Hooks with custom AMM curves but standard storage
* Time-weighted average price (TWAP) hooks
* Most hooks that don't integrate with external DeFi

**2.2 - External Liquidity Hooks**

⚙️ **Requires Custom Metadata Implementation**

```
┌──────────────────┐
│  Uniswap V4 Hook │
│  (Coordination)  │
└────────┬─────────┘
         │ Deposits/withdraws
         ↓
┌──────────────────┐
│  External Vault  │
│  - token0: 1000  │
│  - token1: 2000  │
│  - Earning yield │
└──────────────────┘
```

**Characteristics**:

* Liquidity stored in external contracts (lending vaults, yield protocols, etc.)
* Requires custom RPC or API calls to fetch current balances and withdrawal limits
* **Needs custom `MetadataRequestGenerator` and `MetadataResponseParser`**
* May need balance slot detection for accurate simulations

**What You Need to Implement**:

1. `MetadataRequestGenerator` - Creates RPC requests for balances/limits
2. `MetadataResponseParser` - Parses RPC responses into structured data
3. (Optional) Custom `HookOrchestrator` - Only if entrypoint encoding is non-standard

On [#metadata-collection-system](#metadata-collection-system "mention")we go deeper on the Metadata collection and how you can implement to track any hook with External Liquidity. We also provide an [Hook Integration Guide](/tycho/for-dexs/protocol-integration/indexing/common-problems-and-patterns/dynamic-contract-indexing-dci/hook-integration-guide)to guide you through the implementation steps.

**Examples**:

* **Euler Hooks**: Tokens in Euler lending vaults
* **Yearn Integration**: Tokens in Yearn vaults earning yield
* **Staking Hooks**: Tokens locked in staking contracts

#### **What You Need to Implement (Decision Tree)**

```
START: I have a Uniswap V4 hook to index

├─ Q1: Does my hook require custom calldata (hookData) in swaps?
│   ├─ YES → ⚠️ NOT CURRENTLY SUPPORTED
│   │         Non-composable hooks will be supported in future release
│   └─ NO  → Continue to Q2 (Composable hook ✓)
│
├─ Q2: Does my hook store liquidity in external contracts?
│   ├─ YES → Implement MetadataRequestGenerator + Parser
│   │         (See Integration Guide)
│   └─ NO  → Skip to Q3 (Internal liquidity - auto-handled ✓)
│
├─ Q3: Does my hook need non-standard entrypoint encoding?
│   ├─ YES → Implement custom HookOrchestrator
│   │         (Rare - See Integration Guide)
│   └─ NO  → Use default orchestrator ✓
│
└─ RESULT: Register and initialize Hooks DCI
```

### Architecture Overview <a href="#architecture-overview" id="architecture-overview"></a>

**High-Level System Diagram**

```
┌───────────────────────────────────────────────────────────────┐
│                    UniswapV4HookDCI                           │
│                                                               │
│  ┌──────────────────────────────────────────────────────────┐ │
│  │  Inner DCI (Standard Dynamic Contract Indexer)           │ │
│  │  - Component tracing                                     │ │
│  │  - Storage operations                                    │ │
│  │  - Pruning logic                                         │ │
│  └──────────────────────────────────────────────────────────┘ │
│                                                               │
│  ┌──────────────────────────────────────────────────────────┐ │
│  │  Metadata Orchestrator                                   │ │
│  │  - Request generation (Generator Registry)               │ │
│  │  - Request execution (Provider Registry)                 │ │
│  │  - Response parsing (Parser Registry)                    │ │
│  └──────────────────────────────────────────────────────────┘ │
│                                                               │
│  ┌──────────────────────────────────────────────────────────┐ │
│  │  Hook Orchestrator Registry                              │ │
│  │  - Entrypoint generation                                 │ │
│  │  - Balance/limit injection                               │ │
│  │  - Component updates                                     │ │
│  └──────────────────────────────────────────────────────────┘ │
└───────────────────────────────────────────────────────────────┘
```

#### **Core Components**

**1. UniswapV4HookDCI**

The main orchestrator that coordinates all hook indexing operations. It:

* Filters components with swap hook permissions
* Categorizes components by processing state
* Coordinates metadata collection
* Manages component lifecycle (success, failure, retry, pause)
* Delegates to inner DCI for tracing operations

**2. Metadata Orchestrator System**

**Purpose**: Collects external metadata for hooks with external liquidity.\
**Optional** - only used when a metadata generator is registered for a hook.

For increased performance, the external data collection is split into a three-layer architecture:

**Layer 1: Request Generation** (Protocol-Specific - Optional)

* Creates `MetadataRequest` objects specifying what data to fetch
* Supports different request types: Balances, Limits, TVL
* **Not needed for internal liquidity hooks** - system uses block balances instead

**Layer 2: Request Execution** (Transport-Specific)

* Implemented by providers (e.g., `RPCMetadataProvider`)
* Handles batching, deduplication, retries
* Routes requests to appropriate backends (RPC, HTTP APIs)

**Layer 3: Response Parsing** (Protocol-Specific - Optional)

* Converts raw responses into structured metadata
* Handles errors and validation

**Fallback for Internal Liquidity**: When no metadata generator is registered, the default orchestrator automatically enriches metadata from `BlockChanges.balance_changes` - no RPC calls needed.

**3. Hook Orchestrator Registry**

Maps hook addresses/identifiers to orchestrators that handle component processing. The **default orchestrator** (`DefaultUniswapV4HookOrchestrator`) handles both internal and external liquidity hooks automatically.

**Lookup Priority**:

1. **By Hook Address**: Direct mapping for specific hook deployments
2. **By Identifier**: String-based lookup (e.g., "euler\_v1")
3. **Default Orchestrator**: Fallback for all hooks

**Orchestrator Responsibilities**:

* Generating entrypoints with appropriate tracing parameters
* Injecting balances and limits into components
* Updating component state attributes

**Key Feature**: The default orchestrator's `enrich_metadata_from_block_balances()` method automatically extracts balances from blockchain state for hooks without custom metadata generators. This means **internal liquidity hooks work with zero custom code**.

**Internal vs External Liquidity Paths**

The system automatically chooses the appropriate path based on whether a metadata generator is registered:

**Path A: Internal Liquidity (Automatic)**

```
Block Arrives
     ↓
Extract Swap Hook Components
     ↓
Categorize: Full processing or balance-only
     ↓
┌─────────────────────────────────────────────────────┐
│ Metadata Collection (Step 3)                        │
│                                                      │
│ generator_registry.get_generator() → None           │
│                                                      │
│ ✓ Skip external RPC calls                           │
│ ✓ Balances will be enriched from block changes      │
└─────────────────────────────────────────────────────┘
     ↓
Process Each Component via Orchestrator
     ↓
┌─────────────────────────────────────────────────────┐
│ Default Orchestrator Processing                     │
│                                                      │
│ 1. enrich_metadata_from_block_balances()            │
│    - Extracts balances from BlockChanges            │
│    - No RPC calls needed                            │
│                                                      │
│ 2. generate_entrypoints()                           │
│    - Uses enriched balances                         │
│    - ERC6909 state overrides for PoolManager        │
│                                                      │
│ 3. Inject balances/limits into block_changes        │
└─────────────────────────────────────────────────────┘
     ↓
Delegate to Inner DCI → Store Results
```

**Path B: External Liquidity (Custom Metadata)**

```
Block Arrives
     ↓
Extract Swap Hook Components
     ↓
Categorize: Full processing or balance-only
     ↓
┌─────────────────────────────────────────────────────┐
│ Metadata Collection (Step 3)                        │
│                                                     │
│ generator_registry.get_generator() → Some(generator)│
│                                                     │
│ 1. Custom Generator creates metadata requests       │
│    - getReserves(), getLimits(), etc.               │
│                                                     │
│ 2. Provider executes batched requests               │
│    - Handles retries, rate limits                   │
│                                                     │
│ 3. Custom Parser converts responses                 │
│    - Extracts balances, limits, TVL                 │
└─────────────────────────────────────────────────────┘
     ↓
Process Each Component via Orchestrator
     ↓
┌─────────────────────────────────────────────────────┐
│ Default Orchestrator Processing                     │
│                                                     │
│ 1. Uses external metadata (already collected)       │
│    - Balances from RPC responses                    │
│    - Limits from external protocol                  │
│                                                     │
│ 2. generate_entrypoints()                           │
│    - Uses external balances + limits                │
│    - ERC6909 overrides for PoolManager              │
│    - Optional: ERC20 overrides for external tokens  │
│                                                     │
│ 3. Inject balances/limits into block_changes        │
└─────────────────────────────────────────────────────┘
     ↓
Delegate to Inner DCI → Store Results
```

**Key Takeaway**: The only difference is Step 3 (Metadata Collection). The rest of the flow is identical. This is why internal liquidity hooks require no custom implementation - they automatically use Path A.

#### **Metadata Collection System**

{% hint style="info" %}
💡 **For Internal Liquidity Hooks**: You can **skip this entire section**! The default orchestrator automatically extracts balances from blockchain state using `enrich_metadata_from_block_balances()`. This section is only relevant for hooks with external liquidity.
{% endhint %}

The metadata collection system uses a **three-layer architecture** that separates protocol-specific logic from transport concerns. This system is **optional** and only activated when you register a custom metadata generator for your hook.

**Two Paths for Metadata Collection**

**Path A: Internal Liquidity (Automatic - No Implementation Needed)**

* System checks: `generator_registry.get_generator(component)` → `None`
* Default orchestrator calls `enrich_metadata_from_block_balances()`
* Balances extracted from `BlockChanges.balance_changes`
* Zero RPC calls, zero custom code required

**Path B: External Liquidity (Requires Implementation)**

* System checks: `generator_registry.get_generator(component)` → `Some(generator)`
* Generator creates RPC requests for external data
* Provider executes requests
* Parser converts responses to structured metadata
* Requires implementing Generator + Parser traits

**Layer 1: Request Generation (Protocol-Specific - External Liquidity Only)**

**Purpose**: Create metadata requests specific to your hook's data needs.

**Interface**:

```rust
pub trait MetadataRequestGenerator: Send + Sync {
    fn generate_requests(
        &self,
        component: &ProtocolComponent,
        block: &Block,
    ) -> Result<Vec<MetadataRequest>, MetadataError>;

    fn generate_balance_only_requests(
        &self,
        component: &ProtocolComponent,
        block: &Block,
    ) -> Result<Vec<MetadataRequest>, MetadataError>;

    fn supported_metadata_types(&self) -> Vec<MetadataRequestType>;
}
```

**Metadata Request Types**:

* `ComponentBalance`: Fetch token balances for the component
* `Limits`: Fetch maximum swap amounts (withdrawal limits, liquidity caps)
* `Tvl`: Total value locked calculation
* `Custom`: Extensible for hook-specific needs

**Euler Example - Balance Request**:

```rust
// Generate request to call getReserves() on the hook contract
let balance_request = MetadataRequest {
    request_type: MetadataRequestType::ComponentBalance {
        token_addresses: component.tokens.clone(),
    },
    routing_key: "rpc_default".to_string(),
    generator_name: "euler".to_string(),
    transport: RpcTransport::new(
        rpc_url.clone(),
        "eth_call".to_string(),
        vec![
            json!({
                "to": hook_address,
                "data": "0x0902f1ac" // getReserves() selector
            }),
            json!(format!("0x{:x}", block.number)),
        ],
    ),
};
```

**Euler Example - Limits Request with State Overrides**:

```rust
// Deploy lens contract at deterministic address to query limits
let lens_address = "0x0000000000000000000000000000000000001337";
let limits_request = MetadataRequest {
    request_type: MetadataRequestType::Limits {
        token_pair: vec![token0, token1],
    },
    routing_key: "rpc_default".to_string(),
    generator_name: "euler".to_string(),
    transport: RpcTransport::new(
        rpc_url.clone(),
        "eth_call".to_string(),
        vec![
            json!({
                "to": lens_address,
                "data": format!("0xaaed87a3{token0}{token1}") // getLimits(token0, token1)
            }),
            json!(format!("0x{:x}", block.number)),
            json!({  // State overrides
                lens_address: {
                    "code": "0x608060...",  // Lens contract bytecode
                    "state": {
                        "0x00...00": format!("0x{hook_address}") // Hook addr in slot 0
                    }
                }
            }),
        ],
    ),
};
```

The lens contract pattern allows querying multiple values in a single RPC call using a custom contract deployed via state overrides.

**Layer 2: Request Execution (Transport-Specific)**

**Purpose**: Execute metadata requests efficiently, handling batching and retries.

**Interface**:

```rust
#[async_trait]
pub trait RequestProvider: Send + Sync {
    async fn execute(
        &self,
        requests: Vec<MetadataRequest>,
    ) -> Vec<MetadataResponse>;
}
```

**RPCMetadataProvider Features**:

* **Batching**: Groups multiple `eth_call` requests into JSON-RPC batches
* **Deduplication**: Avoids duplicate requests in the same batch
* **Retry Logic**: Exponential backoff for transient RPC failures
* **Concurrency Limiting**: Prevents overwhelming RPC endpoints

**Configuration**:

```rust
let retry_config = RPCRetryConfig {
    max_retries: 5,
    initial_backoff_ms: 150,
    max_backoff_ms: 5000,
};

let provider = RPCMetadataProvider::new_with_retry_config(
    50,  // Max batch size
    retry_config,
);
```

**Request Flow**:

```
Multiple MetadataRequests
        ↓
┌─────────────────────────┐
│ Group by routing_key    │
└───────────┬─────────────┘
            ↓
┌─────────────────────────┐
│ Batch RPC calls         │
│ (up to batch_size)      │
└───────────┬─────────────┘
            ↓
┌─────────────────────────┐
│ Execute with retries    │
│ (exponential backoff)   │
└───────────┬─────────────┘
            ↓
Multiple MetadataResponses
```

**Layer 3: Response Parsing (Protocol-Specific)**

**Purpose**: Convert raw RPC responses into structured metadata.

**Interface**:

```rust
pub trait MetadataResponseParser: Send + Sync {
    fn parse_response(
        &self,
        component: &ProtocolComponent,
        request: &MetadataRequest,
        response: &Value,
    ) -> Result<MetadataValue, MetadataError>;
}
```

**Metadata Value Types**:

```rust
pub enum MetadataValue {
    Balances(HashMap<Address, Bytes>),
    Limits(Vec<((Address, Address), (Bytes, Bytes, Option<EntryPointWithTracingParams>))>),
    Tvl(f64),
    Custom(serde_json::Value),
}
```

**Euler Example - Balance Parsing**:

```rust
// Parse getReserves() response: two 32-byte balance values
fn parse_balance_response(
    &self,
    component: &ProtocolComponent,
    response: &Value,
) -> Result<MetadataValue, MetadataError> {
    let hex_str = response.as_str()
        .ok_or(MetadataError::InvalidResponse)?
        .trim_start_matches("0x");

    // Ensure we have tokens sorted
    let mut tokens = component.tokens.clone();
    tokens.sort();

    // Extract balances (64 hex chars = 32 bytes each)
    let balance_0 = Bytes::from(&hex_str[0..64]);
    let balance_1 = Bytes::from(&hex_str[64..128]);

    let mut balances = HashMap::new();
    balances.insert(tokens[0].clone(), balance_0);
    balances.insert(tokens[1].clone(), balance_1);

    Ok(MetadataValue::Balances(balances))
}
```

**Euler Example - Limits Parsing**:

```rust
// Parse getLimits() response: two 32-byte limit values
fn parse_limits_response(
    &self,
    component: &ProtocolComponent,
    request: &MetadataRequest,
    response: &Value,
) -> Result<MetadataValue, MetadataError> {
    let hex_str = response.as_str()
        .ok_or(MetadataError::InvalidResponse)?
        .trim_start_matches("0x");

    let limit_0 = Bytes::from(&hex_str[0..64]);
    let limit_1 = Bytes::from(&hex_str[64..128]);

    // Extract token pair from request
    let token_pair = match &request.request_type {
        MetadataRequestType::Limits { token_pair } => token_pair,
        _ => return Err(MetadataError::InvalidRequest),
    };

    // Create entrypoint for the limits call (for reference/tracing)
    let limits_entrypoint = create_limits_entrypoint(component, token_pair)?;

    Ok(MetadataValue::Limits(vec![
        (token_pair[0].clone(), (limit_0, limit_1, Some(limits_entrypoint)))
    ]))
}
```

**Assembled Metadata**

All parsed metadata for a component is assembled into:

```rust
pub struct ComponentTracingMetadata {
    pub tx_hash: TxHash,
    pub balances: Option<Result<Balances, MetadataError>>,
    pub limits: Option<Result<Limits, MetadataError>>,
    pub tvl: Option<Result<Tvl, MetadataError>>,
}
```

Note that each field is `Option<Result<...>>`:

* `None`: Metadata type not requested
* `Some(Ok(...))`: Successfully collected
* `Some(Err(...))`: Collection failed (triggers component failure)

**4.3 Hook Orchestrators**

Hook orchestrators coordinate the processing of components, including entrypoint generation and metadata injection.

**Orchestrator Responsibilities**

1. **Entrypoint Generation**: Create `EntryPointWithTracingParams` for tracing
2. **Balance Injection**: Add balances to `ProtocolComponent` for storage
3. **Limits Injection**: Provide limits for RPC query optimization
4. **State Updates**: Modify component state attributes as needed

**Interface**

```rust
#[async_trait]
pub trait HookOrchestrator: Send + Sync {
    async fn update_components(
        &self,
        block_changes: &mut BlockChanges,
        components: &[ProtocolComponent],
        metadata: &HashMap<String, ComponentTracingMetadata>,
        generate_entrypoints: bool,
    ) -> Result<(), HookOrchestratorError>;
}
```

**Parameters**:

* `block_changes`: Mutable reference to modify transactions and components
* `components`: Components to process in this call
* `metadata`: Collected external metadata (balances, limits, TVL)
* `generate_entrypoints`: `true` for full processing, `false` for balance-only

**Registry Lookup Mechanisms**

The `HookOrchestratorRegistry` provides multiple lookup strategies:

**1. By Hook Address** (Highest Priority)

```rust
registry.register_hook_orchestrator(
    Address::from("0x55dcf9455eee8fd3f5eed17606291272cde428a8"),
    Box::new(MyOrchestrator::new()),
);
```

**2. By Hook Identifier** (Medium Priority)

```rust
registry.register_hook_identifier(
    "euler_v1".to_string(),
    Box::new(EulerOrchestrator::new()),
);
```

**3. Default Orchestrator** (Lowest Priority)

```rust
registry.set_default_orchestrator(
    Box::new(DefaultUniswapV4HookOrchestrator::new(entrypoint_generator)),
);
```

**Lookup Order**:

1. Try hook address lookup
2. Try hook identifier lookup (from component static attributes)
3. Fall back to default orchestrator
4. Return error if no orchestrator found

**Default Orchestrator**

The `DefaultUniswapV4HookOrchestrator` handles most hook types:

**Features**:

* Extracts balances from block changes for components without external metadata
* Delegates entrypoint generation to `UniswapV4DefaultHookEntrypointGenerator`
* Injects balances and limits into `BlockChanges`
* Handles both full processing and balance-only updates

**When to Use Custom Orchestrator**:

* Hook requires special entrypoint encoding
* Balance/limit data needs transformation before injection
* Component state updates follow custom logic
* Hook uses non-standard token accounting

**Euler Example - When Default is Sufficient**:

For Euler hooks, the default orchestrator works well because:

* Balances come directly from metadata (no transformation needed)
* Limits are standard max withdrawal amounts
* Entrypoints follow standard Uniswap V4 swap encoding
* No special state updates required

Therefore, Euler only requires custom metadata generator/parser, not a custom orchestrator.

**4.4 Entrypoint Generation**

Entrypoints define the calls that will be traced to understand how a component behaves under different conditions.

Entrypoints allow Tycho to:

* **Simulate swaps** at various amounts to understand pricing curves
* **Test edge cases** (e.g., swaps at 1%, 50%, 95% of liquidity)
* **Understand touched contracts and state** that are necessary for reproducing a hook's behavior

For hooks with external liquidity, accurate entrypoints require:

* Correct balance overwrites (both in PoolManager and external contracts)
* Appropriate swap amounts based on limits
* State overrides to simulate external contract states

**Swap Amount Estimation**

The system supports two estimation strategies:

**1. Limits-Based Estimation** (Preferred)

```rust
EstimationMethod::Limits
```

When limits are available, generate samples at:

* 1% of limit (test small swaps)
* 10% of limit (test medium swaps)
* 50% of limit (test large swaps)
* 95% of limit (test near-maximum swaps)

**2. Balance-Based Estimation** (Fallback)

```rust
EstimationMethod::Balances
```

When limits are unavailable, generate samples at:

* 1% of balance
* 2% of balance
* 5% of balance
* 10% of balance

**Euler Example - Limits-Based Amounts**:

```rust
// Euler provides withdrawal limits from getLimits()
// For token0 → token1 swap with limit = 1000000000000000000 (1e18):
let amounts = [
    10000000000000000,    // 1% = 0.01e18
    100000000000000000,   // 10% = 0.1e18
    500000000000000000,   // 50% = 0.5e18
    950000000000000000,   // 95% = 0.95e18
];
```

**V4MiniRouter Pattern**

For Uniswap V4, entrypoints use a custom router deployed via state overrides:

**Purpose**: Execute swap operations against the PoolManager with proper token settlements

**Pattern**:

```rust
// 1. Define router address (deterministic)
let router_address = Address::from("0x2626664c2603336E57B271c5C0b26F421741e481");

// 2. Build swap parameters
let pool_key = build_pool_key(component); // Extract from component attributes
let params = ExactInputSingleParams {
    pool_key,
    zero_for_one: true,  // token0 → token1
    amount_in,
    amount_out_minimum: Bytes::from([0u8]),
    hook_data: Bytes::from([0u8]),
};

// 3. Encode V4Router actions
let actions = vec![
    V4RouterAction::SWAP_EXACT_IN_SINGLE,  // Execute swap
    V4RouterAction::SETTLE_ALL,             // Settle input token
    V4RouterAction::TAKE_ALL,               // Take output token
];

let calldata = encode_execute_call(actions, params);

// 4. Set state overrides
let state_overrides = {
    // Deploy router bytecode
    router_address => AccountOverrides {
        code: Some(V4_MINI_ROUTER_BYTECODE),
        ...
    },
    // Set ERC6909 balances in PoolManager
    pool_manager => AccountOverrides {
        slots: erc6909_overwrites(token_in, sender, amount_in),
        ...
    },
    // (Optional) Set ERC20 balances for external tokens
    token_in => AccountOverrides {
        slots: erc20_balance_overwrite(sender, amount_in),
        ...
    },
};

// 5. Create entrypoint
let entrypoint = EntryPointWithTracingParams {
    entry_point: EntryPoint {
        external_id: format!("swap_{token0}_{token1}_{amount_in}"),
        target: router_address,
        signature: "execute(bytes,bytes[])".to_string(),
    },
    params: TracingParams::RPCTracer(RPCTracerParams {
        caller: Some(sender),
        calldata,
        state_overrides: Some(state_overrides),
        prune_addresses: None,
    }),
};
```

**ERC6909 Overwrites**

Uniswap V4 uses ERC6909 for internal PoolManager accounting. To simulate swaps, we must set balances:

```rust
// Slot calculation: keccak256(abi.encode(owner, id)) + 1
// Where id = uint256(uint160(currency))
fn calculate_erc6909_balance_slot(owner: &Address, currency: &Address) -> Bytes {
    let id = U256::from_be_bytes(currency.as_bytes());
    let key = encode_packed(&[
        Token::Address(owner.clone()),
        Token::Uint(id),
    ]);
    let base_slot = keccak256(&key);
    base_slot + U256::from(1)
}

// Overwrite with amount * 2 (to account for settlements)
state_overrides.insert(
    pool_manager,
    AccountOverrides {
        slots: Some(StorageOverride::Diff(
            vec![(balance_slot, amount_in * 2)].into_iter().collect()
        )),
        ...
    },
);
```

**Balance Slot Detection**

For hooks with external liquidity, tokens may need balances set in external contracts:

**Optional Feature**: `EVMBalanceSlotDetector`

```rust
// Detect ERC20 balance slots for tokens
let detected_slots = balance_slot_detector
    .detect_balance_slots(&[token_in], pool_manager, block_hash)
    .await?;

// Overwrite detected slots
if let Some(slot) = detected_slots.get(&token_in) {
    state_overrides.insert(
        token_in.clone(),
        AccountOverrides {
            slots: Some(StorageOverride::Diff(
                vec![(slot.clone(), amount_in * 2)].into_iter().collect()
            )),
            ...
        },
    );
}
```

**Euler Example - Balance Overwrites**:

For Euler hooks, tokens are held in external vaults. The entrypoint generator:

1. Detects balance slots for vault tokens (wstETH, WETH, etc.)
2. Overwrites those slots with swap amounts
3. Ensures PoolManager has ERC6909 balances
4. Simulates full swap flow including vault withdrawals

This allows accurate tracing even though liquidity is external to PoolManager.

\\


# Hook Integration Guide

### Integration Guide <a href="#integration-guide" id="integration-guide"></a>

This page provides step-by-step instructions for integrating any Uniswap V4 hook with the Hooks DCI.

#### Determine Your Requirements <a href="#id-51-determine-your-requirements" id="id-51-determine-your-requirements"></a>

Before implementing anything, determine what (if anything) you need to customize:

**Decision Tree**

```
START: I want to index my Uniswap V4 hook

Q1: Is my hook composable (works with empty hookData)?
    ├─ NO  → ⚠️ STOP: Non-composable hooks not yet supported
    │         Wait for future release with hookData source support
    └─ YES → Continue to Q2

Q2: Where does my hook store liquidity?
    ├─ In PoolManager (ERC6909 claims)
    │   └─→ INTERNAL LIQUIDITY
    │       ✓ No custom code needed - your hook will be automatically indexed
    │       
    │
    └─ In external contracts (vaults, protocols, etc.)
        └─→ EXTERNAL LIQUIDITY
            ⚙️ Requires metadata generator + parser
            → Continue to the next step 

Q3: (External liquidity only) Does my hook need custom entrypoint encoding?
    ├─ NO  → Implement Generator + Parser only
    │         Skip custom orchestrator (use default)
    │
    └─ YES → Implement Generator + Parser + Custom Orchestrator

```

**Quick Reference Table**

| Hook Type                         | What to Implement                 |
| --------------------------------- | --------------------------------- |
| **Internal Liquidity**            | Nothing (auto-handled)            |
| **External Liquidity (Standard)** | Generator + Parser                |
| **External Liquidity (Custom)**   | Generator + Parser + Orchestrator |
| **Non-Composable**                | Not supported yet                 |

#### Prerequisites <a href="#id-52-prerequisites" id="id-52-prerequisites"></a>

**Understand the Hook's Architecture**:

* Where tokens are stored (which external contracts?)
* How balances are queried (what functions?)
* How limits are determined (withdrawal limits, caps, etc.)
* What state needs to be simulated

#### 1. Minimal Setup (Internal Liquidity Hooks) <a href="#id-53-minimal-setup-internal-liquidity-hooks" id="id-53-minimal-setup-internal-liquidity-hooks"></a>

If your hook stores all liquidity in the PoolManager and is Composable, your hook should be auto-indexed by Tycho.

**If you have external liquidity**, continue to the next Section

#### 2. Custom Setup (External Liquidity Hooks) <a href="#id-54-prerequisites-external-liquidity-hooks" id="id-54-prerequisites-external-liquidity-hooks"></a>

#### 2.1 Implementation Steps <a href="#id-52-implementation-steps" id="id-52-implementation-steps"></a>

**Step 1: Implement Metadata Request Generator**

The generator creates requests to fetch external data for your hook.

**Trait to Implement**:

```rust
pub trait MetadataRequestGenerator: Send + Sync {
    fn generate_requests(
        &self,
        component: &ProtocolComponent,
        block: &Block,
    ) -> Result<Vec<MetadataRequest>, MetadataError>;

    fn generate_balance_only_requests(
        &self,
        component: &ProtocolComponent,
        block: &Block,
    ) -> Result<Vec<MetadataRequest>, MetadataError>;

    fn supported_metadata_types(&self) -> Vec<MetadataRequestType>;
}
```

**Template**:

```rust
use tycho_common::models::{Block, Address};
use crate::extractor::dynamic_contract_indexer::component_metadata::{
    MetadataRequestGenerator, MetadataRequest, MetadataRequestType, MetadataError,
};

pub struct MyHookGenerator {
    rpc_url: String,
}

impl MyHookGenerator {
    pub fn new(rpc_url: String) -> Self {
        Self { rpc_url }
    }

    // Helper to extract hook address from component
    fn get_hook_address(
        &self,
        component: &ProtocolComponent,
    ) -> Result<Address, MetadataError> {
        component
            .static_attributes
            .get("hooks")
            .and_then(|v| v.as_address())
            .ok_or_else(|| MetadataError::InvalidComponent(
                "Missing 'hooks' attribute".to_string()
            ))
    }
}

impl MetadataRequestGenerator for MyHookGenerator {
    fn generate_requests(
        &self,
        component: &ProtocolComponent,
        block: &Block,
    ) -> Result<Vec<MetadataRequest>, MetadataError> {
        let hook_address = self.get_hook_address(component)?;
        let mut requests = Vec::new();

        // 1. Generate balance request
        requests.push(self.create_balance_request(component, block, &hook_address)?);

        // 2. Generate limits requests (if applicable)
        requests.extend(self.create_limits_requests(component, block, &hook_address)?);

        // 3. Generate TVL request (if applicable)
        // requests.push(self.create_tvl_request(component, block, &hook_address)?);

        Ok(requests)
    }

    fn generate_balance_only_requests(
        &self,
        component: &ProtocolComponent,
        block: &Block,
    ) -> Result<Vec<MetadataRequest>, MetadataError> {
        let hook_address = self.get_hook_address(component)?;

        // Only generate balance request for balance-only updates
        Ok(vec![self.create_balance_request(component, block, &hook_address)?])
    }

    fn supported_metadata_types(&self) -> Vec<MetadataRequestType> {
        vec![
            MetadataRequestType::ComponentBalance {
                token_addresses: vec![],
            },
            MetadataRequestType::Limits {
                token_pair: vec![],
            },
        ]
    }
}

impl MyHookGenerator {
    fn create_balance_request(
        &self,
        component: &ProtocolComponent,
        block: &Block,
        hook_address: &Address,
    ) -> Result<MetadataRequest, MetadataError> {
        // TODO: Implement your balance request logic
        // Example: Call a function like getBalances() or getReserves()

        let calldata = format!(
            "0x{}", // Function selector + encoded parameters
            "YOUR_FUNCTION_SELECTOR_HERE"
        );

        Ok(MetadataRequest {
            request_type: MetadataRequestType::ComponentBalance {
                token_addresses: component.tokens.clone(),
            },
            routing_key: "rpc_default".to_string(),
            generator_name: "my_hook".to_string(), // Must match parser registration
            transport: RpcTransport::new(
                self.rpc_url.clone(),
                "eth_call".to_string(),
                vec![
                    json!({
                        "to": hook_address,
                        "data": calldata,
                    }),
                    json!(format!("0x{:x}", block.number)),
                ],
            ),
        })
    }

    fn create_limits_requests(
        &self,
        component: &ProtocolComponent,
        block: &Block,
        hook_address: &Address,
    ) -> Result<Vec<MetadataRequest>, MetadataError> {
        let mut requests = Vec::new();
        let tokens = &component.tokens;

        // Generate limits request for each token pair
        for i in 0..tokens.len() {
            for j in (i + 1)..tokens.len() {
                let token_pair = vec![tokens[i].clone(), tokens[j].clone()];

                // TODO: Implement your limits request logic
                // This might involve:
                // - Calling a function on the hook
                // - Using a lens contract pattern (like Euler)
                // - Querying external protocol limits

                requests.push(MetadataRequest {
                    request_type: MetadataRequestType::Limits {
                        token_pair: token_pair.clone(),
                    },
                    routing_key: "rpc_default".to_string(),
                    generator_name: "my_hook".to_string(),
                    transport: RpcTransport::new(
                        self.rpc_url.clone(),
                        "eth_call".to_string(),
                        vec![
                            json!({
                                "to": "YOUR_CONTRACT_ADDRESS",
                                "data": "YOUR_CALLDATA",
                            }),
                            json!(format!("0x{:x}", block.number)),
                            // Optional: state overrides
                            // json!({ "address": { "code": "0x...", "state": {...} } }),
                        ],
                    ),
                });
            }
        }

        Ok(requests)
    }
}
```

**Euler Reference Implementation**:

```rust
// From: tycho-indexer/src/extractor/dynamic_contract_indexer/hooks/integrations/euler/metadata_generator.rs

impl MetadataRequestGenerator for EulerMetadataGenerator {
    fn generate_requests(
        &self,
        component: &ProtocolComponent,
        block: &Block,
    ) -> Result<Vec<MetadataRequest>, MetadataError> {
        let hook_address = self.get_hook_address(component)?;
        let mut requests = Vec::new();

        // 1. Balance request: Call getReserves() on hook
        requests.push(MetadataRequest {
            request_type: MetadataRequestType::ComponentBalance {
                token_addresses: component.tokens.clone(),
            },
            routing_key: "rpc_default".to_string(),
            generator_name: "euler".to_string(),
            transport: RpcTransport::new(
                self.rpc_url.clone(),
                "eth_call".to_string(),
                vec![
                    json!({
                        "to": hook_address,
                        "data": "0x0902f1ac" // getReserves() selector
                    }),
                    json!(format!("0x{:x}", block.number)),
                ],
            ),
        });

        // 2. Limits requests: Use lens contract with state overrides
        let lens_address = "0x0000000000000000000000000000000000001337";
        let lens_bytecode_hex = hex::encode(EULER_LENS_BYTECODE_BYTES);

        for token_pair in get_token_pairs(&component.tokens) {
            requests.push(MetadataRequest {
                request_type: MetadataRequestType::Limits {
                    token_pair: token_pair.clone(),
                },
                routing_key: "rpc_default".to_string(),
                generator_name: "euler".to_string(),
                transport: RpcTransport::new(
                    self.rpc_url.clone(),
                    "eth_call".to_string(),
                    vec![
                        json!({
                            "to": lens_address,
                            "data": format!(
                                "0xaaed87a3{}{}",  // getLimits(address,address)
                                &token_pair[0].to_string()[2..],
                                &token_pair[1].to_string()[2..]
                            )
                        }),
                        json!(format!("0x{:x}", block.number)),
                        json!({  // Deploy lens contract at deterministic address
                            lens_address: {
                                "code": format!("0x{}", lens_bytecode_hex),
                                "state": {
                                    // Store hook address in slot 0
                                    "0x0000000000000000000000000000000000000000000000000000000000000000":
                                        format!("0x{:0>64}", &hook_address.to_string()[2..])
                                }
                            }
                        }),
                    ],
                ),
            });
        }

        Ok(requests)
    }

    fn generate_balance_only_requests(
        &self,
        component: &ProtocolComponent,
        block: &Block,
    ) -> Result<Vec<MetadataRequest>, MetadataError> {
        // Only balance request needed for balance-only updates
        let hook_address = self.get_hook_address(component)?;

        Ok(vec![MetadataRequest {
            request_type: MetadataRequestType::ComponentBalance {
                token_addresses: component.tokens.clone(),
            },
            routing_key: "rpc_default".to_string(),
            generator_name: "euler".to_string(),
            transport: RpcTransport::new(
                self.rpc_url.clone(),
                "eth_call".to_string(),
                vec![
                    json!({"to": hook_address, "data": "0x0902f1ac"}),
                    json!(format!("0x{:x}", block.number)),
                ],
            ),
        }])
    }
}
```

**Key Decisions**:

1. **Balance Request**: How do you query balances? Direct call, lens contract, or multiple calls?
2. **Limits Request**: Do you have withdrawal limits, liquidity caps, or other constraints?
3. **State Overrides**: Do you need to deploy helper contracts or modify state for queries?
4. **Token Pairs**: Do limits apply per token or per token pair?

**Step 2: Implement Response Parser**

The parser converts raw RPC responses into structured metadata.

**Trait to Implement**:

```rust
pub trait MetadataResponseParser: Send + Sync {
    fn parse_response(
        &self,
        component: &ProtocolComponent,
        request: &MetadataRequest,
        response: &Value,
    ) -> Result<MetadataValue, MetadataError>;
}
```

**Template**:

```rust
use serde_json::Value;
use tycho_common::models::{ProtocolComponent, Address};
use crate::extractor::dynamic_contract_indexer::component_metadata::{
    MetadataResponseParser, MetadataRequest, MetadataRequestType,
    MetadataValue, MetadataError,
};

pub struct MyHookParser;

impl MetadataResponseParser for MyHookParser {
    fn parse_response(
        &self,
        component: &ProtocolComponent,
        request: &MetadataRequest,
        response: &Value,
    ) -> Result<MetadataValue, MetadataError> {
        // Extract hex string from response
        let hex_str = response
            .as_str()
            .ok_or_else(|| MetadataError::InvalidResponse(
                "Response is not a string".to_string()
            ))?
            .trim_start_matches("0x");

        match &request.request_type {
            MetadataRequestType::ComponentBalance { token_addresses } => {
                self.parse_balances(component, hex_str, token_addresses)
            }
            MetadataRequestType::Limits { token_pair } => {
                self.parse_limits(component, request, hex_str, token_pair)
            }
            MetadataRequestType::Tvl => {
                self.parse_tvl(component, hex_str)
            }
            _ => Err(MetadataError::UnsupportedRequestType),
        }
    }
}

impl MyHookParser {
    fn parse_balances(
        &self,
        component: &ProtocolComponent,
        hex_str: &str,
        token_addresses: &[Address],
    ) -> Result<MetadataValue, MetadataError> {
        // TODO: Parse your balance response format
        // Example: Two 32-byte values (64 hex chars each)

        if hex_str.len() < 128 {
            return Err(MetadataError::InvalidResponse(
                format!("Balance response too short: {} chars", hex_str.len())
            ));
        }

        // Ensure tokens are sorted (for consistent mapping)
        let mut tokens = component.tokens.clone();
        tokens.sort();

        // Extract balances
        let balance_0 = Bytes::from(&hex_str[0..64]);
        let balance_1 = Bytes::from(&hex_str[64..128]);

        let mut balances = HashMap::new();
        balances.insert(tokens[0].clone(), balance_0);
        balances.insert(tokens[1].clone(), balance_1);

        Ok(MetadataValue::Balances(balances))
    }

    fn parse_limits(
        &self,
        component: &ProtocolComponent,
        request: &MetadataRequest,
        hex_str: &str,
        token_pair: &[Address],
    ) -> Result<MetadataValue, MetadataError> {
        // TODO: Parse your limits response format

        if hex_str.len() < 128 {
            return Err(MetadataError::InvalidResponse(
                format!("Limits response too short: {} chars", hex_str.len())
            ));
        }

        // Extract limits
        let limit_0 = Bytes::from(&hex_str[0..64]);
        let limit_1 = Bytes::from(&hex_str[64..128]);

        // Optional: Create entrypoint for the limits call itself
        // This can be used for tracing/reference
        let limits_entrypoint = self.create_limits_entrypoint(
            component,
            token_pair,
            request,
        ).ok(); // Make optional

        Ok(MetadataValue::Limits(vec![
            (token_pair[0].clone(), (limit_0, limit_1, limits_entrypoint))
        ]))
    }

    fn parse_tvl(
        &self,
        component: &ProtocolComponent,
        hex_str: &str,
    ) -> Result<MetadataValue, MetadataError> {
        // TODO: Parse TVL if applicable
        // This might involve converting token amounts to USD values

        Err(MetadataError::UnsupportedRequestType)
    }

    fn create_limits_entrypoint(
        &self,
        component: &ProtocolComponent,
        token_pair: &[Address],
        request: &MetadataRequest,
    ) -> Result<EntryPointWithTracingParams, MetadataError> {
        // TODO: Create entrypoint for limits call
        // This is optional but useful for tracing

        Ok(EntryPointWithTracingParams {
            entry_point: EntryPoint {
                external_id: format!(
                    "limits_{}_{}_{}",
                    component.id,
                    token_pair[0],
                    token_pair[1]
                ),
                target: /* your target address */,
                signature: "getLimits(address,address)".to_string(),
            },
            params: TracingParams::RPCTracer(RPCTracerParams {
                caller: None,
                calldata: /* your calldata */,
                state_overrides: /* your overrides */,
                prune_addresses: None,
            }),
        })
    }
}
```

**Euler Reference Implementation**:

```rust
// From: tycho-indexer/src/extractor/dynamic_contract_indexer/hooks/integrations/euler/metadata_generator.rs

impl MetadataResponseParser for EulerMetadataResponseParser {
    fn parse_response(
        &self,
        component: &ProtocolComponent,
        request: &MetadataRequest,
        response: &Value,
    ) -> Result<MetadataValue, MetadataError> {
        let res_str = response
            .as_str()
            .ok_or_else(|| MetadataError::InvalidResponse(
                "Expected string response".to_string()
            ))?
            .trim_start_matches("0x");

        match &request.request_type {
            MetadataRequestType::ComponentBalance { .. } => {
                // Parse getReserves() response: two uint112 values
                if res_str.len() < 128 {
                    return Err(MetadataError::InvalidResponse(
                        format!("Balance response too short: {}", res_str.len())
                    ));
                }

                let balance_0 = Bytes::from(&res_str[0..64]);
                let balance_1 = Bytes::from(&res_str[64..128]);

                let mut tokens = component.tokens.clone();
                tokens.sort();

                let mut balances = HashMap::new();
                balances.insert(tokens[0].clone(), balance_0);
                balances.insert(tokens[1].clone(), balance_1);

                Ok(MetadataValue::Balances(balances))
            }

            MetadataRequestType::Limits { token_pair } => {
                // Parse getLimits() response from lens contract
                if res_str.len() < 128 {
                    return Err(MetadataError::InvalidResponse(
                        format!("Limits response too short: {}", res_str.len())
                    ));
                }

                let limit_0 = Bytes::from(&res_str[0..64]);
                let limit_1 = Bytes::from(&res_str[64..128]);

                // Create entrypoint for limits call
                let hook_address = component
                    .static_attributes
                    .get("hooks")
                    .and_then(|v| v.as_address())
                    .ok_or_else(|| MetadataError::InvalidComponent(
                        "Missing hooks attribute".to_string()
                    ))?;

                let limits_entrypoint = create_euler_limits_entrypoint(
                    component,
                    &hook_address,
                    token_pair,
                )?;

                Ok(MetadataValue::Limits(vec![
                    (token_pair[0].clone(), (limit_0, limit_1, Some(limits_entrypoint)))
                ]))
            }

            _ => Err(MetadataError::UnsupportedRequestType),
        }
    }
}
```

**Key Considerations**:

1. **Response Format**: Understand the ABI encoding of your response
2. **Error Handling**: Handle malformed responses gracefully
3. **Token Ordering**: Ensure consistent token ordering between request and response
4. **Entrypoint Creation**: Optional but useful for tracing the limits call itself

**Step 3: (Optional) Implement Custom Hook Orchestrator**

Most hooks can use the default orchestrator. Implement a custom one only if you need:

* Special entrypoint encoding logic
* Custom balance/limit transformations
* Hook-specific state updates
* Non-standard token accounting

**When Default is Sufficient**:

* Balances come directly from metadata
* Limits are straightforward max amounts
* Standard Uniswap V4 swap encoding works
* No special state transformations needed

**Euler Example**: Uses the default orchestrator because it meets all standard requirements.

**Custom Orchestrator Template** (if needed):

```rust
use async_trait::async_trait;
use crate::extractor::{
    dynamic_contract_indexer::{
        hook_orchestrator::{HookOrchestrator, HookOrchestratorError},
        component_metadata::ComponentTracingMetadata,
    },
    models::BlockChanges,
};

pub struct MyHookOrchestrator {
    entrypoint_generator: Box<dyn HookEntrypointGenerator>,
}

#[async_trait]
impl HookOrchestrator for MyHookOrchestrator {
    async fn update_components(
        &self,
        block_changes: &mut BlockChanges,
        components: &[ProtocolComponent],
        metadata: &HashMap<String, ComponentTracingMetadata>,
        generate_entrypoints: bool,
    ) -> Result<(), HookOrchestratorError> {
        // TODO: Implement custom orchestration logic

        // 1. Extract metadata for components
        // 2. Generate entrypoints (if generate_entrypoints == true)
        // 3. Inject balances into components
        // 4. Inject limits for RPC optimization
        // 5. Update block_changes with new data

        Ok(())
    }
}
```

For most use cases, **proceed with the default orchestrator** and skip this step.

**Step 4: Register Components**

Set up all registries to wire your implementation into the Hooks DCI.

**Registration Code**:

In your integration folder add a register function with your protocol specifics

```rust
pub(super) fn register_my_hook_integrations(
    generator_registry: &mut MetadataGeneratorRegistry,
    parser_registry: &mut MetadataResponseParserRegistry,
    _provider_registry: &mut ProviderRegistry,
    rpc_url: String,
) {
    generator_registry.register_hook_identifier(
        "my_hook".to_string(),
        Box::new(MyHookMetadataGenerator::new(rpc_url)),
    );
    parser_registry.register_parser("my_hook".to_string(), Box::new(MyHookMetadataResponseParser));
}
```

Then add it in the global registration function with other hooks

<pre class="language-rust"><code class="lang-rust">// From: tycho-indexer/src/extractor/dynamic_contract_indexer/hooks/integrations/mod.rs

<strong>pub(super) fn register_integrations(
</strong>    generator_registry: &#x26;mut MetadataGeneratorRegistry,
    parser_registry: &#x26;mut MetadataResponseParserRegistry,
    provider_registry: &#x26;mut ProviderRegistry,
    rpc_url: String,
) {
    euler::register_euler_integrations(
        generator_registry,
        parser_registry,
        provider_registry,
        rpc_url,
    );
    
    // Add your hook registration here
}
</code></pre>

**Key Configuration Points**:

1. **Generator Registration**: Use `register_hook_identifier()` if your components have a "hook\_identifier" static attribute, or `register_hook_generator()` for specific addresses
2. **Parser Name**: Must match the `generator_name` in your MetadataRequests
3. **Routing Key**: Must match the `routing_key` in your MetadataRequests
4. **Estimation Method**: Choose `with_limits()` if you provide limits, `with_balances()` otherwise
5. **Sample Size**: Number of entrypoints to generate per token pair (typically 4)

**Step 5: Initialize Hooks DCI**

Create and initialize the UniswapV4HookDCI instance.

**Initialization Code**:

```rust
use tycho_common::models::{Chain, Address};
use crate::extractor::dynamic_contract_indexer::{
    dci::DynamicContractIndexer,
    hook_dci::UniswapV4HookDCI,
};

pub async fn create_hooks_dci_indexer(
    chain: Chain,
    extractor_name: String,
    rpc_url: String,
    router_address: Address,
    pool_manager: Address,
    db_gateway: impl EntryPointGateway + ProtocolGateway + Send + Sync + 'static,
    account_extractor: impl AccountExtractor + Send + Sync + 'static,
    entrypoint_tracer: impl EntryPointTracer + Send + Sync + 'static,
) -> Result<UniswapV4HookDCI<...>, ExtractionError> {
    // 1. Create inner DCI (standard indexer)
    let inner_dci = DynamicContractIndexer::new(
        chain.clone(),
        extractor_name.clone(),
        db_gateway.clone(),
        account_extractor,
        entrypoint_tracer,
    );

    // 2. Setup metadata and hook orchestrators (from Step 4)
    let (metadata_orchestrator, hook_orchestrator_registry) =
        setup_my_hook_indexing(rpc_url, router_address, pool_manager, chain.clone());

    // 3. Create Hooks DCI
    let mut hook_dci = UniswapV4HookDCI::new(
        inner_dci,
        metadata_orchestrator,
        hook_orchestrator_registry,
        db_gateway,
        chain,
        max_retries: 3,        // Retry up to 3 times before giving up
        pause_after_retries: 2 // Pause after 2 retries (before hitting max)
    );

    // 4. Initialize (loads existing components from database)
    hook_dci.initialize().await?;

    Ok(hook_dci)
}
```

**Configuration Parameters**:

* `max_retries`: Maximum total retry attempts before permanently failing a component
* `pause_after_retries`: Number of retries before pausing (setting "paused" attribute)

**Typical Values**:

* `max_retries: 5`, `pause_after_retries: 3`

**Step 6: Testing Your Integration**

Test your implementation at multiple levels.

**Unit Tests**:

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_generator_creates_balance_request() {
        let generator = MyHookGenerator::new("http://localhost:8545".to_string());
        let component = create_test_component();
        let block = create_test_block();

        let requests = generator.generate_balance_only_requests(&component, &block)
            .expect("Should generate requests");

        assert_eq!(requests.len(), 1);
        assert!(matches!(
            requests[0].request_type,
            MetadataRequestType::ComponentBalance { .. }
        ));
    }

    #[test]
    fn test_parser_handles_balance_response() {
        let parser = MyHookParser;
        let component = create_test_component();
        let request = create_test_balance_request();
        let response = json!("0x000000000000000000000000000000000000000000000000000000000000271000000000000000000000000000000000000000000000000000000000000027100");

        let result = parser.parse_response(&component, &request, &response)
            .expect("Should parse response");

        match result {
            MetadataValue::Balances(balances) => {
                assert_eq!(balances.len(), 2);
            }
            _ => panic!("Expected Balances variant"),
        }
    }
}
```

**Integration Tests with Real RPC**:

```rust
#[tokio::test]
#[ignore] // Requires RPC access
async fn test_metadata_collection_integration() {
    let rpc_url = std::env::var("RPC_URL")
        .expect("RPC_URL environment variable must be set");

    // Setup registries
    let (metadata_orchestrator, _) = setup_my_hook_indexing(
        rpc_url,
        router_address,
        pool_manager,
        Chain::Ethereum,
    );

    // Create test component
    let component = create_real_hook_component();
    let block = Block::new(/* real block data */);

    // Collect metadata
    let metadata = metadata_orchestrator
        .collect_metadata_for_block(
            &[],  // No balance-only components
            &[(TxHash::default(), component.clone())],  // Full processing
            &block,
        )
        .await
        .expect("Should collect metadata");

    // Verify metadata
    assert_eq!(metadata.len(), 1);
    let (comp, meta) = &metadata[0];
    assert!(meta.balances.is_some());
    assert!(meta.limits.is_some());
}
```

### Final Step: Submitting a PR

After your integration is tested, please submit a PR on Github so we can add it to our codebase and start indexing the hook on our hosted service.


# Complete Case Study: Euler Hooks (External Liquidity Example)

{% hint style="info" %}
⚠️ **Important Context**: Euler represents a hook with **EXTERNAL LIQUIDITY**. This case study demonstrates implementing custom metadata generators and parsers. **If your hook is Composable and uses internal PoolManager liquidity, your hook should be already indexed by Tycho.**
{% endhint %}

This section provides a comprehensive walkthrough of the Euler hook integration as a real-world example of handling external liquidity.

#### Euler Vault Architecture <a href="#euler-vault-architecture" id="euler-vault-architecture"></a>

**What is Euler?** Euler is a lending protocol that allows users to deposit tokens into vaults to earn yield. Each vault is an ERC-4626 compliant contract that manages deposits and withdrawals.

Euler is a standalone protocol, that designed an interface to be Hook-compliant, allowing it to be accessible by UniswapV4 Pools. This is a common pattern with current hooks, and are considered by Tycho Hooks with External Liquidity.

You can learn more about the protocol [here](https://docs.euler.finance/)

**Euler Hook Pattern (External Liquidity)**:

```
┌──────────────────────────┐
│  Uniswap V4 Euler Hook   │
│  (Liquidity Coordinator) │
└────────────┬─────────────┘
             │
             │ Manages deposits/withdrawals
             ↓
┌──────────────────────────┐
│  Euler Vault Contract    │  ← EXTERNAL liquidity storage
│  - Token0 deposited      │
│  - Token1 deposited      │
│  - Earns lending yield   │
└──────────────────────────┘
```

**Contrast with Internal Liquidity**:

```
Internal Liquidity Hook (No Custom Code Needed):
┌──────────────────────────┐
│  Uniswap V4 Hook         │
└────────────┬─────────────┘
             │
             ↓
┌──────────────────────────┐
│  PoolManager (ERC6909)   │  ← INTERNAL liquidity storage
│  - Automatic extraction  │
└──────────────────────────┘
```

**Why Euler Requires Custom Implementation**:

1. **External Balances**: Tokens are in Euler vaults, not PoolManager → Need `MetadataRequestGenerator`
2. **Withdrawal Limits**: Vaults have maximum withdrawal amounts → Need limits fetching logic
3. **Yield Accrual**: Balances increase over time from lending yield → Need periodic balance updates
4. **Multiple Vaults**: Each token pair might use different vault addresses → Need parser logic

**What Euler Does NOT Need**:

* ❌ Custom Hook Orchestrator (default works fine)
* ❌ Special entrypoint encoding (standard Uniswap V4 swaps)
* ❌ Custom state transformations

#### Implementation Walkthrough <a href="#implementation-walkthrough" id="implementation-walkthrough"></a>

**1. Balance Collection**

**Objective**: Query the current token reserves in the Euler vaults.

**Approach**: Euler hooks implement a `getReserves()` function that returns the current balances of both tokens.

**Code**:

```rust
// From: euler/metadata_generator.rs

fn create_balance_request(
    &self,
    component: &ProtocolComponent,
    block: &Block,
    hook_address: &Address,
) -> Result<MetadataRequest, MetadataError> {
    Ok(MetadataRequest {
        request_type: MetadataRequestType::ComponentBalance {
            token_addresses: component.tokens.clone(),
        },
        routing_key: "rpc_default".to_string(),
        generator_name: "euler".to_string(),
        transport: RpcTransport::new(
            self.rpc_url.clone(),
            "eth_call".to_string(),
            vec![
                json!({
                    "to": hook_address,
                    "data": "0x0902f1ac" // getReserves() selector
                }),
                json!(format!("0x{:x}", block.number)),
            ],
        ),
    })
}
```

**Response Format**:

```
0x
  0000000000000000000000000000000000000000000000000de0b6b3a7640000  // reserve0 (1e18)
  0000000000000000000000000000000000000000000000000de0b6b3a7640000  // reserve1 (1e18)
```

**Parsing**:

```rust
// From: euler/metadata_generator.rs

fn parse_balance_response(&self, res_str: &str) -> Result<MetadataValue, MetadataError> {
    // Extract two 32-byte values
    let balance_0 = Bytes::from(&res_str[0..64]);
    let balance_1 = Bytes::from(&res_str[64..128]);

    // Map to sorted tokens
    let mut tokens = component.tokens.clone();
    tokens.sort();

    let mut balances = HashMap::new();
    balances.insert(tokens[0].clone(), balance_0);
    balances.insert(tokens[1].clone(), balance_1);

    Ok(MetadataValue::Balances(balances))
}
```

**2. Limits Collection Using Lens Contract**

**Objective**: Determine the maximum swap amounts for each direction (token0→token1, token1→token0).

**Challenge**: Euler vaults have withdrawal limits that depend on available liquidity, which requires complex calculations involving multiple contract calls.

**Solution**: Deploy a "lens" contract via state overrides that performs the calculation in a single `eth_call`.

**Lens Contract Pattern**:

```solidity
// Simplified EulerLensContract
contract EulerLensContract {
    address public hook; // Stored in slot 0
    
    function getLimits(address tokenIn, address tokenOut)
        external
        view
        returns (uint256 realInLimit, uint256 realOutLimit)
    {
        IEulerSwap pool = IEulerSwap(hookAddress);

        // Step 1: Get the protocol limits
        (uint256 inLimit, uint256 outLimit) = pool.getLimits(tokenIn, tokenOut);

        // If no limits returned (e.g., not authorized), return zeros
        if (inLimit == 0 && outLimit == 0) {
            return (0, 0);
        }

        // Step 2: Compute quotes in both directions
        uint256 quotedOutFromIn;
        uint256 requiredInFromOut;
        bool exactInSucceeded = false;
        bool exactOutSucceeded = false;

        // Try exactIn = inLimit
        try pool.computeQuote(tokenIn, tokenOut, inLimit * 99 / 100, true) returns (uint256 quotedOut) {
            quotedOutFromIn = quotedOut;
            exactInSucceeded = true;
        } catch {}

        // Try exactOut = outLimit
        try pool.computeQuote(tokenIn, tokenOut, outLimit * 99 / 100, false) returns (uint256 requiredIn) {
            requiredInFromOut = requiredIn;
            exactOutSucceeded = true;
        } catch {}

        // Step 3: If both failed, revert
        if (!exactInSucceeded && !exactOutSucceeded) {
            revert QuoteComputationFailed();
        }

        // Step 4: Keep the smallest valid limits
        if (exactInSucceeded && exactOutSucceeded) {
            // Both succeeded - take the minimum of both approaches
            uint256 outLimitFromIn = quotedOutFromIn < outLimit ? quotedOutFromIn : outLimit;
            uint256 inLimitFromOut = requiredInFromOut < inLimit ? requiredInFromOut : inLimit;

            // Choose the approach that gives the smallest limits
            realInLimit = inLimitFromOut < inLimit ? inLimitFromOut : inLimit;
            realOutLimit = outLimitFromIn < outLimit ? outLimitFromIn : outLimit;
        } else if (exactInSucceeded) {
            // Only exactIn succeeded
            realInLimit = inLimit;
            realOutLimit = quotedOutFromIn < outLimit ? quotedOutFromIn : outLimit;
        } else {
            // Only exactOut succeeded
            realInLimit = requiredInFromOut < inLimit ? requiredInFromOut : inLimit;
            realOutLimit = outLimit;
        }
    }
}
```

**Request Generation**:

```rust
// From: euler/metadata_generator.rs

fn create_limits_request(
    &self,
    component: &ProtocolComponent,
    block: &Block,
    hook_address: &Address,
    token_pair: &[Address],
) -> Result<MetadataRequest, MetadataError> {
    let lens_address = "0x0000000000000000000000000000000000001337";
    let lens_bytecode_hex = hex::encode(EULER_LENS_BYTECODE_BYTES);

    // Encode getLimits(address,address) call
    let token0_hex = &token_pair[0].to_string()[2..];  // Remove 0x prefix
    let token1_hex = &token_pair[1].to_string()[2..];
    let calldata = format!("0xaaed87a3{token0_hex}{token1_hex}");

    Ok(MetadataRequest {
        request_type: MetadataRequestType::Limits {
            token_pair: token_pair.to_vec(),
        },
        routing_key: "rpc_default".to_string(),
        generator_name: "euler".to_string(),
        transport: RpcTransport::new(
            self.rpc_url.clone(),
            "eth_call".to_string(),
            vec![
                json!({
                    "to": lens_address,
                    "data": calldata
                }),
                json!(format!("0x{:x}", block.number)),
                json!({
                    lens_address: {
                        // Deploy lens bytecode at deterministic address
                        "code": format!("0x{}", lens_bytecode_hex),
                        "state": {
                            // Store hook address in slot 0
                            "0x0000000000000000000000000000000000000000000000000000000000000000":
                                format!("0x{:0>64}", &hook_address.to_string()[2..])
                        }
                    }
                }),
            ],
        ),
    })
}
```

**Response Format**:

```
0x
  0000000000000000000000000000000000000000000000056bc75e2d63100000  // limit0 (100e18)
  0000000000000000000000000000000000000000000000056bc75e2d63100000  // limit1 (100e18)
```

**Parsing**:

```rust
// From: euler/metadata_generator.rs

fn parse_limits_response(
    &self,
    component: &ProtocolComponent,
    request: &MetadataRequest,
    res_str: &str,
    token_pair: &[Address],
) -> Result<MetadataValue, MetadataError> {
    // Extract limits
    let limit_0 = Bytes::from(&res_str[0..64]);
    let limit_1 = Bytes::from(&res_str[64..128]);

    // Create entrypoint for the limits call (for reference)
    let limits_entrypoint = create_euler_limits_entrypoint(
        component,
        hook_address,
        token_pair,
    )?;

    Ok(MetadataValue::Limits(vec![
        (token_pair[0].clone(), (limit_0, limit_1, Some(limits_entrypoint)))
    ]))
}
```

**3. Entrypoint Generation with Detected Slots**

**Objective**: Generate entrypoints that simulate swaps with correct balance overwrites for both PoolManager and external vault tokens.

**Process**:

1. **Estimate Swap Amounts** (using limits):

```rust
// From: entrypoint_generator.rs

let estimator = DefaultSwapAmountEstimator::with_limits();
let swap_amounts = estimator.estimate_swap_amounts(&metadata, &component.tokens)?;

// For Euler with limits = [100e18, 100e18]:
// swap_amounts = [
//     (token0, token1, 1e18),   // 1% of limit
//     (token0, token1, 10e18),  // 10% of limit
//     (token0, token1, 50e18),  // 50% of limit
//     (token0, token1, 95e18),  // 95% of limit
// ]
```

2. **Detect Balance Slots** (for wstETH, WETH, etc.):

```rust
// From: entrypoint_generator.rs

let detected_slots = balance_slot_detector
    .detect_balance_slots(
        &component.tokens,
        pool_manager,
        &block.hash,
    )
    .await?;

// Returns mapping: token_address → storage_slot
// Example: wstETH → 0x0000...0001 (slot 1 for standard ERC20)
```

3. **Build State Overrides**:

```rust
let mut state_overrides = HashMap::new();

// A. Deploy V4MiniRouter
state_overrides.insert(
    router_address,
    AccountOverrides {
        code: Some(V4_MINI_ROUTER_BYTECODE),
        balance: None,
        nonce: None,
        slots: None,
    },
);

// B. Set ERC6909 balances in PoolManager
let erc6909_slot = calculate_erc6909_balance_slot(&sender, &token_in);
state_overrides.insert(
    pool_manager,
    AccountOverrides {
        slots: Some(StorageOverride::Diff(
            vec![(erc6909_slot, amount_in * 2)].into_iter().collect()
        )),
        ..Default::default()
    },
);

// C. Set detected ERC20 balance slots
if let Some(token_in_slot) = detected_slots.get(&token_in) {
    state_overrides.insert(
        token_in.clone(),
        AccountOverrides {
            slots: Some(StorageOverride::Diff(
                vec![(token_in_slot.clone(), amount_in * 2)].into_iter().collect()
            )),
            ..Default::default()
        },
    );
}
```

4. **Create Entrypoint**:

```rust
// Build V4Router execute() call
let pool_key = build_pool_key_from_component(component)?;
let params = ExactInputSingleParams {
    pool_key,
    zero_for_one: true,
    amount_in,
    amount_out_minimum: Bytes::from([0u8]),
    hook_data: Bytes::from([0u8]),
};

let actions = vec![
    V4RouterAction::SWAP_EXACT_IN_SINGLE,
    V4RouterAction::SETTLE_ALL,
    V4RouterAction::TAKE_ALL,
];

let calldata = encode_execute_call(actions, vec![params])?;

let entrypoint = EntryPointWithTracingParams {
    entry_point: EntryPoint {
        external_id: format!("swap_{}_{}_{}_{}",
            component.id, token_in, token_out, amount_in),
        target: router_address,
        signature: "execute(bytes,bytes[])".to_string(),
    },
    params: TracingParams::RPCTracer(RPCTracerParams {
        caller: Some(sender),
        calldata,
        state_overrides: Some(state_overrides),
        prune_addresses: None,
    }),
};
```

**4. Full Processing Flow**

**Initialization** (one-time):

```
1. Load all uniswap_v4_hooks components from database
2. Filter for components with swap hook permissions
3. Check if entrypoints already exist
   - Has entrypoints → State = TracingComplete
   - No entrypoints → State = Unprocessed
4. Cache all components and states
```

**Block Processing** (per block):

```
1. Extract components with balance/state changes
2. Filter for swap hook permissions
3. Categorize:
   - Unprocessed → Full processing list
   - TracingComplete → Balance-only list
   - Failed (retryable) → Full processing list
   - Failed (paused) → Skip

4. Collect Metadata:
   - Full processing: getLimits() + getReserves()
   - Balance-only: getReserves()

5. Check for metadata errors:
   - Errors → Mark as Failed, increment retry_count
   - retry_count >= pause_after_retries → Set "paused" attribute

6. Process each component via orchestrator:
   - Generate entrypoints (if full processing)
   - Inject balances into component
   - Inject limits for optimization
   - Update block_changes

7. Delegate to inner DCI:
   - Trace entrypoints
   - Store results in database
   - Prune old data

8. Handle finality:
   - Prune cache layers below finalized height
```

#### Key Takeaways from Euler <a href="#key-takeaways-from-euler" id="key-takeaways-from-euler"></a>

1. **Balance Slot Detection**: Essential for hooks with external token holdings
2. **Lens Contract Pattern**: Powerful technique for complex multi-call queries using state overrides
3. **Limits-Based Estimation**: Provides more accurate swap amount samples than balance-based
4. **Default Orchestrator**: Often sufficient even for complex hooks like Euler
5. **State Override Composition**: Combine router deployment, ERC6909 overwrites, and ERC20 overwrites in a single call

The Euler implementation demonstrates that with proper metadata collection and entrypoint generation, the Hooks DCI can handle even complex external liquidity scenarios.


# Normalizing relative ERC20 Balances

Tracking balances is complex if only relative values are available. If the protocol provides absolute balances (e.g., through logs), you can skip this section and simply emit the absolute balances.

To derive absolute balances from relative values, you’ll need to aggregate by component and token, ensuring that balance changes are tracked at the transaction level within each block.

### Implementation Steps:

#### 1. Index relative balance changes

To accurately process each block and report balance changes, implement a handler that returns the `BlockBalanceDeltas` struct. Each `BalanceDelta` for a component-token pair must be assigned a strictly increasing ordinal to preserve transaction-level integrity. Incorrect ordinal sequencing can lead to inaccurate balance aggregation.

Example interface for a handler that uses an integer, loaded from a store to indicate if a specific address is a component:

```rust
#[substreams::handlers::map]
pub fn map_relative_balances(
    block: eth::v2::Block,
    components_store: StoreGetInt64,
) -> Result<BlockBalanceDeltas, anyhow::Error> {
    todo!()
}
```

Use the `tycho_substream::balances::extract_balance_deltas_from_tx` function from our Substreams SDK to extract `BalanceDelta` data from ERC20 Transfer events for a given transaction, as in the [Curve implementation](https://github.com/propeller-heads/tycho-indexer/blob/main/protocols/substreams/ethereum-curve/src/modules.rs).

#### 2. Aggregate balances with an additive store

To efficiently convert `BlockBalanceDeltas` messages into absolute values while preserving transaction granularity, use the `StoreAddBigInt` type with a store module. The `tycho_substream::balances::store_balance_changes` helper function simplifies this task.

Typical usage of this function:

```rust
#[substreams::handlers::store]
pub fn store_balances(deltas: BlockBalanceDeltas, store: StoreAddBigInt) {
    tycho_substreams::balances::store_balance_changes(deltas, store);
}
```

#### 3. Combine absolute values with component and address

Finally, associate absolute balances with their corresponding transaction, component, and token. Use the `tycho_substream::balances::aggregate_balances_changes` helper function for the final aggregation step. This function outputs `BalanceChange` structs for each transaction, which can then be integrated into `map_protocol_changes` to retrieve absolute balance changes per transaction.

Example usage:

```rust
#[substreams::handlers::map]
pub fn map_protocol_changes(
    block: eth::v2::Block,
    grouped_components: BlockTransactionProtocolComponents,
    deltas: BlockBalanceDeltas,
    components_store: StoreGetInt64,
    balance_store: StoreDeltas,
) -> Result<BlockChanges> {
    let mut transaction_contract_changes: HashMap<_, TransactionChanges> = HashMap::new();

    aggregate_balances_changes(balance_store, deltas)
        .into_iter()
        .for_each(|(_, (tx, balances))| {
            transaction_contract_changes
                .entry(tx.index)
                .or_insert_with(|| TransactionChanges::new(&tx))
                .balance_changes
                .extend(balances.into_values());
        });
}
```

Each step ensures accurate tracking of balance changes, making it possible to reflect absolute values for components and tokens reliably.


# Tracking Contract Balances

Sometimes the balances a component uses is stored on a contract that is not a dedicated single pool contract. During Tycho VM simulations, token contracts are mocked and any balances checked or used during a swap need to be overwritten for a simulation to succeed. Default behavior is for the component balances reported to be used to overwrite the pool contract balances. This assumes 2 things: there is a one-to-one relationship between contracts and components, and the hex-encoded contract address serves as the component ID.

If a protocol deviates from this assumption, the balances for each appropriate contract needs to be tracked for that contract. All contracts that have their balances checked/accessed during a simulation need to be tracked in this way.

### Implementation Steps:

1. Implement logic/a helper function to extract the absolute balances of the contract. This is protocol specific and might be obtained from an event, or extracted from a storage slot if an appropriate one is identified.
2. Create an `InterimContractChange` for the contract and add the contract balances using `upsert_token_balance`.
3. Add these contract changes to the appropriate `TransactionChangesBuilder` using `add_contract_changes`.

An example for a protocol that uses a single vault contract is as follows:

```rust
use tycho_substreams::models::{InterimContractChange, TransactionChangesBuilder};

// all changes on this block, aggregated by transaction
let mut transaction_changes: HashMap<_, TransactionChanges> = HashMap::new();

// Extract token balances for vault contract
block
    .transaction_traces
    .iter()
    .for_each(|tx| {
        // use helper function to get absolute balances at this transaction
        let vault_balance_change = get_vault_reserves(tx, &components_store, &tokens_store);

        if !vault_balance_change.is_empty() {
            let tycho_tx = Transaction::from(tx);
            let builder = transaction_changes
                .entry(tx.index.into())
                .or_insert_with(|| TransactionChangesBuilder::new(&tycho_tx));

            let mut vault_contract_changes = InterimContractChange::new(VAULT_ADDRESS, false);
            for (token_addr, reserve_value) in vault_balance_change {
                vault_contract_changes.upsert_token_balance(
                    token_addr.as_slice(),
                    reserve_value.value.as_slice(),
                );
            }
            builder.add_contract_changes(&vault_contract_changes);
        }
    });
```


# Custom protobuf models

In some cases, you may need to create custom intermediate protobuf messages, especially when facilitating communication between Substreams handler modules or storing additional data in stores.

Place these protobuf files within your Substreams package, such as `./substreams/ethereum-template/proto/custom-messages.proto`. Be sure to link them in the `substreams.yaml` file. For more details, refer to the substreams [manifest documentation](https://docs.substreams.dev/reference-material/substreams-components/manifests) or review the official Substreams [UniswapV2](https://github.com/messari/substreams/blob/master/uniswap-v2/substreams.yaml#L20-L22) example integration.


# Native Token Handling

Tycho uses a specific address convention for native tokens that differs from some protocols.

#### Address Convention

**Tycho reserves the zero address (`0x0000000000000000000000000000000000000000`) to represent the native token across all chains.**

Some protocols use `0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE` or other sentinel addresses for native tokens. If your protocol follows this pattern, you must normalize these addresses to the zero address in your Substreams package.


# Best Practices

Some best practices we encourage on all integrations are:

* **Clear Documentation:**\
  Write clear, thorough comments. Good documentation:
  * Helps reviewers understand your logic and provide better feedback
  * Serves as a guide for future developers who may adapt your solutions
  * Explains *why* you made certain decisions, not just what they do
* **Module Organisation:**\
  For complex implementations it is recommended to:

  * Break large `module.rs` files into smaller, focused files
  * Place these files in a `modules` directory
  * Name files clearly with numerical prefixes indicating execution order (e.g., `01_parse_events.rs`, `02_process_data.rs`)
  * Use the same number for parallel modules that depend on the same previous module

  A good example of this done well is in the [uniswap-v4 implementation](https://github.com/propeller-heads/tycho-indexer/tree/main/protocols/substreams/ethereum-uniswap-v4/src/modules/README.md).
* **Substream Initial Block:**\
  Your package will work just fine setting the initial block in your manifest file to `1`, however it means anyone indexing your protocol has to wait for it to process an excessive number of unnecessary blocks before it reaches the first relevant block. This increases substream costs and causes long wait times for the protocol to reach the current block.

  A good rule of thumb is to identify the earliest deployed contract that you index and set this config to that block.
* **Performance Considerations:**
  * Minimize use of `.clone()`, especially in loops or on complex/nested data structures. Instead use references (`&`) when possible.


# Reserved Attributes

Certain attribute names are reserved exclusively for specific purposes. Please use them only for their intended applications. Attribute names are unique: if the same attribute is set twice, the value will be overwritten.

## Static Attributes

The following attributes names are reserved and must be given using `ProtocolComponent.static_att`. These attributes MUST be immutable.

### 1. **`manual_updates`**

#### Description

Determines whether the component updates should be manually triggered using the `update_marker` state attribute. By default, updates occur automatically whenever there is a change indexed for any of the required contracts. For contracts with frequent changes, automatic updates may not be desirable. For instance, a change in Balancer Vault storage should only trigger updates for the specific pools affected by the change, rather than for all pools indiscriminately. The `manual_updates` field helps to control and prevent unnecessary updates in such cases.

If it's enable, updates on this component are only triggered by emitting an `update_marker` state attribute (described [below](#id-3.-update_marker)).

#### Type

Set to `[1u8]`to enable manual updates.

#### Example Usage

```rust
Attribute {
    name: "manual_updates".to_string(),
    value: [1u8],
    change: ChangeType::Creation.into(),
}
```

### 2. **`pool_id`**

#### Description

The `pool_id` static attribute is used to specify the identifier of the pool when it differs from the `ProtocolComponent.id`. For example, Balancer pools have a component ID that corresponds to their contract address, and a separate pool ID used for registration on the Balancer Vault contract (needed for swaps and simulations).

**Notice**: In most of the cases, using `ProtocolComponent.id` is preferred over `pool_id` and `pool_id` should only be used if a special identifier is strictly necessary.

#### Type

This attribute value must be provided as a UTF-8 encoded string in bytes.

#### Example Usage

```rust
Attribute {
    name: "pool_id".to_string(),
    value: format!("0x{}", hex::encode(pool_registered.pool_id)).as_bytes(),
    change: ChangeType::Creation.into(),
}
```

### 3. **`is_exclusive`**

#### Description

Marks a component that gates swaps behind off-chain authorization. Fynd uses this attribute to keep such pools out of public routing.

Presence of the attribute is the signal: consumers should test whether the key exists rather than parse its value. Do not set it on non-exclusive components.

#### Type

Set to `[1u8]` to mark the component as exclusive.

#### Example Usage

```rust
Attribute {
    name: "is_exclusive".to_string(),
    value: vec![1u8],
    change: ChangeType::Creation.into(),
}
```

##

## State Attributes

The following attributes names are reserved and must be given using `EntityChanges`. Unlike static attributes, state attributes are updatable.

### 1. **`stateless_contract_addr`**

#### Description

The `stateless_contract_addr_{index}` field specifies the address of a stateless contract required by the component. Stateless contracts are those where storage is not accessed for the calls made to it during swaps or simulations.

This is particularly useful in scenarios involving `DELEGATECALL`. If the contract's bytecode can be retrieved in Substreams, provide it using the `stateless_contract_code` attribute (see [below](#id-2.-stateless_contract_code)).

**Note:** If no contract code is given, the consumer of the indexed protocol has to access a chain node to fetch the code. This is considered non-ideal and should be avoided where possible.

An index is used if multiple stateless contracts are needed. This index should start at 0 and increment by 1 for each additional `stateless_contract_addr`.

The value for `stateless_contract_addr_{index}` can be provided in two ways:

1. **Direct Contract Address**: A static contract address can be specified directly.
2. **Dynamic Address Resolution**: Alternatively, you can define a function or method that dynamically resolves and retrieves the stateless contract address at runtime. This can be particularly useful in complex contract architectures, such as those using a dynamic proxy pattern. It is important to note that the called contract must be indexed by the Substreams module.

#### Type

This attribute value must be provided as a UTF-8 encoded string in bytes.

#### Example Usage

**1. Direct Contract Address**

To specify a direct contract address:

```rust
Attribute {
    name: "stateless_contract_addr_0".into(),
    value: format!("0x{}", hex::encode(address)).into_bytes(),
    change: ChangeType::Creation.into(),
}
Attribute {
    name: "stateless_contract_addr_1".into(),
    value: format!("0x{}", hex::encode(other_address)).into_bytes(),
    change: ChangeType::Creation.into(),
}
```

**2. Dynamic Address Resolution**

To specify a function that dynamically resolves the address:

```rust
Attribute {
    name: "stateless_contract_addr_0".into(),
    // Call views_implementation() on TRICRYPTO_FACTORY
    value: format!("call:0x{}:views_implementation()", hex::encode(TRICRYPTO_FACTORY)).into_bytes(),
    change: ChangeType::Creation.into(),
}
```

### 2. **`stateless_contract_code`**

#### Description

The `stateless_contract_code_{index}` field is used to specify the bytecode for a given `stateless_contract_addr`. The index used here must match with the index of the related address.

#### Type

This attribute value must be provided as bytes.

#### Example Usage

```rust
Attribute {
    name: "stateless_contract_code_0".to_string(),
    value: code.to_vec(),
    change: ChangeType::Creation.into(),
}
```

### 3. **`update_marker`**

#### Description

The `update_marker` field is used to indicate that a pool has changed, thereby triggering an update on the protocol component. This is particularly useful for when [`manual_updates`](#id-1.-manual_updates) is enabled.

#### Type

Set to `[1u8]`to trigger an update.

#### Example Usage

```rust
Attribute {
    name: "update_marker".to_string(),
    value: vec![1u8],
    change: ChangeType::Update.into(),
};
```

### 4. **`balance_owner`**\[deprecated]

#### Description

The `balance_owner` field specifies the address of the account that owns the protocol component tokens, when tokens are not owned by the protocol component itself or the multiple contracts are involved. This is particularly useful for protocols that use a vault, for example Balancer.

{% hint style="info" %}
The use of the `balance_owner` reserved attribute has been deprecated in favour of tracking contract balances directly. See [Tracking Contract Balances](/tycho/for-dexs/protocol-integration/indexing/common-problems-and-patterns/tracking-contract-balances).
{% endhint %}

#### Type

This attribute value must be provided as bytes.

#### Example Usage

```rust
Attribute {
    name: "balance_owner".to_string(),
    value: VAULT_ADDRESS.to_vec(),
    change: ChangeType::Creation.into(),
}
```


# Simulation

To enable simulations for a newly added protocol, it must first be integrated into the Tycho monorepo. Please submit a pull request to the [repository](https://github.com/propeller-heads/tycho-indexer) targeting `crates/tycho-simulation`.

## Native Integration

In order to add a new native protocol, you will need to complete the following high-level steps:

1. Create a protocol state struct that contains the state of the protocol, and implements the `ProtocolSim` trait (see [here](https://github.com/propeller-heads/tycho-indexer/blob/main/crates/tycho-common/src/simulation/protocol_sim.rs)).
2. Create a tycho decoder for the protocol state: i.e. implement `TryFromWithBlock` for `ComponentWithState` to your new protocol state.

Each native protocol should have its own module under `crates/tycho-simulation/src/evm/protocol`.

## VM Integration

To create a VM integration, provide a manifest file and an implementation of the corresponding adapter interface. The [Tycho monorepo](https://github.com/propeller-heads/tycho-indexer) contains the tools to integrate DEXs and other onchain liquidity protocols into Tycho.

### Example Implementations <a href="#example-implementations" id="example-implementations"></a>

The following exchanges are integrated with the VM approach:

* Balancer V2 (see code [here](https://github.com/propeller-heads/tycho-indexer/blob/main/protocols/adapter-integration/evm/src/balancer-v2/BalancerV2SwapAdapter.sol))

### Install prerequisites <a href="#install-prerequisites" id="install-prerequisites"></a>

1. Install [Foundry](https://book.getfoundry.sh/getting-started/installation#using-foundryup), start by downloading and installing the Foundry installer:

   ```bash
   curl -L https://foundry.paradigm.xyz | bash
   ```

   then start a new terminal session and run

   ```bash
   foundryup
   ```
2. Clone the Tycho monorepo:

   ```bash
   git clone https://github.com/propeller-heads/tycho
   ```
3. Install dependencies:

   ```bash
   cd ./tycho/protocols/adapter-integration/evm/
   forge install
   ```

### Understanding the ISwapAdapter <a href="#understanding-the-iswapadapter" id="understanding-the-iswapadapter"></a>

Read the documentation of the [Ethereum Solidity](/tycho/for-dexs/protocol-integration/simulation/ethereum-solidity) interface. It describes the functions that need to be implemented and the manifest file.

Additionally, read through the docstring of the [ISwapAdapter.sol](https://github.com/propeller-heads/tycho-indexer/blob/main/protocols/adapter-integration/evm/src/interfaces/ISwapAdapter.sol) interface and the [ISwapAdapterTypes.sol](https://github.com/propeller-heads/tycho-indexer/blob/main/protocols/adapter-integration/evm/src/interfaces/ISwapAdapterTypes.sol) interface, which defines the data types and errors the adapter interface uses. You can also generate the documentation locally and look at the generated documentation in the `./docs` folder:

```bash
cd ./evm/
forge doc
```

### Implementing the ISwapAdapter interface <a href="#implementing-the-iswapadapter-interface" id="implementing-the-iswapadapter-interface"></a>

Your integration should be in a separate directory in the `protocols/adapter-integration/evm/src` folder. Start by copying the template directory:

```bash
cp ./protocols/adapter-integration/evm/src/template ./protocols/adapter-integration/evm/src/<your-adapter-name>
```

Implement the `ISwapAdapter` interface in the `./protocols/adapter-integration/evm/src/<your-adapter-name>.sol` file. See Balancer V2 implementation for reference.

### Testing your implementation <a href="#testing-your-implementation" id="testing-your-implementation"></a>

1. Set up test files:
   * Copy `evm/test/TemplateSwapAdapter.t.sol`
   * Rename to `<your-adapter-name>.t.sol`
2. Write comprehensive tests:
   * Test all implemented functions.
   * Use fuzz testing (see [Foundry test guide](https://book.getfoundry.sh/forge/tests), especially the chapter for [Fuzz testing](https://book.getfoundry.sh/forge/fuzz-testing))
   * Reference existing test files: `BalancerV2SwapAdapter.t.sol`
3. Configure fork testing (run a local mainnet fork against actual contracts and data):
   * Set `ETH_RPC_URL` environment variable
   * Use your own Ethereum node or services like [Infura](https://infura.io/)
4. Run the tests with

   ```bash
   cd ./evm
   forge test
   ```

### Add implementation to Tycho simulation

Once you have the swap adapter implemented for the new protocol, you will need to:

1. Generate the adapter runtime file by running the [`protocols/adapter-integration/evm/scripts/buildRuntime.sh`](https://github.com/propeller-heads/tycho-indexer/blob/main/protocols/adapter-integration/evm/scripts/buildRuntime.sh) script with the proper input parameters.\
   \
   For example, in order to build the `Balancer V2` runtime, the following command can be run:\\

   ```
   >>> cd protocols/adapter-integration/evm
   >>> ./scripts/buildRuntime.sh -c “BalancerV2SwapAdapter” -s “constructor(address)” -a “0xBA12222222228d8Ba445958a75a0704d566BF2C8”
   ```
2. Add the associated adapter runtime file to `crates/tycho-simulation/src/evm/protocol/vm/assets`. Make sure to name the file according to the protocol name used by Tycho Indexer in the following format: `<Protocol><Version>Adapter.evm.runtime`. For example: `vm:balancer_v2` will be `BalancerV2Adapter.evm.runtime`. Following this naming format is important as we use an automated name resolution for these files.

## Filtering

If your implementation does not support all pools indexed for a protocol, you can create a filter function to handle this. Add your filter to [`filters.rs`](https://github.com/propeller-heads/tycho-indexer/blob/main/crates/tycho-simulation/src/evm/protocol/filters.rs) alongside the existing ones, and add your protocol name to the `EXCHANGES_REQUIRING_FILTER` constant in [`evm/stream.rs`](https://github.com/propeller-heads/tycho-indexer/blob/main/crates/tycho-simulation/src/evm/stream.rs). This warns callers if they stream your protocol without providing the required filter.

## Gas Estimation

The [gas estimator](https://github.com/propeller-heads/tycho-indexer/blob/main/crates/tycho-execution/src/encoding/evm/gas_estimator.rs) builds total execution gas from two components: the simulation-reported swap gas and token-transfer overhead that simulation does not capture. Which overhead applies depends on your protocol's behavior.

### Native Integrations

Your `get_amount_out` implementation must return a gas estimate. Measure only what happens inside the protocol's `swap()` call, including any token transfers that occur during a callback.

After implementing, add your protocol to the relevant constant slices in `gas_estimator.rs`:

* **`PROTOCOLS_CALLBACK`**: The pool pulls tokens inside a callback fired during `swap()`. The simulation captures that transfer, so the estimator adds no separate input-transfer cost.
* **`PROTOCOLS_OPTIMIZABLE_TRANSFER_IN`**: The router might send tokens directly to the pool, skipping the router-to-pool hop. The estimator adds no router-to-pool transfer cost for non-split strategies.
* **`PROTOCOLS_NEEDING_APPROVAL`**: The pool pulls tokens from the router via `approve` + `transferFrom` (ProtocolWillDebit). The simulation includes the `transferFrom` gas, but not the `approve` (25,000 gas); the estimator adds it separately.
* **`PROTOCOLS_OUTPUT_TO_ROUTER`**: The pool sends output to `msg.sender` (the router) instead of to an explicit receiver. The estimator adds an extra forward transfer from the router to the final receiver.

A protocol can appear in more than one list.

### VM Integrations

In your adapter contract's `swap` function, measure gas with `gasleft()` and return it in the `Trade` struct. The measurement must cover only the pool call itself.

Do not include gas for:

* Token transfers (input or output): the Dispatcher handles these via `TransferManager`
* `approve()` calls: also handled by the Dispatcher

Including them would double-count with what the gas estimator adds based on your protocol's category.


# Ethereum: Solidity

## Swap/Exchange Protocol Guide

### Implementing the Protocol

To integrate an EVM exchange protocol:

1. Implement the [`ISwapAdapter.sol`](https://github.com/propeller-heads/tycho-indexer/blob/main/protocols/adapter-integration/evm/src/interfaces/ISwapAdapter.sol) interface.
2. Create a manifest file summarizing the protocol's metadata.

### The Manifest File

The manifest file contains author information and additional static details about the protocol and its testing. Here's a list of all valid keys:

```yaml
yamlCopy# Author information helps us reach out in case of issues
author:
  name: Propellerheads.xyz
  email: alan@propellerheads.xyz

# Protocol Constants
constants:
  # Minimum gas usage for a swap, excluding token transfers
  protocol_gas: 30000
  # Minimum expected capabilities (individual pools may extend these)
  # To learn about Capabilities, see ISwapAdapter.sol)
  capabilities:
    - SellSide
    - BuySide
    - PriceFunction

# Adapter contract (byte)code files
contract: 
  # Contract runtime (deployed) bytecode (required if no source is provided)
  runtime: UniswapV2SwapAdapter.bin
  # Source code (our CI can generate bytecode if you submit this)
  source: UniswapV2SwapAdapter.sol

# Deployment instances for chain-specific bytecode
# Used by the runtime bytecode build script
instances:
  - chain:
      name: mainnet
      id: 1
    # Constructor arguments for building the contract
    arguments:
      - "0x5C69bEe701ef814a2B6a3EDD4B1652CB9cc5aA6f"

# Automatic test cases (useful if getPoolIds and getTokens aren't implemented)
tests:
  instances:
    - pool_id: "0xB4e16d0168e52d35CaCD2c6185b44281Ec28C9Dc"
      sell_token: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2"
      buy_token: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"
      block: 17000000
      chain:
        name: mainnet
        id: 1
```

### Key Functions

#### Price (optional)

Calculates **marginal** **prices** for specified amounts.

{% hint style="info" %}
The **marginal** **price** which is distinct from the executed price: `swap(amount_in) / amount_in`! The marginal price is defined as the price to trade an arbitrarily small (almost zero) amount after the trade of (amount). E.g. the marginal price of a uniswapv2 pool at zero is: `price(0) = reserve0/reserve1`
{% endhint %}

```solidity
function price(
    bytes32 poolId,
    IERC20 sellToken,
    IERC20 buyToken,
    uint256[] memory sellAmounts
) external returns (Fraction[] memory prices);
```

* Return **marginal prices** in buyToken/sellToken units.
* Include all protocol fees (use minimum fee for dynamic fees).
* If you don't implement this function, flag it accordingly in capabilities and make it revert using the `NotImplemented` error.
* While optional, we highly recommend implementing this function. If unavailable, we'll numerically estimate the price function from the swap function.

#### Swap

Simulates token swapping on a given pool.

```solidity
function swap(
    bytes32 poolId,
    IERC20 sellToken,
    IERC20 buyToken,
    OrderSide side,
    uint256 specifiedAmount
) external returns (Trade memory trade);
```

* Execute the swap and change the VM state accordingly.
* Include a gas usage estimate for each amount (use `gasleft()` function).
* Return a `Trade` struct with a `price` attribute containing `price(specifiedAmount)`.
* If the price function isn't supported, return `Fraction(0, 1)` for the price (we'll estimate it numerically).

#### GetLimits

Retrieves token trading limits.

```solidity
function getLimits(bytes32 poolId, address sellToken, address buyToken)
    external
    returns (uint256[] memory limits);
```

* Return the maximum tradeable amount for each token.
* The limit is reached when the change in received amounts is zero or close to zero.
* Overestimate the limit if in doubt.
* Ensure the swap function doesn't error with `LimitExceeded` for amounts below the limit.

#### getCapabilities

Retrieves pool capabilities.

```solidity
function getCapabilities(bytes32 poolId, IERC20 sellToken, IERC20 buyToken)
    external
    returns (Capability[] memory);
```

#### getTokens (optional)

Retrieves tokens for a given pool.

```solidity
function getTokens(bytes32 poolId)
    external
    returns (IERC20[] memory tokens);
```

* We mainly use this for testing, as it's redundant with the required substreams implementation.

#### getPoolIds (optional)

Retrieves a range of pool IDs.

```solidity
function getPoolIds(uint256 offset, uint256 limit)
    external
    returns (bytes32[] memory ids);
```

* We mainly use this for testing. It's okay not to return all available pools here.
* This function helps us test against the substreams implementation.
* If you implement it, it saves us time writing custom tests.


# Execution

To integrate a new protocol into Tycho, you need to implement two key components:

1. **SwapEncoder** (Rust struct) – Translates swap parameters into protocol-specific calldata.
2. **Executor** (Solidity contract) – Processes that calldata to perform the swap on-chain.

See more about our code architecture [here](/tycho/for-dexs/protocol-integration/execution/code-architecture).

## Encoder Interface

Each protocol needs a dedicated encoder that implements the `SwapEncoder` trait:

```rust
fn encode_swap(
    &self,
    swap: Swap,
    encoding_context: EncodingContext,
) -> Result<Vec<u8>, EncodingError>;
```

This function encodes a swap and its relevant context information into calldata that is compatible with the `Executor` contract. The output of the `SwapEncoder` is the input of the `Executor` (see next section). We recommend using packed encoding to save gas. See current implementations [here](https://github.com/propeller-heads/tycho-indexer/tree/main/crates/tycho-execution/src/encoding/evm/swap_encoder/README.md).

For protocol-specific constant addresses, add them to [config/protocol\_specific\_addresses.json](https://github.com/propeller-heads/tycho-indexer/blob/main/crates/tycho-execution/config/protocol_specific_addresses.json).

Once your `SwapEncoder` is implemented:

* Add a placeholder address to [config/executor\_addresses.json](https://github.com/propeller-heads/tycho-indexer/blob/main/crates/tycho-execution/config/executor_addresses.json) and [config/test\_executor\_addresses.json](https://github.com/propeller-heads/tycho-indexer/blob/main/crates/tycho-execution/config/test_executor_addresses.json)
* Register your encoder in [`SwapEncoderRegister`](https://github.com/propeller-heads/tycho-indexer/blob/main/crates/tycho-execution/src/encoding/evm/swap_encoder/swap_encoder_registry.rs) if you want it included as a default protocol

<details>

<summary>Protocols Supporting Consecutive Swap Optimizations</summary>

Some protocols — like Uniswap V4 — use flash accounting to batch consecutive swaps without intermediate token transfers. As described in the [Swap Group](/tycho/for-solvers/execution/encoding#swap-group) section, each `SwapEncoder` still encodes only a **single swap**; the strategy encoder concatenates them into a single executor call.

The first swap in a group may carry extra data that subsequent swaps omit (see the diagram below).

<figure><img src="https://1487321251-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FjrIe0oInIEt65tHqWn2w%2Fuploads%2Fgit-blob-b739bf0e20bee42a2d1e0b9dd8afb05d39b86658%2Fboth.svg?alt=media" alt=""><figcaption><p>Diagram representing swap groups</p></figcaption></figure>

<figure><img src="https://1487321251-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FjrIe0oInIEt65tHqWn2w%2Fuploads%2Fgit-blob-fa76ab93e732727aa273e2efc07d33e2531210f3%2Fencoding%20data%20opt.svg?alt=media" alt=""><figcaption><p>Output of a SwapEncoder for a group swap</p></figcaption></figure>

</details>

## Swap Interface

Every integrated protocol requires its own swap executor contract. This contract must implement the [`IExecutor`](https://github.com/propeller-heads/tycho-indexer/blob/main/crates/tycho-execution/contracts/interfaces/IExecutor.sol) interface. See currently implemented executors [here](https://github.com/propeller-heads/tycho-indexer/tree/main/crates/tycho-execution/contracts/src/executors/README.md). Please also look through our [Contributing Guidelines for Solidity](/tycho/for-dexs/protocol-integration/contributing-guidelines#changing-solidity-code).

The `IExecutor` interface requires three methods:

#### swap

```solidity
function swap(uint256 amountIn, bytes calldata data, address receiver)
    external
    payable;
```

Called by the Dispatcher via `delegatecall`. This function:

* Accepts the input amount (`amountIn`). The input amount is calculated at execution time, not during encoding, to account for possible slippage.
* Processes the swap using the provided calldata (`data`), which is the output of the `SwapEncoder`.
* Sends output tokens to `receiver`.
* Does not return any `amountOut` - for security purposes, this information is automatically detected using balance checks in the `Dispatcher`

**Important:** Executors must not transfer **any** ERC20 tokens. All input and output token transfers are handled by the Dispatcher (via the `TransferManager`). The only exception is native ETH — executors that interact with protocols requiring ETH as `msg.value` (e.g., Fluid, Rocketpool) handle this themselves and declare `TransferNativeInExecutor` as their transfer type.

#### getTransferData

```solidity
function getTransferData(bytes calldata data)
    external
    view
    returns (
        TransferManager.TransferType transferType,
        address receiver,
        address tokenIn,
        address tokenOut,
        bool outputToRouter
    );
```

Called by the Dispatcher via `staticcall` before each swap to determine how input tokens should be transferred. The executor returns:

* `transferType`: How the protocol expects to receive tokens (see [Token Transfers](#token-transfers)).
* `receiver`: Where tokens should be sent (typically the pool address or the router).
* `tokenIn`: The input token address. For native ETH, this must be `0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE` (the `ETH_ADDRESS` constant), not `address(0)`.
* `tokenOut`: The output token address. Same rule applies for native ETH.
* `outputToRouter`: Whether the protocol automatically sends the output token back to the TychoRouterV3. The Dispatcher uses this to decide whether it needs to transfer the token to the intended receiver.

`transferType`, `receiver` and `outputToRouter` must be **hardcoded** per-executor based on the protocol's requirements — they are not encodable in calldata.

#### fundsExpectedAddress

```solidity
function fundsExpectedAddress(bytes calldata data)
    external
    returns (address receiver);
```

Used during [sequential swaps](/tycho/about/concepts#sequential) to determine where the **previous** swap should send its output tokens. For example, in a route WBTC → USDC → DAI, before executing the first swap, the Dispatcher calls `fundsExpectedAddress` on the second executor to decide where to send USDC.

* Return the pool address if the protocol accepts direct transfers (e.g., Uniswap V2 pools).
* Return `msg.sender` (the router) if the protocol expects tokens in the router (e.g., callback-based protocols).

### Callbacks

Some protocols require a callback during swap execution (e.g., Uniswap V3, Uniswap V4, Balancer V3). In these cases, the executor contract must also implement [`ICallback`](https://github.com/propeller-heads/tycho-indexer/blob/main/crates/tycho-execution/contracts/interfaces/ICallback.sol).

**Required Methods**

```solidity
function handleCallback(
    bytes calldata data
) external returns (bytes memory result);

function verifyCallback(bytes calldata data) external view;

function getCallbackTransferData(
    bytes calldata data,
    address tokenIn,
    address caller
)
    external
    view
    returns (TransferManager.TransferType transferType, address receiver);
```

* `handleCallback`: The main entry point for handling callbacks.
* `verifyCallback`: Should be called within `handleCallback` to ensure that the `msg.sender` is a valid pool from the expected protocol.
* `getCallbackTransferData`: Called by the Dispatcher during the callback to determine how tokens should be transferred. Like `getTransferData`, the transfer type must be hardcoded — the Dispatcher handles the actual transfer based on the returned values. The Dispatcher supplies `tokenIn` from its own transient storage (recorded during `getTransferData`) rather than trusting the callback data, so a protocol cannot inject a different token. `caller` is the `msg.sender` seen in the router's `fallback()`, which lets the executor validate the calling pool.

**Callback Flow**

When a protocol initiates a callback during swap execution, it flows through the `TychoRouterV3`'s `fallback()` method, which acts as the entry point for all callback requests. The router's fallback function delegates the call to the Dispatcher, which:

1. Calls `getCallbackTransferData` on the executor to determine transfer requirements.
2. Performs the token transfer via the `TransferManager` (the executor does not transfer tokens itself).
3. Calls `handleCallback` on the executor to complete the swap interaction.

The callback data passed through this flow should include the function selector and all necessary information for the executor to complete the swap operation, such as token addresses, amounts, and any protocol-specific parameters required by the pool contract.

## Token Transfers

**Executors do not handle any token transfers**. All ERC20 token transfers are orchestrated by the Dispatcher via the [`TransferManager`](https://github.com/propeller-heads/tycho-indexer/blob/main/crates/tycho-execution/contracts/src/TransferManager.sol). The Dispatcher calls `getTransferData` (or `getCallbackTransferData` during callbacks) on the executor to learn *how* the protocol expects to receive tokens, and then performs the transfer itself.

This design reduces the attack surface — a malicious or buggy executor cannot misroute user funds because it never touches the input token directly.

#### TransferType

Each executor must return a hardcoded `TransferManager.TransferType` from `getTransferData` (and `getCallbackTransferData` for callback executors). The available types are:

<table><thead><tr><th width="210">Transfer Type</th><th width="490">Description</th></tr></thead><tbody><tr><td><code>Transfer</code></td><td>The Dispatcher transfers tokens to the pool (or router) before calling <code>swap</code>. Used by protocols that expect tokens to be present in the pool before the swap call (e.g., Uniswap V2).</td></tr><tr><td><code>ProtocolWillDebit</code></td><td>The protocol pulls tokens from the router via an approval. The Dispatcher approves the protocol to spend the required amount. Used by protocols like Curve and Balancer V2.</td></tr><tr><td><code>TransferNativeInExecutor</code></td><td>The executor sends native ETH as <code>msg.value</code> during the swap. The Dispatcher only performs accounting — no ERC-20 transfer occurs. Used by protocols like Fluid and Rocketpool.</td></tr><tr><td><code>None</code></td><td>No transfer is needed at this point. Typically returned by <code>getTransferData</code> for callback-based protocols where the transfer happens inside the callback instead.</td></tr></tbody></table>

**The only case where an executor handles a token transfer is native ETH** (`TransferNativeInExecutor`). For all ERC-20 tokens, the Dispatcher is solely responsible for transfers.

#### How the Dispatcher Resolves Transfers

Before each swap, the Dispatcher:

1. Calls `getTransferData` on the executor to get the `TransferType`, `receiver`, token addresses, and whether the protocol sends out tokens back to the router automatically.
2. Determines the transfer strategy based on the swap context (first swap vs. subsequent, split swap, vault-funded, etc.).
3. Performs the input token transfer via the `TransferManager`.

After each swap, the Dispatcher:

1. Performs a balance check to determine the token output amount of the swap
2. If `outputToRouter` is true, forwards output tokens to swap receiver

For sequential swaps, the Dispatcher also calls `fundsExpectedAddress` on the *next* executor to decide where the current swap should send its output tokens — either directly to the next pool or back to the router.

The transfer behavior is fully determined by the values your executor returns from `getTransferData` and `fundsExpectedAddress`.

### Native Token Address Handling

Tycho uses `address(0)` to represent native tokens during indexing and simulation, but uses `0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE` (`ETH_ADDRESS`) consistently within the router and executor calldata. The boundary between these two representations lives in the **swap encoder**.

#### SwapEncoder: translate `address(0)` → `ETH_ADDRESS`

In your `SwapEncoder`, if you encode token addresses into the calldata, convert `address(0)` to `ETH_ADDRESS` (`0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE`). A helper is available:

```rust
use crate::encoding::evm::utils::native_to_router_eth;

let token_in = native_to_router_eth(bytes_to_address(&swap.token_in().address)?);
```

#### Executor `swap`: translate `ETH_ADDRESS` → protocol address

If your protocol uses `address(0)` (e.g., UniswapV4, Ekubo) or another sentinel for native ETH in its pool keys or function calls, translate `ETH_ADDRESS` back to the protocol's expected address inside `swap()`, right before interacting with the protocol.

## Fee Tokens

Balance checks before and after token transfers mean fee-on-transfer tokens and rebasing tokens work on most protocols. The exception is Uniswap V3-like protocols, which require declaring the exact input amount upfront but only transfer it inside a callback.

## Security Requirements

TychoRouterV3 calls executors via `delegatecall`, so executor code runs within TychoRouterV3's context — it can freely transfer the router's assets and write to the router's storage, including users' vault balances. Follow this checklist when building or reviewing an executor.

{% hint style="danger" %}
**Executors run with TychoRouterV3's full privileges.** A bug or malicious executor can steal all router assets.
{% endhint %}

* **Never call `ERC20.transfer`, `ERC20.transferFrom`, or `Permit2.transferFrom` directly.** Communicate transfer intent through `getTransferData` and `getCallbackTransferData` instead — TychoRouterV3 performs the actual transfers with its own safeguards. The only exception is for native ETH transfers: this transfers must be handled inside the Executor and have a `transferType` of `TransferNativeInExecutor`.
* **Never do ERC20 token approvals**. These are all handled by the TychoRouterV3.
* **Never assign to a state variable** or perform any operation that writes to TychoRouterV3's storage.
* **Do not execute `delegatecall`.** If a protocol makes it unavoidable, ensure the caller cannot control the `delegatecall` target — attacker-controlled targets enable arbitrary code execution within TychoRouterV3's context.
* **Avoid trusting data sent via callback.** If necessary, call `verifyCallback` within `handleCallback` to confirm `msg.sender` is a valid pool from the expected protocol.
* **`handleCallback`'s `data` argument** contains raw ABI-encoded calldata that the executor must decode manually.
* **`handleCallback`'s return value** must be raw ABI-encoded return data that the executor encodes manually.

## Security Model

Tycho maintains a Rust [security model](https://github.com/propeller-heads/tycho-indexer/tree/main/crates/tycho-execution/model/README.md) of TychoRouterV3 that simulates many swap-parameter combinations to find inputs that let a caller drain the router's assets. The model mirrors the router's Solidity logic and reports suspicious outcomes. During the V3 security assessment it surfaced several critical vulnerabilities, all of which the team fixed before launch. Adding new executors keeps this coverage up to date.

The model only covers executors that give the caller control over the called pool contract — for example, executors where the caller supplies the pool address. These executors present the highest risk and are the easiest to model. If your executor falls into this category, add it to the model so the simulation covers it.

To add your executor, edit [`model/src/model/executors.rs`](https://github.com/propeller-heads/tycho-indexer/blob/main/crates/tycho-execution/model/src/model/executors.rs):

1. Add a variant to the `Executor` enum and to the `Executor::VARIANTS` array.
2. Implement the executor's behavior in the `get_transfer_data`, `swap`, and `funds_expected_address` match arms, mirroring your Solidity executor. For callback-based protocols, also implement `get_callback_transfer_data` and `handle_callback`.

Run the model with `cargo run --release` from the `model` crate (release mode is required — it is very slow otherwise). Run `cargo doc --open` for the full model documentation.

## Testing

Each new integration must be thoroughly tested in both Rust and Solidity. This includes:

* Unit tests for the `SwapEncoder` in Rust
* Unit tests for the `Executor` in Solidity
* Two key **integration tests** to verify the full swap flow: `SwapEncoder` to `Executor` integration test and a full TychoRouterV3 integration test

#### 1. SwapEncoder ↔ Executor Integration Test

Verify that the calldata generated by the `SwapEncoder` is accepted by the corresponding `Executor`.

Use the helper functions:

* `write_calldata_to_file()` in the encoding module (Rust)
* `loadCallDataFromFile()` in the execution module (Solidity)

These helpers save and load the calldata to/from `calldata.txt`.

#### 2. Full TychoRouterV3 Integration Test

* In `tests/protocol_integration_tests.rs`, write a Rust test that encodes a single swap and saves the calldata using `write_calldata_to_file()`.
* In `TychoRouterTestSetup`, deploy your new executor and add it to executors list in `deployExecutors`.
* Run the setup to retrieve your executor’s deployed address and add it to [config/test\_executor\_addresses.json](https://github.com/propeller-heads/tycho-indexer/blob/main/crates/tycho-execution/config/test_executor_addresses.json).
* Create a new Solidity test contract that inherits from `TychoRouterTestSetup`. For example:

```solidity
 contract TychoRouterForYouProtocolTest is TychoRouterTestSetup {
    function getForkBlock() public pure override returns (uint256) {
        return 22644371; // Use a block that fits your test scenario
    }

    function testSingleYourProtocolIntegration() public {
        ...
    }
}
```

These tests ensure your integration works end-to-end within Tycho’s architecture.

## Deploying and Whitelisting

Once your implementation is approved:

1. **Declare the executor's deployment** by adding its contract name and constructor arguments to [`config/executor_deployments.json`](https://github.com/propeller-heads/tycho-indexer/blob/main/crates/tycho-execution/config/executor_deployments.json) (keyed by chain and protocol) and listing its protocol in the `deploy_protocols` map in `deploy-executors.js`. The deploy script and the SDK test-fixture generation both read the constructor arguments from this config.
2. **Deploy the executor contract** on the appropriate network (more [here](https://github.com/propeller-heads/tycho-indexer/blob/main/crates/tycho-execution/contracts/scripts/README.md)).
3. **Contact us** to whitelist the new executor address on our main router contract.
4. **Update the configuration** by adding the new executor address to `executor_addresses.json` and register the `SwapEncoder` within the `SwapEncoderBuilder` .

By following these steps, your protocol will be fully integrated with Tycho.


# Code Architecture

Tycho Execution offers an encoding tool (a Rust crate for generating swap calldata) and execution components (Solidity contracts). This is how everything works together.

The following diagram summarizes the code architecture:

<figure><img src="https://1487321251-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FjrIe0oInIEt65tHqWn2w%2Fuploads%2FKhs751bsBnH7oKVMFpmF%2Fimage.png?alt=media&amp;token=ac5c9fdc-633a-452a-afbd-e25cd86f0c26" alt=""><figcaption></figcaption></figure>

### Encoding

The `TychoRouterEncoder` validates solutions and produces a list of transactions to execute against the `TychoRouterV3`.

The `TychoRouterEncoder` chooses a strategy encoder automatically based on the solution (see more about strategies [here](/tycho/about/concepts#strategy)).

Internally, all encoders choose the appropriate `SwapEncoder`(s) to encode the individual swaps, which depend on the protocols used in the solution.

### Execution

The `TychoRouterV3` calls one or more `Executor`s (corresponding with the output of the `SwapEncoder`s) to interact with the correct protocol and perform each swap of the solution. The `TychoRouterV3` verifies that the user receives a minimum amount of the output token.


# Testing

We provide a comprehensive testing suite for the whole Tycho stack. The suite facilitates end-to-end testing and ensures your protocol integration behaves as expected. For unit tests, please use standard [Rust unit testing practices](https://doc.rust-lang.org/book/ch11-01-writing-tests.html).

{% hint style="info" %}
Find the suite in [`protocols/testing`](https://github.com/propeller-heads/tycho-indexer/tree/main/protocols/testing/README.md).
{% endhint %}

## What does the suite test?

There are two test modes:

* **range** — indexes and validates test cases defined in `integration_test.tycho.yaml` for specific block ranges.
* **full** — indexes and validates the entire protocol history from creation to the latest block, without comparing specific component information.

Here's what the testing suite does:

1. Runs [Tycho Indexer](https://github.com/propeller-heads/tycho-indexer) with your Substreams implementation for a specific block range. If running on the **range** test mode, it also verifies that the components' state matches the expected states specified by the testing YAML file. This confirms that your Substreams package is indexable and that it outputs what you expect.
2. Retrieves swap quotes using [Tycho Simulation](https://github.com/propeller-heads/tycho-indexer/tree/main/crates/tycho-simulation/README.md). This verifies that all necessary data for simulation is indexed and, for [VM implementations](/tycho/about/concepts#virtual-machine-vm-vs-native-custom), that the provided `SwapAdapter` contract works. It is important to know that the simulation engine runs entirely off-chain and only accesses the data and contracts you index (token contracts are mocked and don't need to be indexed)
3. Encodes and simulates transactions using [Tycho Execution](https://github.com/propeller-heads/tycho-indexer/tree/main/crates/tycho-execution/README.md) against an RPC on an historical block. This ensures that your protocol swaps can be executed on chain and that the indexed data and quotes match onchain state and logic.

## How to run

### Prerequisites

#### Archive node

You need an EVM **Archive** node to fetch the state from a previous block. If you index only with Substreams, as in Tycho's production mode, you must sync blocks since the protocol's deployment date, which can take a long time. The archive node skips this requirement by fetching all the required account's storage slots on the block you specify in the testing `yaml` file.

The node also needs to support the [debug\_storageRangeAt](https://www.quicknode.com/docs/ethereum/debug_storageRangeAt) method, which is required for our Token Quality Analysis.

As of July 2026, Erigon is the only major client supporting debug\_storageRangeAt. The following API providers support archive nodes with debug\_storageRangeAt:

* [Chainnodes](https://www.chainnodes.org//) (free account works)
* [Tatum](https://tatum.io/) (need any paid account for batch requests used by integration testing)
* [Chainstack](https://chainstack.com/) (only with a $2700/mo dedicated archive node)

### Test Configuration

#### Range Mode

Range mode tests specific block intervals to verify that your Substreams implementation correctly indexes and outputs expected component states. Please make sure that this block range is as small as possible so that the test runs quickly. The purpose of this test is to validate the logic on a few blocks only; for longer tests please see [full mode](#full-mode) test.

#### Configuration

Create an [`integration_test.tycho.yaml`](https://github.com/propeller-heads/tycho-indexer/blob/main/protocols/substreams/ethereum-template-factory/integration_test.tycho.yaml) file in your Substreams directory with the following:

* Target Substreams config file
* `SwapAdapter` and construction arguments (for VM integrations)
* [Protocol system](/tycho/about/concepts#protocolsystem) identifier
* Expected protocol types
* Test cases to execute

#### How It Works

Each test validates your integration across the specified block range:

1. **Index blocks**: Indexes all blocks between `start-block` and `stop-block`
2. **Verify state**: Confirms the indexed state matches expected component creation
3. **Simulate swap**: Runs `get_amount_out` simulation (uses the provided `SwapAdapter` for VM integrations)
4. **Execute swap**: Encodes a single swap and simulates its execution
5. **Validate consistency**: Verifies that execution output matches simulation output

This ensures your indexing captures the correct protocol state and that simulation and execution remain consistent.

#### Full Mode

Full mode validates the complete protocol lifecycle—from indexing to live streaming—ensuring your integration works end-to-end in a production-like environment.

#### How It Works

**1. Initial Indexing**

The test indexes all blocks from `start-block` to the current block. Depending on the block range, this may take significant time.

**Tip:** Use the `--reuse-last-sync` flag to skip re-indexing on subsequent runs. This reuses the existing database state and syncs only new blocks, rather than starting from scratch.

**2. Live Streaming**

Once syncing catches up, the test begins streaming blocks live, simulating a production environment. For each block and each component, it:

1. Simulates `get_amount_out` using the current block state
2. Encodes a single swap and executes it in the current block
3. Verifies that the execution output matches the simulation output

This validates that your indexing, simulation, and execution implementations are consistent and correct.

:warning: If you encounter issues running the full test, please contact us for support.

#### Test Parameters

Here are the test parameters that you need to set:

#### 1. `initialized_accounts`

This is a list of contract addresses that simulation requires, although their creation is not indexed within the test block range. Leave empty if not required.

Importantly, you use this config during **testing only**. Your Substreams package should still properly initialise the accounts listed here. This configuration only eliminates the need to include historical blocks that contain the initialisation events in your test data. This ensures tests are targeted and quick to run.

You can use the `initialized_accounts` config at two levels in the test configuration file:

* [global](https://github.com/propeller-heads/tycho-indexer/blob/main/protocols/substreams/ethereum-template-factory/integration_test.tycho.yaml): accounts listed here are used for all tests in this suite;
* [test level](https://github.com/propeller-heads/tycho-indexer/blob/main/protocols/substreams/ethereum-template-factory/integration_test.tycho.yaml): accounts listed here are scoped to that test only.

#### 2. `expected_components` **(for** range mode)

This is a list of components whose creation you are testing. It includes all component data (tokens, static attributes, etc.). You don't need to include *all* components created within your test block range – only those on which the test should focus.

#### 3. `skip_balance_check`

By default, this should be `false`. Testing verifies the balances reported for the component by comparing them to the on-chain balances of the `Component.id` . This should be `false` if:

1. the `Component.id` does not correlate to a contract address;
2. balances are not stored on the component's contract (i.e. they're stored on a vault).

If this skip is set to `true`, you must comment on why.

#### 4. `skip_simulation`

By default this should be `false` . It should only be `true` temporarily if you want to isolate testing the indexing phase only. If set to `true`, you must comment on why.

{% hint style="danger" %}
**Code changes**

If the protocol you are integrating is not a vm integration, to be able to test simulation, you need to register it in `register_decoder_for_protocol` ([here](https://github.com/propeller-heads/tycho-indexer/blob/main/protocols/testing/src/state_registry.rs)). This is to match your protocol system name with the State that is used in Tycho Simulation.
{% endhint %}

#### 5. `skip_execution`

By default this should be `false` . It should only be `true` temporarily if you want to isolate testing the indexing and simulation phases only. If set to `true`, you must comment on why.

To be able to test execution, you need to provide the executor's runtime bytecode file.

1. Declare your executor's contract name and constructor arguments in [`crates/tycho-execution/config/executor_deployments.json`](https://github.com/propeller-heads/tycho-indexer/blob/main/crates/tycho-execution/config/executor_deployments.json), keyed by chain and protocol. This file is the single source of truth for executor constructor arguments and later the deployment script reads the same entries.
2. Export the runtime bytecode with the helper script in [crates/tycho-execution/contracts/scripts/export-runtime-bytecode.js](https://github.com/propeller-heads/tycho-indexer/blob/main/crates/tycho-execution/contracts/scripts/export-runtime-bytecode.js) (see the [README](https://github.com/propeller-heads/tycho-indexer/blob/main/crates/tycho-execution/contracts/scripts/README.md) for instructions on how).
3. Copy `YourExecutor.runtime.json` file to [`protocols/testing/fixtures/`](https://github.com/propeller-heads/tycho-indexer/tree/main/protocols/testing/fixtures/README.md).
4. Import the file in [protocols/testing/src/execution.rs](https://github.com/propeller-heads/tycho-indexer/blob/main/protocols/testing/src/execution.rs) and add the corresponding entry to the `EXECUTOR_MAPPING`.

{% hint style="danger" %}

#### Block Compatibility Requirements

The `TychoRouterV3` requires post-Cancun blocks for execution. Testing must use block numbers after the Cancun upgrade.
{% endhint %}

{% hint style="info" %}
**Testing during development**

Since all crates live in the same monorepo, `protocols/testing/Cargo.toml` already references `tycho-simulation` and `tycho-execution` as local path dependencies. You can iterate directly without changing any `Cargo.toml` — your in-progress changes are picked up automatically.
{% endhint %}

### Running Tests

We offer two approaches for running tests: local run and Docker run.

**Local run** works best when you're actively developing your integration. You can test individual phases (indexing, simulation, execution) in isolation and get faster iteration cycles for debugging. However, you'll need to handle additional setup and prerequisites yourself.

**Docker run** suits CI environments and final validation. You run the complete end-to-end test suite in an encapsulated environment, which eliminates the setup complexity you'd face otherwise. The actual test execution is fast once you have the images built, but every time you change something in your package, you'll need to rebuild the images—and that's the slow part. This approach makes most sense once your package is stable.

Here is how you can run the tests with each approach:

{% tabs %}
{% tab title="Local run" %}
**Prerequisites:**

Before continuing, ensure the following tools and libraries are installed on your system:

* [Docker](https://www.docker.com/): Containerization platform for running applications in isolated environments.
* [Git](https://git-scm.com/): Version control tool
* [Rust](https://www.rust-lang.org/): Programming language and toolchain
* [GCC](https://gcc.gnu.org/): GNU Compiler Collection
* [libpq](https://www.postgresql.org/docs/9.5/libpq.html): PostgreSQL client library
* [OpenSSL (libssl)](https://github.com/openssl/openssl): OpenSSL development library
* [pkg-config](https://www.freedesktop.org/wiki/Software/pkg-config/): Helper tool for managing compiler flags
* [Substreams CLI](https://docs.substreams.dev/how-to-guides/installing-the-cli): Indexing tool that uses Rust modules to process blockchain data.
* [Tycho Indexer](https://github.com/propeller-heads/tycho-indexer): The testing module runs a minified version of Tycho Indexer. You need to ensure that the latest version is correctly setup in your PATH and if it isn't you need to [(re)install Tycho.](#installing-or-updating-the-tycho-indexer-version-optional) Run the following command on your terminal to check the version:\\

  <pre class="language-bash"><code class="lang-bash">> tycho-indexer --version
  <strong>tycho-indexer 0.88.0 # should match the latest version published on GitHub
  </strong></code></pre>

**Step 1: Export Environment Variables**

* **RPC\_URL:** The URL for the Ethereum RPC endpoint. This fetches the storage data.
* **SUBSTREAMS\_API\_TOKEN:** The JWT token for accessing Substreams services. This token is necessary for authentication. Please refer to the [Substreams Authentication](https://docs.substreams.dev/reference-material/substreams-cli/authentication) guide to set up and validate your token.
* **RUST\_LOG**: Defines the log level for test output. For enhanced debugging:
  * **Indexer**: Run the testing module with Tycho indexer logs enabled: `RUST_LOG=tycho_client=info,tycho_indexer=info,error`
  * **Simulation**: Set the Tycho simulation module to debug level: `RUST_LOG=tycho_simulation=debug,info`
  * **Execution traces**: Set the Tycho testing module to debug level: `RUST_LOG=tycho_test=debug,info`

```bash
export RPC_URL="https://ethereum-mainnet.core.chainstack.com/123123123123"
export SUBSTREAMS_API_TOKEN=eyJhbGci...
export RUST_LOG=protocol_testing=info,tycho_client=info,tycho_indexer=error,error
```

**Step 2: Run a local Postgres test database using docker-compose.**

In `protocols/testing`, run:

```bash
docker compose -f ./docker-compose.yaml up -d db
```

**Step 3: Run tests**

In `protocols/testing`, run:

```bash
cargo run -- range/full --package <package-name>
```

Select `range` or `full` depending on your test mode. The test runner compiles the Substreams package's wasm file for you before it packs the `.spkg`, so you do not need to build it yourself.

{% hint style="info" %}
**Building the wasm yourself**

Driving a package directly with `substreams run` or `substreams gui` still needs a compiled binary — see the [implementation guide](/tycho/for-dexs/protocol-integration/indexing/2.-implementation):

```bash
cd protocols/substreams/<package-name>
cargo build --release --target wasm32-unknown-unknown
```

{% endhint %}

These are the optional arguments:

```bash
Options:
# Range tests
--package <PACKAGE>         # Name of the package to test
--match-test <MATCH_TEST>   # Run only tests matching name
--db-url <DB_URL>           # Database URL (default: postgres://postgres:mypassword@localhost:5431/tycho_indexer_0)
--rpc-url                   # RPC endpoint with trace support (required)
--chain                     # Chain to run the tests on (defaults to Ethereum)

# Full tests
--initial-block    # Start block (default: the lowest initialBlock in the substreams config)

# Debugging
--vm-simulation-traces    # Enable VM simulation traces
```

**Complete example**

If you want to run the range tests for `ethereum-balancer-v2`, use the following:

```bash
# Setup Environment Variables
export RPC_URL="https://ethereum-mainnet.core.chainstack.com/123123123123"
export SUBSTREAMS_API_TOKEN=eyJhbGci...
export RUST_LOG=info,protocol_testing=info,tycho_client=error

# Run Postgres DB using Docker compose
cd protocols/testing
docker compose -f ./docker-compose.yaml up -d db

# Run test
cargo run -- range --package ethereum-balancer-v2 
```

{% endtab %}

{% tab title="Docker run" %}
**Prerequisites:**

Before continuing, ensure the following tools and libraries are installed on your system:

* [Docker](https://www.docker.com/): Containerization platform for running applications in isolated environments.

**Step 1: Export Environment Variables**

* **RPC\_URL:** The URL for the Ethereum RPC endpoint. This fetches the storage data.
* **SUBSTREAMS\_API\_TOKEN:** The JWT token for accessing Substreams services. This token is necessary for authentication. Please refer to the [Substreams Authentication](https://docs.substreams.dev/reference-material/substreams-cli/authentication) guide to set up and validate your token.
* **PROTOCOLS** to test, separated by space and with optional filter.

```bash
export RPC_URL="https://ethereum-mainnet.core.chainstack.com/123123123123"
export SUBSTREAMS_API_TOKEN=eyJhbGci...
export PROTOCOLS="ethereum-balancer-v2=weighted_legacy_creation ethereum-ekubo-v2"
```

**Step 2: Build images**

Build the image at the repository root path with:

```bash
docker buildx build -f protocols/testing/run.Dockerfile -t protocol-testing-test-runner:latest --load .
```

**Step 3: Run tests**

In `protocols/testing`, run:

```bash
docker compose up -d && docker compose logs test-runner --follow
```

**Complete example**

If you want to run tests for `ethereum-balancer-v2`, use the following:

```bash
# Setup Environment Variables
export RPC_URL="https://ethereum-mainnet.core.chainstack.com/123123123123"
export SUBSTREAMS_API_TOKEN=eyJhbGci...
export PROTOCOLS="ethereum-balancer-v2"

# Build image
docker buildx build -f protocols/testing/run.Dockerfile -t protocol-testing-test-runner:latest --load .

# Run test
cd protocols/testing/
docker compose up -d && docker compose logs test-runner --follow
```

Note that only `range` tests are supported with Docker.
{% endtab %}
{% endtabs %}

### **Installing or updating the Tycho Indexer version (Optional)**

{% tabs %}
{% tab title="Build locally (recommended)" %}
If you're running on a **MacOS** (either Apple Silicon or Intel) - or any architecture that is not supported by pre-built releases, you need to compile the Tycho Indexer:

**Step 1: Clone the Tycho monorepo**

```bash
git clone git@github.com:propeller-heads/tycho.git
cd tycho
```

**Step 2: Build the binary in release mode**

```bash
cargo build --release --bin tycho-indexer
```

**Step 3: Link the binary to a directory in your system's PATH:**

```bash
sudo ln -s $(pwd)/target/release/tycho-indexer /usr/local/bin/tycho-indexer
```

**NOTE**: This command requires `/usr/local/bin` to be included in the system's `PATH.` While this is typically the case, there may be exceptions.

If `/usr/local/bin` is not in your `PATH`, you can either:

1. Add it to your `PATH` by exporting it:

   ```bash
   export PATH="/usr/local/bin:$PATH"
   ```
2. Or create a symlink in any of the following directories (if they are in your `PATH`):

```bash
/bin
/sbin
/usr/bin
/usr/sbin
/usr/local/bin
/usr/local/sbin
```

**Step 4: Verify Installation**

```bash
> tycho-indexer --version
tycho-indexer 0.88.0 # should match the latest version published on GitHub
```

{% endtab %}

{% tab title="Pre-built release (Linux AMD only)" %}
We provide a binary compiled for Linux x86/x64 architecture on our GitHub [releases](https://github.com/propeller-heads/tycho-indexer/releases) page.

{% hint style="warning" %}
This method will only work if you are running on a Linux with an x86/x64 architecture
{% endhint %}

**Step 1: Download the pre-built binary**

Navigate to the [Tycho Indexer Releases](https://github.com/propeller-heads/tycho-indexer/releases) page, locate the latest version (e.g.: `0.88.0)` and download the `tycho-indexer-x86_64-unknown-linux-gnu-{version}.tar.gz` file.

**Step 2: Extract the binary from the tar.gz**

Open a terminal and navigate to the directory where the file was downloaded. Run the following command to extract the contents:

<pre class="language-bash"><code class="lang-bash"><strong>tar -xvzf tycho-indexer-x86_64-unknown-linux-gnu-{version}.tar.gz
</strong></code></pre>

**Step 3: Link the binary to a directory in your system's PATH:**

```bash
// Ensure the binary is executable:
sudo chmod +x tycho-indexer
// Create symlink
sudo ln -s $(pwd)/tycho-indexer /usr/local/bin/tycho-indexer
```

**NOTE**: This command requires `/usr/local/bin` to be included in the system's `PATH.` While this is typically the case, there may be exceptions.

If `/usr/local/bin` is not in your `PATH`, you can either:

1. Add it to your `PATH` by exporting it:

   ```bash
   export PATH="/usr/local/bin:$PATH"
   ```
2. Or create a symlink in any of the following directories (if they are in your `PATH`):

```bash
/bin
/sbin
/usr/bin
/usr/sbin
/usr/local/bin
/usr/local/sbin
```

**Step 4: Verify Installation**

```bash
> tycho-indexer --version
tycho-indexer 0.88.0 # should match the latest version published on GitHub
```

{% endtab %}
{% endtabs %}

## Troubleshooting

### Slow tests

An integration test should take a maximum 5–10 minutes. If the tests take longer, here are key things you can explore:

1. Ensure you have **no infinite loops** within your code.
2. Ensure you're using a **small block range** for your test, ideally below 1,000 blocks. The blocks in your test only need to cover the creation of the component you are testing. Optionally, they can extend to blocks with changes for the component you want the test to cover. To help limit the test block range, you could explore the [initialized\_accounts](#id-2.-initialized_accounts) config.
3. Ensure you are **not indexing tokens**. Token contracts use a lot of storage, so fetching their historical data is slow. Instead, they are mocked on the simulation engine and don't have to be explicitly indexed. Make an exception if they have unique behavior, like acting as both a token and a pool, or if they are rebasing tokens that provide a `getRate`method.

Note: Substreams uses cache to improve the speed of subsequent runs of the same module. A test's first run is always slower than subsequent runs, unless you change the Substreams module's code.

### Account not initialised

There are two main causes for this error:

1. Your Substreams package is not indexing a contract that is necessary for simulations.
2. Your test begins at a block that is later than the block on which the contract was created. To fix this, add the missing contract to the [initialized\_accounts](#id-2.-initialized_accounts) test config.

## Dev Cluster Tests

After your protocol is moved to our dev environment, it will be subject to constant indexing, simulation, and execution testing via a constant running pod in our cluster. If we find problems in any of these areas, we may reach out to you for help debugging.


# Request for Quote Protocols

To add support for a new RFQ provider in Tycho, you’ll need to implement a client, a state, and the logic to encode and execute trades.

The state, encoding, and execution logic for RFQs follow the same structure as on-chain protocol integrations. See our [simulation](/tycho/for-dexs/protocol-integration/simulation) and [execution](/tycho/for-dexs/protocol-integration/execution) guides for details.

We recommend using the existing Bebop integration as a reference.

### RFQClient

Each RFQ protocol must implement the `RFQClient` trait:

```rust
#[async_trait]
pub trait RFQClient: Send + Sync {
    fn stream(
        &self,
    ) -> BoxStream<'static, Result<(String, StateSyncMessage<TimestampHeader>), RFQError>>;

    async fn request_binding_quote(
        &self,
        params: &GetAmountOutParams,
    ) -> Result<SignedQuote, RFQError>;
}
```

Responsibilities:

* **stream**: Connects to the RFQ provider and emits real-time indicative price updates.
* **request\_binding\_quote**: Sends an HTTP request to fetch a binding quote for a specific swap.

You’ll also need to provide a builder to configure and construct your client, similar to `BebopClientBuilder`.

### State

Each provider must define a state object that represents a full snapshot of their indicative prices.

This state must implement:

* `ProtocolSim` for simulation
* `TryFromWithBlock` to decode incoming messages into a usable state

Details on how to implement these can be found [here](/tycho/for-dexs/protocol-integration/simulation#native-integration).

### Encoder + Executor

To support execution, implement:

* **Encoder**: Encodes the calldata to execute a swap on the RFQ via the Tycho Router. Be sure to request the binding quote here.
* **Executor**: Executes the swap

For more see [here](/tycho/for-dexs/protocol-integration/execution).

This allows the RFQ to be used in hybrid routes and benefit from Tycho’s execution optimizations.


# Contributing guidelines

## Local Development

### Changing Rust Code

Please make sure that the following commands pass if you have changed the code:

```sh
cargo check --all
cargo test --all --all-features
cargo +nightly fmt -- --check
cargo +nightly clippy --workspace --all-features --all-targets -- -D warnings
```

We are using the stable toolchain for building and testing, but the nightly toolchain for formatting and linting, as it allows us to use the latest features of `rustfmt` and `clippy`.

If you are working in VSCode, we recommend you install the [rust-analyzer](https://rust-analyzer.github.io/) extension, and use the following VSCode user settings:

```json
"editor.formatOnSave": true,
"rust-analyzer.rustfmt.extraArgs": ["+nightly"],
"rust-analyzer.check.overrideCommand": [
"cargo",
"+nightly",
"clippy",
"--workspace",
"--all-features",
"--all-targets",
"--message-format=json"
],
"[rust]": {
"editor.defaultFormatter": "rust-lang.rust-analyzer"
}
```

### Changing Solidity code

#### Setup <a href="#setup" id="setup"></a>

Install foudryup and foundry

```bash
curl -L https://foundry.paradigm.xyz | bash
foundryup
```

#### Executors <a href="#running-tests" id="running-tests"></a>

For security purposes, new Executors must have:

* No ERC20 token transfers
* No `delegatecall`s
* Only perform native ETH transfers if this behaviour is safely reflected in `getTransferData` or `getCallbackTransferData`
* **Selector allowlist for caller-controlled calldata**: If `swap()` forwards caller-supplied calldata to an external contract, validate the first 4 bytes against an explicit allowlist of permitted function selectors before making the call. Without this check, an attacker can supply a selector for an arbitrary function on the settlement contract — for example, one that withdraws the router's balance to an attacker-controlled address.

#### Running tests <a href="#running-tests" id="running-tests"></a>

Run from `crates/tycho-execution/contracts/`:

```bash
export ETH_RPC_URL=<url>
forge test
```

#### Code formatting <a href="#code-formatting" id="code-formatting"></a>

Run from `crates/tycho-execution/contracts/`:

```bash
forge fmt
```

#### Assembly

Please **minimize** use of assembly for security reasons.

#### Contract Analysis

We use [Slither](https://github.com/crytic/slither) to detect any potential vulnerabilities in our contracts.

To run locally, simply install Slither in your conda env and run it inside the contracts directory.

```bash
conda create --name tycho-execution python=3.10
conda activate tycho-execution

pip install slither-analyzer
cd crates/tycho-execution/contracts
slither .
```

## Creating a Pull Request

We use [conventional commits](https://www.conventionalcommits.org/en/v1.0.0/) as our convention for formatting commit messages and PR titles.


