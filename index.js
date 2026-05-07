console.log("Bot starting...");

require('dotenv').config();

const {
  Client,
  GatewayIntentBits,
  Events,
  REST,
  Routes,
  SlashCommandBuilder
} = require('discord.js');

const fs = require("fs");

const PREFIX = "!";

// =====================
// 🔑 REAL IDS (FIXED)
// =====================
const CLIENT_ID = "1501049054610587730";
const GUILD_ID = "1501341214123757698";

// =====================
// 💾 STORAGE
// =====================

// warnings
let warnData = {};

if (fs.existsSync("./warnings.json")) {
  warnData = JSON.parse(fs.readFileSync("./warnings.json"));
}

function saveWarnings() {
  fs.writeFileSync("./warnings.json", JSON.stringify(warnData, null, 2));
}

// XP system
const userXP = new Map();

// anti-spam
const userMessages = new Map();

// =====================
// ⚡ SLASH COMMANDS
// =====================
const commands = [
  new SlashCommandBuilder()
    .setName('kick')
    .setDescription('Kick a user')
    .addUserOption(option =>
      option.setName('user')
        .setDescription('User')
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName('warn')
    .setDescription('Warn a user')
    .addUserOption(option =>
      option.setName('user')
        .setDescription('User')
        .setRequired(true)
    )
    .addStringOption(option =>
      option.setName('reason')
        .setDescription('Reason')
    ),

  new SlashCommandBuilder()
    .setName('warnings')
    .setDescription('Check warnings')
    .addUserOption(option =>
      option.setName('user')
        .setDescription('User')
    )
].map(c => c.toJSON());

const rest = new REST({ version: '10' }).setToken(process.env.TOKEN);

(async () => {
  try {
    console.log("Registering slash commands...");

    await rest.put(
      Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID),
      { body: commands }
    );

    console.log("Slash commands registered!");
  } catch (err) {
    console.error(err);
  }
})();

// =====================
// CLIENT
// =====================
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers
  ]
});

// =====================
// READY
// =====================
client.once(Events.ClientReady, (c) => {
  console.log(`${c.user.tag} is online!`);
});

// =====================
// MESSAGE SYSTEM
// =====================
client.on('messageCreate', message => {
  if (message.author.bot) return;

  const msg = message.content.toLowerCase();
  const userId = message.author.id;

  // =====================
  // 🧠 ANTI-SPAM
  // =====================
  if (!userMessages.has(userId)) {
    userMessages.set(userId, []);
  }

  const timestamps = userMessages.get(userId);
  const now = Date.now();

  timestamps.push(now);

  const recent = timestamps.filter(t => now - t < 5000);
  userMessages.set(userId, recent);

  if (recent.length >= 5) {
    message.delete().catch(() => {});
    message.channel.send(`${message.author} stop spamming ⚠️`);
    userMessages.set(userId, []);
    return;
  }

  // caps spam
  if (msg.length > 5) {
    const caps = message.content.replace(/[^A-Z]/g, "").length;
    const letters = message.content.replace(/[^a-zA-Z]/g, "").length;

    if (letters > 0 && caps / letters > 0.8) {
      message.delete().catch(() => {});
      message.channel.send(`${message.author} stop using caps ⚠️`);
      return;
    }
  }

  // emoji spam
  const emojiCount =
    (message.content.match(/<a?:\w+:\d+>|[\u{1F300}-\u{1FAFF}]/gu) || []).length;

  if (emojiCount > 6) {
    message.delete().catch(() => {});
    message.channel.send(`${message.author} too many emojis ⚠️`);
    return;
  }

  // =====================
  // 📊 XP SYSTEM
  // =====================
  if (!userXP.has(userId)) {
    userXP.set(userId, { xp: 0, level: 1 });
  }

  let data = userXP.get(userId);

  data.xp += 10;

  let requiredXP = data.level * 100;

  if (data.xp >= requiredXP) {
    data.level += 1;
    data.xp = 0;

    message.channel.send(`📈 ${message.author} leveled up to **Level ${data.level}**!`);
  }

  userXP.set(userId, data);

  // =====================
  // 🛡️ WARN SYSTEM + AUTO MUTE
  // =====================
  if (message.content.startsWith(`${PREFIX}warn`)) {

    if (!message.member.permissions.has("ModerateMembers")) {
      return message.reply("No permission.");
    }

    const member = message.mentions.members.first();
    if (!member) return message.reply("Usage: !warn @user reason");

    const reason = message.content.split(" ").slice(2).join(" ") || "No reason";

    if (!warnData[member.id]) {
      warnData[member.id] = [];
    }

    warnData[member.id].push({
      reason,
      date: Date.now()
    });

    saveWarnings();

    // AUTO MUTE
    if (warnData[member.id].length >= 3) {
      if (member.moderatable) {
        member.timeout(60 * 1000 * 30)
          .then(() => {
            message.channel.send(`🔇 ${member.user.tag} muted (3 warnings)`);
          });
      }

      warnData[member.id] = [];
      saveWarnings();
    }

    message.channel.send(`⚠️ ${member.user.tag} warned: ${reason}`);
  }

  // =====================
  // 📊 WARNINGS CHECK
  // =====================
  if (message.content.startsWith(`${PREFIX}warnings`)) {

    const member = message.mentions.members.first() || message.member;
    const warns = warnData[member.id] || [];

    if (warns.length === 0) {
      return message.reply(`${member.user.tag} has no warnings.`);
    }

    const list = warns.map((w, i) => `${i + 1}. ${w.reason}`).join("\n");

    message.channel.send(`📊 Warnings for ${member.user.tag}:\n\n${list}`);
  }
});

