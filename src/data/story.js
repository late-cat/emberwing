// Words: chapter cards, lines spoken in flight, endings, upgrades, ranks.
export const STORY = {
  title: 'EMBERWING', tag: 'The last dragon. The last rider. One kingdom of cannons.',
  prologue: ['Twenty years ago, the Iron Crown hunted the dragons to ash.', 'One rider hid one egg in the mountains.', 'Tonight, Ashra is grown. And tonight, the Crown will burn!'],
  chapters: {
    fort: {
      numeral: 'I', brief: 'The Crown watches the mountain pass from Border Fort. Blind it.',
      kael: 'Twenty years I hid you, Ashra. No more hiding. Show them what they missed!',
      goal: 'Burn the three watchtowers and the armoury, and the outposts round the fort: the beacons, the river depot, the siege camp and the north battery.',
      tips: ['Your fire only reaches from low down. Dive, burn, climb away.', 'Up high you are safe, and your fire comes back faster.', 'Homes are not your enemy. The people will remember what you burn.'],
      lines: { start: ['Kael', 'Low and fast, girl. The outposts first. Then the fort.'], half: ['Garrison', 'Cannon to the gate! Bring her down!'], late: ['Kael', 'Cannon! Watch for the flash, then turn!'], done: ['Kael', 'The pass is blind. Now, for their fleet.'] },
    },
    harbour: {
      numeral: 'II', brief: 'The war fleet at Saltgate carries the Crown\'s cannon to every shore.',
      kael: 'They built a fleet to bring cannon to every shore. So burn the fleet! Burn the sea itself!',
      goal: 'Burn the five warships, the three harbour cranes and the arsenal, and the outposts on the hills: the hill battery, the mustering camp and the coast beacon.',
      tips: ['A chain ballista will hook you and drag you down. Break free with Space, or burn it first.', 'Cannon aim where you are going. Change your line after the flash.', 'A barrel roll slips most shots: A or D.'],
      lines: { start: ['Brenna', 'So the stories are true. Come lower, rider. My chains are hungry.'], half: ['Kael', 'Half their fleet is burning! Do not let them breathe!'], hook: ['Brenna', 'Reel her in!'], done: ['Kael', 'No fleet. No arsenal. Only Highcrown is left.'] },
    },
    capital: {
      numeral: 'III', brief: 'On the citadel of Highcrown stands the Dragonbane, built to kill the last dragon.',
      kael: 'Highcrown. This is where they ordered our dead. Tonight we leave them nothing but ash!',
      goal: 'The Dragonbane drinks powder from four magazines: burn them and it is only bronze. Burn the outposts and the magazines, then the Dragonbane.',
      tips: ['When the great cannon glows, break hard or roll: its shell kills.', 'Each magazine burned slows the Dragonbane. With none left it falls silent.', 'Flak bursts where you were heading. Never fly straight for long.'],
      lines: { start: ['Brenna', 'Welcome to Highcrown. I built this cannon for you.'], half: ['Brenna', 'Powder! Bring up more powder!'], silent: ['Kael', 'It is silent. Now, Ashra! Melt it!'], done: ['Kael', 'It is done. The Iron Crown is ash.'] },
    },
  },
  endings: {
    liberator: { title: 'LIBERATOR', text: ['The bells of Highcrown rang until dawn. Not in alarm.', 'They rang for the rider who burned the guns and spared the homes.', 'In the mountains, a black dragon sleeps beside a clutch of eggs. No cannon is aimed at the sky.'] },
    tyrant: { title: 'TYRANT', text: ['Highcrown burned for three days.', 'The Iron Crown was gone. The people who crawled from the ash learned that a new fear had wings.', 'They do not say her name. They only watch the sky.'] },
  },
  upgrades: [
    { id: 'heat', name: 'Hotter fire', text: 'Things catch a third sooner.' },
    { id: 'breath', name: 'Deeper breath', text: 'Forty percent more flame before she must rest.' },
    { id: 'scales', name: 'Tougher scales', text: 'A quarter less harm from every hit.' },
    { id: 'wings', name: 'Swifter wings', text: 'Boost lasts longer and comes back faster.' },
  ],
  ranks: [[0, 'Ember'], [45, 'Flame'], [70, 'Wildfire'], [88, 'Dragonlord']],
};
