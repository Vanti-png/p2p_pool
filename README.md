# p2p_pool

A classic desktop-style 8-ball pool game for the browser and Windows. Play a friend over WebRTC or take on a bot that tests its shots in the same physics engine you play with.

![A game against the bot: the break, three pocketed balls and the bot's reply](docs/gameplay.gif)

**[Play in the browser](https://vanti-png.github.io/p2p_pool/)** · **[Download for Windows](https://github.com/Vanti-png/p2p_pool/releases/latest/download/p2p_pool.exe)**

Available in English and Turkish: the game follows your system language, and you can switch at the bottom of the main menu. The Windows build is unsigned, so SmartScreen may show a warning the first time you run it.

## How to play

- **Online:** Create a room and invite a friend, as shown below. Both players need internet access to set up the match, even on the same local network.
- **Offline:** Launch the Windows executable and play against the bot without an internet connection.
- **Shoot with a mouse:** Aim, hold the mouse button, pull back to set the power, then release.
- **Shoot on a touchscreen:** Drag on the table to aim, then pull the cue back and release.

The highlighted panel shows whose turn it is. Once groups are assigned, the icons under each name show the balls left to pocket.

### House rules

- The first ball pocketed on a legal shot decides the groups, including on the break.
- Scratching, hitting nothing or hitting the wrong ball first is a foul. The opponent gets ball in hand.
- Shots are not called, and no ball has to reach a cushion.
- Pocketing the eight ball early, or with a foul, loses the game. On the break it is put back on the table.

## Play online in a minute

**Host**

1. Open the game in the browser or on Windows and type your name.
2. Choose the **Shot timer** and **Who breaks**.
3. Click **Create room**.
4. Click **Copy invite link** and send it to your friend. The Windows version shows **Copy code** instead: send the 5-character code.
5. Keep the window open. The match starts as soon as your friend joins.

**Guest**

1. Open the link, type your name and click **Join room**.
2. Only have the code? Open the game, type it into **Code or link** and click **Join room**.

The browser and Windows versions can play each other.

**Trouble connecting?**

- *The room is not found:* check the code and make sure the host's game is still open.
- *The connection times out:* some networks block direct connections. Have one player switch to another network, such as a phone hotspot.
- *The connection drops mid-game:* wait a moment, the game reconnects by itself. If the guest closed the game, they can join again with the same code.

## How multiplayer works

PeerJS handles connection setup. Once connected, the players exchange aim, shots and chat over a WebRTC data channel. Each computer simulates the shot locally, so the game can run without a dedicated game server streaming ball positions. If a direct connection is not possible, the encrypted data goes through a relay server.

The simulation uses a fixed time step and is designed to produce the same outcome on both computers given the same starting positions and shot inputs. After each shot the results are compared, and the shooter's result is used if they ever differ.

If the connection drops, the game reconnects and continues where it left off. The room lives on the host's computer, so closing the host's window ends the match.

## Physics and rendering

The custom JavaScript physics engine advances in 2 ms steps (500 Hz). It models sliding, rolling, ball collisions, cushion rebounds and pockets. Cue-tip spin controls are still on the wish list.

The game draws a top-down view using the browser's Canvas API. The table and cue are images rendered from 3D models in Blender. The balls use textures baked from the same models and are shaded in code, so their stripes and numbers rotate as they roll. Frames are only drawn when something changes, which keeps the game light while you wait for your turn.

## How the bot picks a shot

The bot uses geometry to narrow down the options, then plays out the most promising shots in the game's physics engine.

1. **Find the contact point.** For each legal target and each of the six pockets, the bot calculates where the cue ball's center needs to be at impact. This is the ghost ball method. It discards blocked paths and extreme cut angles, then ranks the remaining shots by difficulty.
2. **Test different speeds.** The bot simulates the best candidates until the balls stop: up to 5 trials on easy, 20 on medium and 60 on hard. It scores pocketed balls, fouls and early eight-ball losses. On medium and hard, it also rewards leaving the cue ball in a good position for the next shot.
3. **Look for a way out.** If none of those shots works, the bot tries random directions, up to 160 on hard. On easy it settles for any foul-free shot. On medium and hard it also tries not to leave the opponent an easy ball. It can discover a bank shot this way, though it does not explicitly calculate bank angles.
4. **Add a little error.** After choosing a shot, the bot slightly offsets its aim so it can miss even when it found a perfect line. The easier the level, the larger the error.

## Built with

| Component | Technology |
|---|---|
| Game and interface | Vanilla JavaScript, HTML and CSS |
| Graphics | Canvas 2D and Blender-rendered assets |
| Physics | Custom fixed-step JavaScript simulation |
| Multiplayer | WebRTC data channels and PeerJS |
| Windows app | Tauri with a Rust shell running the same web game |

## Development

The game itself needs no build step. You need Node.js to run it locally, and Rust to build the Windows app.

```sh
node tools/serve.js    # play at http://localhost:8080
node --test            # run the tests
cd src-tauri && cargo build --release --features tauri/custom-protocol
```

## Credits

Developed by Vanti-png with AI-assisted coding using Claude.

## License

All rights reserved. You may play the game and read the source, but you may not copy, modify, redistribute or sell it without written permission. See [LICENSE](LICENSE).
