import CheckoutClient from './CheckoutClient';

export function generateStaticParams() {
  return [{ jobId: '_' }];
}

export default function CheckoutPage() {
  return <CheckoutClient />;
}
