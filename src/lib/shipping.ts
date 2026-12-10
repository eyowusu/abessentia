/**
 * Delivery destinations, delivery windows, and shipping-address validation.
 *
 * No delivery fee is charged online. Within Ghana the rider collects their own fee
 * from the customer in person on delivery; for international orders the merchant
 * quotes the shipping cost after the order is placed. Regions still map to zones
 * because the zone drives the estimate shown at checkout and the shipping_method
 * recorded on the PayGlobe order for fulfillment.
 */

import { HOME_COUNTRY, isSupportedCountry } from './countries';

export type ShippingZone = 'accra' | 'major_city' | 'other' | 'international';

interface ZoneInfo {
  label: string;
  /** Indicative delivery window, shown to the customer. */
  estimate: string;
}

export const SHIPPING_ZONES: Record<ShippingZone, ZoneInfo> = {
  accra: {
    label: 'Greater Accra',
    estimate: '1-2 business days',
  },
  major_city: {
    label: 'Major cities',
    estimate: '2-4 business days',
  },
  other: {
    label: 'Other regions',
    estimate: '3-6 business days',
  },
  international: {
    label: 'International',
    estimate: 'Shipping cost and delivery time confirmed after your order',
  },
};

/** The 16 regions of Ghana, each mapped to its delivery zone. */
export const GHANA_REGIONS: Array<{ name: string; zone: ShippingZone }> = [
  { name: 'Greater Accra', zone: 'accra' },
  { name: 'Ashanti', zone: 'major_city' },
  { name: 'Western', zone: 'major_city' },
  { name: 'Central', zone: 'major_city' },
  { name: 'Eastern', zone: 'major_city' },
  { name: 'Volta', zone: 'other' },
  { name: 'Northern', zone: 'other' },
  { name: 'Upper East', zone: 'other' },
  { name: 'Upper West', zone: 'other' },
  { name: 'Bono', zone: 'other' },
  { name: 'Bono East', zone: 'other' },
  { name: 'Ahafo', zone: 'other' },
  { name: 'Savannah', zone: 'other' },
  { name: 'North East', zone: 'other' },
  { name: 'Oti', zone: 'other' },
  { name: 'Western North', zone: 'other' },
];

function findGhanaRegion(region: string) {
  return GHANA_REGIONS.find((r) => r.name.toLowerCase() === region.trim().toLowerCase());
}

/**
 * Zone for a destination. Anything outside Ghana is international; an unknown
 * Ghana region falls back to the longest window.
 */
export function zoneForRegion(region: string, country: string = HOME_COUNTRY): ShippingZone {
  if (country.trim().toUpperCase() !== HOME_COUNTRY) return 'international';
  return findGhanaRegion(region)?.zone ?? 'other';
}

export interface DeliveryInfo {
  zone: ShippingZone;
  label: string;
  estimate: string;
}

/**
 * Delivery window for a destination. Used by both the browser (to preview) and the
 * server (authoritatively), so the two can never disagree about what the customer
 * was shown. Named getDeliveryInfo rather than a "quote": no fee is charged
 * online.
 */
export function getDeliveryInfo(region: string, country: string = HOME_COUNTRY): DeliveryInfo {
  const zone = zoneForRegion(region, country);
  const rate = SHIPPING_ZONES[zone];

  return {
    zone,
    label: rate.label,
    estimate: rate.estimate,
  };
}

/**
 * Field ceilings enforced by PayGlobe's order serializer. An over-length value is
 * rejected THERE only after the customer has paid, which ends in a refund - so the
 * same ceilings are enforced here, before any payment is started.
 */
export const SHIPPING_LIMITS = {
  address: 500,
  city: 100,
  state: 100,
  postalCode: 20,
  phone: 20,
} as const;

export interface ShippingInput {
  country: unknown;
  address: unknown;
  city: unknown;
  state: unknown;
  /** GhanaPost GPS code for Ghana; postal/ZIP code elsewhere. */
  postalCode: unknown;
  phone: unknown;
}

export interface ShippingDetails {
  country: string;
  address: string;
  city: string;
  state: string;
  postalCode: string;
  phone: string;
}

export type ShippingValidation =
  | { ok: true; value: ShippingDetails }
  | { ok: false; error: string };

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/**
 * Validate and normalise a shipping address. Ghana addresses need one of the 16
 * regions and a GhanaPost GPS code; everywhere else the state/province is free
 * text and the postal code is optional (many countries do not use one).
 */
export function validateShipping(input: ShippingInput): ShippingValidation {
  const country = (text(input.country) || HOME_COUNTRY).toUpperCase();
  if (!isSupportedCountry(country)) {
    return { ok: false, error: 'Please select a valid country.' };
  }
  const domestic = country === HOME_COUNTRY;

  const value: ShippingDetails = {
    country,
    address: text(input.address),
    city: text(input.city),
    state: text(input.state),
    postalCode: text(input.postalCode),
    phone: text(input.phone),
  };

  const labels: Record<keyof Omit<ShippingDetails, 'country'>, string> = {
    address: 'street address',
    city: 'city',
    state: domestic ? 'region' : 'state / province',
    postalCode: domestic ? 'GhanaPost GPS address' : 'postal code',
    phone: 'phone number',
  };

  const required: Array<keyof typeof labels> = domestic
    ? ['address', 'city', 'state', 'postalCode', 'phone']
    : ['address', 'city', 'state', 'phone'];
  const missing = required.filter((key) => !value[key]).map((key) => labels[key]);
  if (missing.length > 0) {
    return { ok: false, error: `Please provide your ${missing.join(', ')}.` };
  }

  if (domestic) {
    const region = findGhanaRegion(value.state);
    if (!region) {
      return { ok: false, error: 'Please select one of the regions of Ghana.' };
    }
    value.state = region.name;
  }

  for (const key of Object.keys(labels) as Array<keyof typeof labels>) {
    if (value[key].length > SHIPPING_LIMITS[key]) {
      return {
        ok: false,
        error: `Your ${labels[key]} is too long (maximum ${SHIPPING_LIMITS[key]} characters).`,
      };
    }
  }

  return { ok: true, value };
}
