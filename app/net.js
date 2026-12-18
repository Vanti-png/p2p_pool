// Peer-to-peer link between two players. PeerJS' free server only introduces them;
// after that every message goes straight from one to the other.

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

/** Lets a returning player take their own seat back, even after a page refresh. */
function seatKey() {
  let key = sessionStorage.getItem("seat");
  if (!key) sessionStorage.setItem("seat", (key = crypto.getRandomValues(new Uint32Array(4)).join("-")));
  return key;
}

/** Callbacks in `on`: code(code), open(), message(data), lost(), error(kind). */
export class Link {
  constructor(on) {
    this.on = on;
    this.conn = null;
    this.closed = false;
  }

  async host() {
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
    peer.on("connection", (conn) => {
      const key = conn.metadata?.seat;
      if (this.conn && key !== this.guestKey) {
        conn.on("open", () => { conn.send({ t: "full" }); setTimeout(() => conn.close(), 500); });
      } else {
        const old = this.conn;
        this.guestKey = key;
        this.#use(conn);
        old?.close();
      }
    });
    peer.on("disconnected", () => setTimeout(() => !this.closed && !peer.destroyed && peer.reconnect(), 3000));
    peer.on("error", (e) => {
      if (registered || this.closed) return;
      peer.destroy();
      if (e.type === "unavailable-id") this.host();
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
    peer.on("open", () => this.#use(peer.connect(PREFIX + code, { reliable: true, serialization: "json", metadata: { seat: seatKey() } }), timer));
    peer.on("error", (e) => fail(e.type === "peer-unavailable" ? "no-room" : "network"));
  }

  #use(conn, timer) {
    this.conn = conn;
    conn.on("open", () => { clearTimeout(timer); this.on.open(); });
    conn.on("data", (data) => {
      if (this.conn === conn && data && typeof data === "object") this.on.message(data);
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

  /** Frees the seat without closing the room. */
  drop() {
    const c = this.conn;
    this.conn = null;
    c?.close();
  }

  close() {
    this.closed = true;
    this.send({ t: "bye" });
    setTimeout(() => this.peer?.destroy(), 300);
  }
}
