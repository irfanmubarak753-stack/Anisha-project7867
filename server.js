import 'dotenv/config';
import express from 'express';
import mongoose from 'mongoose';
import Razorpay from 'razorpay';
import crypto from 'crypto';
import { createServer } from 'http';
import { Server } from 'socket.io';

const { MONGO_URI, PORT = 5000, ADMIN_KEY, RAZORPAY_KEY_ID: KEY, RAZORPAY_KEY_SECRET: SECRET } = process.env;
const razorpay = KEY && SECRET ? new Razorpay({ key_id: KEY, key_secret: SECRET }) : null;

const Product = mongoose.model('Product', new mongoose.Schema({
  name: { type: String, required: true },
  category: { type: String, enum: ['Shirts', 'Pants', 'T-Shirts', 'Hoodies'], required: true },
  price: { type: Number, required: true, min: 1 },
  stock: { type: Number, required: true, min: 0 },
  image: String
}));
const Order = mongoose.model('Order', new mongoose.Schema({
  items: [{ product: mongoose.Schema.Types.ObjectId, name: String, price: Number, qty: Number }],
  customer: { name: String, phone: String, address: String },
  total: Number, gatewayId: String, paymentId: String,
  status: { type: String, default: 'created' }
}, { timestamps: true }));

const app = express();
const http = createServer(app);
const io = new Server(http);
app.use(express.json());
const wrap = fn => (req, res) => fn(req, res).catch(e => { console.error(e); res.status(400).json({ error: 'Request failed. Check the details and try again.' }); });
const admin = (req, res, next) => ADMIN_KEY && req.get('x-admin-key') === ADMIN_KEY ? next() : res.status(401).json({ error: 'Wrong admin key' });
const changed = async () => io.emit('products', await Product.find().lean());

app.get('/api/products', wrap(async (req, res) => res.json(await Product.find().lean())));
app.post('/api/products', admin, wrap(async (req, res) => { await Product.create(req.body); await changed(); res.json({ ok: true }); }));
app.patch('/api/products/:id', admin, wrap(async (req, res) => {
  await Product.findByIdAndUpdate(req.params.id, { stock: req.body.stock }, { runValidators: true });
  await changed(); res.json({ ok: true });
}));
app.get('/api/orders', admin, wrap(async (req, res) => res.json(await Order.find({ status: { $ne: 'created' } }).sort('-createdAt').lean())));

// Prices always come from the database, never from the browser.
app.post('/api/checkout', wrap(async (req, res) => {
  const { cart = [], customer = {} } = req.body;
  const { name, phone, address } = customer;
  if (!name || !/^\d{10}$/.test(phone) || !address || !cart.length)
    return res.status(400).json({ error: 'Enter name, 10-digit phone and address.' });
  const items = [];
  for (const { id, qty } of cart) {
    const p = await Product.findById(String(id));
    if (!p || !Number.isInteger(qty) || qty < 1 || p.stock < qty)
      return res.status(400).json({ error: `${p?.name || 'An item'} does not have enough stock.` });
    items.push({ product: p._id, name: p.name, price: p.price, qty });
  }
  const total = items.reduce((s, i) => s + i.price * i.qty, 0);
  const gatewayId = razorpay
    ? (await razorpay.orders.create({ amount: Math.round(total * 100), currency: 'INR' })).id
    : 'demo_' + crypto.randomUUID();
  await Order.create({ items, customer: { name, phone, address }, total, gatewayId });
  res.json({ gatewayId, amount: Math.round(total * 100), key: KEY, demo: !razorpay });
}));

app.post('/api/verify', wrap(async (req, res) => {
  const gatewayId = String(req.body.razorpay_order_id);
  const paymentId = String(req.body.razorpay_payment_id || 'demo');
  if (razorpay) {
    const expected = crypto.createHmac('sha256', SECRET).update(`${gatewayId}|${paymentId}`).digest('hex');
    if (expected !== req.body.razorpay_signature) return res.status(400).json({ error: 'Payment could not be verified.' });
  }
  const order = await Order.findOneAndUpdate({ gatewayId, status: 'created' }, { status: 'paid', paymentId });
  if (!order) return res.status(400).json({ error: 'Order not found or already processed.' });
  let short = false;
  for (const i of order.items) {
    const r = await Product.updateOne({ _id: i.product, stock: { $gte: i.qty } }, { $inc: { stock: -i.qty } });
    if (!r.modifiedCount) short = true;
  }
  if (short) await Order.updateOne({ _id: order._id }, { status: 'paid-needs-refund' });
  await changed();
  res.json({ message: short ? 'Paid, but an item sold out. The store will contact you about a refund.' : `Order placed. Order ID: ${order._id}` });
}));

app.use(express.static('dist'));

await mongoose.connect(MONGO_URI || 'mongodb://127.0.0.1:27017/anishakart');
if (!await Product.countDocuments()) await Product.insertMany([
  ['Oxford Cotton Shirt', 'Shirts', 899], ['Linen Casual Shirt', 'Shirts', 1099],
  ['Slim Fit Chinos', 'Pants', 1299], ['Straight Denim Jeans', 'Pants', 1499],
  ['Classic Crew T-Shirt', 'T-Shirts', 399], ['Oversized Graphic Tee', 'T-Shirts', 599],
  ['Fleece Pullover Hoodie', 'Hoodies', 1199], ['Zip-Up Hoodie', 'Hoodies', 1399]
].map(([name, category, price]) => ({ name, category, price, stock: 10 })));
http.listen(PORT, () => console.log(`AnishaKart running at http://localhost:${PORT}`));
