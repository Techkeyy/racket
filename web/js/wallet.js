// Signing a room with the Adena wallet: AddEstablish, then DoContract with /vm.m_call to Build.
// The wallet object is passed in so the flow can be tested without a real wallet.
import { CONFIG } from "../config.js";

export function gnowebPath(net) {
  return net.realm.replace(/^gno\.land/, "");
}

/** The prefilled gnoweb form, for people without Adena. */
export function gnowebFormUrl(net, parent, layout, rampsText) {
  return `${net.gnoweb}${gnowebPath(net)}$help&func=Build&parent=${encodeURIComponent(parent)}&layout=${layout}&ramps=${encodeURIComponent(rampsText)}`;
}

export function realmUrl(net) {
  return net.gnoweb + gnowebPath(net);
}

/** Turn a chain or wallet message into a plain sentence. */
export function humanizeReason(raw) {
  const text = String(raw || "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  const missed = text.match(/missed bell (\d+)/i);
  if (missed) return `The marble never rings the ${["top", "middle", "bottom"][missed[1] - 1] || "last"} bell.`;
  if (/\bstuck\b/i.test(text)) return "The marble gets stuck in this room.";
  if (/\bescaped\b/i.test(text)) return "The marble flies out of the top of this room.";
  if (/insufficient|not enough|balance/i.test(text)) return "This account doesn't have enough coins to pay the network fee.";
  if (/too short/i.test(text)) return "A ramp is too short.";
  if (/too long/i.test(text)) return "A ramp is too long.";
  const m = text.match(/(?:panic|error|msg)\s*[:=]\s*(.{1,240})/i);
  return (m ? m[1] : text).slice(0, 260);
}

function dig(res) {
  const d = res && res.data;
  const parts = [];
  if (d) {
    if (typeof d.error === "string") parts.push(d.error);
    else if (d.error && typeof d.error === "object") parts.push(d.error.message || d.error.log || JSON.stringify(d.error));
    if (d.log) parts.push(d.log);
    if (d.message) parts.push(d.message);
  }
  if (res && res.message) parts.push(res.message);
  return parts.join(" ");
}

/** Maps any Adena response or thrown error to one of: success, cancelled, failed. */
export function classifyAdena(res) {
  if (res instanceof Error) {
    const msg = res.message || String(res);
    if (/reject|denied|cancel/i.test(msg)) return { status: "cancelled" };
    return { status: "failed", type: "ERROR", reason: humanizeReason(msg) || "The wallet reported an error." };
  }
  if (!res || typeof res !== "object") return { status: "failed", type: "UNKNOWN", reason: "The wallet gave no answer." };
  if (res.status === "success" || res.code === 0) return { status: "success", data: res.data || {} };
  if (res.code === 4000 || /REJECTED/i.test(res.type || "")) return { status: "cancelled" };
  if (res.type === "WALLET_LOCKED" || res.code === 2000) {
    return { status: "failed", type: "WALLET_LOCKED", reason: "Adena is locked. Unlock it, then try again." };
  }
  if (res.type === "NOT_CONNECTED" || res.code === 1000) {
    return { status: "failed", type: "NOT_CONNECTED", reason: "Adena is not connected to this site yet. Try again and approve the connection." };
  }
  if (res.type === "UNRESOLVED_TRANSACTION_EXISTS" || res.code === 1001) {
    return { status: "failed", type: res.type, reason: "Adena already has a request waiting. Finish or close it first." };
  }
  if (res.type === "NETWORK_TIMEOUT") {
    return { status: "failed", type: res.type, reason: "The network did not answer in time. Your room may still have been added, so check the run before trying again." };
  }
  const why = humanizeReason(dig(res));
  return { status: "failed", type: res.type || "FAILED", reason: why || res.message || "The wallet could not send the room." };
}

export const adenaAvailable = () => typeof window !== "undefined" && !!window.adena;

/**
 * Connects, then asks Adena to sign and send Build(parent, layout, ramps).
 * onState gets "connecting" | "approving". Resolves with { status, ... } and never throws.
 */
export async function signBuild({ adena, net, parent, layout, rampsText, onState }) {
  try {
    onState && onState("connecting");
    let est;
    try {
      est = await adena.AddEstablish("Racket");
    } catch (e) {
      est = e;
    }
    const estC = classifyAdena(est);
    const already = est && (est.code === 4001 && /ALREADY_CONNECTED/i.test(est.type || ""));
    if (!already && estC.status !== "success") {
      if (estC.status === "cancelled") return { status: "cancelled" };
      return { ...estC, step: "connect" };
    }
    let acct;
    try {
      acct = await adena.GetAccount();
    } catch (e) {
      return { status: "failed", step: "account", reason: "Could not read your account from Adena." };
    }
    const address = acct && acct.data && acct.data.address;
    if (!address) return { status: "failed", step: "account", reason: "Adena did not share an account. Open Adena, pick an account, and try again." };

    const tx = {
      messages: [
        {
          type: "/vm.m_call",
          value: { caller: address, send: "", pkg_path: net.realm, func: "Build", args: [String(parent), String(layout), rampsText] },
        },
      ],
      memo: "",
      networkInfo: { chainId: net.chainId, rpcUrl: net.rpc },
    };
    onState && onState("approving");
    let res;
    try {
      res = await adena.DoContract(tx);
    } catch (e) {
      res = e;
    }
    let out = classifyAdena(res);
    if (out.status === "failed" && out.type === "UNADDED_NETWORK" && adena.AddNetwork) {
      try {
        await adena.AddNetwork({ chainId: net.chainId, rpcUrl: net.rpc, chainName: net.label });
        res = await adena.DoContract(tx);
        out = classifyAdena(res);
      } catch (e) {
        out = classifyAdena(e);
      }
    }
    return { ...out, address, balance: parseBalance(acct.data.coins) };
  } catch (e) {
    return { status: "failed", reason: humanizeReason(e && e.message) || "Something went wrong talking to Adena." };
  }
}

export function parseBalance(coins) {
  const m = String(coins || "").match(/(\d+)ugnot/);
  return m ? Number(m[1]) : 0;
}

/** Read the account without sending anything. Used to warn about an empty balance. */
export async function peekAccount(adena) {
  try {
    const acct = await adena.GetAccount();
    if (acct && acct.data && acct.data.address) return { address: acct.data.address, balance: parseBalance(acct.data.coins) };
  } catch {
    /* not connected yet */
  }
  return null;
}

export { CONFIG };
