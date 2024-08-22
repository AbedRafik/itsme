const express = require("express");
const http = require("http");
const mineflayer = require('mineflayer');
const pvp = require('mineflayer-pvp').plugin;
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder');
const armorManager = require('mineflayer-armor-manager');
const AutoAuth = require('mineflayer-auto-auth');
const { Configuration, OpenAIApi } = require('openai');
const app = express();
require('dotenv').config(); // لتحميل متغيرات البيئة

// إعدادات OpenAI
const configuration = new Configuration({
  apiKey: process.env.OPENAI_API_KEY // استخدم متغير البيئة هنا
});
const openai = new OpenAIApi(configuration);

app.use(express.json());

app.get("/", (_, res) => res.sendFile(__dirname + "/index.html"));
app.listen(process.env.PORT);

setInterval(() => {
  http.get(`http://${process.env.PROJECT_DOMAIN}.repl.co/`);
}, 224000);

function createBot() {
  const bot = mineflayer.createBot({
    host: 'play.darkoplol101.online',
    version: 1.21,
    username: 'ServerBot',
    port: 2553,
    plugins: [AutoAuth],
    AutoAuth: process.env.BOT_PASSWORD // استخدم متغير البيئة هنا
  });

  bot.loadPlugin(pvp);
  bot.loadPlugin(armorManager);
  bot.loadPlugin(pathfinder);

  bot.once('spawn', () => {
    bot.chat('/login bot123456');
    equipBestGear();
  });

  function equipBestGear() {
    const bestArmor = ['diamond_helmet', 'diamond_chestplate', 'diamond_leggings', 'diamond_boots'];
    const bestWeapons = ['diamond_sword', 'diamond_axe'];

    bestArmor.forEach(async (armorPiece) => {
      const item = bot.inventory.items().find(i => i.name === armorPiece);
      if (item) {
        await bot.equip(item, 'head');
      }
    });

    bestWeapons.forEach(async (weapon) => {
      const item = bot.inventory.items().find(i => i.name === weapon);
      if (item) {
        await bot.equip(item, 'hand');
      }
    });
  }

  bot.on('playerCollect', (collector, itemDrop) => {
    if (collector !== bot.entity) return;

    setTimeout(() => {
      const sword = bot.inventory.items().find(item => item.name.includes('sword'));
      if (sword) bot.equip(sword, 'hand');
    }, 150);

    setTimeout(() => {
      const shield = bot.inventory.items().find(item => item.name.includes('shield'));
      if (shield) bot.equip(shield, 'off-hand');
    }, 250);
  });

  let guardPos = null;

  function guardArea(pos) {
    guardPos = pos.clone();
    if (!bot.pvp.target) {
      moveToGuardPos();
    }
  }

  function stopGuarding() {
    guardPos = null;
    bot.pvp.stop();
    bot.pathfinder.setGoal(null);
  }

  function moveToGuardPos() {
    const mcData = require('minecraft-data')(bot.version);
    bot.pathfinder.setMovements(new Movements(bot, mcData));
    bot.pathfinder.setGoal(new goals.GoalBlock(guardPos.x, guardPos.y, guardPos.z));
  }

  bot.on('stoppedAttacking', () => {
    if (guardPos) {
      moveToGuardPos();
    }
  });

  bot.on('physicTick', () => {
    if (bot.pvp.target) return;
    if (bot.pathfinder.isMoving()) return;

    const entity = bot.nearestEntity();
    if (entity) bot.lookAt(entity.position.offset(0, entity.height, 0));

    if (guardPos) {
      const filter = e => e.type === 'mob' && e.position.distanceTo(bot.entity.position) < 16 && e.mobType !== 'Armor Stand';
      const entity = bot.nearestEntity(filter);
      if (entity && entity.health >= 10) { // 5 قلوب = 10 صحة
        bot.pvp.attack(entity);
      }
    }
  });

  bot.on('attack', () => {
    setTimeout(() => {
      if (bot.pvp.target) {
        bot.pvp.attack(bot.pvp.target);
      }
    }, 100); // تقليل التأخير بين النقرات لتحسين CPS
  });

  bot.on('physicTick', () => {
    if (!guardPos) return;
    const filter = e => e.type === 'mob' && e.position.distanceTo(bot.entity.position) < 16 && e.mobType !== 'Armor Stand';
    const entity = bot.nearestEntity(filter);
    if (entity && entity.health >= 10) { // 5 قلوب = 10 صحة
      bot.pvp.attack(entity);
    }
  });

  const itemTranslations = {
    "دايمند": "diamond",
    "حديد": "iron",
    "ذهب": "gold",
    "فحم": "coal",
    "خشب": "wood",
    "حجر": "stone",
    "زجاج": "glass",
    "تفاحة ذهبية": "golden_apple"
  };

  function giveItemToPlayer(playerName, itemName) {
    const player = bot.players[playerName];
    if (!player) {
      bot.chat(`لم أتمكن من العثور على اللاعب ${playerName}.`);
      return;
    }

    const englishItemName = itemTranslations[itemName];
    if (!englishItemName) {
      bot.chat(`العنصر "${itemName}" غير معروف.`);
      return;
    }

    const item = bot.inventory.items().find(i => i.name.includes(englishItemName));
    if (item) {
      bot.tossStack(item)
        .then(() => {
          bot.chat(`لقد أعطيت ${playerName} ${itemName}.`);
        })
        .catch(err => {
          bot.chat(`لم أتمكن من إعطاء ${itemName} لـ ${playerName}.`);
          console.error(err);
        });
    } else {
      bot.chat(`لا أملك ${itemName} في المخزون.`);
    }
  }

  bot.on('chat', async (username, message) => {
    if (message === 'guard') {
      const player = bot.players[username];
      if (player) {
        bot.chat('سأبدأ في الحراسة!');
        guardArea(player.entity.position);
      }
    } else if (message === 'stop') {
      bot.chat('سأتوقف عن الحراسة!');
      stopGuarding();
    } else if (message.startsWith('اعطني ')) {
      const itemName = message.slice(7).trim(); // إزالة كلمة "اعطني" من الرسالة
      giveItemToPlayer(username, itemName);
    } else if (message === 'سامحني') {
      bot.chat(`لقد سامحتك يا ${username}.`);
    } else {
      const aiResponse = await getAIResponse(message);
      bot.chat(aiResponse);
    }
  });

  bot.on('spawn', async () => {
    const message = 'أهلاً بكم في البيئة المحيطة!';
    const aiResponse = await getAIResponse(message);
    bot.chat(aiResponse);
  });

  bot.on('entitySpawn', async (entity) => {
    if (entity.type === 'mob' || entity.type === 'player') {
      const message = `لقد ظهرت ${entity.name} في محيطي.`;
      const aiResponse = await getAIResponse(message);
      bot.chat(aiResponse);
    }
  });

  bot.on('blockUpdate', async (oldBlock, newBlock) => {
    const message = `تغيرت الكتلة من ${oldBlock.name} إلى ${newBlock.name}.`;
    const aiResponse = await getAIResponse(message);
    bot.chat(aiResponse);
  });

  async function getAIResponse(message) {
    try {
      const response = await openai.createCompletion({
        model: 'text-davinci-003',
        prompt: message,
        max_tokens: 150
      });
      return response.data.choices[0].text.trim();
    } catch (error) {
      console.error('Error with OpenAI API:', error);
      return 'عذرًا، لم أتمكن من معالجة طلبك.';
    }
  }

  bot.on('kicked', console.log);
  bot.on('error', console.log);
  bot.on('end', createBot);
}

createBot();



