import { erc20Abi } from "viem";
import { useSendTransaction, useWriteContract } from "wagmi";
import { aggregatorRouterAbi } from "@/abi/aggregatorRouter";
import { isTrustedBridgeTarget, routerAddressFor } from "@/lib/chains";
import type { BridgeRequest, BridgeResponse } from "@/types/quote";

const NATIVE_SENTINEL = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";

function isNative(address: string): boolean {
  const a = address.toLowerCase();
  return a === NATIVE_SENTINEL || /^0x0+$/.test(a);
}

/**
 * Decide the execution mode for a bridge quote:
 *  - `{ router }` set  => router mode, validated against the frontend's own per-chain deployment.
 *  - `{ router: null, mismatch: false }` => direct mode (no router for this source chain).
 *  - `{ mismatch: true }` => the quote names a router the frontend doesn't recognize; caller blocks.
 */
export function resolveRouter(
  req: BridgeRequest,
  quote: BridgeResponse,
): { router: `0x${string}` | null; mismatch: boolean } {
  if (!quote.router_address) return { router: null, mismatch: false };
  const known = routerAddressFor(req.from_chain_id);
  if (!known || known.toLowerCase() !== quote.router_address.toLowerCase()) {
    return { router: null, mismatch: true };
  }
  return { router: known, mismatch: false };
}

/**
 * Cross-chain bridge execution, in one of two modes decided by the backend quote:
 *
 *  - ROUTER mode (`quote.router_address` set): settle through our AggregatorRouter.executeBridge.
 *    The user approves the ROUTER for `token_in`; the router takes custody, skims the optional
 *    input-side fee, forwards the (on-chain allowlisted) bridge calldata, and refunds any dust. The
 *    destination-chain minOut still comes from the bridge's own calldata — a source-chain contract
 *    can't enforce it — so this adds custody safety + fee, not a destination guarantee.
 *  - DIRECT mode (no router for the source chain): the user signs the bridge provider's tx directly.
 *
 * Guardrails: in both modes the bridge target must be a pinned, recognized bridge contract
 * (`isTrustedBridgeTarget`), and in router mode the router we send to must match the frontend's own
 * per-chain deployment (`routerAddressFor`) — so a tampered quote can't redirect funds.
 */
export function useExecuteBridge() {
  const { sendTransactionAsync, isPending: isSending } = useSendTransaction();
  const { writeContractAsync, isPending: isWriting } = useWriteContract();

  /** The spender the user must approve for `token_in`: the router (router mode) or the bridge (direct).
   *  Returns undefined only when a router-mode quote fails validation (mismatch) — the button blocks. */
  function spenderFor(req: BridgeRequest, quote: BridgeResponse): `0x${string}` | undefined {
    const { router, mismatch } = resolveRouter(req, quote);
    if (mismatch) return undefined;
    return router ?? (quote.allowance_target as `0x${string}`);
  }

  async function approve(req: BridgeRequest, quote: BridgeResponse) {
    const spender = spenderFor(req, quote);
    if (!spender) throw new Error("Unrecognized route — refusing to approve.");
    return writeContractAsync({
      abi: erc20Abi,
      address: req.token_in as `0x${string}`,
      functionName: "approve",
      args: [spender, BigInt(req.amount_in)],
      chainId: req.from_chain_id,
    });
  }

  async function bridge(req: BridgeRequest, quote: BridgeResponse) {
    if (!isTrustedBridgeTarget(quote.target_contract)) {
      throw new Error("Unrecognized bridge contract — refusing to sign.");
    }
    const { router, mismatch } = resolveRouter(req, quote);
    if (mismatch) {
      throw new Error("Quoted router doesn't match the configured router — refusing to sign.");
    }
    const nativeIn = isNative(req.token_in);

    if (router) {
      // Router mode: msg.value is the whole native input (native token) or the forwarded native
      // messaging fee (ERC20 input) — mirrors the contract's native accounting.
      const value = nativeIn ? BigInt(req.amount_in) : BigInt(quote.value);
      const deadline = BigInt(Math.floor(Date.now() / 1000) + req.deadline_seconds);
      return writeContractAsync({
        address: router,
        chainId: req.from_chain_id,
        abi: aggregatorRouterAbi,
        functionName: "executeBridge",
        value,
        args: [
          {
            tokenIn: req.token_in as `0x${string}`,
            amountIn: BigInt(req.amount_in),
            bridgeAmount: BigInt(quote.bridge_amount),
            target: quote.target_contract as `0x${string}`,
            allowanceTarget: quote.allowance_target as `0x${string}`,
            callData: quote.call_data as `0x${string}`,
            value: BigInt(quote.value),
            deadline,
            toChainId: BigInt(req.to_chain_id),
            tokenOut: req.token_out as `0x${string}`,
          },
        ],
      });
    }

    // Direct mode: sign the bridge provider's own tx.
    return sendTransactionAsync({
      to: quote.target_contract as `0x${string}`,
      data: quote.call_data as `0x${string}`,
      value: BigInt(quote.value),
      chainId: req.from_chain_id,
    });
  }

  return {
    approve,
    bridge,
    spenderFor,
    isApproving: isWriting,
    isBridging: isSending || isWriting,
  };
}
