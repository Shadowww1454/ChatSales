// index.js
// Telegram sales bot for RU audience: eSIM, foreign SIMs/cards, card-obtaining tours, cross‑border purchases.
// Stack: Node.js, Telegraf (Telegram Bot API), Express (webhooks), Axios (CryptoBot API), LowDB (JSON storage).
// Hosting: Replit (always-on), Webhooks: /telegram for Telegram, /cryptobot for Crypto Pay callbacks.
// Language: Russian-first. Admin tools included. Catalog-driven.

import 'dotenv/config';
import express from 'express';
import { Telegraf, Markup } from 'telegraf';
import axios from 'axios';
import { Low } from 'lowdb';
import { JSONFile } from 'lowdb/node';
import crypto from 'crypto';

// ===== BRANDING / FORMATTING ADDITIONS =====
// Brand constants (edit name/tagline/support as needed)
const BRAND = {
  name: 'OPT',
  tagline: 'Премиум-магазин: eSIM, зарубежные карты, туры, оплата покупок',
  emoji: '🟩',
  support: '@opt_support'
};

// Optional product images (remote URLs). Replace with your own.
const PRODUCT_MEDIA = {
  'esim-1gb-7d': 'https://i.imgur.com/8aT6o2K.png',
  'esim-5gb-30d': 'https://i.imgur.com/8aT6o2K.png',
  'card-tour-arg': 'https://i.imgur.com/Z4c5b2Q.png',
  'intl-pay-proxy': 'https://i.imgur.com/fO0Kk3U.png'
};

// Helpers for HTML formatting
const HTML = (extra = {}) => ({ parse_mode: 'HTML', disable_web_page_preview: true, ...extra });
const b = (s) => `<b>${s}</b>`;
const i = (s) => `<i>${s}</i>`;
const sep = '──────────';

// Price formatter
const fmtPrice = (p) => `${p.price} ${p.currency}`;

// ------------------ ENV ------------------
const {
  BOT_TOKEN,                 // from @BotFather
  CRYPTO_PAY_API_TOKEN,      // from @CryptoBot -> Crypto Pay
  CRYPTO_PAY_BASE = 'https://pay.crypt.bot/api/',
  WEBHOOK_SECRET,            // random string to protect /telegram path (query token)
  PUBLIC_URL,                // your Replit / custom domain base URL (https)
  ADMIN_IDS,                 // comma-separated Telegram user IDs with admin rights
  DEFAULT_FIAT = 'USD',      // displayed fiat currency for reference
  SIGNATURE_HEADER = 'Crypto-Pay-Api-Signature' // header for HMAC signature from CryptoBot (confirm in docs)
} = process.env;

if (!BOT_TOKEN || !CRYPTO_PAY_API_TOKEN || !PUBLIC_URL) {
  console.error('Missing required env: BOT_TOKEN, CRYPTO_PAY_API_TOKEN, PUBLIC_URL');
  process.exit(1);
}

const ADMIN_SET = new Set(String(ADMIN_IDS || '').split(',').map(s => s.trim()).filter(Boolean));

// ------------------ DB ------------------
const adapter = new JSONFile('db.json');
const db = new Low(adapter, {
  users: {},        // by telegram id
  orders: {},       // by invoice_id
  inventory: {},    // sku -> stock (optional)
  catalog_ver: 1,
});
await db.read();
await db.write();

// ------------------ CRYPTO PAY CLIENT ------------------
const cryptoPay = axios.create({
  baseURL: CRYPTO_PAY_BASE,
  headers: {
    'Crypto-Pay-API-Token': CRYPTO_PAY_API_TOKEN,
    'Content-Type': 'application/json'
  },
  timeout: 15000
});

async function cryptoPayCall(method, params = {}) {
  const res = await cryptoPay.post(method, params);
  if (!res.data?.ok) {
    throw new Error(`CryptoPay error: ${JSON.stringify(res.data)}`);
  }
  return res.data.result;
}

// Helpers
function isAdmin(ctx) {
  return ADMIN_SET.has(String(ctx.from?.id));
}

