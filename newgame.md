Roguelike board-RPG design (using the existing isometric engine)

High concept
- A roguelike RPG on a looping board, inspired by Mario Party + Loop Hero.
- Each map is a procedurally generated loop of road tiles with junctions.
- The player rolls 2d6 each turn, moves forward that many tiles, and resolves
  the encounter on the tile they land on. Junctions let the player choose
  a direction.

Core loop
1) Roll 2d6
2) Move forward N tiles (direction chosen at junctions)
3) Resolve tile encounter (battle/shop/event/minigame/etc)
4) Apply building upgrade step for the tile (if any)
5) Trigger map events on schedule
6) Repeat until boss at board level 10 is defeated

Board parameters (starting values)
- Loop length: ~40 tiles (small map)
- Junctions: 2-3 for first map
- Map events: every 3-5 turns (param per map)
- Board level increases each full loop; boss at level 10
- Loop reward: restore 30% HP + mana (trigger on passing or landing on Start)
- Junction choice timing: when you reach the junction
- Building step trigger: on landing only
- Growth curve: 10-20% procedural scaling over time

Encounters
- Tile encounters: battle, shop, event, minigame
- Encounters can be influenced by stats, gear, relics, and map level
- Auto-battle placeholder for now with minimal player choices

Inventory, gear, relics
- Equipment slots: weapon, armor, rings, etc.
- Loot rarity: common, uncommon, rare, legendary
- Relics or artifacts modify global rules (inspired by Slay the Spire)
- Potions: limited carry; upgrades can increase cap or effectiveness
- Shops sell potions, upgrades, gear, relics

Buildings (persistent per map seed)
- Each road tile has one adjacent building plot
- When the player stops on a tile, that plot advances by one step
- 4 tiers total, 4 steps per tier (16 steps max per plot)
- Each tier provides a permanent stat bonus for runs on that map seed
- Building progress persists across runs for that map seed

Map persistence + difficulty tiers
- Each map has a difficulty tier
- Per tier, the player can store up to two maps
- Total tiers: 10 (story-based names TBD)
- New run options:
  - Generate a new map (must delete one if already at capacity)
  - Replay an existing map (persistent buildings apply)
- If deleting a map, player can cash in for meta-currency or a
  permanent upgrade (meta system to be designed)
- Meta-currency name: spirit energy (theme TBD)

Minigame ideas (stat-influenced)
- Dice Duel: pick odd or even or high or low; Luck improves odds/payout
- Timing Slash: stop a bar in a sweet spot; Strength widens the window
- Memory Flip: quick card memory; Int or Focus increases reveal time
- Risk Chest: choose 1 of 3 chests with known odds; Luck weights rewards
- Puzzle Locks: short 3-step logic puzzle; Int reduces required steps
- Sprint Escape: reaction taps; Agility adds buffer

Tech approach (using the current engine)
- Keep React as state authority (turns, board state, encounters, inventory)
- Phaser renders board, player token, effects, and animations
- Reuse existing sprites for tiles and buildings for now
- Encounters shown via modal overlays; minigames can be separate panels

Immediate implementation roadmap
1) Data models (types)
   - BoardTile, EncounterDef, ItemDef, RelicDef, PlayerState, MapSeedState
2) Board generation
   - Generate loop length ~40 with 2-3 junctions
   - Ensure all branches reconnect to the main loop
3) Turn system
   - Roll 2d6 -> move -> resolve tile -> upgrade building step -> map event
4) Persistence
   - Store map seeds and per-tile building progress (localStorage)
   - Enforce per-tier map slot limits + cash-in flow
5) Auto-battle placeholder
   - Simple stat vs enemy outcome + loot drop tables
   - Minimal player choices
