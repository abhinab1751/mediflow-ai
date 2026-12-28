// Razorpay's own payment window. Card details are typed there and never reach MediFlow.
const SCRIPT = 'https://checkout.razorpay.com/v1/checkout.js';
let loading = null;

function loadScript() {
  loading ||= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.onload = resolve;
    script.onerror = () => {
      loading = null; // the next click tries again
      script.remove();
      reject(new Error('The payment window could not be opened. Check your internet connection and try again.'));
    };
    document.head.append(script);
  });
  return loading;
}

/** Opens the window. The answer is { payment_id, signature }, or null when the patient closed it. */
export async function openPaymentWindow({ key_id, order_id, amount, currency }) {
  await loadScript();
  return new Promise((resolve) => {
    new window.Razorpay({
      key: key_id,
      order_id,
      amount,
      currency,
      name: 'MediFlow', // no patient name and no health details go to Razorpay
      handler: (done) =>
        resolve({ payment_id: done.razorpay_payment_id, signature: done.razorpay_signature }),
      modal: { confirm_close: true, ondismiss: () => resolve(null) },
    }).open();
  });
}
