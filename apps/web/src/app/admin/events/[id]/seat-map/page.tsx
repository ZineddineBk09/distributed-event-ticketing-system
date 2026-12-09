import SeatMapEditorClient from './SeatMapEditorClient';

export function generateStaticParams() {
  return [{ id: '_' }];
}

export default function SeatMapEditorPage() {
  return <SeatMapEditorClient />;
}
