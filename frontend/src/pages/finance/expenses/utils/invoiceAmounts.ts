// Integer hundredths match PostgreSQL numeric(..., 2), including HALF_UP products.
export function validDecimal(value: string, integerDigits: number, positive = false): boolean {
    if (!new RegExp(`^\\d{1,${integerDigits}}(?:\\.\\d{1,2})?$`).test(value)) return false;
    return !positive || Number(value) > 0;
}
function hundredths(value: string): bigint {
    const [whole, fraction = ''] = value.split('.');
    return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}
export function moneyCents(value: string): number | null {
    return validDecimal(value, 13) ? Number(hundredths(value)) : null;
}
export function lineAmountCents(quantity: string, price: string): number | null {
    if (!validDecimal(quantity, 8, true) || !validDecimal(price, 13)) return null;
    const cents = (hundredths(quantity) * hundredths(price) + 50n) / 100n;
    return cents <= 999999999999999n ? Number(cents) : null;
}
