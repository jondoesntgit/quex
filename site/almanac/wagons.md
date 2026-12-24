---
title: The wagon train
order: 12
summary: In the nomad world, your camp is a wagon train: its wagons, its stores, its animals, and moving on.
---

In the nomad world your village is a wagon train, crossing the islands to the far east. Its wagons are its
buildings: they're built like any building, from [[wheel|wheels]], planks and cloth, and they roll with the train.
Everything else you build (fields, lumber camps, mines) stays where it is when you move on.

Each tree shows how one thing is made: rounded boxes are goods, square ones the buildings that make them, and an arrow runs from what a building takes to what it makes. Tap a box for its page.

{{TREE wheel}}

## Camp and moving on

- The camp works the land round its hearth wagon: a long walk out at first, and once the train has rolled to a new
  place, about a third of that (the dashed line on the map). Merchants and shelter reach {{CAMP_RADIUS}} hexes either
  way.
- **Break camp** (a medium action) sets the train rolling to a new spot; on the road everyone walks beside the wagons
  and nothing is made. The load can't be more than the wagons carry: leave something behind, or build more wagons.

## The wagons

- The **hearth wagon** you start with sleeps {{HEARTH_CAP}}, carries {{HEARTH_CARRY}} lb under canvas, and has a
  chest for {{HEARTH_CHEST}} lb of finished goods.
- [[living_wagon|Living wagons]] sleep 6, with tents pitched round them in camp ({{TENT_SLEEPS}} to a tent), and each
  has chests for {{LIVING_CHEST}} lb of finished goods.
- [[store_wagon|Store wagons]] carry {{STORE_WAGON}} lb under canvas. A caravan can take them along.
- [[cart|Carts]] carry {{CART_CARRY}} lb in the open, pulled by a spare ox or donkey ({{HANDCART}} lb pushed by hand).
- A [[hay_barn|Barn]] stays where it's built: while you camp by it, it keeps {{HAY_BARN}} loads dry and shelters
  {{BARN_BEASTS}} oxen or donkeys from goblins.

Every big wagon, the hearth wagon too, needs a yoke of {{OXEN_PER_WAGON}} oxen.

{{TREE living_wagon}}

{{TREE store_wagon}}

{{TREE cart}}

## Where the stores go

Each night the goods are put away: finished goods (tools, kit, clothes and shoes, fittings, tents) in the chests;
then under canvas, the people's food first, then wool and cloth, then hay, then the rest by worth; then the open
carts; and whatever's left lies on the ground. Out in the open, rain spoils {{RAIN_ROT}} a night of grain, flour,
bread, wool and cloth ({{HAY_ROT}} of hay), and goblins camped within {{GOBLIN_REACH}} hexes carry off
{{GOBLIN_TAKE}} of what's on the ground.

**Arrange the stores** (Village → Goods) shows where everything goes tonight, and lets you set what each place takes,
like a stockpile: switch a good off for a place and it goes on to the next. The ground takes the rest. It takes no
action.

## Oxen, sheep and hay

The animals graze the open grass round the camp, which runs down as they eat it and grows back slowly. What the
pasture can't give they eat from the stores: hay, then grain. On the winter night snow covers the grass, so it all
comes from the stores. Oxen that went hungry pull slowly the next day. **Make hay** (a small action, in summer and
autumn) scythes a meadow for winter feed; the hex grazes bare for a while after.

## The workshop wagon

A [[workshop_wagon|Workshop wagon]] works at whatever trade it's fitted for, with a crew of {{WORKSHOP_CREW}}.
Install a fitting (**Refit the workshop**, a small action) and put in an order:

- a [[workbench|carpenter's bench]]: planks, [[wheel|wagon wheels]], and the other fittings;
- a [[forge_kit|forge]]: tools and kit, as a smithy does (it needs an [[anvil]], and wears it down);
- a [[loom]]: cloth and [[tent|tents]];
- a [[smoking_rack|smoking rack]]: smoked fish and cured meat;
- a [[field_oven|field oven]]: bread and biscuit.

## Trade on the road

Out in the wilds only a pedlar finds the train; camp by a trading post for its caravans, which bring oxen, anvils,
wheels, hay and seed. Herders pitch their tents in one place (the folk's tales say where), and each day graze their
flocks somewhere new within {{HERD_ROAM}} hexes of them, calling at any camp within {{CAMP_RADIUS}} hexes of where
they are that day: sheep, donkeys and dogs for cloth, bread and shoes.