// =====================
// ⚡ SLASH COMMANDS
// =====================
client.on(Events.InteractionCreate, async interaction => {
  if (!interaction.isChatInputCommand()) return;

  // /kick
  if (interaction.commandName === "kick") {
    if (!interaction.member.permissions.has("KickMembers")) {
      return interaction.reply({ content: "No permission.", ephemeral: true });
    }

    const user = interaction.options.getUser("user");

    const member = await interaction.guild.members.fetch(user.id);
    await member.kick();

    interaction.reply(`${user.tag} kicked 👢`);
  }

  // /warn
  if (interaction.commandName === "warn") {
    if (!interaction.member.permissions.has("ModerateMembers")) {
      return interaction.reply({ content: "No permission.", ephemeral: true });
    }

    const user = interaction.options.getUser("user");
    const reason = interaction.options.getString("reason") || "No reason";

    if (!warnData[user.id]) warnData[user.id] = [];

    warnData[user.id].push({
      reason,
      date: Date.now()
    });

    saveWarnings();

    interaction.reply(`⚠️ ${user.tag} warned: ${reason}`);
  }

  // /warnings
  if (interaction.commandName === "warnings") {

    const user = interaction.options.getUser("user") || interaction.user;
    const warns = warnData[user.id] || [];

    if (warns.length === 0) {
      return interaction.reply(`${user.tag} has no warnings.`);
    }

    const list = warns.map((w, i) => `${i + 1}. ${w.reason}`).join("\n");

    interaction.reply(`📊 Warnings for ${user.tag}:\n\n${list}`);
  }
});

// =====================
// 👋 WELCOME
// =====================
client.on('guildMemberAdd', member => {
  const channel = member.guild.channels.cache.get("1501341214727864400");
  if (!channel) return;

  channel.send(`👋 Welcome ${member.user.tag}!`);
});

// =====================
// 👋 LEAVE
// =====================
client.on('guildMemberRemove', member => {
  const channel = member.guild.channels.cache.get("1501341214727864400");
  if (!channel) return;

  channel.send(`👋 ${member.user.tag} left.`);
});

// =====================
// 🔐 LOGIN
// =====================
client.login(process.env.TOKEN);