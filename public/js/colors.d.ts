export const COLORS: Record<string, string>;
export function contrast(a: string, b: string): number;
export function distance(a: string, b: string): number;
export function firstColor(id: string, i?: number, map?: string): string;
export function shown(color: string, dark: boolean): string;
export function inkOn(color: string): string;
export function tooPale(color: string): boolean;
