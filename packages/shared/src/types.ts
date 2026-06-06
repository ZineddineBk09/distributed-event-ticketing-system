export interface SeatDefinition {
  id: string;
  label: string;
  price: number;
  x: number;
  y: number;
}

export interface RowDefinition {
  id: string;
  label: string;
  seats: SeatDefinition[];
}

export interface SectionDefinition {
  id: string;
  name: string;
  rows: RowDefinition[];
}

export interface SeatMapDefinition {
  sections: SectionDefinition[];
}

export interface SeatStateUpdate {
  eventId: string;
  seatId: string;
  status: import('./enums').SeatStatus;
  heldBy?: string;
  heldUntil?: string;
}
