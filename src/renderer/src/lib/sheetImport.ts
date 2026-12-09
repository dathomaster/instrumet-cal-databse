/**
 * Read customer details out of one of our Excel calibration sheets.
 * Placeholder for now: the real reading is added later. Returns the customer
 * fields it found (same keys as the customer form); empty means nothing found.
 */
export type CustomerFromSheet = Partial<Record<'name' | 'address_line1' | 'city' | 'state' | 'postal_code' | 'location' | 'contact_name' | 'phone' | 'email', string>>

export async function customerFromSheet(_file: File): Promise<CustomerFromSheet> {
  return {}
}

/** Same, from cells copied out of a sheet and pasted (tab-separated text). Placeholder for now. */
export async function customerFromPastedText(_text: string): Promise<CustomerFromSheet> {
  return {}
}
