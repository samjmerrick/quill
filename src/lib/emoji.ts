// Emoji for page icons, bundled (the app makes no outside requests): drawn by the system's own emoji font, found by
// name. Each line is "emoji words…", the words being what a search matches.
const DATA: Array<[string, string]> = [
  ['Smileys & people', `
😀 grinning smile happy|😃 smiley happy joy|😄 smile happy laugh|😁 grin beam|😆 laughing satisfied|😅 sweat smile relief|🤣 rofl rolling laugh|😂 joy tears laugh
🙂 slightly smiling|🙃 upside down silly|😉 wink|😊 blush smile happy|😇 innocent halo angel|🥰 love hearts adore|😍 heart eyes love|🤩 star struck wow
😘 kiss love|😋 yum tasty delicious|😛 tongue playful|🤪 zany crazy goofy|🤓 nerd geek glasses|😎 cool sunglasses|🥳 party celebrate birthday|😏 smirk
😐 neutral meh|😑 expressionless|😶 no mouth quiet|🙄 eye roll|😬 grimace awkward|😌 relieved calm|😔 pensive sad|😪 sleepy tired|😴 sleeping zzz sleep
😷 mask sick ill|🤒 thermometer sick fever|🤧 sneeze cold|🥵 hot heat|🥶 cold freezing|🤯 mind blown exploding|🤠 cowboy|🧐 monocle inspect curious
😕 confused|😟 worried|😮 open mouth surprised|😲 astonished shocked|😳 flushed embarrassed|🥺 pleading puppy|😢 cry sad tear|😭 sob crying|😱 scream fear
😤 triumph huff|😡 angry rage mad|🤬 cursing swearing|😈 devil smiling|💀 skull dead|💩 poop|🤡 clown|👻 ghost halloween|👽 alien ufo|🤖 robot bot ai
👋 wave hello hi|🤚 raised back hand|✋ hand stop high five|👌 ok perfect|✌️ victory peace|🤞 fingers crossed luck|🤘 rock horns|👍 thumbs up yes like|👎 thumbs down no
👏 clap applause|🙌 raised hands hooray|🤝 handshake deal agreement|🙏 pray please thanks|💪 muscle strong flex gym|🧠 brain mind think|👀 eyes look see|👁️ eye
👶 baby|🧒 child kid|👦 boy|👧 girl|🧑 person adult|👨 man|👩 woman|🧓 older person|👴 old man grandad|👵 old woman grandma|🧑‍💻 technologist developer coder laptop
🧑‍🍳 cook chef|🧑‍🏫 teacher|🧑‍🎓 student graduate|🧑‍⚕️ doctor health|🧑‍🔬 scientist|🧑‍🎨 artist painter|🧑‍🚀 astronaut space|🕵️ detective spy|💂 guard
🤷 shrug|🙋 raising hand question|💁 tipping hand info|🙆 ok gesture|🙅 no gesture|🧘 yoga meditate|🏃 running run|🚶 walking walk|💃 dancer dance|🕺 dancing
👪 family|👫 couple|💑 couple love|🗣️ speaking talk|👤 bust silhouette user|👥 people group team`],
  ['Animals & nature', `
🐶 dog puppy|🐱 cat kitten|🐭 mouse|🐹 hamster|🐰 rabbit bunny|🦊 fox|🐻 bear|🐼 panda|🐨 koala|🐯 tiger|🦁 lion|🐮 cow|🐷 pig|🐸 frog|🐵 monkey
🐔 chicken|🐧 penguin|🐦 bird|🐤 chick|🦆 duck|🦅 eagle|🦉 owl|🦇 bat|🐺 wolf|🐗 boar|🐴 horse|🦄 unicorn|🐝 bee honey|🐛 bug caterpillar|🦋 butterfly
🐌 snail slow|🐞 ladybird ladybug|🐜 ant|🕷️ spider|🐢 turtle tortoise slow|🐍 snake|🦎 lizard|🦖 dinosaur t-rex|🐙 octopus|🦑 squid|🦀 crab|🐠 fish tropical
🐟 fish|🐬 dolphin|🐳 whale|🦈 shark|🐊 crocodile|🐘 elephant|🦒 giraffe|🐪 camel|🐄 cow|🐑 sheep|🐐 goat|🐕 dog|🐈 cat|🐓 rooster|🦜 parrot|🦢 swan
🦩 flamingo|🐾 paw prints pets|🌵 cactus desert|🎄 christmas tree|🌲 evergreen tree forest|🌳 tree deciduous|🌴 palm tree beach|🌱 seedling sprout grow plant
🌿 herb leaf|☘️ shamrock clover|🍀 four leaf clover luck|🍁 maple leaf autumn fall|🍂 fallen leaves autumn|🍃 leaves wind|🌾 rice grain harvest|🌷 tulip flower spring
🌹 rose flower love|🌺 hibiscus flower|🌸 cherry blossom flower spring|🌼 blossom flower|🌻 sunflower|💐 bouquet flowers|🍄 mushroom|🌍 earth globe world europe africa
🌎 earth globe americas|🌏 earth globe asia|🌙 moon crescent night|🌕 full moon|⭐ star|🌟 glowing star|✨ sparkles magic new|⚡ lightning zap electric|🔥 fire hot lit
💧 droplet water|🌊 wave ocean sea|☀️ sun sunny weather|🌤️ sun cloud weather|⛅ partly cloudy|☁️ cloud|🌧️ rain|⛈️ storm thunder|❄️ snowflake snow winter
☃️ snowman winter|🌈 rainbow|☔ umbrella rain|🌪️ tornado|🌫️ fog`],
  ['Food & drink', `
🍏 green apple|🍎 apple red|🍐 pear|🍊 orange tangerine|🍋 lemon|🍌 banana|🍉 watermelon|🍇 grapes|🍓 strawberry|🫐 blueberries|🍒 cherries|🍑 peach
🥭 mango|🍍 pineapple|🥥 coconut|🥝 kiwi|🍅 tomato|🍆 aubergine eggplant|🥑 avocado|🥦 broccoli|🥬 leafy green lettuce|🥒 cucumber|🌶️ chilli pepper hot
🌽 corn|🥕 carrot|🧄 garlic|🧅 onion|🥔 potato|🥐 croissant|🥯 bagel|🍞 bread loaf|🥖 baguette|🧀 cheese|🥚 egg|🍳 cooking fried egg breakfast|🥞 pancakes
🥓 bacon|🥩 steak meat|🍗 chicken leg|🍔 burger hamburger|🍟 fries chips|🍕 pizza|🌭 hot dog|🥪 sandwich|🌮 taco|🌯 burrito wrap|🥗 salad healthy|🍝 spaghetti pasta
🍜 ramen noodles soup|🍲 stew pot|🍛 curry rice|🍣 sushi|🍱 bento|🥟 dumpling|🍤 prawn shrimp|🍙 rice ball|🍚 rice|🍰 cake slice|🎂 birthday cake|🧁 cupcake
🥧 pie|🍫 chocolate|🍬 sweet candy|🍭 lollipop|🍩 doughnut donut|🍪 cookie biscuit|🍯 honey|☕ coffee tea hot drink|🍵 tea green|🧃 juice box|🥤 cup drink soda
🧋 bubble tea|🍺 beer|🍻 beers cheers|🍷 wine|🥂 champagne toast celebrate|🍸 cocktail|🍹 tropical drink|🥃 whisky|🍾 bottle champagne|🧊 ice|🥄 spoon|🍴 fork knife cutlery
🍽️ plate dinner meal|🧂 salt`],
  ['Activities', `
⚽ football soccer|🏀 basketball|🏈 american football|⚾ baseball|🎾 tennis|🏐 volleyball|🏉 rugby|🎱 pool billiards|🏓 ping pong table tennis|🏸 badminton
🥅 goal|⛳ golf|🏹 archery bow|🎣 fishing|🤿 diving snorkel|🥊 boxing|🥋 martial arts|⛸️ ice skate|🎿 ski|🏂 snowboard|🏋️ weights gym lift|🤸 cartwheel
🚴 cycling bike|🏊 swimming swim|🏄 surfing surf|🧗 climbing|🏆 trophy win award|🥇 gold medal first|🥈 silver medal second|🥉 bronze medal third|🏅 medal sports
🎖️ military medal|🎗️ ribbon reminder|🎫 ticket|🎟️ tickets admission|🎪 circus tent|🎭 theatre drama masks|🎨 art palette paint|🎬 film clapper movie|🎤 microphone sing karaoke
🎧 headphones music|🎼 score music|🎹 piano keyboard|🥁 drum|🎷 saxophone|🎺 trumpet|🎸 guitar|🎻 violin|🎲 dice game|♟️ chess|🎯 target bullseye goal aim|🎳 bowling
🎮 video game controller|🕹️ joystick arcade|🧩 puzzle piece jigsaw|🎰 slot machine|🪁 kite|🎉 party popper celebrate tada|🎊 confetti|🎈 balloon party|🎁 gift present
🎀 ribbon bow|🎃 pumpkin halloween|🎆 fireworks|🎇 sparkler|🧨 firecracker`],
  ['Travel & places', `
🚗 car automobile|🚕 taxi cab|🚙 suv|🚌 bus|🚎 trolleybus|🏎️ racing car|🚓 police car|🚑 ambulance|🚒 fire engine|🚐 minibus van|🚚 lorry truck delivery|🚜 tractor farm
🛵 scooter moped|🏍️ motorbike motorcycle|🚲 bicycle bike|🛴 kick scooter|🚨 siren alarm|🚥 traffic light|🚧 construction roadworks|⛽ fuel petrol|🚏 bus stop|🗺️ map world
🧭 compass navigate|⛰️ mountain|🏔️ snow mountain alps|🌋 volcano|🗻 mount fuji|🏕️ camping tent|🏖️ beach umbrella holiday|🏜️ desert|🏝️ island|🏞️ national park
🏟️ stadium|🏛️ classical building museum|🏗️ construction crane|🧱 brick wall|🏘️ houses|🏠 house home|🏡 house garden home|🏢 office building work|🏣 post office
🏥 hospital|🏦 bank money|🏨 hotel|🏪 shop convenience store|🏫 school|🏬 department store|🏭 factory|🏯 castle japanese|🏰 castle|💒 wedding chapel|🗼 tower tokyo
🗽 statue of liberty|⛪ church|🕌 mosque|🛕 temple|🕍 synagogue|⛩️ shrine|⛲ fountain|⛺ tent camping|🌁 foggy bridge|🌃 night city stars|🏙️ cityscape city|🌄 sunrise mountains
🌅 sunrise sea|🌆 dusk city|🌇 sunset city|🌉 bridge night|🎡 ferris wheel|🎢 roller coaster|🚂 steam train locomotive|🚆 train rail|🚇 metro underground tube subway
🚊 tram|🚝 monorail|✈️ aeroplane airplane flight travel trip|🛫 departure take off|🛬 arrival landing|🚁 helicopter|🚀 rocket launch space|🛸 flying saucer ufo|🛰️ satellite
⛵ sailboat sailing|🚤 speedboat|🛳️ cruise ship|⛴️ ferry|🚢 ship boat|⚓ anchor|🧳 luggage suitcase travel packing|⌛ hourglass time|⏰ alarm clock|⏱️ stopwatch timer
🕰️ mantel clock|🌐 globe web internet|🗾 japan map`],
  ['Objects', `
⌚ watch|📱 phone mobile|💻 laptop computer|⌨️ keyboard|🖥️ desktop computer monitor|🖨️ printer|🖱️ mouse computer|💾 floppy disk save|💿 cd disc|📀 dvd|🎥 camera film movie
📷 camera photo|📸 camera flash photo|📹 video camera|📺 television tv|📻 radio|🎙️ studio microphone podcast|⏳ hourglass waiting|📡 satellite antenna|🔋 battery|🔌 plug electric
💡 light bulb idea|🔦 torch flashlight|🕯️ candle|🧯 fire extinguisher|🛢️ oil drum|💸 money flying spend|💵 dollar banknote cash|💶 euro banknote|💷 pound banknote|💰 money bag
💳 credit card payment|💎 gem diamond jewel|⚖️ scales balance justice law|🧰 toolbox|🔧 spanner wrench tool fix|🔨 hammer build|⚒️ hammer pick|🛠️ tools build repair|⛏️ pick
🔩 nut bolt|⚙️ gear cog settings|🧲 magnet|🔫 water pistol|💣 bomb|🔪 knife|🗡️ dagger|⚔️ swords|🛡️ shield security|🚬 cigarette|⚰️ coffin|🏺 amphora vase|🔮 crystal ball
📿 beads|💈 barber|⚗️ alembic chemistry|🔭 telescope astronomy|🔬 microscope science lab|🕳️ hole|💊 pill medicine|💉 syringe vaccine|🩺 stethoscope doctor|🧬 dna genetics
🦠 microbe virus germ|🧫 petri dish|🧪 test tube experiment|🌡️ thermometer temperature|🧹 broom clean|🧺 basket laundry|🧻 toilet paper|🚽 toilet|🚿 shower|🛁 bath
🧼 soap|🧽 sponge|🔑 key|🗝️ old key|🚪 door|🪑 chair|🛋️ sofa couch|🛏️ bed sleep|🧸 teddy bear toy|🖼️ framed picture art|🛍️ shopping bags|🛒 shopping cart trolley groceries
🎒 backpack school|👓 glasses|🕶️ sunglasses|👔 tie shirt work|👕 t-shirt clothes|👖 jeans|🧣 scarf|🧤 gloves|🧥 coat|👗 dress|👙 bikini swim|👛 purse|👜 handbag|👟 trainer shoe running
👠 heel shoe|👑 crown king queen|🎩 top hat|🧢 cap|💄 lipstick makeup|💍 ring wedding engagement|✉️ envelope letter mail|📧 email e-mail|📨 incoming envelope|📩 envelope arrow
📤 outbox|📥 inbox|📦 package parcel box|📫 mailbox|📮 postbox|📝 memo note write|📄 page document|📃 page curl|📑 bookmark tabs|📊 bar chart stats|📈 chart up growth trend
📉 chart down decline|🗒️ notepad|🗓️ calendar spiral|📆 calendar tear off|📅 calendar date|🗑️ wastebasket bin trash|📇 card index contacts|🗃️ card file box|🗳️ ballot box vote
🗄️ filing cabinet|📋 clipboard|📁 folder|📂 open folder|🗂️ dividers index|🗞️ newspaper rolled|📰 newspaper news|📓 notebook|📔 notebook decorative|📒 ledger|📕 red book
📗 green book|📘 blue book|📙 orange book|📚 books library reading|📖 open book read|🔖 bookmark|🧷 safety pin|🔗 link chain|📎 paperclip attachment|🖇️ paperclips|📐 triangle ruler
📏 ruler|🧮 abacus count|📌 pushpin pin|📍 round pin location place|✂️ scissors cut|🖊️ pen|🖋️ fountain pen|✒️ nib pen|🖌️ paintbrush|🖍️ crayon|✏️ pencil edit|🔍 search magnifying glass
🔎 magnifying glass right|🔏 lock pen|🔐 lock key|🔒 locked lock private secure|🔓 unlocked open|🔔 bell notification|🔕 no bell mute|📣 megaphone announce|📢 loudspeaker
💬 speech bubble chat comment|💭 thought bubble idea|🗯️ anger bubble|🏷️ label tag`],
  ['Symbols', `
❤️ red heart love|🧡 orange heart|💛 yellow heart|💚 green heart|💙 blue heart|💜 purple heart|🖤 black heart|🤍 white heart|🤎 brown heart|💔 broken heart|❣️ heart exclamation
💕 two hearts|💞 revolving hearts|💓 beating heart|💗 growing heart|💖 sparkling heart|💘 cupid arrow heart|💝 heart ribbon gift|💯 hundred perfect score|💢 anger|💥 boom collision
💫 dizzy|💦 sweat drops|💨 dash fast|🕊️ dove peace|💤 zzz sleep|🔴 red circle|🟠 orange circle|🟡 yellow circle|🟢 green circle|🔵 blue circle|🟣 purple circle|⚫ black circle
⚪ white circle|🟥 red square|🟧 orange square|🟨 yellow square|🟩 green square|🟦 blue square|🟪 purple square|⬛ black square|⬜ white square|🔶 orange diamond|🔷 blue diamond
🔺 red triangle up|🔻 red triangle down|✅ check mark done yes|☑️ ballot box check|✔️ check tick|❌ cross no wrong|❎ cross mark button|➕ plus add|➖ minus|➗ divide|✖️ multiply
♾️ infinity|‼️ double exclamation|⁉️ exclamation question|❓ question mark|❔ white question|❕ white exclamation|❗ exclamation important|〰️ wavy dash|⚠️ warning caution
🚸 children crossing|⛔ no entry|🚫 prohibited forbidden|🔞 eighteen|☢️ radioactive|☣️ biohazard|⬆️ up arrow|↗️ up right arrow|➡️ right arrow|↘️ down right arrow
⬇️ down arrow|↙️ down left arrow|⬅️ left arrow|↖️ up left arrow|↕️ up down arrow|↔️ left right arrow|🔄 arrows counterclockwise refresh sync|🔃 clockwise arrows|🔀 shuffle
🔁 repeat|🔂 repeat one|▶️ play|⏸️ pause|⏹️ stop|⏺️ record|⏭️ next track|⏮️ previous track|⏩ fast forward|⏪ rewind|🔼 up button|🔽 down button|♻️ recycle|⚜️ fleur-de-lis
🔰 beginner|⭕ circle|☮️ peace|☯️ yin yang|✝️ cross|☪️ star crescent|🕉️ om|✡️ star of david|🔯 six pointed star|♈ aries|♉ taurus|♊ gemini|♋ cancer|♌ leo|♍ virgo|♎ libra
♏ scorpio|♐ sagittarius|♑ capricorn|♒ aquarius|♓ pisces|🆕 new|🆓 free|🆗 ok button|🆒 cool|🆙 up|🆘 sos help|ℹ️ information info|Ⓜ️ m circled|🅿️ parking|🔤 abc letters
🔢 numbers 1234|#️⃣ hash number|*️⃣ asterisk|0️⃣ zero|1️⃣ one|2️⃣ two|3️⃣ three|4️⃣ four|5️⃣ five|6️⃣ six|7️⃣ seven|8️⃣ eight|9️⃣ nine|🔟 ten|©️ copyright|®️ registered|™️ trade mark
🏁 chequered flag finish race|🚩 red flag|🏳️ white flag|🏴 black flag|🏳️‍🌈 rainbow flag pride|🇬🇧 united kingdom uk britain flag|🇺🇸 united states usa flag|🇪🇺 european union eu flag
🇫🇷 france flag|🇩🇪 germany flag|🇪🇸 spain flag|🇮🇹 italy flag|🇵🇹 portugal flag|🇮🇪 ireland flag|🇳🇱 netherlands flag|🇯🇵 japan flag|🇨🇦 canada flag|🇦🇺 australia flag`],
];

export interface Emoji { char: string; words: string }
export interface EmojiGroup { name: string; emoji: Emoji[] }

export const EMOJI: EmojiGroup[] = DATA.map(([name, text]) => ({
  name,
  emoji: text.trim().split(/[|\n]/).map((e) => e.trim()).filter(Boolean).map((e) => {
    const at = e.indexOf(' ');
    return { char: e.slice(0, at), words: e.slice(at + 1).toLowerCase() };
  }),
}));

/** Emoji whose words start with each word typed. */
export function findEmoji(query: string): Emoji[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const seen = new Set<string>();
  const out: Emoji[] = [];
  for (const g of EMOJI) for (const e of g.emoji) {
    const own = e.words.split(/[\s-]+/);
    if (!seen.has(e.char) && words.every((w) => own.some((o) => o.startsWith(w)))) { seen.add(e.char); out.push(e); }
  }
  return out;
}
