// Reads the Racket realm over ABCI queries and parses the Run() lines.
// SPEC: id|parent|depth|score|builder|x,y,vx,vy|steps|layout|ramps|children
import { bellsFor } from "./bells.js";

export class ChainError extends Error {
  constructor(message, kind, detail) {
    super(message);
    this.kind = kind; // "network" | "realm" | "bad-data"
    this.detail = detail || "";
  }
}

// ---- encoding helpers ----

export function toBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

export function fromBase64(b64) {
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/** Decodes Go-style string escapes inside a double-quoted literal body. */
export function goUnescape(body) {
  const simple = { n: "\n", t: "\t", r: "\r", a: "\x07", b: "\b", f: "\f", v: "\v", "\\": "\\", '"': '"', "'": "'" };
  let out = "";
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c !== "\\") {
      out += c;
      continue;
    }
    const n = body[++i];
    if (n in simple) out += simple[n];
    else if (n === "x") {
      out += String.fromCharCode(parseInt(body.slice(i + 1, i + 3), 16));
      i += 2;
    } else if (n === "u") {
      out += String.fromCodePoint(parseInt(body.slice(i + 1, i + 5), 16));
      i += 4;
    } else if (n === "U") {
      out += String.fromCodePoint(parseInt(body.slice(i + 1, i + 9), 16));
      i += 8;
    } else out += n;
  }
  return out;
}

/** qeval returns `("text" string)`. Returns the text. */
export function parseQevalString(data) {
  const s = data.trim();
  const m = s.match(/^\(\s*"([\s\S]*)"\s+string\s*\)$/);
  if (m) return goUnescape(m[1]);
  const raw = s.match(/^\(\s*`([\s\S]*)`\s+string\s*\)$/);
  if (raw) return raw[1];
  throw new ChainError("The chain answered in a shape this page does not understand.", "bad-data", s.slice(0, 200));
}

export function parseQevalInt(data) {
  const m = data.trim().match(/^\(\s*(-?\d+)\s+int\s*\)$/);
  if (!m) throw new ChainError("The chain answered in a shape this page does not understand.", "bad-data", data.slice(0, 200));
  return Number(m[1]);
}

// ---- Run() lines ----

export function parseRunLine(line) {
  const f = line.split("|");
  if (f.length < 10) throw new ChainError("A room line from the chain was malformed.", "bad-data", line.slice(0, 200));
  const exit = f[5].split(",").map(Number);
  if (exit.length !== 4 || exit.some((n) => !Number.isFinite(n))) {
    throw new ChainError("A room line from the chain was malformed.", "bad-data", line.slice(0, 200));
  }
  return {
    id: Number(f[0]),
    parent: Number(f[1]),
    depth: Number(f[2]),
    score: Number(f[3]),
    builder: f[4],
    exit,
    steps: Number(f[6]),
    layout: Number(f[7]),
    bells: f[8] === "" ? [] : bellsFor(Number(f[1]), Number(f[7])),
    ramps: f[8] === "" ? [] : f[8].split(";").map((p) => p.split(",").map(Number)),
    rampsText: f[8],
    children: f[9] === "" ? [] : f[9].split(",").map(Number),
  };
}

/** Newest first, as the realm returns them. */
export function parseRun(text) {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map(parseRunLine);
}

export function parseStats(text) {
  const [rooms, tip, builders] = text.trim().split("|").map(Number);
  return { rooms, tip, builders };
}

// ---- RPC ----

let reqId = 0;

export async function abciQuery(rpc, expr, { timeoutMs = 12000, signal } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  if (signal) signal.addEventListener("abort", () => ctrl.abort(), { once: true });
  let res;
  try {
    res = await fetch(rpc, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: ++reqId,
        method: "abci_query",
        params: { path: "vm/qeval", data: toBase64(expr), height: "0", prove: false },
      }),
      signal: ctrl.signal,
    });
  } catch (e) {
    const timedOut = ctrl.signal.aborted && !(signal && signal.aborted);
    throw new ChainError(
      timedOut ? "The node did not answer in time." : "Could not reach the node.",
      "network",
      String((e && e.message) || e)
    );
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new ChainError("The node answered with an error (" + res.status + ").", "network", res.statusText);
  let json;
  try {
    json = await res.json();
  } catch {
    throw new ChainError("The node did not answer with JSON.", "network");
  }
  if (json.error) {
    throw new ChainError("The node refused the query.", "realm", json.error.data || json.error.message || "");
  }
  const base = json.result && json.result.response && json.result.response.ResponseBase;
  if (!base) throw new ChainError("The node answered in an unexpected shape.", "bad-data");
  if (base.Error) {
    const detail = typeof base.Error === "object" ? base.Error["@type"] || JSON.stringify(base.Error) : String(base.Error);
    throw new ChainError("The realm could not answer.", "realm", (base.Log || "") + " " + detail);
  }
  if (!base.Data) throw new ChainError("The realm answered with nothing.", "bad-data");
  return fromBase64(base.Data);
}

/** Backend that reads the real chain. Same interface as the demo backend. */
export function rpcBackend(net) {
  const call = (fn) => abciQuery(net.rpc, `${net.realm}.${fn}`);
  return {
    kind: "rpc",
    async run(tip, limit) {
      return parseRun(parseQevalString(await call(`Run(${tip}, ${limit})`)));
    },
    async stats() {
      return parseStats(parseQevalString(await call("Stats()")));
    },
    async check(parent, layout, rampsText) {
      return parseQevalString(await call(`Check(${parent}, ${layout}, "${rampsText.replace(/[^0-9,;]/g, "")}")`));
    },
  };
}

/** Turns a failed realm query into words a visitor can use. */
export function explainChainError(err, net) {
  if (!(err instanceof ChainError)) return { title: "Something went wrong.", body: String(err && err.message ? err.message : err) };
  if (err.kind === "network") {
    return {
      title: `Can't reach ${net.label}.`,
      body: `The node at ${new URL(net.rpc).host} is not answering. This sometimes lasts a few minutes. Nothing on this page is out of date, because nothing was loaded.`,
    };
  }
  if (err.kind === "realm") {
    const d = (err.detail || "").toLowerCase();
    if (d.includes("not found") || d.includes("unknown") || d.includes("does not exist") || d.includes("package")) {
      return {
        title: "Racket isn't on this network yet.",
        body: `No realm was found at ${net.realm}. It may not be deployed here yet.`,
      };
    }
  }
  return { title: "The chain gave an answer this page can't use.", body: err.message };
}
