import { useEffect, useState } from 'react';
import { api } from './api.js';
import { rupees } from './tests.js';

/** The prices now, or null while they load. "failed" when the server did not answer. */
export function usePrices() {
  const [prices, setPrices] = useState(null);
  useEffect(() => {
    let open = true;
    api
      .checkupPrices()
      .then((now) => open && setPrices(now))
      .catch(() => open && setPrices('failed'));
    return () => {
      open = false;
    };
  }, []);
  return prices;
}

/** Never an old price: a page without an answer from the server says so. */
export function priceText(prices, key) {
  if (!prices) return '…';
  return prices === 'failed' ? 'Ask for the price' : rupees(prices[key]);
}
