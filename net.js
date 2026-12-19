// Peer-to-peer link between two players. PeerJS' free server only introduces them;
// after that every message goes straight from one to the other.

import { store } from "./store.js";

const PREFIX = "bilardo8-";
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

let library;
function loadPeer() {
  library ??= new Promise((ok, fail) => {
    const s = document.createElement("script");
    s.src = "lib/peerjs.min.js";
    s.onload = () => ok(window.Peer);
    s.onerror = () => { library = undefined; fail(new Error("network")); };
    document.head.append(s);
  });
  return library;
}

export const cleanCode = (text) => {
  const tail = text.includes("#") ? text.slice(text.lastIndexOf("#") + 1) : text;
  return tail.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5);
};

const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (n) => LETTERS[n % LETTERS.length]).join("");

/** Lets a returning player take their own seat back, even after closing the page. Every room gets its own key. */
function seatKey(code) {
  const [room, saved] = (store.get("seat") ?? "").split(":");
  if (room === code && validSeat(saved)) return saved;
  const key = crypto.getRandomValues(new Uint32Array(4)).join("-");
  store.set("seat", `${code}:${key}`);
  return key;
}

const validSeat = (key) => typeof key === "string" && key.length >= 8 && key.length <= 128;

function refuse(conn) {
  if (conn.open) conn.send({ t: "full" });
  setTimeout(() => conn.close(), 500);
}

/** Callbacks in `on`: code(code), open(), message(data), lost(), error(kind). */
export class Link {
  constructor(on) {
    this.on = on;
    this.conn = null;
    this.guestKey = null;
    this.closed = false;
  }

  async host(tries = 5) {
    const Peer = await loadPeer();
    if (this.closed) return;
    const code = newCode();
    const peer = (this.peer = new Peer(PREFIX + code));
    // Once the room exists, losing the introduction server is harmless: an ongoing game does not
    // need it, and "disconnected" below keeps trying. So only the first registration may fail.
    let registered = false;
    peer.on("open", () => {
      if (registered || this.closed) return;
      registered = true;
      this.on.code(code);
    });
    // The seat is taken once a connection really opens, and stays taken while the guest is away.
    // Only drop() frees it.
    peer.on("connection", (conn) => conn.on("open", () => {
      const key = conn.metadata?.seat;
      if (this.closed || !validSeat(key) || (this.guestKey && key !== this.guestKey)) return refuse(conn);
      const old = this.conn;
      this.guestKey = key;
      this.#use(conn);
      if (old) refuse(old);
      this.on.open();
    }));
    peer.on("disconnected", () => setTimeout(() => {
      if (!this.closed && !peer.destroyed && peer.disconnected) peer.reconnect();
    }, 3000));
    peer.on("error", (e) => {
      if (registered || this.closed) return;
      peer.destroy();
      if (e.type === "unavailable-id" && tries > 1) this.host(tries - 1);
      else this.on.error("network");
    });
  }

  async join(code) {
    const Peer = await loadPeer();
    if (this.closed) return;
    this.peer?.destroy();
    const peer = (this.peer = new Peer());
    const fail = (kind) => {
      if (this.closed || this.peer !== peer || this.conn?.open) return;
      clearTimeout(timer);
      this.conn = null;
      peer.destroy();
      this.on.error(kind);
    };
    const timer = setTimeout(() => fail("timeout"), 20000);
    peer.on("open", () => {
      if (this.closed || this.peer !== peer) return;
      const conn = peer.connect(PREFIX + code, { reliable: true, serialization: "json", metadata: { seat: seatKey(code) } });
      this.#use(conn);
      conn.on("open", () => { clearTimeout(timer); if (!this.closed && this.conn === conn) this.on.open(); });
    });
    peer.on("error", (e) => fail(e.type === "peer-unavailable" ? "no-room" : "network"));
  }

  #use(conn) {
    this.conn = conn;
    conn.on("data", (data) => {
      if (!this.closed && this.conn === conn && data && typeof data === "object") this.on.message(data);
    });
    conn.on("close", () => {
      if (this.conn !== conn) return;
      this.conn = null;
      if (!this.closed) this.on.lost();
    });
  }

  send(data) {
    if (this.conn?.open) this.conn.send(data);
  }

  /** Breaks the connection on purpose: the guest comes back and gets the host's game again. */
  restart() {
    this.conn?.close();
  }

  /** Frees the seat without closing the room. */
  drop() {
    const c = this.conn;
    this.conn = this.guestKey = null;
    c?.close();
  }

  close() {
    this.closed = true;
    this.send({ t: "bye" });
    setTimeout(() => this.peer?.destroy(), 300);
  }
}