// ------------------ CATALOG ------------------
// All prices are in USDT by default (supported coins by Crypto Pay). You can map to fiat for display.
// sku must be unique. deliver: "manual" | "file" | "code" | "note" (manual fulfillment default)
const CATALOG = [
  {
    sku: 'esim-1gb-7d',
    title: 'eSIM 1 ГБ / 7 дней (всемирная зона) — мгновенная выдача QR',
    price: 3.9,
    currency: 'USDT',
    deliver: 'manual',
    description: 'Подходит для кратких поездок. Совместимость: iPhone XS и новее, большинство Android с eSIM.'
  },
  {
    sku: 'esim-5gb-30d',
    title: 'eSIM 5 ГБ / 30 дней (Европа)',
    price: 9.9,
    currency: 'USDT',
    deliver: 'manual',
    description: 'EU роуминг. Активация по QR после оплаты.'
  },
  {
    sku: 'card-tour-arg',
    title: 'Тур для получения карты (Аргентина) — сопровождение 1 день',
    price: 49,
    currency: 'USDT',
    deliver: 'note',
    description: 'Консультация, список офисов, требования, сопровождение по шагам.'
  },
  {
    sku: 'intl-pay-proxy',
    title: 'Оплата зарубежного заказа (посредническая услуга) — до 100 USD',
    price: 7,
    currency: 'USDT',
    deliver: 'manual',
    description: 'Вы оплачиваете нам в крипте, мы платим продавцу. Комиссии/риск-флаги обсуждаются заранее.'
  }
];

const SKU_MAP = Object.fromEntries(CATALOG.map(p => [p.sku, p]));

// ------------------ BOT ------------------
const bot = new Telegraf(BOT_TOKEN);

// Unified welcome/header
async function sendWelcome(ctx) {
  const text = [
    `${BRAND.emoji} ${b(BRAND.name)}`,
    i(BRAND.tagline),
    '',
    'Оплата — через CryptoBot. После платежа — выдача инструкции/кода/контакта.',
  ].join('\n');
  await ctx.reply(text, HTML());
  return showMenu(ctx);
}

// ===== Updated /start to use the premium welcome =====
bot.start(async (ctx) => {
  try {
    await ctx.sendChatAction('typing');
    const payload = ctx.startPayload ? decodeURIComponent(ctx.startPayload) : '';
    if (payload && SKU_MAP[payload]) {
      await sendWelcome(ctx);
      return showProduct(ctx, payload);
    }
    return sendWelcome(ctx);
  } catch (e) {
    console.error('start err', e);
  }
});

bot.command('menu', ctx => showMenu(ctx));

// ===== REPLACED: prettier main menu with clean buttons =====
async function showMenu(ctx) {
  const buttons = CATALOG.map(p => [Markup.button.callback(`🛒 ${p.title} • ${fmtPrice(p)}`, `p:${p.sku}`)]);
  buttons.push([Markup.button.callback('📦 Мои заказы', 'orders')]);
  if (isAdmin(ctx)) buttons.push([Markup.button.callback('🛠 Админ: сводка', 'admin')]);

  const text = [
    `${b('Каталог')}`,
    sep,
    ...CATALOG.map(p => `• ${b(p.title)}\n  ${i(p.description || '—')}\n  ${i('Цена:')} ${fmtPrice(p)}`),
  ].join('\n');

  return ctx.reply(text, { ...Markup.inlineKeyboard(buttons), ...HTML() });
}

bot.action(/p:(.+)/, async ctx => {
  const sku = ctx.match[1];
  await ctx.answerCbQuery();
  return showProduct(ctx, sku);
});

// ===== REPLACED: product card with photo + styled caption =====
async function showProduct(ctx, sku) {
  const p = SKU_MAP[sku];
  if (!p) return ctx.reply('Товар не найден.', HTML());

  const caption = [
    `${b(p.title)}`,
    p.description ? p.description : '',
    '',
    `${b('Цена:')} ${fmtPrice(p)}`,
    i('Оплата через CryptoBot • выдача после подтверждения'),
  ].join('\n').trim();

  const kb = Markup.inlineKeyboard([
    [Markup.button.callback('💳 Купить', `buy:${p.sku}`)],
    [Markup.button.url('🔗 Поделиться', `https://t.me/${bot.botInfo.username}?start=${encodeURIComponent(p.sku)}`)],
    [Markup.button.callback('⬅️ Назад в каталог', 'back')]
  ]);

  if (PRODUCT_MEDIA[p.sku]) {
    return ctx.replyWithPhoto(PRODUCT_MEDIA[p.sku], { caption, ...HTML(), ...kb });
  }
  return ctx.reply(caption, { ...HTML(), ...kb });
}

