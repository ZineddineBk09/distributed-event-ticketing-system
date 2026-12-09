import ManageEventClient from './ManageEventClient';

export function generateStaticParams() {
  return [{ id: '_' }];
}

export default function ManageEventPage() {
  return <ManageEventClient />;
}
