// Every text the player sees, in both languages. {name} style gaps are filled in by t().

import { store } from "./store.js";

export const TEXTS = {
  en: {
    pageInfo: "Send a friend a link and play 8-ball pool.",
    yourName: "Your name:", player: "Player", opponent: "Opponent",
    invited: "You are invited to a room", joinRoom: "Join room", mainMenu: "Main menu",
    withFriend: "Play with a friend", shotTimer: "Shot timer:", off: "Off", sec30: "30 s", sec60: "60 s",
    firstBreak: "Who breaks:", me: "Me", random: "Random", createRoom: "Create room",
    codeLabel: "Room code or link", codeHint: "Code or link",
    withBot: "Play against the bot", easy: "Easy", medium: "Medium", hard: "Hard",
    language: "Language:",
    room: "Room", close: "Close", cancel: "Cancel",
    gameOver: "Game over", rematch: "Rematch", youWin: "You win!", youLose: "You lose",
    chat: "Chat", message: "Message", messageHint: "Type a message", send: "Send",
    sendLink: "Send invite link", noChat: "(The Android app has no chat.)",
    about: "About", developer: "Developer:", sourceCode: "Source code on GitHub", privacy: "Privacy policy",
    support: "Support the developer", supportNote: "Support is optional and unlocks nothing in the game.",
    soundOn: "Sound on", soundOff: "Sound off", quit: "Quit", yes: "Yes", no: "No", ok: "OK",

    solids: "solids", stripes: "stripes",
    foulCue: "the cue ball was pocketed", foulMiss: "no ball was hit", foulWrong: "the wrong ball was hit first",
    foul: "Foul: {why}.", eightFoul: "Foul on the eight ball: {why}.",
    eightEarly: "The eight ball went in too early.", eightIn: "The eight ball is in.",
    myGroup: "You have {group}.", theirGroup: "{name} has {group}.", noGroups: "Groups not decided",
    myTimeout: "You ran out of time.", theirTimeout: "{name} ran out of time.",
    theirTurn: "{name}'s turn.", yourTurn: "Your turn.",
    yourTurnHand: "Your turn. Drag the cue ball to place it anywhere.",
    breakMouse: "Your break. Aim with the mouse, hold the button, pull back and release.",
    breakTouch: "Your break. Drag to aim, then pull the cue back and release.",
    titleTurn: "Your turn",

    makingRoom: "Creating the room…", roomCode: "Room code", waiting: "Waiting for your opponent. Keep this window open.",
    copyLink: "Copy invite link", copyCode: "Copy code", copied: "Copied", copyFailed: "Could not copy. Send it yourself: {text}",
    connecting: "Connecting…", codeLength: "The code must be 5 characters.",
    connectionError: "Connection error",
    noRoom: "There is no open room with this code. Check the code; the host's game must be open.",
    timeout: "Could not connect to your opponent. One of you could try another network, such as a phone hotspot.",
    network: "Could not reach the connection server. Check your internet and try again.",
    full: "This room already has two players.",
    opponentLost: "Your opponent lost the connection. They can return with the same code.",
    retrying: "Connection lost, reconnecting…",
    stillRetrying: "Still cannot reach your opponent. Trying again; you can quit if you do not want to wait.",
    back: "{name} is back.", left: "{name} left. They can return with the same code ({code}).",
    hostLeft: "{name} closed the room.",
    wantsRematch: "{name} wants a rematch.", waitingRematch: "Waiting for opponent…",
    notSent: "Not sent: no connection to your opponent. Try again when they are back.",
    quitQuestion: "The game is not over. Quit anyway?",
  },
  tr: {
    pageInfo: "Arkadaşına link at, 8 top oynayın.",
    yourName: "Adın:", player: "Oyuncu", opponent: "Rakip",
    invited: "Bir odaya davet edildin", joinRoom: "Odaya gir", mainMenu: "Ana menü",
    withFriend: "Arkadaşınla oyna", shotTimer: "Atış süresi:", off: "Kapalı", sec30: "30 sn", sec60: "60 sn",
    firstBreak: "İlk vuruş:", me: "Ben", random: "Rastgele", createRoom: "Oda kur",
    codeLabel: "Oda kodu veya link", codeHint: "Kod veya link",
    withBot: "Bota karşı oyna", easy: "Kolay", medium: "Orta", hard: "Zor",
    language: "Dil:",
    room: "Oda", close: "Kapat", cancel: "İptal",
    gameOver: "Oyun bitti", rematch: "Rövanş", youWin: "Kazandın!", youLose: "Kaybettin",
    chat: "Sohbet", message: "Mesaj", messageHint: "Mesaj yaz", send: "Gönder",
    sendLink: "Davet linkini gönder", noChat: "(Android uygulamasında sohbet yok.)",
    about: "Hakkında", developer: "Geliştirici:", sourceCode: "GitHub'daki kaynak kodu", privacy: "Gizlilik politikası",
    support: "Geliştiriciye destek ol", supportNote: "Destek isteğe bağlıdır, oyunda ek bir şey açmaz.",
    soundOn: "Ses açık", soundOff: "Ses kapalı", quit: "Çık", yes: "Evet", no: "Hayır", ok: "Tamam",

    solids: "düz", stripes: "çizgili",
    foulCue: "beyaz top deliğe girdi", foulMiss: "hiçbir topa değmedi", foulWrong: "önce yanlış topa değdi",
    foul: "Faul: {why}.", eightFoul: "Siyahta faul: {why}.",
    eightEarly: "Siyah top erken girdi.", eightIn: "Siyah top girdi.",
    myGroup: "Senin topların: {group}.", theirGroup: "{name} için toplar: {group}.", noGroups: "Toplar belli değil",
    myTimeout: "Süren doldu.", theirTimeout: "{name} için süre doldu.",
    theirTurn: "Sıra: {name}.", yourTurn: "Sıra sende.",
    yourTurnHand: "Sıra sende. Beyaz topu sürükleyip istediğin yere koyabilirsin.",
    breakMouse: "Açılış sende. Fareyle nişan al, basılı tutup geri çek, bırak.",
    breakTouch: "Açılış sende. Sürükleyip nişan al, ıstakayı geri çekip bırak.",
    titleTurn: "Sıra sende",

    makingRoom: "Oda hazırlanıyor…", roomCode: "Oda kodu", waiting: "Rakip bekleniyor. Bu pencereyi açık tut.",
    copyLink: "Davet linkini kopyala", copyCode: "Kodu kopyala", copied: "Kopyalandı", copyFailed: "Kopyalanamadı. Elle gönder: {text}",
    connecting: "Bağlanılıyor…", codeLength: "Kod 5 karakter olmalı.",
    connectionError: "Bağlantı hatası",
    noRoom: "Bu kodla açık oda yok. Kodu kontrol et; odayı kuranın oyunu açık olmalı.",
    timeout: "Rakibe bağlanılamadı. İkinizden biri başka bir ağ denesin, örneğin telefonun interneti.",
    network: "Bağlantı sunucusuna ulaşılamadı. İnternetini kontrol edip tekrar dene.",
    full: "Bu odada zaten iki oyuncu var.",
    opponentLost: "Rakibin bağlantısı koptu. Aynı kodla geri dönebilir.",
    retrying: "Bağlantı koptu, yeniden bağlanılıyor…",
    stillRetrying: "Rakibe hâlâ ulaşılamıyor, denemeye devam ediyorum. Beklemek istemezsen çıkabilirsin.",
    back: "{name} geri döndü.", left: "{name} ayrıldı. Aynı kodla ({code}) geri dönebilir.",
    hostLeft: "{name} odayı kapattı.",
    wantsRematch: "{name} rövanş istiyor.", waitingRematch: "Rakip bekleniyor…",
    notSent: "Gönderilemedi: rakiple bağlantı yok. Bağlantı gelince tekrar dene.",
    quitQuestion: "Oyun bitmedi. Yine de çıkmak istiyor musun?",
  },
};

let current = "en";
export const language = () => current;

export function t(key, values = {}) {
  return TEXTS[current][key].replace(/\{(\w+)\}/g, (_, name) => values[name]);
}

/** The saved choice, otherwise the language of the browser or Windows. */
export function startLanguage() {
  const saved = store.get("language");
  setLanguage(Object.hasOwn(TEXTS, saved) ? saved : navigator.language.toLowerCase().startsWith("tr") ? "tr" : "en");
}

/** Elements name their text in data-t, or data-t-<attribute> for an attribute. */
export function setLanguage(name) {
  if (!Object.hasOwn(TEXTS, name)) return;
  current = name;
  document.documentElement.lang = name;
  for (const el of document.querySelectorAll("[data-t]")) el.textContent = t(el.dataset.t);
  for (const attr of ["placeholder", "aria-label", "content"]) {
    for (const el of document.querySelectorAll(`[data-t-${attr}]`)) el.setAttribute(attr, t(el.getAttribute(`data-t-${attr}`)));
  }
}
