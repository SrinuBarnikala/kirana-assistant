// Shared test data: a realistic set of registered products.
import { buildProduct } from '../js/products.js';
import { amountToBase } from '../js/pricing.js';

function must(input) {
  const r = buildProduct(input);
  if (!r.ok) throw new Error('fixture invalid: ' + r.errors.join(', '));
  return r.product;
}

export function makeProducts() {
  return {
    toor: must({ nameTe: 'కందిపప్పు', pricing: 'weight', price: 16000, aliases: ['కంది పప్పు', 'toor dal'] }),
    rice: must({ nameTe: 'బియ్యం', pricing: 'weight', price: 8000, aliases: ['రైస్'] }),
    egg: must({ nameTe: 'గుడ్డు', pricing: 'piece', price: 700, aliases: ['గుడ్లు', 'egg', 'eggs'] }),
    soap: must({ nameTe: 'సంతూర్ సోప్', nameEn: 'Santoor soap', pricing: 'piece', price: 4000, aliases: ['సబ్బు', 'సోప్'] }),
    cig: must({ nameTe: 'సిగరెట్', pricing: 'fixed', price: 300, aliases: ['సిగరెట్లు'] }),
    oil: must({
      nameTe: 'నూనె', pricing: 'volume', price: 15000, aliases: ['వంట నూనె', 'oil'],
      variants: [
        { name: '', qty: amountToBase('1', 'l'), unit: 'l', price: 15000 },
        { name: '', qty: amountToBase('500', 'ml'), unit: 'ml', price: 7800 },
        { name: '', qty: amountToBase('200', 'ml'), unit: 'ml', price: 3300 },
      ],
    }),
    ghee: must({
      nameTe: 'నెయ్యి', pricing: 'variants', aliases: ['ghee'],
      variants: [{ name: '₹5 ప్యాకెట్', price: 500 }, { name: '₹10 ప్యాకెట్', price: 1000 }, { name: '₹20 ప్యాకెట్', price: 2000 }],
    }),
    agar: must({
      nameTe: 'అగరబత్తి', pricing: 'variants', aliases: ['అగరుబత్తి'],
      variants: [{ name: '₹10 ప్యాకెట్', price: 1000 }, { name: '₹20 ప్యాకెట్', price: 2000 }],
    }),
  };
}
