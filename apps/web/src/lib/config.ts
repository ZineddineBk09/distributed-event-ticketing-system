export const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';
export const WS_URL = process.env.NEXT_PUBLIC_WS_URL || 'http://localhost:3003';
export const STRIPE_KEY = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || '';
export const IS_DEMO_API = process.env.NEXT_PUBLIC_DEMO_API === 'true';
export const IS_DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === 'true' || IS_DEMO_API;