// Make "back" action reuse the styled menu
bot.action('back', async ctx => {
  await ctx.answerCbQuery();
  return showMenu(ctx);
});

// ===== Extra info commands (optional, premium microcopy) =====
bot.command('about', async (ctx) => {
  const text = [
    `${b(BRAND.name)} — ${i('цифровые услуги премиум-класса')}`,
    '• Мгновенная выдача eSIM и инструкций',
    '• Прозрачные цены, поддержка без очереди',
    `• Поддержка: ${BRAND.support}`,
  ].join('\n');
  await ctx.reply(text, HTML());
});

bot.command('terms', async (ctx) => {
  const text = [
    b('Правила магазина'),
    sep,
    '• Возврат для неактивированных eSIM — по обращению в поддержку.',
    '• Для посреднических оплат — чек/скрин платежа обязателен.',
    '• Срок действия ссылок/QR может быть ограничен провайдерами.',
    `• Контакты поддержки: ${BRAND.support}`,
  ].join('\n');
  await ctx.reply(text, HTML());
});

bot.action('orders', async ctx => {
  await ctx.answerCbQuery();
  const uid = String(ctx.from.id);
  const my = Object.values(db.data.orders).filter(o => o.user_id === uid).sort((a,b)=>b.ts-a.ts);
  if (!my.length) return ctx.reply('Заказы не найдены.');
  const lines = my.slice(0, 10).map(o => `#${o.invoice_id} — ${o.sku} — ${o.amount} ${o.currency} — ${o.status}`);
  return ctx.reply(lines.join('\n'));
});

bot.action(/buy:(.+)/, async ctx => {
  const sku = ctx.match[1];
  await ctx.answerCbQuery();
  const p = SKU_MAP[sku];
  if (!p) return ctx.reply('Товар не найден.');

  try {
    // Create invoice via Crypto Pay
    const payload = {
      asset: p.currency,         // e.g., USDT
      amount: String(p.price),   // string per API spec
      description: `${p.title} (${sku})`,
      hidden_message: 'Спасибо за оплату. После подтверждения вы получите инструкции в этом чате.',
      paid_btn_name: 'openBot',
      paid_btn_url: `https://t.me/${bot.botInfo.username}`,
      payload: JSON.stringify({ sku, uid: ctx.from.id }),
      allow_comments: false,
      allow_anonymous: true,
      expires_in: 900 // 15 min
    };

    const inv = await cryptoPayCall('createInvoice', payload);

    // Save provisional order
    db.data.orders[inv.invoice_id] = {
      invoice_id: inv.invoice_id,
      status: 'pending',
      sku,
      user_id: String(ctx.from.id),
      currency: p.currency,
      amount: p.price,
      ts: Date.now()
    };
    await db.write();

    const btn = Markup.inlineKeyboard([[Markup.button.url('Оплатить в CryptoBot', inv.pay_url)], [Markup.button.callback('Проверить оплату', `chk:${inv.invoice_id}`)]]);
    return ctx.reply(`Счёт создан: ${inv.amount} ${inv.asset}. Оплатите по кнопке ниже.`, btn);
  } catch (e) {
    console.error(e);
    return ctx.reply('Ошибка при создании счёта. Попробуйте позже.');
  }
});

bot.action(/chk:(.+)/, async ctx => {
  const invoice_id = Number(ctx.match[1]);
  await ctx.answerCbQuery();
  try {
    const result = await cryptoPayCall('getInvoices', { invoice_ids: [invoice_id] });
    const inv = result.items?.[0];
    if (!inv) return ctx.reply('Счёт не найден.');

    db.data.orders[invoice_id] = {
      ...(db.data.orders[invoice_id] || {}),
      status: inv.status
    };
    await db.write();

    if (inv.status === 'paid') {
      await fulfill(ctx, db.data.orders[invoice_id]);
      return;
    }
    return ctx.reply(`Статус: ${inv.status}`);
  } catch (e) {
    console.error(e);
    return ctx.reply('Ошибка при проверке статуса.');
  }
});

