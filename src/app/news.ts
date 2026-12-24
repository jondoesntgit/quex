/** What's new: the changelog players see in the game ("What's new", from the ? menu and once after an update) and
 *  on the site (/news/changelog/). Newest first.
 *
 *  Add an entry in the same commit as a change players will notice: one line per change, saying what it means for
 *  them, not how it was done. `post` names a developer note in news/posts/ (its file name without .md) that tells
 *  the story behind it. A bug players could have run into goes in `fixes`, also one line each. */
export interface NewsEntry {
  /** the day it went live, YYYY-MM-DD; also its id */
  date: string
  title: string
  items: string[]
  /** bugs fixed, one line each, shown under "Bug fixes" after the items */
  fixes?: string[]
  post?: string
}

export const NEWS: NewsEntry[] = [
  {
    date: '2026-12-23',
    title: 'A quicker game',
    items: ['Taps answer quicker: the page shows what you did straight away and the map catches up a moment after, instead of everything waiting for the map to be drawn again. An action no longer redraws the map a second time when the server confirms it, the Village and Party tabs do their sums once per change instead of on every tap, and the ⚠ list is worked out in the background.', 'The map takes much less of your phone\'s attention while you look at it: villagers, sheep and deer are drawn once and moved instead of painted afresh every frame, and the busy towns no longer make the whole map redo its drawing. It\'s smoother, kinder to the battery, and leaves room for your taps.', 'If the server hasn\'t answered an action after 10 seconds, a red banner says so (your change still shows, it just isn\'t saved yet). Offline, the banner says how many changes are kept on your device to send when you\'re back, instead of a pop-up.'],
  },
  {
    date: '2026-12-22',
    title: 'Camp store filters, sowing new fields, roaming herders, workshop crews, an endless family world',
    fixes: ['Buildings that use up a good now work after the ones that bring it in, whatever order you built them in: a smokehouse cures the game your hunting lodge brought in that same night, instead of finding none and leaving it to be eaten fresh. The Goods page forecast follows.'],
    items: ['Nomad world: set what each place in the camp takes, like a stockpile. Goods → Arrange the stores opens a full-screen view of where everything goes tonight (the barn, the chests, under canvas, the open carts, the ground) and what the rain and goblins will cost. Tap a good to switch it off for a place, or tick goods on and off for every place in one table. What a place won\'t take goes on to the next, and the ground takes the rest. It takes no action, and keeps until you change it.', 'Nomad world: the people\'s food goes under canvas first now, then wool and cloth, then hay. Before, hay went in ahead of cheese, cured meat and smoked fish (they don\'t spoil in the rain), so making hay pushed food out onto the ground. Hay that doesn\'t fit lies out and loses a quarter a night: a barn by the camp keeps 10 loads dry.', 'Nomad world: a workshop wagon needs a crew of three to work its fitting, like any workshop (none while nothing is fitted). Put people on it in Village → Workers, or leave workers on automatic.', 'A new field starts unsown: in spring it\'s sown the night it goes in, with seed from the stores, like any other field. Built after Monday, it gives only the quarter that comes up by itself this year. Before, a field built in spring counted as fully sown from the start.', 'Sowing goes at the day\'s pace, and the crew follows it: on a perfect day a full crew sows a whole field in one night, on a slow day more hands go out to the fields (as many as the village has) to make up for it, and once a field is sown its sowers are free for other work. Nobody is stuck in a field that\'s already sown.', 'The family world goes on with no last day. It stays closed to newcomers.', 'Nomad world: a band of drovers has camped a few hexes from the big town by the start, so the first camps have herders to trade cloth, bread and shoes with.', 'Nomad world: herders roam. Their tents stay where they are (the anchor point, which the folk\'s tales tell of), but each day the flocks graze somewhere new within 6 hexes of them, and they call at any camp within 9 hexes of where they are that day. A band that was out of reach yesterday may call tomorrow.', 'Nomad world: the wide work area round the hearth wagon is for settling in. Once a camp has rolled to a new place, it works about a third of that (a little more than a village does): the dashed line on the map shrinks to match. Camps that have never moved keep the wide area until their first move. Merchants and shelter still reach as far as before.'],
  },
  {
    date: '2026-12-17',
    title: 'Overnight caravans, dogs, marble and masons, deep mines, mushrooms, beehives',
    fixes: ['Caravan provisions go by the ration now, and a caravan eats only what its trip needs: packing a whole load of grain for one driver no longer throws away the other 8 rations (whatever is packed beyond the trip stays in the stores).'],
    items: ['Nomad world: a caravan can take your store wagons. Pick how many on the caravan form: each goes with its own yoke of oxen and a driver, and carries 2,000 lb under canvas, dry all the way. While it\'s away, what it held at home is left out in the carts or on the ground (the form says what), and the camp can\'t move until it\'s back.', 'Improving a building now takes all the big tasks for the level at once (2 big actions for level 2, 3 for level 3): save them up, and one tap raises it. Work already put toward a level still counts.', 'Trading food is counted in rations now: the merchants, the caravan form and sending goods back all show how many rations you give or get, and what they cost per ration.', 'Stables can be improved to level 2: a hayloft (2 big tasks, 4 planks and 2 timber) puts fodder over the animals\' heads, and the stable keeps 24 oxen and donkeys instead of 16. You can see the loft from the map.', 'Nomad world: finished goods (tools, kit, clothes and shoes, fittings, wheels, tents and treasures) are kept in chests: 400 lb in the hearth wagon and 800 lb in each living wagon, and nowhere else under cover. Past that they ride in open carts or lie on the ground, where goblins can get at them. The Goods page shows what\'s in the chests; another living wagon makes room for more.', 'Raising a building a level costs goods as well as its big tasks: beehives and lumber camps timber and planks (a lumber camp\'s third level an iron saw too), docks a smokehouse\'s timber and stone for level 2 and a quay of dressed stone with sailcloth for level 3, a manured field stone and timber, and a mine\'s fourth level a brick engine house. Each building\'s card says what its next level takes.', 'The Almanac has tech trees: how metal, smithing and arms, farming, fishing, clothes and shoes, timber and stone, and the nomad wagons fit together, each with a diagram drawn from the game\'s own rules, and every building\'s page now lists its levels and what they cost.', 'Charcoal kilns and coke ovens are one building now: improve a charcoal kiln to level 2 (2 big tasks, 6 bricks and 2 stone) and its brick ovens bake coal into coke as well as wood into charcoal (pick which). Coke ovens already standing are level-2 kilns, still making coke. A blast furnace needs a level-2 kiln. Some upgrades cost goods as well as tasks now.', 'Buildings nobody is working in today give off no smoke or sawdust, so you can see at a glance what stands idle.', 'Nomad world: the old mines and quarries go deep now (level 3, some 4), and every island has old buildings left standing for a camp to open again for a little timber: lumber camps and beehives at level 3, docks at level 3 (smokehouse and big boats), and hunting lodges in game-rich woods. Worth moving the camp beside.', 'Quarries reach marble from their third level. A new Mason\'s yard squares rough stone into dressed blocks and saws marble into slabs: both go into walls in place of stone and go further (a load of dressed stone does the work of nearly three of rough stone, a load of marble slabs of four).', 'Docks can be improved: level 2 puts up a smokehouse on the quay (half the catch comes in smoked, and keeps), level 3 bigger boats and nets (30% more fish for the same crew). An irrigated field improved to level 2 is manured: 30% more grain, as far as your animals\' dung goes.', 'Caravans take no action now, at any distance. They go overnight: a neighbour close by (as far as Cassie\'s camp from Jonathan\'s in the nomad world, about 16 hexes of open country, much further by road) is a there-and-back in one night, and further off it\'s more nights on the road. Once sent a caravan can\'t be called back, so your neighbour has the day to load goods for your crew to bring home. The people and animals that go are the cost: they\'re away until they\'re home.', 'Stables need a hand for every 8 oxen and donkeys they keep (an empty stable, none). On a caravan each person leads 3 donkeys or drives one ox cart, so the animals carry only as far as there are people to lead them: send more people, carry more. The caravan form\'s button takes as many as the load needs.', 'Dung: nitre beds and mushroom beds run on your animals\' dung (a sheep gives 1, a donkey 2, an ox 3 a night; nitre beds need 20, mushroom beds 6). Nothing is stored: when the animals give less than they need, they all work that much slower, and the night\'s report says so.', 'Dogs: herders sell them, and a pack of two or more has pups each spring (as many as your people can keep, one to four people). Two hounds at each hunting lodge bring in 30% more game, a sheepdog at each sheep pen adds 20%, and the rest keep watch: in the nomad world they halve what goblins take, and with three on watch no beast goes. Each dog eats half a ration of meat, fish or bread a night, but only what\'s left once everyone has eaten: when food is short, the dogs go hungry and don\'t work the next day.', 'Mushroom beds: once a mine\'s first level is worked out, lay mushroom beds in the old galleries (a small task). One worker grows 3 rations of dried mushrooms a night: light, they keep, and they\'re a welcome extra to send along with your ore.', 'Lumber camps fell what they cut now, in every world: their own hex first, then the nearest woods, out to 1 hex (improve the camp to reach 2, then 3). The woods grow back each winter, but cut them harder than that and they thin out.', 'Beehives (any world): a beekeeper and straw skeps make a little honey, and the bees pollinate the crops round about: orchards bear 40% more, foraging camps\' berries 20%, garden plots 15%, flax 10% (wheat, barley and maize are wind-pollinated, so no help), anybody\'s crops, not in winter. A new hive reaches the hexes next to it; improve it (the new Improve action: 2 big tasks for level 2, 3 more for level 3) and it gets more skeps and reaches 2, then 3 hexes. You can watch the bees fly out to the crops they work.', 'Nomad world: mines go down to level 4 now, and each level takes as many big tasks as its number (2 for level 2, 3 for level 3, 4 for level 4; the shoring timber is paid with the first). A deeper shaft brings up far more with the same crew (×1.6 at level 2, ×2.3 at 3, ×3.2 at 4), and turns up rough gems: 5% of nights at level 2, 15% at 3, 25% at 4. What lives under the mountains is a level deeper too, and a level-4 mine gets a winding engine\'s tall brick stack.', 'Nomad world: the folk only tell tales of their own island now. What lies over the sea you\'ll hear about once you get there.'],
  },
  {
    date: '2026-12-16',
    title: 'Easier caravans, livestock, carts, woods',
    items: ['Nomad camps: goods now have a place. Rain-spoilers (hay, grain, flour, bread, biscuit, wool, cloth, linen) go under canvas first (the hearth, living and store wagons); the rest ride in open carts and wagon beds, and what doesn\'t fit lies on the ground. In the open, a tenth of what spoils in the rain is lost each night (hay a quarter), and goblins camped within 20 hexes carry off a tenth of what\'s on the ground, and drive off an ox or a donkey about one night in ten (sheep are safe in their pens). The Goods page shows where everything is.', 'Nomad camps can build Carts (2 wheels, 2 planks): open, pulled by one ox or donkey (beyond the big wagons\' yokes) they carry 1,000 lb, pushed by hand 300. Your caravans take spare carts along, and the caravan form says what that leaves out in the rain; the camp can\'t move until they\'re back. A Barn keeps 10 loads dry (hay first, then grain, flour, wool, cloth and the like) and shelters 8 oxen or donkeys from goblins while you camp beside it.', 'Caravans are quicker to send: provisions are packed for you (the lightest food first; change them if you like), each good has an All button for as much as there is and the caravan carries, a button takes as many people as it needs to carry the load, and a line says what\'s holding the load back. Same as last time refills the last load you sent that village, and Send again in the Caravans list repeats a caravan in one tap.', 'Weekly caravans: tick Send this every week when you send a caravan to a neighbour a road reaches, and it sets out by itself on that day each week, without an action: as much of the goods as you have, with provisions and as many people as it needs. See or stop them under Village → Trade & neighbours.', 'Livestock: a new Livestock page in the Village tab shows your sheep, oxen and donkeys, and lets you buy them from the herders, who now come by every village every day (not on the Sabbath). Animals no longer come from nothing: a new sheep pen starts empty, so buy a few sheep to start your flock. Oxen, donkeys and sheep have young each spring, as far as there\'s room: pasture for sheep, and a Stable (16 places) for oxen and donkeys. Donkeys are never slaughtered.', 'Caravans carry by their animals now: each donkey carries 200 lb, and with a Cart shed each pair of oxen pulls a cart of 1,000 lb where there are roads. The Mule stable is now just the Stable, and every stable\'s mules became 10 donkeys (and every cart shed\'s carts, 4 oxen), so your caravans carry what they did.', 'Woods run out in every world now: gathering or cutting wood fells trees (a tree for a small task, 3 loads from a forest, 1 from a lone tree), so a hex never gives more wood than clearing it would. Felled woods spread back each winter.', 'Parents and world admins can put a player on vacation (or bring them back) from the Party tab, starting today or up to a week back. The nights already gone stay as they went; from then on the player\'s villages in every world wait for them, and the days since count as days away.'],
    fixes: ['On a phone, tapping a hex with the panel pulled down now opens the panel to show what you can do there, and moves the map so the hex stays in sight above it.']
  },
  {
    date: '2026-12-15',
    title: 'Sharing, and what tonight brings',
    items: [
      'Nomad camps: tap one of your buildings to choose whether other camps may put their people to work in it ("Let other camps work here"); they work it with their own goods, and what they make is theirs. Buildings you put up from now on start kept to your own camp; the ones already standing stay open until you close them.',
      'The Workers page shows what each building will make tonight with the people on it, and from what.',
    ],
    fixes: [
      'Nomad camps: what your people make in another camp\'s building (sawing your timber at a neighbour\'s sawmill, say) didn\'t show in tonight\'s numbers on the Goods page, though it was made all the same. It shows now.',
      'An anvil weighed 2 lb. It weighs 150 lb now, as an anvil should, in a caravan or a wagon.',
    ],
  },
  {
    date: '2026-12-14',
    title: 'Querns, flour and seed',
    items: [
      'Grain is ground before it\'s eaten. On the Workers page, put people at the querns: each grinds a load of grain a day (bread for ten), two with a quern, and whatever they grind past tonight\'s need keeps as flour. The village does it for you when it manages its own workers. Grain nobody ground is boiled whole as pottage: it feeds, but morale suffers.',
      'A Mill & bakery grinds 30 loads a day: bread for three hundred, so the people at the querns can go back to work. Its flour keeps like grain. It can still bake bread (a kind of food more on the table, but it goes stale), or dress querns from stone for neighbours without a mill. Merchants sell querns too.',
      'Seed: sowing a field in spring takes 2 loads of grain from the stores (about a seventh of a good harvest). Flax is sown with linseed, which flax gives at the reaping; villages already growing flax get their first sowing\'s linseed. Short of seed, a field is only partly sown. Merchants sell linseed.',
      'Grain is wheat, barley or maize now, each with its own flour and bread (more kinds on the table cheer the village). Grain was always wheat: it\'s called Wheat now. The field oven bakes biscuit from any of them. Oxen and sheep eat barley first.',
      'Nomad worlds: new crops on the way east. The traders of the settled island sell maize: it yields heavily in mild land, and a handful sows a field. The marches sell barley: a little less than wheat on good land, but it stands the cold, dry waste, where wheat gives half and maize fails. Carry some with you to sow: you can only grow what you have the grain for.',
      'A ⚠ button at the top shows what could go badly soon: not enough food tonight, a hungry winter ahead, sheep about to be slaughtered, oxen going hungry, raiders nearby, no seed for spring, nobody grinding. Tap one to go where you can deal with it.',
    ],
  },
  {
    date: '2026-12-14',
    title: 'Weekly goals, to-dos and a tidier screen',
    items: [
      'A tidier screen: four tabs at the bottom (Today, Village, Party, More), and a 🔔 inbox at the top for what\'s waiting (a neighbour calling for aid, last night\'s report, what\'s new, caravans). Drag the grip on the panel, or tap it, to make it bigger or smaller.',
      'The Village tab fits on a screen: a row each for goods, food and winter, workers, defence, tools, roads and trade, each opening its own page. Your goods are sorted into food, raw materials, made goods and treasures (trophies and trinkets). Start over has moved to More.',
      'Your phone\'s Back button (or swiping back) closes whatever is open, one step at a time: a window, a page, a hex you tapped.',
      'On a phone, a hex you tap opens in the bottom panel, not in a second card on top of it.',
      'Habits on chosen days: tap ✎ by a habit to pick the days it\'s due (leg day on Sunday, Tuesday and Thursday, say), or add one of your own and pick what it does for your village. A habit helps on the days you keep it, and a day counts toward a new habit slot when you keep every habit due that day.',
      'Weekly goals: pick one under This week on the Today tab (eat berries, eat fish, write, or call your family) and how many days a week. On Friday night it pays, in full if you met it, half if you got halfway: fresh berries or fish for the stores, a trinket left by a visitor from far off, or a peddler who carries a greeting and some goods to any village for free. The goal is this world\'s own.',
      'Recurring tasks: make supper every day, take the trash out on Mondays, the family budget on the 1st Sunday of the month. They fill your task slots by themselves; tap ↻ in a slot to skip that day or move it. You\'re warned when too many land on one day.',
      'A to-do list: add things to do with a size and a priority, and each day your free slots fill with the most important ones. A to-do keeps coming back until you tick it fully done. Drag one onto a day of the calendar to do it then.',
      'Dragging the map glides now, at every zoom, and the villagers, flocks and smoke hold still while your finger is on the map, so phones keep up.',
    ],
  },
  {
    date: '2026-12-14',
    title: 'Sheep change pens',
    items: ['Build over a sheep pen (or pull one down in a nomad camp) and its sheep are driven into your other pens, shared out so the flocks even up. If it\'s your last pen, you\'re warned before you say yes: with nowhere to go, the flock is slaughtered for mutton.'],
    fixes: ['Building over a sheep pen lost its whole flock without a word, not even the mutton.', 'Nomad camps: putting your people to work in another camp\'s building (a shared quarry, field or mine) was turned down with "No such building". It works now.'],
  },
  {
    date: '2026-12-14',
    title: 'Flocks walk',
    items: ['Prices now follow the work in things, all the way down the chain: a copper bar carries the woodcutters, charcoal burners, miners and smelters behind it, and a sword the smith\'s day besides. Worked goods are worth a good deal more than raw ones (a worker\'s day comes to about half a copper). Mines dig twice as fast (and faster still deeper down), smelters and bloomeries work twice the ore, bloomeries burn half the charcoal for more iron, and sawmills and shipyards work twice as fast.', 'Merchants want finished goods now (bread, cloth, linen, clothes, shoes, pots, scythes, trophies...), not raw ones like ore, timber or grain. They pay double for the first few of each they want every day, then the usual price. Goods you bought from a merchant that day don\'t count.', 'Boats and ships change hands only with a merchant ship tied up at a harbour: no more selling them to a pedlar, and they don\'t go by caravan.', 'The siege workshop casts a steel cannon from half the steel and charcoal it took before.', 'Mills need just one miller now, and grind twice the grain a day: 6 loads of grain into 4 of bread.', 'Nomad worlds: when you stop to listen to the gossip, what the folk say now pops up at once, and the new 💬 chip at the top keeps everything you\'ve heard, newest first, with which way each place lies from your camp now.', 'Clothes and shoes: everyone wears out a set of clothes and a pair of shoes a month. Every village has been given a spare set for each of its people to start. Run out and people go ragged and barefoot: morale drops, and winter takes more fuel. A Weaver makes woollen cloth from wool, or linen from flax: any wheat field can be sown with flax instead (pick the crop before the spring sowing). A new Tailor & cobbler sews clothes, best from linen and wool together, and stitches leather into shoes.', 'Ill? When you tap I\'m sick today and your stores won\'t last the night, your neighbours see a call for aid in their Party tab and can send what you lack, free (it cheers their village too). Even if nobody does, nobody leaves on a sick night, and morale takes half the knock.', 'Days off: plan a lighter day or a holiday ahead of time. On the Today tab, pick a day ahead and tap 🌴 on the tasks you won\'t get to, or make it a holiday. Morale doesn\'t mind tasks planned off (they count as half done), though the village only works for what you do, and if you finish the rest your perfect-day streak holds. Woke up ill? Tap I\'m sick today before noon.', 'Vacation mode: going away? Tap Go on vacation under Account and your village (in every world you play) stands still until you tap I\'m back. Nothing is made or eaten, morale stays where it was, no newcomers come and no lambs are born, the road team rests and raiders leave you alone. No tasks to tick while you\'re away, and your streaks wait for you. Neighbours see a 🏖️ by your name.', 'Nomad camps: tap one of your sheep pens to see where its flock grazes (green on the map, brighter where the grass is fuller), how many sheep that grass feeds, and how big the camp\'s pasture lets your flocks grow. Pens move free: put them on fresh meadow away from each other.'],
    fixes: ['Nomad camps: sheep pens were counted as wagons needing a yoke of oxen (and a ferry fare) to break camp. A flock is driven along on foot: only the hearth wagon and the wagons you build need oxen.', 'Nomad camps: shared buildings (another camp\'s quarry, mine or field within reach) are now listed under Workers on the Village tab, so a camp assigning its workers by hand can put people in them.'],
  },
  {
    date: '2026-12-10',
    title: 'Fill in the week so far',
    items: ['Keep track on paper and check in a few times a week? Any day since Sunday can be filled in until Friday: tick off its tasks, keep its habits and add its water from the row of days at the top of the Today tab. It earns its actions, and the village works those nights out again, with the extra harvest, morale, perfect-day streak and progress to a new habit slot. Friday is the last chance: Saturday night counts the week as it stands.'],
  },
  {
    date: '2026-12-09',
    title: 'A smoother map on iPhone',
    items: ['On iPhone and iPad the map is drawn by the graphics chip again, so it scrolls and animates more smoothly. The map\'s pictures load while the world is being set up, and the map shows once it\'s drawn, not as a dark screen first.', 'The game no longer freezes for a few seconds as it opens: the world and its towns are made in the background, and kept on your device, so next time they\'re ready at once.'],
  },
  {
    date: '2026-12-09',
    title: 'Back where you left off',
    items: ['The game remembers the world you last played: sign in on a new phone or computer, or in the app, and it opens there, not in the default world.'],
  },
  {
    date: '2026-12-09',
    title: 'The nomad world opens faster',
    items: ['The nomad world\'s map shows as soon as it opens: towns are laid out quicker, nearest first, and each appears as it\'s ready.'],
    fixes: ['Opening the nomad world could show a black map for several seconds (longer on phones) while its towns were laid out.'],
  },
  {
    date: '2026-12-09',
    title: 'Rumours are yours',
    items: [
      "Gossip is your own now: what your camp hears shows under the haze on your map only, and the world log just says you stopped to listen. Nobody else's listening spoils the news, and the folk will tell you a tale even if someone else heard it first. Share it in the party log if you like.",
    ],
  },
  {
    date: '2026-12-08',
    title: 'The party log',
    items: ['The nomad world keeps a party log (📜 at the top): write up the journey, with a title, where you are and what happened, and every train in the world reads it. Leave the location blank and it says where your train is. You can tear out your own pages. Writing is free and needs no action.'],
  },
  {
    date: '2026-12-08',
    title: 'A 6-hour walk, and a quieter fog',
    items: [
      'In the nomad world your camp works the land within a 6-hour walk of its hearth wagon, shown by the dashed line. Roads take your people much further (paved ones furthest), while forest, swamp and climbing slow them; it never reaches past 20 hexes. Clearing woods and laying roads widens it.',
      'Land you have seen but can\'t see now keeps its roads and towns, dimmed and still: no waves or flowing rivers out there, and no people or game. Only the land round your camp is alive.',
    ],
    fixes: ['A wagon train could be started on a little island off the start, with nowhere to roll: trains now start on the mainland only.'],
  },
  {
    date: '2026-12-08',
    title: 'Fog of war in the nomad world',
    items: ['In the nomad world, land you have seen but cannot see right now is dimmed: only what your camps look over is bright. Hills, roads and your people there let you see further.'],
    fixes: ['"What\'s new" and "How to play" could not be closed on an iPhone, where the close button slid under the status bar: they stay clear of it now, and the button stays in view while you scroll.', 'The "Reload for the update" chip no longer shows after every update until you next act.'],
  },
  {
    date: '2026-12-08',
    title: 'Cleaner map in the nomad world',
    items: ['In the nomad world the dashed border now fences only your own land, and empty ground no longer says "Unclaimed land".'],
  },
  {
    date: '2026-12-08',
    title: 'Room to start in the nomad world',
    items: ['The nomad world\'s start area is mostly open meadow now, with a little woodland left for timber, instead of forest and bog: far more places to set up your camp.'],
  },
  {
    date: '2026-12-08',
    title: 'A nomad world; building materials, trade wishes and prices; morale in percent',
    items: [
      'A new nomad world for a small party: each of you leads a wagon train from the far west to Dawnhaven, across five islands, and every train has to get there within the season. The home island has a big trading town by the start; the settled island, villages; in the marches a regent ships you on once his three orc camps are broken; the waste is cold and bare, with nobody to trade with; Dawnhaven is on the far shore.',
      'Your camp is a hearth wagon with a living wagon and a store wagon round it. It works the land within 9 hexes. Break camp (a medium task) to roll somewhere new; nothing rolls on Saturdays. Camps share the land, and their buildings: your spare hands can work any building within reach, as far as there is room in its crew.',
      'Wagons are built from wheels (a carpenter\'s bench makes them, and trading posts and woodsmen sell them) and canvas. A workshop wagon takes one fitting at a time: a forge, a loom, a carpenter\'s bench, a butcher\'s smoking rack or a field oven, each a good you can install, take out, trade or buy.',
      'Every wagon needs a yoke of two oxen to roll; a train sets out with six. Its goods are weighed: the hearth wagon carries 500 lb, a store wagon 2,000, living and workshop wagons 200 each. A living wagon sleeps 6, the hearth wagon 4, and tents pitched round them 4 each.',
      'The oxen and sheep graze the land round camp bare, and it takes two weeks to grow back; in winter they eat hay. The woods run out too: every load of wood fells trees. Old mines along the way open again cheaply.',
      'Trading posts, ferry landings, the town and Dawnhaven bring merchants; herders, miners\' outposts and woodsmen\'s sawmill villages trade their own goods; camp near any of them, or a castle, and the orcs and goblins leave you alone. Paved roads between them carry news: once anyone has seen a place on one, the places down it are on the map.',
      'The nomad world\'s towns and villages are real places now: cobbled streets 7 hexes and more round a market square with a well and stalls, a church and halls, town houses and cottages, and folk about. The trading town and Dawnhaven are walled, with a gate wherever a road comes in (their folk stay inside, and merchants stop at the gate); miners\' and woodsmen\'s outposts have their cottages round the mine or the mill. You camp beside them, not in their streets, and wagons roll through the streets as on a road.',
      'Gossip: camp near a town, village, outpost or herders\' tents and listen to their news, free, once a day at each. They tell of what lies ahead, and the map shows it under a haze until you go and see.',
      'Ferries cross the first two seas for a fare, in metal or bartered goods, or sail a seagoing ship of your own: it moors where you land and stays yours. The regent\'s navy turns back private ships, and nobody sails from the waste: every camp brings goods to the Old Slipway until the ship that carries you all across is built.',
      'Build of wood, stone or brick: pick in the Build menu. Furnaces, kilns and forges take stone or brick; piers, mines and wagons are built as listed. Roads, cobbles and wells can be brick.',
      'Trade wishes: list what you\'d like and what you can spare (Village tab). The Party tab shows everyone\'s, with the trades that suit you both.',
      'Every good shows what it weighs and what it\'s worth in copper, and the Almanac lists it all, with what merchants pay and ask.',
      'One tracker per person: your tasks, task names and habits are the same in every world you play, and each world runs on them. An action is spent once, in whichever world you spend it. Tap the 🌍 chip at the top to switch worlds. Joining a new world needs every whole action spent first; half-done ones are given up.',
      'A garden, field or orchard gives its first crop the night after it is finished, not the same night.',
      'Morale is a percentage of a full day\'s work: at 100% your buildings make what they should, at 120% a fifth more, at 80% a fifth less. It settles at 100%, and your village\'s morale was converted so it makes just what it did.',
      'Newcomers now settle on Saturday night, the winter night itself (not Sunday), if nobody goes hungry and morale is at least 75%.',
      'Report a player: tap their village, then ⚑ Report. The world\'s admins are told, and can rename them.',
      'Delete your account any time from Account → Delete my account. Your villages leave every world and your name is wiped from it.',
      'New Privacy and Support pages, linked from the bottom of the ? guide.',
    ],
    fixes: [
      'An action made of two half-done tasks can now be split into smaller ones, like any other whole action.',
    ],
  },
  {
    date: '2026-12-02',
    title: 'Roads, stone and asking first',
    post: 'hello',
    items: [
      'What\'s new: this list! It opens once after each update, and any time from the ? button.',
      'Roads lead home: the road team digs from your village outwards, and no longer branches off to every building.',
      'Loose stone is only found where a quarry could go (hills and rocky ground). Each stone left lying on a field, garden or orchard costs it a tenth of its crop, down to half: clear it off.',
      'An extra shift ("Work it") asks first, showing what it will use and make, and warns you when the stores run short.',
      'Sending troops home, or turning them back, asks first.',
      'When your caravan arrives, you\'re told. A host can send goods home with a caravan that came to them.',
      'Goods are counted in hundredths: stock rounds down and costs round up, so the numbers you see are the numbers you have.',
      'Coal seams are rarer: about a tenth of the unused stone deposits.',
    ],
  },
  {
    date: '2026-12-01',
    title: 'Coal and steel',
    items: [
      'The end of the metal ladder: coal seams, the coke oven, the blast furnace (pig iron) and the steelworks (steel for cannon).',
      'Harbours for ocean trade, and shipyards on the shore that launch boats.',
      'Tools are goods: the smithy, outfitter and shipyard make them, they trade, and they wear out with use.',
      'Iron comes in two kinds: wrought iron for forging, pig iron for casting.',
      'One mine dug from a mountain\'s foot reaches its ore.',
      'Miners go down the mine and back up; doors open as villagers come and go; sawmill wheels turn in the river.',
      'Siege parties build their rams and towers on site.',
    ],
  },
  {
    date: '2026-11-27',
    title: 'Monsters and new buildings',
    items: [
      'Light peril: orc camps with garrisons. Scout a camp, raid it with your neighbours, and share the hoard by the soldiers each village sent.',
      'New art for every building, with windmills, mine heads and piers on every shore.',
      'Tap a hex to see who owns it.',
      'The chapel and market stand in the village, on the cobbles.',
      'Villagers taste every food, then fill up on fresh food before what keeps, so less spoils.',
    ],
  },
  {
    date: '2026-11-26',
    title: 'Barns, wells and deer',
    items: [
      'Barns in the city replace granaries.',
      'Wells go on the corner of the square, on level ground.',
      'Deer on hexes rich in game.',
      'Roads run through the cobbles, and a paved road can pass through a building.',
      'Road plans shared between villages are dug together.',
    ],
  },
  {
    date: '2026-11-25',
    title: 'Streaks and rain',
    items: [
      'Perfect-day streak: each perfect day in a row makes your village work 10% harder that night, up to +100%.',
      'Tap the people and morale button to see your streak, morale and bonuses.',
      'Rain (the water habit) helps a field twice: on the day it\'s sown in spring and the day it\'s reaped in autumn.',
      'Gardens grow vegetables only: worts in spring, peas in summer, turnips in autumn.',
      'Roads can run beyond your land.',
      'The log says who did what, and lets you welcome a new neighbour with a free caravan.',
      'Each task takes an action of its own size, so a big one is never spent by accident.',
    ],
  },
  {
    date: '2026-11-24',
    title: 'Winter outlook and the morning report',
    items: [
      'Newcomers arrive only on the Sunday after winter, and only if nobody went hungry.',
      'A winter food forecast that counts the harvest still to reap.',
      'A morning report of last night\'s work.',
      'Tap a good in Stores to see tonight\'s breakdown: each building\'s shift, eating and spoiling.',
      'The season popup shows the world\'s days left.',
      'Paved roads from the build menu (2 stone, with a stone bridge over a river). Dirt roads come from the road team.',
      'Sheep pens need a shepherd for every four sheep, and give milk all year.',
    ],
  },
  {
    date: '2026-11-23',
    title: 'The food rebalance',
    items: [
      'Fields are sown in spring and reaped in autumn; gardens change with the seasons; hunting has a range; sheep come in flocks; tools help.',
      'Peat from swamps and wild rice from marshes.',
      'On the winter night villages burn wood or peat: one unit for every 100 people.',
      'A road planner: a team of villagers digs your planned dirt roads, a hex a day for ten people.',
      'Your land reaches three hexes from the village; outposts and scouting reach one further. Villages stand at least 10 apart.',
      'Docks and shipyards are built out over the shallows from your own shore.',
      'Pick the colours of your borders and villagers in Account.',
    ],
  },
  {
    date: '2026-11-22',
    title: 'Cities',
    items: [
      'Your village is a city of cobbled squares, cottages and town houses.',
      'People are counted one by one, and immigrants arrive with food for the road.',
      'Real weights: a wagon load is 1,000 lb, and food is counted in rations.',
      'Villagers walk from door to door.',
      'The game now runs on a server, so every device sees the same world.',
    ],
  },
  {
    date: '2026-11-21',
    title: 'Merchants and the Sabbath',
    items: [
      'Merchants call to trade, paid in copper and silver coin. Silver ore, and resources that run out.',
      'Saturday is the Sabbath: no tasks, only habits. The villagers rest, read, pray and make music.',
      'Two half-done actions of the same size join into a whole one, and actions keep until the season ends.',
    ],
  },
  {
    date: '2026-11-18',
    title: 'Plan your week',
    items: [
      'Plan ahead: name your tasks up to six days ahead from the Today tab.',
      'Forgot to tick something off? Do it the next day: it still earns its action.',
      'The Party tab shows each player\'s last seven days.',
      'A winter checklist: what the village needs for Saturday and which tasks fix it.',
      'Deposits you can see, and a prospect button (⛏) to show what\'s in the ground.',
      'Mountains, rivers, streams, waterfalls and surf, redrawn.',
      'The sandbox: a world anyone can play in.',
    ],
  },
]

/** The notice id for an entry (see ui/notices.ts). */
export const newsId = (e: NewsEntry) => `news:${e.date}`
