(function (global) {
  "use strict";

  const ETOH_TIERS = [
    { min: 0.00,  max: 0.99,  name: "Effortless",   short: "Eff",  color: "#38d6ff", ink: "#0b1a24", border: "rgba(255,255,255,0.2)" },
    { min: 1.00,  max: 1.99,  name: "Easy",         short: "Easy", color: "#76f542", ink: "#0c1f08", border: "rgba(255,255,255,0.2)" },
    { min: 2.00,  max: 2.99,  name: "Medium",       short: "Med",  color: "#ffe433", ink: "#241d00", border: "rgba(255,255,255,0.2)" },
    { min: 3.00,  max: 3.99,  name: "Hard",         short: "Hard", color: "#ff9a2e", ink: "#261200", border: "rgba(255,255,255,0.2)" },
    { min: 4.00,  max: 4.99,  name: "Difficult",    short: "Diff", color: "#ff4f2e", ink: "#fff8f6", border: "rgba(255,255,255,0.22)" },
    { min: 5.00,  max: 5.99,  name: "Challenging",  short: "Chal", color: "#d91c2b", ink: "#fff5f5", border: "rgba(255,255,255,0.24)" },
    { min: 6.00,  max: 6.99,  name: "Intense",      short: "Int",  color: "#5b4151", ink: "#fff4fa", border: "rgba(255,255,255,0.28)" },
    { min: 7.00,  max: 7.99,  name: "Remorseless",  short: "Rem",  color: "#ff2e97", ink: "#fff5fa", border: "rgba(255,255,255,0.25)" },
    { min: 8.00,  max: 8.99,  name: "Insane",       short: "Ins",  color: "#2b6cff", ink: "#f2f6ff", border: "rgba(255,255,255,0.25)" },
    { min: 9.00,  max: 9.99,  name: "Extreme",      short: "Ext",  color: "#1e96fc", ink: "#06192c", border: "rgba(255,255,255,0.25)" },
    { min: 10.00, max: 10.99, name: "Terrifying",   short: "Terr", color: "#00e5ff", ink: "#031e24", border: "rgba(255,255,255,0.28)" },
    { min: 11.00, max: 11.99, name: "Catastrophic", short: "Cata", color: "#f2f5ff", ink: "#121324", border: "rgba(255,255,255,0.5)" },
    { min: 12.00, max: 12.99, name: "Horrific",     short: "Horr", color: "#d978ff", ink: "#1d0829", border: "rgba(255,255,255,0.3)" },
    { min: 13.00, max: 13.99, name: "Unreal",       short: "Unr",  color: "#8e4dff", ink: "#f9f5ff", border: "#c8a6ff" },
    { min: 14.00, max: 14.99, name: "Nil",          short: "Nil",  color: "#221233", ink: "#f0d4ff", border: "#b97aff" },
    { min: 15.00, max: 15.99, name: "Nil+",         short: "Nil+", color: "#3d0833", ink: "#ffd1ee", border: "#ff5bbd" },
    { min: 16.00, max: 16.99, name: "TooHard",      short: "TH",   color: "#18040f", ink: "#ff99b8", border: "#ff4d7d" },
    { min: 17.00, max: 99.99, name: "TooHard+",     short: "TH+",  color: "#09020b", ink: "#ffccd8", border: "#ff2e63" }
  ];

  const CHARACTERS = [
    { name: "Butterbean",        guest: false },
    { name: "Dazzle",            guest: false },
    { name: "Poppy",             guest: false },
    { name: "Jasper",            guest: false },
    { name: "Cricket",           guest: false },
    { name: "Ms. Marmalady",     guest: true, quote: "Ms. Marmalady actually behaved in the kitchen today!" },
    { name: "Chef Belle Legume", guest: true, quote: "Chef Belle Legume awards the whole café five golden crepes!" },
    { name: "Cutie Pie",         guest: true, quote: "Cutie Pie honked a victorious pizza melody all down Puddlebrook!" },
    { name: "Cookie",            guest: true, quote: "Cookie purred loudly—and didn't even knock over one cupcake!" }
  ];

  const CAFE_TOOLS = ["Magic Whisk", "Spatula Blade", "Sprinkle Wand", "Delivery Bike", "Cutie Pie Express", "Golden Oven Mitt", "Bad Bean Charm"];

  const PAR_MODES = {
    etoh_linear: { label: "EToH-Scaled",  desc: "round₅((35 + 6R) × 1.5 if 22m) — balanced arcade pacing" },
    etoh_exp:    { label: "Exponential",  desc: "round₅((30 + 10·2^(R/4)) × 1.5 if 22m) — steeper Nil par" },
    flat:        { label: "Flat 60/120s", desc: "Fixed 1:00 for 11m · 2:00 for 22m specials" },
    real:        { label: "Real 11/22m",  desc: "Actual TV episode durations (11:00 / 22:00)" }
  };

  const RAW_ALL_EPS = [
    ["1","The Grand Opening!",1,5.45,6.85,null,["22m"]],
    ["2a","Grandma Nana Banana Bread",1,2.30,2.75,null,[]],
    ["2b","Lots and Lots of Lemons!",1,3.45,4.15,null,[]],
    ["3a","Friendship Pretzels!",1,1.70,2.15,null,[]],
    ["3b","The Wild Tooth Chase",1,2.85,3.90,null,[]],
    ["4a","Dazzle's Cake-tastrophe!",1,5.10,6.45,null,[]],
    ["4b","Cricket's First Menu!",1,3.10,3.70,null,[]],
    ["5a","The Sweetest Ride",1,2.75,3.65,null,[]],
    ["5b","A Grilled Cheese for the Big Cheese!",1,4.65,6.10,null,[]],
    ["6a","Wedding Cake Switcheroo",1,5.60,7.40,null,[]],
    ["6b","Fairy Berry Parfait!",1,3.35,4.05,null,[]],
    ["7a","Rainbow Noodle Soup",1,4.55,5.65,null,[]],
    ["7b","Pizza Party!",1,0.55,0.55,null,[]],
    ["8a","Fairy Happy Thanksgiving!",1,3.85,4.85,null,["hol"]],
    ["8b","Cricket's the Boss!",1,2.60,3.15,null,[]],
    ["9a","The Starlight Cupcake Surprise!",1,2.40,3.15,null,[]],
    ["9b","Summer Slushies!",1,3.55,4.40,null,[]],
    ["10a","Switchin' in the Kitchen!",1,3.60,4.60,null,[]],
    ["10b","The Breadstick Bicycle!",1,4.20,5.60,null,[]],
    ["11a","Monkey Cookie Escape!",1,6.35,11.30,null,[]],
    ["11b","The New Neighbors!",1,1.85,2.25,null,[]],
    ["12","The Sugar Plum Fairy!",1,5.25,6.85,null,["22m","hol"]],
    ["13a","Butterbean Babysits!",1,4.45,5.95,null,[]],
    ["13b","Fairy Cozy Cocoa!",1,1.50,2.10,null,[]],
    ["14a","Where's Cookie?",1,4.10,5.65,null,["emo"]],
    ["14b","Jasper Learns to Bake!",1,3.95,5.15,null,[]],
    ["15a","Surprise Cake!",1,2.90,3.55,null,[]],
    ["15b","Tic Tac Tomato!",1,0.70,0.70,null,[]],
    ["16a","A Fairy Sneezy Day!",1,2.55,2.95,null,[]],
    ["16b","The Queen of Quiche!",1,4.30,5.40,null,[]],
    ["17a","Café Ballet",1,3.40,4.35,null,[]],
    ["17b","Cricket Goes Camping!",1,1.60,1.95,null,[]],
    ["18a","Fluttercakes!",1,3.80,4.90,null,[]],
    ["18b","The Perfect Picnic!",1,4.15,5.30,null,[]],
    ["19a","Spring Has Sprung!",1,2.05,2.85,null,[]],
    ["19b","Dazzle Loves to Sing!",1,0.85,0.85,null,[]],
    ["20a","Upside-Down Frown Cake!",1,3.30,4.15,null,[]],
    ["20b","The Great Egg Hunt!",1,3.50,4.85,null,["hol"]],
    ["21a","The Messy Barbecue!",1,1.35,1.70,null,[]],
    ["21b","Poppy's Lost Cookbook!",1,4.40,5.70,null,[]],
    ["22a","Flutter Butter!",1,5.05,8.85,null,[]],
    ["22b","Cricket Delivers!",1,3.20,4.50,null,[]],
    ["23a","Bad Luck Jasper!",1,1.65,2.05,null,[]],
    ["23b","Green Machine to the Rescue!",1,4.25,6.15,null,[]],
    ["24a","Cricket's Forever Friend",1,6.05,6.35,null,["emo"]],
    ["24b","Dazzle's Tea-riffic Teapot!",1,3.25,3.55,null,["emo"]],
    ["25a","Cricket's Treasure Hunt",1,3.75,5.45,null,[]],
    ["25b","The Puddlebrook Gold Rush!",1,4.50,5.90,null,[]],
    ["26a","The Missing Veggies!",1,2.70,3.45,null,[]],
    ["26b","Cricket the Flower Girl!",1,2.65,3.10,null,[]],
    ["27a","The Hawaiian Luau!",1,3.90,5.15,null,[]],
    ["27b","Kitty-sitting!",1,4.15,5.70,null,[]],
    ["28a","The Takeout Window!",1,6.20,9.65,null,[]],
    ["28b","Poppy's Fortune!",1,2.25,2.85,null,[]],
    ["29a","Poppy's Cooking Class!",1,5.75,7.10,null,[]],
    ["29b","A Fairy Peachy Day!",1,2.45,3.05,null,[]],
    ["30","The Towering Tower of Crepes!",1,5.55,8.35,null,["22m"]],
    ["31a","Boss for the Day!",1,3.95,4.90,null,[]],
    ["31b","Cricket's Get Well Wagon!",1,5.30,7.55,null,[]],
    ["32a","No Way, Soufflé!",1,5.20,6.75,null,[]],
    ["32b","Cinnamon the Elephant!",1,0.90,0.90,null,[]],
    ["33","The Fairy Bean Adventure!",1,8.15,13.10,15.20,["22m"]],
    ["34a","A Kitty for Marmalady's!",1,2.80,3.55,null,[]],
    ["34b","Slumber Party!",1,1.55,1.70,null,[]],
    ["35","A Bean for Halloween!",1,4.85,6.40,null,["22m","hol"]],
    ["36a","The Marmalady Sisters!",1,3.05,4.15,null,[]],
    ["36b","Butterbean's Is Closing!",1,2.95,3.55,null,[]],
    ["37","Oopsie Doodle!",1,8.45,14.15,16.55,["22m"]],
    ["38a","The Gingerbread Man!",1,7.65,12.60,14.35,[]],
    ["38b","Copykitties!",1,0.65,0.65,null,[]],
    ["39a","The Big Tomato!",1,1.20,1.80,null,[]],
    ["39b","Tough Customers!",1,3.40,4.05,null,[]],
    ["40a","Stella Sprinkles!",2,1.15,1.55,null,[]],
    ["40b","Fairy Fancy!",2,1.90,2.35,null,[]],
    ["41a","EZ-PZ!",2,6.50,11.05,null,[]],
    ["41b","The Splat Spot!",2,5.80,7.45,null,[]],
    ["42a","A Recipe for Friendship!",2,2.35,2.65,null,[]],
    ["42b","Team Captain Cricket!",2,3.65,4.05,null,[]],
    ["43a","Rebel Without a Whisk!",2,3.70,5.30,null,[]],
    ["43b","Key Slime Bars!",2,4.70,5.90,null,[]],
    ["44","Cutie Pie's Pizza Pies!",2,7.20,10.75,null,["22m","emo"]],
    ["45a","Cherry Delicious!",2,6.40,11.45,null,[]],
    ["45b","Movie Night!",2,2.50,3.25,null,[]],
    ["46a","The April Fools' Joke!",2,1.45,1.80,null,["hol"]],
    ["46b","Dazzle's Birthday Surprise!",2,2.75,3.50,null,[]],
    ["47a","Perfectly Perfect Pancakes!",2,1.30,1.80,null,[]],
    ["47b","The Delivery Game!",2,2.90,3.95,null,[]],
    ["48a","Runaway Rooster!",2,4.90,6.80,null,[]],
    ["48b","Cookie Master!",2,3.85,4.65,null,[]],
    ["49a","I Love Rockin' Rolls!",2,2.15,2.65,null,[]],
    ["49b","A Baby at Marmalady's!",2,4.35,5.25,null,["emo"]],
    ["50","The Legend of the Shadow Bean!",2,10.35,14.95,17.35,["22m"]],
    ["51a","Ice Cream Funday!",2,5.40,10.15,null,[]],
    ["51b","Fairy Food Fails!",2,1.10,1.55,null,[]],
    ["52a","Race to the Fairy Finish!",2,4.80,6.90,null,[]],
    ["52b","Busy, Busy Butterbean!",2,2.10,3.20,null,[]],
    ["53a","Cutie Pie's Checkup!",2,5.00,6.85,null,[]],
    ["53b","Puddle Scout Cookies!",2,2.60,3.30,null,[]],
    ["54a","Sleepy Bean!",2,7.35,12.15,null,[]],
    ["54b","Oldies But Smoothies!",2,1.40,1.80,null,[]],
    ["55","Fairy Pop!",2,6.15,10.40,null,["22m"]],
    ["56a","Firefighter Jasper!",2,2.85,3.65,null,[]],
    ["56b","Cookie to the Rescue!",2,4.60,6.20,null,[]],
    ["57a","Happy Birthday, Cricket!",2,3.15,4.15,null,[]],
    ["57b","Friendly Frank!",2,4.75,9.15,null,[]],
    ["58a","Cricket's First Fairy Finish!",2,3.60,4.40,null,[]],
    ["58b","Tricky Sticky Buns!",2,5.65,9.75,null,[]],
    ["59a","The Big Birthday Hiccup!",2,4.45,6.25,null,[]],
    ["59b","Skater 'Taters!",2,2.20,3.00,null,[]],
    ["60a","The Glowberry Fairy!",2,0.95,0.95,null,[]],
    ["60b","Hello, Marma Team!",2,9.10,13.65,15.65,[]]
  ];

  const ALL_EPS = RAW_ALL_EPS.map(([ep, title, season, origR, nmR, nmUncapped, tags], idx) => ({
    idx, ep, title, season, origR, nmR, nmUncapped: nmUncapped ?? nmR, tags,
    is22m: tags.includes("22m"), startsWithThe: /^The\s/i.test(title)
  }));
  const EP_BY_TITLE = new Map(ALL_EPS.map(e => [e.title, e]));

  const LEVELS = [
    { lv: 1,  name: "Sweet Breeze",     rounds: 4,  clearBonus: 2000,   parfait: 6, smoothie: 0, berry: 0, berryName: "Plain Berries", hpNote: "Normal HP",    color: "#57d9ff", bgA: "#112438", bgB: "#1a2f4d", glow: "rgba(87,217,255,0.30)",  endurance: 0.00, hpPenalty: 0.00 },
    { lv: 2,  name: "Mild Stroll",      rounds: 6,  clearBonus: 5000,   parfait: 5, smoothie: 1, berry: 0, berryName: "Plain Berries", hpNote: "Normal HP",    color: "#77f268", bgA: "#12261e", bgB: "#1d382d", glow: "rgba(119,242,104,0.28)", endurance: 0.12, hpPenalty: 0.00 },
    { lv: 3,  name: "Zesty Expedition", rounds: 7,  clearBonus: 10000,  parfait: 4, smoothie: 2, berry: 0, berryName: "Plain Berries", hpNote: "Normal HP",    color: "#ffe047", bgA: "#241f12", bgB: "#3a2f18", glow: "rgba(255,224,71,0.26)",  endurance: 0.22, hpPenalty: 0.00 },
    { lv: 4,  name: "Spicy Adventure",  rounds: 8,  clearBonus: 18000,  parfait: 3, smoothie: 3, berry: 0, berryName: "Plain Berries", hpNote: "Normal HP",    color: "#ff9e33", bgA: "#2b1912", bgB: "#422416", glow: "rgba(255,158,51,0.30)",  endurance: 0.35, hpPenalty: 0.00 },
    { lv: 5,  name: "Sizzling Threat",  rounds: 9,  clearBonus: 30000,  parfait: 2, smoothie: 4, berry: 0, berryName: "Plain Berries", hpNote: "HP ↓ (85%)",   color: "#ff6238", bgA: "#2c1317", bgB: "#471c22", glow: "rgba(255,98,56,0.34)",   endurance: 0.50, hpPenalty: 0.25 },
    { lv: 6,  name: "Fiery Showdown",   rounds: 10, clearBonus: 45000,  parfait: 1, smoothie: 5, berry: 0, berryName: "Plain Berries", hpNote: "HP ↓ (80%)",   color: "#ff3352", bgA: "#2a101d", bgB: "#441528", glow: "rgba(255,51,82,0.36)",   endurance: 0.65, hpPenalty: 0.38 },
    { lv: 7,  name: "Infernal Crisis",  rounds: 13, clearBonus: 70000,  parfait: 0, smoothie: 6, berry: 0, berryName: "Plain Berries", hpNote: "No Full Heal", color: "#e6226f", bgA: "#250f24", bgB: "#3d1438", glow: "rgba(230,34,111,0.38)",  endurance: 0.90, hpPenalty: 0.55 },
    { lv: 8,  name: "Soul Melter",      rounds: 13, clearBonus: 100000, parfait: 0, smoothie: 0, berry: 3, berryName: "Plain Berries", hpNote: "HP ↓↓ (65%)",  color: "#c83aff", bgA: "#1c0e2f", bgB: "#33144e", glow: "rgba(200,58,255,0.38)",  endurance: 1.05, hpPenalty: 0.85 },
    { lv: 9,  name: "Soul Melter EX",   rounds: 14, clearBonus: 150000, parfait: 0, smoothie: 0, berry: 2, berryName: "Plain Berries", hpNote: "HP ↓↓↓ (55%)", color: "#ff2f92", bgA: "#1f0928", bgB: "#3b0e36", glow: "rgba(255,47,146,0.42)",  endurance: 1.25, hpPenalty: 1.10 },
    { lv: 10, name: "Soul Melter Z",    rounds: 15, clearBonus: 250000, parfait: 0, smoothie: 0, berry: 2, berryName: "Crumb Cookies", hpNote: "Min HP (50%)", color: "#ffd166", bgA: "#10081c", bgB: "#25113a", glow: "rgba(255,119,183,0.45)", endurance: 1.45, hpPenalty: 1.35 }
  ];

  const RULESETS = [
    { id: "standard",    label: "Standard",           icon: "🧚" },
    { id: "nomagic",     label: "No Magic & Wings",   icon: "🪽" },
    { id: "std_the",     label: "Standard + \"The\"", icon: "📖" },
    { id: "nomagic_the", label: "No-Magic + \"The\"", icon: "⚡" }
  ];

  const LINEUP_TITLES = {
    standard: {
      1: ["Pizza Party!","Copykitties!","Tic Tac Tomato!","Cinnamon the Elephant!"],
      2: ["Dazzle Loves to Sing!","The Glowberry Fairy!","Fairy Food Fails!","The Big Tomato!","The Messy Barbecue!","Slumber Party!"],
      3: ["Perfectly Perfect Pancakes!","The April Fools' Joke!","Cricket Goes Camping!","Friendship Pretzels!","Fairy Fancy!","Spring Has Sprung!","Grandma Nana Banana Bread"],
      4: ["Spring Has Sprung!","I Love Rockin' Rolls!","Poppy's Fortune!","The Starlight Cupcake Surprise!","A Fairy Sneezy Day!","The Missing Veggies!","The Wild Tooth Chase","Butterbean's Is Closing!"],
      5: ["Firefighter Jasper!","The Delivery Game!","The Marmalady Sisters!","Cricket Delivers!","Fairy Berry Parfait!","Lots and Lots of Lemons!","The Great Egg Hunt!","Fluttercakes!","Boss for the Day!"],
      6: ["Rebel Without a Whisk!","Cookie Master!","The Hawaiian Luau!","Where's Cookie?","The Breadstick Bicycle!","The Queen of Quiche!","Butterbean Babysits!","Rainbow Noodle Soup","Key Slime Bars!","A Bean for Halloween!"],
      7: ["The Queen of Quiche!","The Puddlebrook Gold Rush!","A Grilled Cheese for the Big Cheese!","Friendly Frank!","Race to the Fairy Finish!","Runaway Rooster!","Cutie Pie's Checkup!","Flutter Butter!","Dazzle's Cake-tastrophe!","The Sugar Plum Fairy!","The Grand Opening!","The Splat Spot!","The Takeout Window!"],
      8: ["Flutter Butter!","No Way, Soufflé!","Cricket's Get Well Wagon!","Ice Cream Funday!","The Towering Tower of Crepes!","Wedding Cake Switcheroo","Tricky Sticky Buns!","Poppy's Cooking Class!","Cricket's Forever Friend","Fairy Pop!","Monkey Cookie Escape!","Cutie Pie's Pizza Pies!","The Fairy Bean Adventure!"],
      9: ["The Grand Opening!","The Towering Tower of Crepes!","Tricky Sticky Buns!","Poppy's Cooking Class!","The Splat Spot!","Cricket's Forever Friend","Fairy Pop!","The Takeout Window!","Monkey Cookie Escape!","Cherry Delicious!","EZ-PZ!","Sleepy Bean!","Oopsie Doodle!","Hello, Marma Team!"],
      10:["Wedding Cake Switcheroo","The Splat Spot!","Cricket's Forever Friend","Fairy Pop!","The Takeout Window!","Monkey Cookie Escape!","Cherry Delicious!","EZ-PZ!","Cutie Pie's Pizza Pies!","Sleepy Bean!","The Gingerbread Man!","The Fairy Bean Adventure!","Oopsie Doodle!","Hello, Marma Team!","The Legend of the Shadow Bean!"]
    },
    nomagic: {
      1: ["Pizza Party!","Copykitties!","Tic Tac Tomato!","Cinnamon the Elephant!"],
      2: ["Dazzle Loves to Sing!","The Glowberry Fairy!","Fairy Food Fails!","The Messy Barbecue!","Perfectly Perfect Pancakes!","Cricket Goes Camping!"],
      3: ["Bad Luck Jasper!","Fairy Cozy Cocoa!","Friendship Pretzels!","The New Neighbors!","Fairy Fancy!","Grandma Nana Banana Bread","A Fairy Sneezy Day!"],
      4: ["Skater 'Taters!","Cricket's the Boss!","Movie Night!","The Missing Veggies!","Surprise Cake!","Firefighter Jasper!","The Wild Tooth Chase","Tough Customers!"],
      5: ["The Marmalady Sisters!","Café Ballet","Summer Slushies!","Switchin' in the Kitchen!","Fairy Happy Thanksgiving!","Jasper Learns to Bake!","The Perfect Picnic!","Cricket's Treasure Hunt","Poppy's Lost Cookbook!"],
      6: ["The Queen of Quiche!","The Breadstick Bicycle!","Where's Cookie?","Butterbean Babysits!","A Grilled Cheese for the Big Cheese!","The Big Birthday Hiccup!","A Bean for Halloween!","No Way, Soufflé!","Runaway Rooster!","Race to the Fairy Finish!"],
      7: ["Cricket's Forever Friend","Dazzle's Cake-tastrophe!","The Grand Opening!","The Sugar Plum Fairy!","Cutie Pie's Checkup!","Poppy's Cooking Class!","Wedding Cake Switcheroo","The Splat Spot!","Cricket's Get Well Wagon!","The Towering Tower of Crepes!","Flutter Butter!","Friendly Frank!","Tricky Sticky Buns!"],
      8: ["Cutie Pie's Checkup!","Wedding Cake Switcheroo","The Splat Spot!","Cricket's Get Well Wagon!","The Towering Tower of Crepes!","Flutter Butter!","Friendly Frank!","The Takeout Window!","Tricky Sticky Buns!","Ice Cream Funday!","Fairy Pop!","EZ-PZ!","Cherry Delicious!"],
      9: ["The Towering Tower of Crepes!","Flutter Butter!","Friendly Frank!","The Takeout Window!","Tricky Sticky Buns!","Ice Cream Funday!","Fairy Pop!","Cutie Pie's Pizza Pies!","EZ-PZ!","Monkey Cookie Escape!","Cherry Delicious!","Sleepy Bean!","The Fairy Bean Adventure!","Hello, Marma Team!"],
      10:["Friendly Frank!","The Takeout Window!","Tricky Sticky Buns!","Ice Cream Funday!","Fairy Pop!","Cutie Pie's Pizza Pies!","EZ-PZ!","Monkey Cookie Escape!","Cherry Delicious!","Sleepy Bean!","The Gingerbread Man!","The Fairy Bean Adventure!","Hello, Marma Team!","Oopsie Doodle!","The Legend of the Shadow Bean!"]
    },
    std_the: {
      1: ["Pizza Party!","Copykitties!","Tic Tac Tomato!","Cinnamon the Elephant!"],
      2: ["Dazzle Loves to Sing!","Fairy Food Fails!","Stella Sprinkles!","Perfectly Perfect Pancakes!","Oldies But Smoothies!","Fairy Cozy Cocoa!"],
      3: ["Slumber Party!","Cricket Goes Camping!","Bad Luck Jasper!","Friendship Pretzels!","Fairy Fancy!","Spring Has Sprung!","Busy, Busy Butterbean!"],
      4: ["I Love Rockin' Rolls!","Skater 'Taters!","Poppy's Fortune!","Grandma Nana Banana Bread","A Recipe for Friendship!","A Fairy Peachy Day!","Movie Night!","A Fairy Sneezy Day!"],
      5: ["Butterbean's Is Closing!","Cricket's First Menu!","Cricket Delivers!","Upside-Down Frown Cake!","Café Ballet","Lots and Lots of Lemons!","Summer Slushies!","Team Captain Cricket!","Cricket's Treasure Hunt"],
      6: ["Fluttercakes!","Jasper Learns to Bake!","Where's Cookie?","Green Machine to the Rescue!","Poppy's Lost Cookbook!","Rainbow Noodle Soup","Key Slime Bars!","A Bean for Halloween!","Dazzle's Cake-tastrophe!","Cricket's Get Well Wagon!"],
      7: ["Ice Cream Funday!","Wedding Cake Switcheroo","Tricky Sticky Buns!","Poppy's Cooking Class!","Cricket's Forever Friend","Fairy Pop!","Monkey Cookie Escape!","Cherry Delicious!","EZ-PZ!","Cutie Pie's Pizza Pies!","Sleepy Bean!","Oopsie Doodle!","Hello, Marma Team!"],
      8: ["The Glowberry Fairy!","The Big Tomato!","The Messy Barbecue!","The April Fools' Joke!","The New Neighbors!","The Starlight Cupcake Surprise!","The Missing Veggies!","The Sweetest Ride","The Wild Tooth Chase","The Delivery Game!","The Marmalady Sisters!","The Great Egg Hunt!","The Hawaiian Luau!"],
      9: ["The Great Egg Hunt!","The Hawaiian Luau!","The Perfect Picnic!","The Breadstick Bicycle!","The Queen of Quiche!","The Big Birthday Hiccup!","The Puddlebrook Gold Rush!","The Sugar Plum Fairy!","The Grand Opening!","The Towering Tower of Crepes!","The Splat Spot!","The Takeout Window!","The Gingerbread Man!","The Fairy Bean Adventure!"],
      10:["The Great Egg Hunt!","The Hawaiian Luau!","The Perfect Picnic!","The Breadstick Bicycle!","The Queen of Quiche!","The Big Birthday Hiccup!","The Puddlebrook Gold Rush!","The Sugar Plum Fairy!","The Grand Opening!","The Towering Tower of Crepes!","The Splat Spot!","The Takeout Window!","The Gingerbread Man!","The Fairy Bean Adventure!","The Legend of the Shadow Bean!"]
    },
    nomagic_the: {
      1: ["Pizza Party!","Copykitties!","Tic Tac Tomato!","Cinnamon the Elephant!"],
      2: ["Dazzle Loves to Sing!","Fairy Food Fails!","Stella Sprinkles!","Slumber Party!","Perfectly Perfect Pancakes!","Oldies But Smoothies!"],
      3: ["Cricket Goes Camping!","Bad Luck Jasper!","Fairy Cozy Cocoa!","Friendship Pretzels!","Fairy Fancy!","A Recipe for Friendship!","Grandma Nana Banana Bread"],
      4: ["Spring Has Sprung!","Poppy's Fortune!","A Fairy Sneezy Day!","Skater 'Taters!","A Fairy Peachy Day!","Cricket the Flower Girl!","Cricket's the Boss!","Movie Night!"],
      5: ["Surprise Cake!","Firefighter Jasper!","Tough Customers!","Lots and Lots of Lemons!","Café Ballet","Summer Slushies!","Switchin' in the Kitchen!","Fairy Happy Thanksgiving!","Jasper Learns to Bake!"],
      6: ["A Baby at Marmalady's!","Cricket's Treasure Hunt","Where's Cookie?","Key Slime Bars!","Butterbean Babysits!","Green Machine to the Rescue!","Cricket's Forever Friend","A Bean for Halloween!","No Way, Soufflé!","Race to the Fairy Finish!"],
      7: ["Cricket's Get Well Wagon!","Flutter Butter!","Friendly Frank!","Tricky Sticky Buns!","Ice Cream Funday!","Fairy Pop!","Cutie Pie's Pizza Pies!","EZ-PZ!","Monkey Cookie Escape!","Cherry Delicious!","Sleepy Bean!","Hello, Marma Team!","Oopsie Doodle!"],
      8: ["The Glowberry Fairy!","The Messy Barbecue!","The April Fools' Joke!","The Big Tomato!","The New Neighbors!","The Starlight Cupcake Surprise!","The Missing Veggies!","The Sweetest Ride","The Wild Tooth Chase","The Delivery Game!","The Marmalady Sisters!","The Great Egg Hunt!","The Hawaiian Luau!"],
      9: ["The Great Egg Hunt!","The Hawaiian Luau!","The Perfect Picnic!","The Queen of Quiche!","The Breadstick Bicycle!","The Puddlebrook Gold Rush!","The Big Birthday Hiccup!","The Sugar Plum Fairy!","The Grand Opening!","The Towering Tower of Crepes!","The Splat Spot!","The Takeout Window!","The Gingerbread Man!","The Fairy Bean Adventure!"],
      10:["The Great Egg Hunt!","The Hawaiian Luau!","The Perfect Picnic!","The Queen of Quiche!","The Breadstick Bicycle!","The Puddlebrook Gold Rush!","The Big Birthday Hiccup!","The Sugar Plum Fairy!","The Grand Opening!","The Towering Tower of Crepes!","The Splat Spot!","The Takeout Window!","The Gingerbread Man!","The Fairy Bean Adventure!","The Legend of the Shadow Bean!"]
    }
  };

  const PLAYLISTS = [
    { id: "campaign", label: "Campaign (10 Levels)", clearBonus: 0, stock: null, titles: null },
    { id: "specials22", label: "22m Specials (9)", clearBonus: 90000, stock: [0,2,1], titles: ["A Bean for Halloween!","The Sugar Plum Fairy!","The Grand Opening!","The Towering Tower of Crepes!","Fairy Pop!","Cutie Pie's Pizza Pies!","The Fairy Bean Adventure!","Oopsie Doodle!","The Legend of the Shadow Bean!"] },
    { id: "s1", label: "Season 1 Rush (12)", clearBonus: 85000, stock: [1,2,0], titles: ["The Breadstick Bicycle!","Poppy's Lost Cookbook!","A Bean for Halloween!","Flutter Butter!","No Way, Soufflé!","The Sugar Plum Fairy!","Cricket's Get Well Wagon!","The Grand Opening!","The Towering Tower of Crepes!","Poppy's Cooking Class!","The Fairy Bean Adventure!","Oopsie Doodle!"] },
    { id: "s2", label: "Season 2 Rush (12)", clearBonus: 120000, stock: [0,1,2], titles: ["Friendly Frank!","Runaway Rooster!","Ice Cream Funday!","Tricky Sticky Buns!","The Splat Spot!","Fairy Pop!","Cherry Delicious!","EZ-PZ!","Cutie Pie's Pizza Pies!","Sleepy Bean!","Hello, Marma Team!","The Legend of the Shadow Bean!"] },
    { id: "holiday", label: "Holiday Rush (5)", clearBonus: 25000, stock: [2,2,0], titles: ["The April Fools' Joke!","The Great Egg Hunt!","Fairy Happy Thanksgiving!","A Bean for Halloween!","The Sugar Plum Fairy!"] },
    { id: "emotional", label: "Emotional Rush (5)", clearBonus: 35000, stock: [1,2,0], titles: ["Dazzle's Tea-riffic Teapot!","Where's Cookie?","A Baby at Marmalady's!","Cricket's Forever Friend","Cutie Pie's Pizza Pies!"] },
    { id: "custom", label: "Custom Draft", clearBonus: 50000, stock: [1,2,1], titles: null }
  ];

  const RANK_SCALES = [
    { id: "balanced",    label: "Balanced S+ → E",             fullLabel: "Balanced S+ → E (Default · Bonus %)" },
    { id: "generous",    label: "Generous S+ → E",             fullLabel: "Generous S+ → E (Kid-Friendly)" },
    { id: "strict",      label: "Strict S+ → E",               fullLabel: "Strict S+ → E (Arcade Grind)" },
    { id: "competitive", label: "Competitive SSS → D",         fullLabel: "Competitive SSS → D (Rhythm / DMC)" },
    { id: "school",      label: "Classic School S → F",        fullLabel: "Classic School S → F" },
    { id: "compact",     label: "Compact S+ → C",              fullLabel: "Compact Arcade S+ → C" },
    { id: "subgraded",   label: "Sub-Graded A+…D−",            fullLabel: "Sub-Graded S+ / A+…D− / E" },
    { id: "legacy",      label: "Legacy Opt. 1 (D/E/F Fail)",  fullLabel: "Legacy Option 1 (Total % + D/E/F on Fail)" }
  ];

  global.CafeData = {
    ETOH_TIERS, CHARACTERS, CAFE_TOOLS, PAR_MODES,
    ALL_EPS, EP_BY_TITLE, LEVELS, RULESETS, LINEUP_TITLES, PLAYLISTS, RANK_SCALES
  };
})(window);