async function fulfill(ctx, order) {
  const product = SKU_MAP[order.sku];
  if (!product) return ctx.reply('Ошибка выдачи: товар не найден.');

  // Here you implement real fulfillment logic. For now — manual/text templates.
  if (product.deliver === 'note') {
    await ctx.reply([
      'Оплата подтверждена. Базовый план тура для получения карты (Аргентина):',
      '1) Документы: паспорт, адрес, ИНН (если есть).',
      '2) Банки/финтех: Brubank/Reba/Lemon/Prex — актуальные требования уточняем в чате.',
      '3) Связь: локальная SIM/eSIM, мобильный интернет.',
      '4) Встреча/консультация: напишите /support для связи.'
    ].join('\n'));
  } else {
    await ctx.reply('Оплата подтверждена. Напишите /support — выдадим ваш eSIM/инструкции вручную.');
  }
}

// Admin commands
bot.command('admin', async ctx => {
  if (!isAdmin(ctx)) return;
  const pending = Object.values(db.data.orders).filter(o => o.status !== 'paid').length;
  const paid = Object.values(db.data.orders).filter(o => o.status === 'paid').length;
  await ctx.reply(`Сводка: оплачено ${paid}, в ожидании ${pending}. Каталог вер. ${db.data.catalog_ver}`);
});

bot.command('support', async ctx => {
  await ctx.reply('Поддержка: опишите проблему и номер счёта (если есть). Админ свяжется.');
});

// --------------- EXPRESS + WEBHOOKS -----------------
const app = express();
app.use(express.json({ verify: rawSaver }));

function rawSaver(req, res, buf) { req.rawBody = buf; }

// ====== WEBHOOK ROUTE DISABLED FOR LONG POLLING ======
// app.post(`/telegram/${WEBHOOK_SECRET}`, bot.webhookCallback('/'));

// CryptoBot webhook (enable in Crypto Pay settings). Validate signature per docs.
app.post('/cryptobot', async (req, res) => {
  try {
    if (!verifyCryptoSignature(req)) {
      return res.status(403).send('bad signature');
    }
    const update = req.body; // expect { update_type, payload, invoice_id, status, ... }
    if (update?.update_type === 'invoice_paid' || update?.status === 'paid') {
      const invId = update.invoice_id || update.invoice?.invoice_id;
      const entry = db.data.orders[invId] || { invoice_id: invId };
      entry.status = 'paid';
      entry.ts = Date.now();
      entry.user_id = entry.user_id || JSON.parse(update.payload || '{}').uid;
      entry.sku = entry.sku || JSON.parse(update.payload || '{}').sku;
      db.data.orders[invId] = entry;
      await db.write();

      // notify user
      if (entry.user_id) {
        await bot.telegram.sendMessage(entry.user_id, `Платёж подтверждён по счёту #${invId}.`);
      }
    }
    res.send('ok');
  } catch (e) {
    console.error('cryptobot hook err', e);
    res.status(500).send('err');
  }
});

function verifyCryptoSignature(req) {
  try {
    const sig = req.get(SIGNATURE_HEADER);
    if (!sig) return false;
    const h = crypto.createHmac('sha256', CRYPTO_PAY_API_TOKEN).update(req.rawBody).digest('hex');
    return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(h));
  } catch (_) { return false; }
}

// ====== ENABLE LONG POLLING ======
async function startBot() {
  try {
    console.log('Starting bot launch...');
    await bot.launch({ dropPendingUpdates: true });
    console.log('Bot launched in LONG POLLING mode');
  } catch (error) {
    console.error('Bot launch error:', error);
    console.error('Error details:', error.message);
  }
}

// Keep healthcheck
app.get('/', (req, res) => res.send('OK'));
const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log('HTTP on', port);
  startBot();
});

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('Shutting down gracefully...');
  process.exit(0);
});

process.on('SIGTERM', () => {
  console.log('Shutting down gracefully...');
  process.exit(0);
});
